import { createHash, randomUUID } from 'node:crypto';

import {
  FieldPath,
  FieldValue,
  Timestamp,
  VectorValue,
} from '@google-cloud/firestore';
import type { DocumentSnapshot, Firestore } from '@google-cloud/firestore';
import type { Bucket } from '@google-cloud/storage';

import type { createHandoverAgent } from '../agents/handover.js';
import type { createIntakeAgent } from '../agents/intake.js';
import {
  matchedWorkflow,
  matchReport,
  runIntake,
  WorkflowError,
  workflowView,
} from '../agents/orchestrator.js';
import type { Workflow } from '../agents/orchestrator.js';
import type {
  CaseFile,
  CasePage,
  MatchScore,
  ReportReceipt,
} from '../domain/contracts.js';
import { intakeSchema } from '../domain/reports.js';
import type { MatchCandidate, ReportInput } from '../domain/reports.js';
import { caseItemsMatch, caseParticipant } from './case-access.js';
import { checkQuota } from './quota.js';

const candidateLimit = 100;
const pageSize = 20;

export interface StoredCase extends MatchScore {
  lostId: string;
  foundId: string;
  lostOwnerId: string;
  participantIds: string[];
  createdAt: number;
  workflow?: Workflow;
  preparation?: { token: string; until: number } | null;
}

export function createReportService(
  database: Firestore,
  bucket: Bucket,
  intake: ReturnType<typeof createIntakeAgent>,
  codes?: ReturnType<typeof createHandoverAgent>,
) {
  const reports = database.collection('reports');
  const cases = database.collection('cases');

  async function submitReport(
    ownerId: string,
    input: ReportInput,
    photo: Buffer | undefined,
  ): Promise<ReportReceipt> {
    const reportId = createHash('sha256')
      .update(`${ownerId}\n${input.submissionId}`)
      .digest('hex');
    const inputDigest = createHash('sha256')
      .update(JSON.stringify(input))
      .digest('hex');
    const reference = reports.doc(reportId);
    const lease = randomUUID();

    const claim = await database.runTransaction(async (transaction) => {
      const existing = await transaction.get(reference);
      if (existing.exists && existing.get('ownerId') !== ownerId)
        throw new WorkflowError('Report not found.', 404);
      const previousDigest = existing.get('inputDigest');
      if (previousDigest && previousDigest !== inputDigest)
        throw new WorkflowError(
          'These details do not match the original submission.',
        );
      const matchCount: unknown = existing.get('matchCount');
      if (typeof matchCount === 'number')
        return { receipt: { reportId, matchCount } };
      const now = Date.now();
      if (Number(existing.get('leaseUntil')) > now)
        throw new WorkflowError(
          'This report is already being processed. Try again shortly.',
        );
      const consume = await checkQuota(
        database,
        transaction,
        'intake',
        ownerId,
        now,
      );
      const details = intakeSchema.safeParse(existing.get('intakeDetails'));
      const vector: unknown = existing.get('embedding');
      const model: unknown = existing.get('embeddingModel');
      consume();
      transaction.set(
        reference,
        {
          ownerId,
          status: 'processing',
          inputDigest,
          lease,
          leaseUntil: now + 150_000,
          expiresAt: Timestamp.fromMillis(now + 86_400_000),
        },
        { merge: true },
      );
      return {
        details: details.success ? details.data : undefined,
        cached:
          details.success &&
          vector instanceof VectorValue &&
          typeof model === 'string'
            ? {
                details: details.data,
                embedding: vector.toArray(),
                embeddingModel: model,
              }
            : undefined,
      };
    });
    if (claim.receipt) return claim.receipt;

    function requireLease(document: DocumentSnapshot) {
      if (
        document.get('ownerId') !== ownerId ||
        document.get('lease') !== lease
      )
        throw new WorkflowError('This submission changed. Try again shortly.');
    }
    async function checkpoint(data: Record<string, unknown>) {
      await database.runTransaction(async (transaction) => {
        requireLease(await transaction.get(reference));
        transaction.update(reference, data);
      });
    }

    const file = photo
      ? bucket.file(`reports/${reportId}/${lease}.webp`)
      : undefined;
    try {
      const {
        details,
        embedding,
        embeddingModel,
        report: candidate,
        completedAt,
      } = await runIntake(
        intake,
        input,
        reportId,
        ownerId,
        {
          ...(claim.details ? { details: claim.details } : {}),
          saveDetails: (intakeDetails) => checkpoint({ intakeDetails }),
        },
        claim.cached,
      );
      if (!claim.cached)
        await checkpoint({
          embedding: FieldValue.vector(embedding),
          embeddingModel,
        });

      if (file && photo) {
        await file.save(photo, {
          resumable: false,
          preconditionOpts: { ifGenerationMatch: 0 },
          metadata: {
            contentType: 'image/webp',
            cacheControl: 'private, no-store',
          },
        });
      }

      const opposite = input.type === 'lost' ? 'found' : 'lost';
      const openReports = reports
        .where('type', '==', opposite)
        .where('status', '==', 'open')
        .where('embeddingModel', '==', embeddingModel)
        .orderBy('createdAt', 'desc')
        .limit(candidateLimit)
        .select('ownerId', 'category', 'location', 'occurredAt', 'embedding');

      return await database.runTransaction(async (transaction) => {
        requireLease(await transaction.get(reference));
        const snapshot = await transaction.get(openReports);
        const candidates = snapshot.docs.flatMap((other): MatchCandidate[] => {
          const document = other.data() as Pick<
            MatchCandidate,
            'ownerId' | 'category' | 'location' | 'occurredAt'
          > & { embedding: unknown };
          if (!(document.embedding instanceof VectorValue)) return [];
          return [
            {
              ...document,
              id: other.id,
              type: opposite,
              embedding: document.embedding.toArray(),
            },
          ];
        });
        const createdAt = Date.now();
        const matches = matchReport(
          candidate,
          candidates,
          completedAt,
          createdAt,
        );
        transaction.set(reference, {
          ownerId,
          inputDigest,
          type: input.type,
          status: 'open',
          description: input.description,
          location: input.location,
          occurredAt: candidate.occurredAt,
          createdAt,
          ...details,
          embedding: FieldValue.vector(embedding),
          embeddingModel,
          photoPath: file?.name ?? null,
          matchCount: matches.length,
        });
        for (const { lostOwnerId, foundOwnerId, ...match } of matches) {
          const entry: StoredCase = {
            ...match,
            lostOwnerId,
            participantIds: [lostOwnerId, foundOwnerId],
            createdAt,
          };
          transaction.create(
            cases.doc(`${match.lostId}_${match.foundId}`),
            entry,
          );
        }
        return { reportId, matchCount: matches.length };
      });
    } catch (error) {
      try {
        const keepPhoto = await database.runTransaction(async (transaction) => {
          const document = await transaction.get(reference);
          if (document.get('lease') === lease) {
            transaction.update(reference, { lease: null, leaseUntil: 0 });
          }
          return document.get('photoPath') === file?.name;
        });
        if (file && !keepPhoto) await file.delete({ ignoreNotFound: true });
      } catch {
        console.warn(
          JSON.stringify({
            severity: 'WARNING',
            message: 'Report cleanup could not be confirmed',
          }),
        );
      }
      throw error;
    }
  }

  async function listCases(
    ownerId: string,
    before?: string,
  ): Promise<CasePage> {
    let query = cases
      .where('participantIds', 'array-contains', ownerId)
      .orderBy('createdAt', 'desc')
      .orderBy(FieldPath.documentId(), 'desc')
      .limit(pageSize + 1)
      .select(
        'lostId',
        'foundId',
        'lostOwnerId',
        'participantIds',
        'score',
        'breakdown',
        'evidenceFor',
        'evidenceAgainst',
        'createdAt',
        'workflow',
      );
    if (before) {
      const [at, id] = before.split(':');
      query = query.startAfter(Number(at), id);
    }
    const snapshot = await query.get();
    const page = snapshot.docs.slice(0, pageSize);
    const authorized = page.flatMap((document) => {
      const entry = document.data() as StoredCase;
      const actor = caseParticipant(entry, ownerId);
      return actor ? [{ document, entry, actor }] : [];
    });
    const keys = new Set(
      authorized.flatMap(({ entry }) => [entry.lostId, entry.foundId]),
    );
    const related = keys.size
      ? await database.getAll(...[...keys].map((id) => reports.doc(id)), {
          fieldMask: [
            'ownerId',
            'type',
            'status',
            'reservedCaseId',
            'reservedAt',
            'returnedAt',
          ],
        })
      : [];
    const items = new Map(related.map((document) => [document.id, document]));
    const result = authorized.flatMap(
      ({ document, entry, actor }): CaseFile[] => {
        const pair = [
          items.get(entry.lostId),
          items.get(entry.foundId),
        ] as const;
        if (!caseItemsMatch(entry, ...pair)) return [];
        let state = entry.workflow ?? matchedWorkflow(entry.createdAt);
        const unavailable = pair.find(
          (item) =>
            item?.get('status') !== 'open' &&
            item?.get('reservedCaseId') !== document.id,
        );
        if (
          unavailable &&
          state.phase !== 'closed' &&
          state.phase !== 'returned'
        ) {
          const closedAt: unknown =
            unavailable.get('reservedAt') ?? unavailable.get('returnedAt');
          state = {
            ...state,
            phase: 'closed',
            challenge: null,
            handover: null,
            timeline: [
              ...state.timeline,
              {
                kind: 'closed',
                at: typeof closedAt === 'number' ? closedAt : entry.createdAt,
              },
            ],
          };
        }
        return [
          {
            id: document.id,
            reportType: actor,
            score: entry.score,
            breakdown: entry.breakdown,
            evidenceFor: entry.evidenceFor,
            evidenceAgainst: entry.evidenceAgainst,
            workflow: workflowView(
              state,
              document.id,
              actor,
              Date.now(),
              codes,
            ),
          },
        ];
      },
    );
    const last = page.at(-1);
    return {
      cases: result,
      nextCursor:
        snapshot.size > pageSize && last
          ? `${last.get('createdAt')}:${last.id}`
          : null,
    };
  }

  return { submitReport, listCases };
}

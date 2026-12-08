import { createHash, randomUUID } from 'node:crypto';

import { FieldValue, Timestamp, VectorValue } from '@google-cloud/firestore';
import type { Firestore } from '@google-cloud/firestore';
import type { Bucket } from '@google-cloud/storage';

import type { createHandoverAgent } from '../agents/handover.js';
import type { createIntakeAgent } from '../agents/intake.js';
import {
  matchReport,
  runIntake,
  WorkflowError,
} from '../agents/orchestrator.js';
import type { ReportReceipt } from '../domain/contracts.js';
import { intakeSchema } from '../domain/reports.js';
import type {
  IntakeDetails,
  MatchCandidate,
  ReportInput,
} from '../domain/reports.js';
import type { StoredCase } from './case-access.js';
import { createCaseListing } from './cases.js';
import { checkQuota } from './quota.js';

const candidateLimit = 100;

type ReportClaim =
  | { receipt: ReportReceipt }
  | {
      receipt?: undefined;
      details?: IntakeDetails | undefined;
      cached?:
        | {
            details: IntakeDetails;
            embedding: number[];
            embeddingModel: string;
          }
        | undefined;
    };

export function createReportService(
  database: Firestore,
  bucket: Bucket,
  intake: ReturnType<typeof createIntakeAgent>,
  codes?: ReturnType<typeof createHandoverAgent>,
) {
  const reports = database.collection('reports');
  const cases = database.collection('cases');

  async function claimSubmission(
    ownerId: string,
    reportId: string,
    inputDigest: string,
    lease: string,
  ): Promise<ReportClaim> {
    const reference = reports.doc(reportId);
    return database.runTransaction(async (transaction) => {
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
  }

  async function publishMatches(params: {
    reportId: string;
    ownerId: string;
    input: ReportInput;
    inputDigest: string;
    lease: string;
    details: IntakeDetails;
    embedding: number[];
    embeddingModel: string;
    candidate: MatchCandidate;
    completedAt: number;
    photoPath: string | null;
  }): Promise<ReportReceipt> {
    const {
      reportId,
      ownerId,
      input,
      inputDigest,
      lease,
      details,
      embedding,
      embeddingModel,
      candidate,
      completedAt,
      photoPath,
    } = params;
    const reference = reports.doc(reportId);
    const opposite = input.type === 'lost' ? 'found' : 'lost';
    const openReports = reports
      .where('type', '==', opposite)
      .where('status', '==', 'open')
      .where('embeddingModel', '==', embeddingModel)
      .orderBy('createdAt', 'desc')
      .limit(candidateLimit)
      .select('ownerId', 'category', 'location', 'occurredAt', 'embedding');

    return database.runTransaction(async (transaction) => {
      const current = await transaction.get(reference);
      if (current.get('ownerId') !== ownerId || current.get('lease') !== lease)
        throw new WorkflowError('This submission changed. Try again shortly.');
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
        photoPath,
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
  }

  async function releaseLease(
    reportId: string,
    lease: string,
    file?: ReturnType<Bucket['file']>,
  ) {
    try {
      const reference = reports.doc(reportId);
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
  }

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
    const lease = randomUUID();
    const claim = await claimSubmission(ownerId, reportId, inputDigest, lease);
    if (claim.receipt) return claim.receipt;

    const reference = reports.doc(reportId);
    async function checkpoint(data: Record<string, unknown>) {
      await database.runTransaction(async (transaction) => {
        const document = await transaction.get(reference);
        if (
          document.get('ownerId') !== ownerId ||
          document.get('lease') !== lease
        )
          throw new WorkflowError(
            'This submission changed. Try again shortly.',
          );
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

      return await publishMatches({
        reportId,
        ownerId,
        input,
        inputDigest,
        lease,
        details,
        embedding,
        embeddingModel,
        candidate,
        completedAt,
        photoPath: file?.name ?? null,
      });
    } catch (error) {
      await releaseLease(reportId, lease, file);
      throw error;
    }
  }

  return { submitReport, listCases: createCaseListing(database, codes) };
}

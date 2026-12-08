import { FieldPath } from '@google-cloud/firestore';
import type { Firestore } from '@google-cloud/firestore';
import type { createHandoverAgent } from '../agents/handover.js';
import { WorkflowError } from '../agents/orchestrator.js';
import type { Workflow } from '../agents/orchestrator.js';
import type {
  ReviewDecision,
  ReviewItem,
  ReviewPage,
} from '../domain/admin.js';
import { caseItemsMatch } from './case-access.js';
import type { StoredCase } from './reports.js';

const pageSize = 20;

export function createAdminService(
  database: Firestore,
  codes: ReturnType<typeof createHandoverAgent>,
) {
  const cases = database.collection('cases');
  const reports = database.collection('reports');
  const reviews = database.collection('reviewDecisions');

  async function queue(adminId: string, before?: string): Promise<ReviewPage> {
    let query = cases
      .where('workflow.phase', '==', 'manual_review')
      .orderBy('createdAt', 'desc')
      .orderBy(FieldPath.documentId(), 'desc')
      .limit(pageSize + 1)
      .select(
        'lostId',
        'foundId',
        'lostOwnerId',
        'participantIds',
        'createdAt',
        'score',
        'workflow.attempts',
      );
    if (before) {
      const [at, id] = before.split(':');
      query = query.startAfter(Number(at), id);
    }
    const result = await query.get();
    const page = result.docs.slice(0, pageSize);
    const candidates = page.flatMap((document) => {
      const entry = document.data() as StoredCase;
      return entry.participantIds.includes(adminId)
        ? []
        : [{ document, entry }];
    });
    const keys = new Set(
      candidates.flatMap(({ entry }) => [entry.lostId, entry.foundId]),
    );
    const items = keys.size
      ? await database.getAll(...[...keys].map((id) => reports.doc(id)), {
          fieldMask: ['type', 'ownerId', 'description', 'privateDetails'],
        })
      : [];
    const byId = new Map(items.map((item) => [item.id, item]));
    const visible = candidates.flatMap(({ document, entry }): ReviewItem[] => {
      const lost = byId.get(entry.lostId);
      const found = byId.get(entry.foundId);
      if (!caseItemsMatch(entry, lost, found)) return [];
      const details: unknown = found?.get('privateDetails');
      return [
        {
          id: document.id,
          createdAt: entry.createdAt,
          score: entry.score,
          attempts: entry.workflow?.attempts ?? 0,
          lostDescription: String(lost?.get('description') ?? ''),
          foundDescription: String(found?.get('description') ?? ''),
          foundPrivateDetails: Array.isArray(details)
            ? details
                .filter(
                  (detail): detail is string => typeof detail === 'string',
                )
                .slice(0, 8)
            : [],
        },
      ];
    });
    const last = page.at(-1);
    return {
      cases: visible,
      nextCursor:
        result.size > pageSize && last
          ? `${last.get('createdAt')}:${last.id}`
          : null,
    };
  }

  async function decide(adminId: string, id: string, decision: ReviewDecision) {
    const caseRef = cases.doc(id);
    const auditRef = reviews.doc();
    await database.runTransaction(async (transaction) => {
      const entry = (await transaction.get(caseRef)).data() as
        StoredCase | undefined;
      if (!entry || entry.participantIds.includes(adminId))
        throw new WorkflowError('Review not found.', 404);
      if (entry.workflow?.phase !== 'manual_review')
        throw new WorkflowError('This case no longer needs a decision.');
      const linked = await transaction.getAll(
        reports.doc(entry.lostId),
        reports.doc(entry.foundId),
        { fieldMask: ['type', 'ownerId', 'status', 'reservedCaseId'] },
      );
      if (!caseItemsMatch(entry, linked[0], linked[1]))
        throw new WorkflowError('Review not found.', 404);
      const now = Date.now();
      const approved = decision.decision === 'approve';
      if (
        approved &&
        linked.some(
          (item) =>
            item.get('status') !== 'open' &&
            !(
              item.get('status') === 'reserved' &&
              item.get('reservedCaseId') === id
            ),
        )
      ) {
        throw new WorkflowError(
          'An item is already reserved or returned in another case.',
        );
      }
      const next: Workflow = {
        ...entry.workflow,
        phase: approved ? 'verified' : 'closed',
        challenge: null,
        handover: approved ? codes.issue(id, now) : null,
        timeline: [
          ...entry.workflow.timeline,
          { kind: approved ? 'review_approved' : 'review_rejected', at: now },
        ],
      };
      for (const item of linked) {
        if (approved)
          transaction.update(item.ref, {
            status: 'reserved',
            reservedCaseId: id,
            reservedAt: now,
          });
        else if (
          item.get('status') === 'reserved' &&
          item.get('reservedCaseId') === id
        ) {
          transaction.update(item.ref, {
            status: 'open',
            reservedCaseId: null,
            reservedAt: null,
          });
        }
      }
      transaction.update(caseRef, { workflow: next, preparation: null });
      transaction.create(auditRef, {
        caseId: id,
        adminId,
        decidedAt: now,
        ...decision,
      });
    });
  }
  return { queue, decide };
}

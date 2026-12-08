import { FieldPath } from '@google-cloud/firestore';
import type { DocumentSnapshot, Firestore } from '@google-cloud/firestore';

import type { createHandoverAgent } from '../agents/handover.js';
import {
  matchedWorkflow,
  orchestrate,
  workflowView,
} from '../agents/orchestrator.js';
import type { CaseFile, CasePage, ReportType } from '../domain/contracts.js';
import { caseItemsMatch, caseParticipant } from './case-access.js';
import type { StoredCase } from './case-access.js';

const pageSize = 20;

export function createCaseListing(
  database: Firestore,
  codes?: ReturnType<typeof createHandoverAgent>,
) {
  const reports = database.collection('reports');
  const cases = database.collection('cases');

  function projectCase(
    caseId: string,
    entry: StoredCase,
    actor: ReportType,
    items: Map<string, DocumentSnapshot>,
  ): CaseFile | undefined {
    const pair = [items.get(entry.lostId), items.get(entry.foundId)] as const;
    if (!caseItemsMatch(entry, ...pair)) return undefined;
    let state = entry.workflow ?? matchedWorkflow(entry.createdAt);
    const unavailable = pair.find(
      (item) =>
        item?.get('status') !== 'open' &&
        item?.get('reservedCaseId') !== caseId,
    );
    if (unavailable && state.phase !== 'closed' && state.phase !== 'returned') {
      const closedAt: unknown =
        unavailable.get('reservedAt') ?? unavailable.get('returnedAt');
      state = orchestrate(
        state,
        caseId,
        actor,
        { kind: 'close' },
        typeof closedAt === 'number' ? closedAt : entry.createdAt,
        codes,
      );
    }
    return {
      id: caseId,
      reportType: actor,
      score: entry.score,
      breakdown: entry.breakdown,
      evidenceFor: entry.evidenceFor,
      evidenceAgainst: entry.evidenceAgainst,
      workflow: workflowView(state, caseId, actor, Date.now(), codes),
    };
  }

  return async function listCases(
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
    const result = authorized.flatMap(({ document, entry, actor }) => {
      const projected = projectCase(document.id, entry, actor, items);
      return projected ? [projected] : [];
    });
    const last = page.at(-1);
    return {
      cases: result,
      nextCursor:
        snapshot.size > pageSize && last
          ? `${last.get('createdAt')}:${last.id}`
          : null,
    };
  };
}

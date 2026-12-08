import { randomUUID } from 'node:crypto';
import type { Firestore, Transaction } from '@google-cloud/firestore';

import type { createHandoverAgent } from '../agents/handover.js';
import {
  matchedWorkflow,
  orchestrate,
  WorkflowError,
} from '../agents/orchestrator.js';
import { isSafeQuestion } from '../agents/verification.js';
import type { createVerificationAgent } from '../agents/verification.js';
import type { WorkflowAction } from '../domain/workflow.js';
import { caseItemsMatch, caseParticipant } from './case-access.js';
import { checkQuota } from './quota.js';
import type { StoredCase } from './reports.js';

export function createCaseService(
  database: Firestore,
  prepare: ReturnType<typeof createVerificationAgent>,
  codes: ReturnType<typeof createHandoverAgent>,
) {
  const cases = database.collection('cases');
  const reports = database.collection('reports');

  async function load(
    transaction: Transaction,
    id: string,
    owner: string,
    withClues = false,
  ) {
    const caseRef = cases.doc(id);
    const entry = (await transaction.get(caseRef)).data() as
      StoredCase | undefined;
    const actor = caseParticipant(entry, owner);
    if (!entry || !actor) throw new WorkflowError('Case not found.', 404);
    if (withClues && actor !== 'lost')
      throw new WorkflowError(
        'Only the claimant can request verification.',
        403,
      );

    const related = [reports.doc(entry.lostId), reports.doc(entry.foundId)];
    const items = await transaction.getAll(...related, {
      fieldMask: ['ownerId', 'type', 'status', 'reservedCaseId'],
    });
    if (!caseItemsMatch(entry, items[0], items[1]))
      throw new WorkflowError('Case not found.', 404);
    if (
      items.some(
        (item) =>
          item.get('status') !== 'open' && item.get('reservedCaseId') !== id,
      )
    ) {
      throw new WorkflowError(
        'One of the items is no longer available for this match.',
      );
    }
    return {
      caseRef,
      entry,
      actor,
      related,
      items,
      state: entry.workflow ?? matchedWorkflow(entry.createdAt),
    };
  }

  return async function act(
    id: string,
    owner: string,
    request: WorkflowAction,
  ) {
    if (request.action === 'prepare') {
      const token = randomUUID();
      const facts = await database.runTransaction(async (transaction) => {
        const { caseRef, entry, state } = await load(
          transaction,
          id,
          owner,
          true,
        );
        if (
          state.phase === 'verifying' &&
          !state.challenge?.every(({ prompt }) => isSafeQuestion(prompt))
        ) {
          const now = Date.now();
          transaction.update(caseRef, {
            workflow: {
              ...state,
              phase: 'manual_review',
              challenge: null,
              timeline: [...state.timeline, { kind: 'review', at: now }],
            },
          });
          return undefined;
        }
        if (state.phase !== 'matched') return undefined;
        const now = Date.now();
        if (entry.preparation && entry.preparation.until > now)
          throw new WorkflowError(
            'Questions are being prepared. Check the case again shortly.',
          );
        const found = await transaction.get(reports.doc(entry.foundId));
        const privateDetails: unknown = found.get('privateDetails');
        const consume = await checkQuota(
          database,
          transaction,
          'verification',
          owner,
          now,
        );
        consume();
        transaction.update(caseRef, {
          preparation: { token, until: now + 90_000 },
        });
        return Array.isArray(privateDetails)
          ? privateDetails
              .filter((fact): fact is string => typeof fact === 'string')
              .slice(0, 8)
          : [];
      });
      if (!facts) return;

      try {
        const challenge = await prepare(facts);
        await database.runTransaction(async (transaction) => {
          const { caseRef, entry, actor, state } = await load(
            transaction,
            id,
            owner,
            true,
          );
          if (entry.preparation?.token !== token) return;
          transaction.update(caseRef, {
            preparation: null,
            workflow: orchestrate(
              state,
              id,
              actor,
              { kind: 'prepare', challenge },
              Date.now(),
              codes,
            ),
          });
        });
      } catch (error) {
        await database.runTransaction(async (transaction) => {
          const caseRef = cases.doc(id);
          const entry = (await transaction.get(caseRef)).data() as
            StoredCase | undefined;
          if (
            entry?.preparation?.token === token &&
            caseParticipant(entry, owner) === 'lost'
          )
            transaction.update(caseRef, { preparation: null });
        });
        throw error;
      }
      return;
    }

    const outcome = await database.runTransaction(async (transaction) => {
      const { caseRef, actor, state, related, items } = await load(
        transaction,
        id,
        owner,
      );
      const now = Date.now();
      if (
        request.action === 'answer' &&
        state.phase === 'verifying' &&
        state.challenge?.some(({ prompt }) => !isSafeQuestion(prompt))
      ) {
        if (actor !== 'lost')
          throw new WorkflowError(
            'This action belongs to the other participant.',
            403,
          );
        transaction.update(caseRef, {
          workflow: {
            ...state,
            phase: 'manual_review',
            challenge: null,
            timeline: [...state.timeline, { kind: 'review', at: now }],
          },
        });
        return 'ok';
      }
      const next = orchestrate(
        state,
        id,
        actor,
        request.action === 'answer'
          ? {
              kind: 'answer',
              attempt: request.attempt,
              answers: request.answers,
            }
          : { kind: 'return', code: request.code },
        now,
        codes,
      );
      if (next.phase === 'verified' && request.action === 'answer') {
        if (items.some((item) => item.get('status') !== 'open'))
          throw new WorkflowError(
            'One of the items is no longer available for this match.',
          );
        for (const report of related)
          transaction.update(report, {
            status: 'reserved',
            reservedCaseId: id,
            reservedAt: now,
          });
      }
      if (next.phase === 'returned') {
        if (
          items.some(
            (item) =>
              item.get('status') !== 'reserved' ||
              item.get('reservedCaseId') !== id,
          )
        ) {
          throw new WorkflowError(
            'The items are no longer reserved for this case.',
          );
        }
        for (const report of related)
          transaction.update(report, { status: 'returned', returnedAt: now });
      }
      transaction.update(caseRef, { workflow: next });
      return request.action === 'return' && next.phase === 'verified'
        ? 'incorrect'
        : 'ok';
    });
    if (outcome === 'incorrect')
      throw new WorkflowError('That handover code did not match.');
  };
}

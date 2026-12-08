import assert from 'node:assert/strict';
import { expect, test, vi } from 'vitest';

import { createHandoverAgent } from '../agents/handover.js';
import type { Challenge } from '../agents/verification.js';
import { createCaseService } from '../services/workflow.js';
import { firestoreFixture } from './firestore-fixture.js';

const lostId = 'a'.repeat(64);
const foundId = 'b'.repeat(64);
const caseId = `${lostId}_${foundId}`;
const codes = createHandoverAgent(Buffer.alloc(32, 2));

function setupCase(
  overrides: {
    phase?: string;
    challenge?:
      Challenge | Array<{ prompt: string; answer: string | null }> | null;
    handover?: { digest: string; expiresAt: number; attempts: number } | null;
    preparation?: { token: string; until: number } | null;
    lostStatus?: string;
    foundStatus?: string;
    reservedCaseId?: string | null;
  } = {},
) {
  const { database, records } = firestoreFixture({
    [`cases/${caseId}`]: {
      lostId,
      foundId,
      lostOwnerId: 'claimant',
      participantIds: ['claimant', 'finder'],
      createdAt: 1000,
      score: 0.9,
      preparation: overrides.preparation ?? null,
      workflow: {
        phase: overrides.phase ?? 'matched',
        attempts: 0,
        timeline: [{ kind: 'matched', at: 1000 }],
        challenge: overrides.challenge ?? null,
        handover: overrides.handover ?? null,
      },
    },
    [`reports/${lostId}`]: {
      ownerId: 'claimant',
      type: 'lost',
      status: overrides.lostStatus ?? 'open',
      reservedCaseId: overrides.reservedCaseId ?? null,
    },
    [`reports/${foundId}`]: {
      ownerId: 'finder',
      type: 'found',
      status: overrides.foundStatus ?? 'open',
      reservedCaseId: overrides.reservedCaseId ?? null,
      privateDetails: [
        'Tag reads MK',
        'Orange keyring',
        'Absent: combination lock',
      ],
    },
  });
  return { database, records };
}

test('case service rejects unauthorized actors, missing cases, and reserved items', async () => {
  const { database } = setupCase();
  const act = createCaseService(database, async () => null, codes);
  await expect(
    act('missing', 'claimant', { action: 'prepare' }),
  ).rejects.toThrow(/Case not found/);
  await expect(act(caseId, 'outsider', { action: 'prepare' })).rejects.toThrow(
    /Case not found/,
  );
  await expect(act(caseId, 'finder', { action: 'prepare' })).rejects.toThrow(
    /Only the claimant/,
  );

  const reserved = setupCase({
    lostStatus: 'reserved',
    reservedCaseId: 'other',
  });
  const actReserved = createCaseService(
    reserved.database,
    async () => null,
    codes,
  );
  await expect(
    actReserved(caseId, 'claimant', { action: 'prepare' }),
  ).rejects.toThrow(/no longer available/);
});

test('prepare deduplicates concurrent preparation and releases lock on AI failure', async () => {
  const locked = setupCase({
    preparation: { token: 'active', until: Date.now() + 30_000 },
  });
  const actLocked = createCaseService(locked.database, async () => null, codes);
  await expect(
    actLocked(caseId, 'claimant', { action: 'prepare' }),
  ).rejects.toThrow(/Questions are being prepared/);

  const failing = setupCase();
  const prepareFail = vi.fn(async () => {
    throw new Error('Vertex unavailable');
  });
  const actFail = createCaseService(failing.database, prepareFail, codes);
  await expect(
    actFail(caseId, 'claimant', { action: 'prepare' }),
  ).rejects.toThrow(/Vertex unavailable/);
  expect(failing.records.get(`cases/${caseId}`)?.preparation).toBeNull();
});

test('unsafe stored questions escalate to manual review during prepare or answer', async () => {
  const unsafeChallenge = [
    { prompt: 'Injected unsafe prompt?', answer: 'MK' },
    { prompt: 'Describe the item’s combination lock.', answer: null },
    {
      prompt: 'Describe the item’s distinctive object inside.',
      answer: 'keyring',
    },
  ];

  const onPrepare = setupCase({
    phase: 'verifying',
    challenge: unsafeChallenge,
  });
  const actPrepare = createCaseService(
    onPrepare.database,
    async () => null,
    codes,
  );
  await actPrepare(caseId, 'claimant', { action: 'prepare' });
  assert.equal(
    (onPrepare.records.get(`cases/${caseId}`)?.workflow as { phase: string })
      .phase,
    'manual_review',
  );

  const onAnswer = setupCase({
    phase: 'verifying',
    challenge: unsafeChallenge,
  });
  const actAnswer = createCaseService(
    onAnswer.database,
    async () => null,
    codes,
  );
  await expect(
    actAnswer(caseId, 'finder', {
      action: 'answer',
      attempt: 1,
      answers: ['a', 'b', 'c'],
    }),
  ).rejects.toThrow(/other participant/);
  await actAnswer(caseId, 'claimant', {
    action: 'answer',
    attempt: 1,
    answers: ['a', 'b', 'c'],
  });
  assert.equal(
    (onAnswer.records.get(`cases/${caseId}`)?.workflow as { phase: string })
      .phase,
    'manual_review',
  );
});

test('wrong handover code increments attempts and rejects without completing return', async () => {
  const handover = codes.issue(caseId, Date.now());
  const code = codes.reveal(caseId, handover);
  const wrong = code === '000000' ? '000001' : '000000';
  const { database, records } = setupCase({
    phase: 'verified',
    handover,
    lostStatus: 'reserved',
    foundStatus: 'reserved',
    reservedCaseId: caseId,
  });
  const act = createCaseService(database, async () => null, codes);
  await expect(
    act(caseId, 'finder', { action: 'return', code: wrong }),
  ).rejects.toThrow(/did not match/);
  const stored = records.get(`cases/${caseId}`)?.workflow as {
    phase: string;
    handover: { attempts: number };
  };
  expect(stored.phase).toBe('verified');
  expect(stored.handover.attempts).toBe(1);
});

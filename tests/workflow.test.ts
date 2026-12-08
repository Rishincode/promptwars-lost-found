import assert from 'node:assert/strict';
import http from 'supertest';
import { expect, test } from 'vitest';

import { createHandoverAgent } from '../agents/handover.js';
import {
  matchedWorkflow,
  orchestrate,
  workflowView,
} from '../agents/orchestrator.js';
import {
  createVerificationAgent,
  gradeChallenge,
} from '../agents/verification.js';
import type { Challenge } from '../agents/verification.js';
import type { DemoCase, WorkflowAction } from '../domain/workflow.js';
import { createApp } from '../server/app.js';

const challenge: Challenge = [
  { prompt: 'Describe the initials.', answer: 'MK' },
  { prompt: 'Describe the combination lock.', answer: null },
  { prompt: 'Describe the item inside.', answer: 'Orange keyring' },
];
const id = 'case';
const now = 1000;
const codes = createHandoverAgent(Buffer.alloc(32, 1));

function prepared() {
  return orchestrate(
    matchedWorkflow(now),
    id,
    'lost',
    { kind: 'prepare', challenge },
    now,
    codes,
  );
}

test('verification tolerates benign phrasing and rejects keyword stuffing', () => {
  assert.equal(
    gradeChallenge(challenge, [' mk ', 'not PRESENT!', 'orange keyring']),
    true,
  );
  assert.equal(
    gradeChallenge(challenge, [
      'It reads MK',
      'No combination lock',
      'an orange keyring',
    ]),
    true,
  );
  assert.equal(
    gradeChallenge(challenge, [
      'MK',
      'It does not have a combination lock',
      'the orange keyring',
    ]),
    true,
  );
  assert.equal(
    gradeChallenge(challenge, [
      'MK',
      'no silver combination lock',
      'an orange keyring',
    ]),
    false,
  );
  assert.equal(
    gradeChallenge(challenge, [
      'MK',
      'Not present',
      'orange keyring or blue keychain',
    ]),
    false,
  );
  assert.equal(
    gradeChallenge(challenge, [
      'The initials MK',
      'Not present',
      'orange keyring',
    ]),
    true,
  );
  assert.equal(
    gradeChallenge(challenge, [
      'The initials are MK',
      'Not present',
      'orange keyring',
    ]),
    true,
  );
  assert.equal(
    gradeChallenge(challenge, [
      'The initials MK or JM',
      'Not present',
      'orange keyring',
    ]),
    false,
  );
  assert.equal(
    gradeChallenge(challenge, [
      'The initials MK JM',
      'Not present',
      'orange keyring',
    ]),
    false,
  );
  assert.equal(
    gradeChallenge(
      [
        { prompt: 'Describe the marking.', answer: 'gold initials' },
        { prompt: 'Describe the combination lock.', answer: null },
        { prompt: 'Describe the item inside.', answer: 'Orange keyring' },
      ],
      ['gold', 'Not present', 'orange keyring'],
    ),
    false,
  );
  assert.equal(
    gradeChallenge(challenge, ['MK', 'Not present', 'red blue orange keyring']),
    false,
  );
  assert.equal(
    gradeChallenge(challenge, ['MK', 'silver', 'orange keyring']),
    false,
  );
  assert.equal(
    gradeChallenge(challenge, ['MK', 'not present', 'keyring']),
    false,
  );
  const attempt = {
    kind: 'answer',
    attempt: 1,
    answers: ['MK', 'silver', 'orange keyring'],
  } as const;
  const first = orchestrate(
    prepared(),
    id,
    'lost',
    { ...attempt, answers: [...attempt.answers] },
    now,
    codes,
  );
  assert.equal(first.phase, 'verifying');
  assert.throws(
    () =>
      orchestrate(
        first,
        id,
        'lost',
        { ...attempt, answers: [...attempt.answers] },
        now,
        codes,
      ),
    /already received/,
  );
  const second = orchestrate(
    first,
    id,
    'lost',
    { ...attempt, attempt: 2, answers: [...attempt.answers] },
    now,
    codes,
  );
  assert.equal(second.phase, 'manual_review');
  assert.equal(second.challenge, null);
  assert.throws(
    () =>
      orchestrate(
        second,
        id,
        'lost',
        { ...attempt, answers: [...attempt.answers] },
        now,
        codes,
      ),
    /not accepting/,
  );
});

test('the verification agent asks about grounded facts without publishing their answers', async () => {
  let calls = 0;
  const prepare = createVerificationAgent(async () => {
    calls++;
    return {
      candidates: [
        {
          finishReason: 'STOP',
          content: {
            parts: [
              {
                text: JSON.stringify([
                  { kind: 'marking', answer: 'MK', source: 0 },
                  {
                    kind: 'containedItem',
                    answer: 'orange keyring',
                    source: 1,
                  },
                ]),
              },
            ],
          },
        },
      ],
    };
  }, 'configured-model');
  assert.equal(
    await prepare(['Tag reads MK', 'Contains an orange keyring']),
    null,
  );
  assert.equal(calls, 0);
  const questions = await prepare([
    'Tag reads MK',
    'Contains an orange keyring',
    'Absent: combination lock',
  ]);
  assert.ok(questions);
  assert.equal(questions.length, 3);
  assert.equal(questions.filter(({ answer }) => answer === null).length, 1);
  assert.match(
    questions.find(({ answer }) => answer === null)?.prompt ?? '',
    /combination lock/,
  );
  assert.doesNotMatch(
    questions.map(({ prompt }) => prompt).join('\n'),
    /\bMK\b|orange keyring/,
  );
});

test('handover is role-restricted, hashed, expires after 24 hours, and can only be consumed once', () => {
  const verified = orchestrate(
    prepared(),
    id,
    'lost',
    { kind: 'answer', attempt: 1, answers: ['MK', 'no', 'orange keyring'] },
    now,
    codes,
  );
  assert.equal(verified.phase, 'verified');
  assert.ok(verified.handover);
  const view = workflowView(verified, id, 'lost', now, codes);
  const code = view.handoverCode;
  assert.match(code ?? '', /^\d{6}$/);
  assert.ok(code);
  assert.match(verified.handover.digest, /^[a-f0-9]{64}$/);
  assert.notEqual(verified.handover.digest, code);
  assert.equal(view.expiresAt, now + 86_400_000);
  assert.equal(
    workflowView(verified, id, 'found', now, codes).handoverCode,
    undefined,
  );
  assert.throws(
    () =>
      orchestrate(verified, id, 'lost', { kind: 'return', code }, now, codes),
    /other participant/,
  );
  assert.throws(
    () =>
      orchestrate(
        verified,
        id,
        'found',
        { kind: 'return', code },
        now + 86_400_000,
        codes,
      ),
    /expired/,
  );
  const returned = orchestrate(
    verified,
    id,
    'found',
    { kind: 'return', code },
    now + 1,
    codes,
  );
  assert.equal(returned.phase, 'returned');
  assert.equal(returned.handover, null);
  assert.throws(
    () =>
      orchestrate(
        returned,
        id,
        'found',
        { kind: 'return', code },
        now + 2,
        codes,
      ),
    /not awaiting/,
  );
  let failed = verified;
  const wrong = code === '000000' ? '000001' : '000000';
  for (let i = 0; i < 5; i++)
    failed = orchestrate(
      failed,
      id,
      'found',
      { kind: 'return', code: wrong },
      now,
      codes,
    );
  assert.equal(failed.phase, 'manual_review');
});

test('a visitor can complete both sides of the demo without cloud credentials', async () => {
  const client = http(createApp());
  const create = await client
    .post('/api/demo')
    .expect(201)
    .expect('Cache-Control', 'no-store');
  const initial = create.body as DemoCase;
  function act(role: 'lost' | 'found', request: WorkflowAction) {
    return client
      .post(`/api/demo/${initial.id}/actions`)
      .send({ role, request });
  }
  await act('found', { action: 'prepare' }).expect(403);
  const ready = (await act('lost', { action: 'prepare' }).expect(200))
    .body as DemoCase;
  assert.equal(ready.claimant.workflow?.questions?.length, 3);
  assert.equal(ready.finder.workflow?.questions, undefined);
  const verified = (
    await act('lost', {
      action: 'answer',
      attempt: 1,
      answers: ['MK', 'Not present', 'orange keyring'],
    }).expect(200)
  ).body as DemoCase;
  const code = verified.claimant.workflow?.handoverCode;
  assert.ok(code);
  assert.equal(verified.finder.workflow?.handoverCode, undefined);
  const returned = (await act('found', { action: 'return', code }).expect(200))
    .body as DemoCase;
  assert.equal(returned.finder.workflow?.phase, 'returned');
  assert.equal(returned.claimant.workflow?.phase, 'returned');
  assert.equal(returned.claimant.workflow?.handoverCode, undefined);
  await act('found', { action: 'return', code }).expect(409);
});
test('the demo rejects invalid actions and sends a second failed verification to manual review', async () => {
  const client = http(createApp());
  await client.post('/api/demo/not-a-session/actions').send({}).expect(404);
  const { body: demo } = await client.post('/api/demo').expect(201);
  const action = (role: string, request: object) =>
    client.post(`/api/demo/${demo.id}/actions`).send({ role, request });
  await action('lost', { action: 'answer', attempt: 3, answers: [] }).expect(
    400,
  );
  await action('found', { action: 'prepare' }).expect(403);
  await action('lost', { action: 'prepare' }).expect(200);
  for (const attempt of [1, 2]) {
    const result = await action('lost', {
      action: 'answer',
      attempt,
      answers: ['wrong', 'invented feature', 'wrong'],
    }).expect(200);
    expect(result.body.claimant.workflow.attemptsRemaining).toBe(2 - attempt);
    expect(result.body.claimant.workflow.phase).toBe(
      attempt === 1 ? 'verifying' : 'manual_review',
    );
    expect(result.body.finder.workflow).not.toHaveProperty('questions');
  }
  await action('found', { action: 'return', code: '000000' }).expect(409);
});

test('demo rate limits are isolated per client while trusting only the proxy hop', async () => {
  const client = http(createApp());
  for (let i = 0; i < 25; i++) {
    await client
      .post('/api/demo')
      .set('X-Forwarded-For', '198.51.100.10')
      .expect(201);
  }
  await client
    .post('/api/demo')
    .set('X-Forwarded-For', '203.0.113.5, 198.51.100.10')
    .expect(429);
  await client
    .post('/api/demo')
    .set('X-Forwarded-For', '198.51.100.11')
    .expect(201);
});

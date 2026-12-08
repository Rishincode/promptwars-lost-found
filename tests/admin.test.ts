import request from 'supertest';
import { expect, test } from 'vitest';
import { createHandoverAgent } from '../agents/handover.js';
import { createApp } from '../server/app.js';
import { createAdminService } from '../services/admin.js';
import { createAdminPinGate } from '../services/admin-pin.js';
import { firestoreFixture } from './firestore-fixture.js';

const lost = 'a'.repeat(64);
const found = 'b'.repeat(64);
const id = lost + '_' + found;
const caseKey = 'cases/' + id;
const lostKey = 'reports/' + lost;
const foundKey = 'reports/' + found;
const input = {
  decision: 'approve',
  reason: 'Confirmed the claimant supplied supporting evidence.',
};
const samplePin = String(10 ** 7 + 1234);

function fixture(reserved = false, pinEnabled = true) {
  const { database, records } = firestoreFixture({
    [caseKey]: {
      lostId: lost,
      foundId: found,
      lostOwnerId: 'claimant',
      participantIds: ['claimant', 'finder'],
      createdAt: 1000,
      score: 0.9,
      workflow: {
        phase: 'manual_review',
        challenge: null,
        handover: null,
        attempts: 2,
        timeline: [{ kind: 'review', at: 1000 }],
      },
    },
    [lostKey]: {
      ownerId: 'claimant',
      type: 'lost',
      status: reserved ? 'reserved' : 'open',
      reservedCaseId: reserved ? id : null,
      description: 'A blue bag',
    },
    [foundKey]: {
      ownerId: 'finder',
      type: 'found',
      status: reserved ? 'reserved' : 'open',
      reservedCaseId: reserved ? id : null,
      description: 'A bag at the library',
      privateDetails: ['Sample internal clue'],
      photoPath: 'internal-photo',
    },
  });
  const admin = createAdminService(
    database,
    createHandoverAgent(Buffer.alloc(32)),
  );
  const client = request(
    createApp({
      firebase: {
        apiKey: 'fixture',
        appId: 'fixture',
        authDomain: 'fixture',
        projectId: 'fixture',
      },
      async verifyToken(token) {
        if (token === 'operator') return { uid: 'operator', admin: true };
        if (token === 'claimant-with-admin')
          return { uid: 'claimant', admin: true };
        return { uid: 'claimant', admin: false };
      },
      async submitReport() {
        throw new Error('unused mock');
      },
      async listCases() {
        return { cases: [], nextCursor: null };
      },
      admin,
      ...(pinEnabled
        ? {
            adminPin: createAdminPinGate(
              Buffer.alloc(32),
              samplePin,
              async () => {},
            ),
          }
        : {}),
    }),
  );
  return { client, records };
}

async function unlock(
  client: ReturnType<typeof fixture>['client'],
  account: string,
) {
  const response = await client
    .post('/api/admin/unlock')
    .auth(account, { type: 'bearer' })
    .send({ pin: samplePin })
    .expect(200);
  return String(response.body.token);
}

test('administrator review stays private, requires an explicit claim, and forbids reviewing your own case', async () => {
  const { client, records } = fixture();
  const endpoint = '/api/admin/reviews';
  await client.get(endpoint).expect(401);
  await client
    .get(endpoint)
    .auth('regular-account', { type: 'bearer' })
    .expect(403);
  await client
    .post('/api/admin/unlock')
    .auth('regular-account', { type: 'bearer' })
    .send({ pin: samplePin })
    .expect(403);
  await client.get(endpoint).auth('operator', { type: 'bearer' }).expect(403);
  await client
    .post('/api/admin/unlock')
    .auth('operator', { type: 'bearer' })
    .send({ pin: '1' })
    .expect(400);
  await client
    .post('/api/admin/unlock')
    .auth('operator', { type: 'bearer' })
    .send({ pin: '0'.repeat(8) })
    .expect(403);
  const operatorUnlock = await unlock(client, 'operator');
  const claimantUnlock = await unlock(client, 'claimant-with-admin');
  await client
    .get(endpoint)
    .auth('claimant-with-admin', { type: 'bearer' })
    .set('X-Admin-Unlock', operatorUnlock)
    .expect(403);
  const own = await client
    .get(endpoint)
    .auth('claimant-with-admin', { type: 'bearer' })
    .set('X-Admin-Unlock', claimantUnlock)
    .expect(200);
  expect(own.body.cases).toEqual([]);
  await client
    .post(endpoint + '/' + id)
    .auth('claimant-with-admin', { type: 'bearer' })
    .set('X-Admin-Unlock', claimantUnlock)
    .send(input)
    .expect(404);

  const queue = await client
    .get(endpoint)
    .auth('operator', { type: 'bearer' })
    .set('X-Admin-Unlock', operatorUnlock)
    .expect(200)
    .expect('Cache-Control', 'no-store');
  expect(queue.body.cases[0]).toMatchObject({
    id,
    foundPrivateDetails: ['Sample internal clue'],
  });
  expect(queue.text).not.toContain('internal-photo');
  await client
    .post(endpoint + '/' + id)
    .auth('operator', { type: 'bearer' })
    .set('X-Admin-Unlock', operatorUnlock)
    .send({ ...input, reason: 'short' })
    .expect(400);
  await client
    .post(endpoint + '/' + id)
    .auth('operator', { type: 'bearer' })
    .set('X-Admin-Unlock', operatorUnlock)
    .send(input)
    .expect(204);
  expect(records.get(caseKey)?.workflow).toMatchObject({
    phase: 'verified',
    handover: { digest: expect.stringMatching(/^[a-f0-9]{64}$/) },
  });
  expect(records.get(lostKey)?.status).toBe('reserved');
  expect(records.get(foundKey)?.status).toBe('reserved');
  expect(
    [...records].find(([key]) => key.startsWith('reviewDecisions/'))?.[1],
  ).toMatchObject({ caseId: id, adminId: 'operator', ...input });
  await client
    .post(endpoint + '/' + id)
    .auth('operator', { type: 'bearer' })
    .set('X-Admin-Unlock', operatorUnlock)
    .send(input)
    .expect(409);
});

test('declining a review releases a reservation held by that case', async () => {
  const { client, records } = fixture(true);
  const token = await unlock(client, 'operator');
  await client
    .post('/api/admin/reviews/' + id)
    .auth('operator', { type: 'bearer' })
    .set('X-Admin-Unlock', token)
    .send({
      decision: 'reject',
      reason: 'The evidence did not establish ownership.',
    })
    .expect(204);
  expect(records.get(caseKey)?.workflow).toMatchObject({
    phase: 'closed',
    handover: null,
  });
  expect(records.get(lostKey)).toMatchObject({
    status: 'open',
    reservedCaseId: null,
  });
  expect(records.get(foundKey)).toMatchObject({
    status: 'open',
    reservedCaseId: null,
  });
});

test('missing PIN configuration fails closed for administrator review', async () => {
  const { client } = fixture(false, false);
  await client
    .get('/api/admin/reviews')
    .auth('operator', { type: 'bearer' })
    .expect(503);
});

test('unlock is time-limited, tied to the account, and invalidated by PIN rotation', async () => {
  let now = 1000;
  const count = async () => {};
  const key = Buffer.alloc(32);
  const gate = createAdminPinGate(key, samplePin, count, () => now);
  const { expiresAt, token } = await gate.unlock('operator', samplePin);
  expect(gate.allows('operator', token)).toBe(true);
  expect(gate.allows('other', token)).toBe(false);
  expect(
    createAdminPinGate(key, '0'.repeat(8), count, () => now).allows(
      'operator',
      token,
    ),
  ).toBe(false);
  now = expiresAt;
  expect(gate.allows('operator', token)).toBe(false);
});

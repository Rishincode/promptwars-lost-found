import { randomUUID } from 'node:crypto';
import type { Bucket } from '@google-cloud/storage';
import sharp from 'sharp';
import request from 'supertest';
import { expect, test, vi } from 'vitest';
import { createHandoverAgent } from '../agents/handover.js';
import { createIntakeAgent } from '../agents/intake.js';
import { createVerificationAgent } from '../agents/verification.js';
import { createApp } from '../server/app.js';
import { createReportService } from '../services/reports.js';
import type { VertexCall } from '../services/vertex.js';
import { createCaseService } from '../services/workflow.js';
import { firestoreFixture } from './firestore-fixture.js';

test('two participants report, match, verify, and return an item with mocked Google services', async () => {
  const { database, records } = firestoreFixture();
  const savePhoto = vi.fn();
  const bucket = {
    file: (name: string) => ({ name, save: savePhoto }),
  } as unknown as Bucket;
  const clues = [
    'Tag reads MK',
    'Orange keyring inside',
    'Absent: combination lock',
  ];
  function gemini(output: unknown) {
    return {
      candidates: [
        {
          finishReason: 'STOP',
          content: { parts: [{ text: JSON.stringify(output) }] },
        },
      ],
    };
  }
  const vertex = vi.fn<VertexCall>(async (_model, method, input) => {
    if (method === 'embedContent')
      return { embedding: { values: Array<number>(768).fill(0.25) } };
    const verification =
      'generationConfig' in input &&
      JSON.stringify(input.generationConfig).includes(
        '"type":"ARRAY","maxItems":2',
      );
    return verification
      ? gemini([
          { kind: 'marking', answer: 'MK', source: 0 },
          { kind: 'containedItem', answer: 'Orange keyring', source: 1 },
        ])
      : gemini({
          category: 'bag',
          brand: null,
          colour: 'navy',
          publicDetails: ['Two straps'],
          privateDetails: clues,
        });
  });
  const codes = createHandoverAgent(Buffer.alloc(32, 1));
  const api = request(
    createApp({
      firebase: {
        apiKey: 'fixture',
        appId: 'fixture',
        authDomain: 'fixture',
        projectId: 'fixture',
      },
      async verifyToken(uid) {
        if (!['claimant', 'finder', 'outsider'].includes(uid))
          throw new Error('Invalid fixture token');
        return { uid, admin: false };
      },
      ...createReportService(
        database,
        bucket,
        createIntakeAgent(vertex, 'fixture', 'fixture'),
        codes,
      ),
      workflow: createCaseService(
        database,
        createVerificationAgent(vertex, 'fixture'),
        codes,
      ),
    }),
  );

  const photo = await sharp({
    create: { width: 2, height: 2, channels: 3, background: '#223344' },
  })
    .png()
    .toBuffer();
  const details = {
    description: 'Navy bag',
    location: 'Central Library',
    occurredAt: new Date(Date.now() - 60_000).toISOString(),
  };
  await api
    .post('/api/reports')
    .auth('claimant', { type: 'bearer' })
    .send({ ...details, type: 'lost', submissionId: randomUUID() })
    .expect(201)
    .expect(({ body }) => expect(body.matchCount).toBe(0));
  await api
    .post('/api/reports')
    .auth('finder', { type: 'bearer' })
    .field(
      'report',
      JSON.stringify({ ...details, type: 'found', submissionId: randomUUID() }),
    )
    .attach('photo', photo, { filename: 'bag.png', contentType: 'image/png' })
    .expect(201)
    .expect(({ body }) => expect(body.matchCount).toBe(1));
  expect(savePhoto).toHaveBeenCalledExactlyOnceWith(
    expect.any(Buffer),
    expect.objectContaining({
      metadata: {
        contentType: 'image/webp',
        cacheControl: 'private, no-store',
      },
    }),
  );
  expect(
    vertex.mock.calls.filter(([, method]) => method === 'embedContent'),
  ).toHaveLength(2);

  const cases = (uid: string) =>
    api.get('/api/cases').auth(uid, { type: 'bearer' }).expect(200);
  const match = (await cases('claimant')).body.cases[0];
  const act = (uid: string, body: object) =>
    api
      .post(`/api/cases/${match.id}/actions`)
      .auth(uid, { type: 'bearer' })
      .send(body);
  expect(match.score).toBeGreaterThanOrEqual(0.7);
  expect((await cases('outsider')).body.cases).toEqual([]);
  await act('outsider', { action: 'prepare' }).expect(404);
  await act('claimant', { action: 'prepare' }).expect(204);
  const verification = await cases('claimant');
  const questions: string[] = verification.body.cases[0].workflow.questions;
  expect(questions).toHaveLength(3);
  for (const clue of [...clues, 'photoPath', 'privateDetails'])
    expect(verification.text).not.toContain(clue);
  const answers = questions.map((question) =>
    question.includes('mark')
      ? 'MK'
      : question.includes('inside')
        ? 'Orange keyring'
        : 'Not present',
  );
  await act('claimant', { action: 'answer', attempt: 1, answers }).expect(204);
  const code = (await cases('claimant')).body.cases[0].workflow.handoverCode;
  expect(String(code)).toMatch(/^\d{6}$/);
  expect((await cases('finder')).body.cases[0].workflow).not.toHaveProperty(
    'handoverCode',
  );
  await act('finder', { action: 'return', code }).expect(204);
  await act('finder', { action: 'return', code }).expect(409);
  expect((await cases('claimant')).body.cases[0].workflow.phase).toBe(
    'returned',
  );
  expect(
    [...records.entries()]
      .filter(([path]) => path.startsWith('reports/'))
      .map(([, value]) => value.status),
  ).toEqual(['returned', 'returned']);
});

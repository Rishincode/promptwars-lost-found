import request from 'supertest';
import sharp from 'sharp';
import { expect, test, vi } from 'vitest';
import { maxPhotoBytes } from '../domain/contracts.js';
import type { CaseFile } from '../domain/contracts.js';
import type { ReportsApi } from '../routes/reports.js';
import { createApp } from '../server/app.js';

const id = 'a'.repeat(64) + '_' + 'b'.repeat(64);
const baseReport = {
  submissionId: 'c09b8792-6489-4509-a2fe-72330572f0e0',
  description: 'Blue bag',
  location: 'Library',
  occurredAt: new Date(Date.now() - 60_000).toISOString(),
};

function mockApi(overrides: Partial<ReportsApi> = {}): ReportsApi {
  return {
    firebase: {
      apiKey: 'fixture',
      appId: 'fixture',
      authDomain: 'fixture',
      projectId: 'fixture',
    },
    async verifyToken(token) {
      if (token !== 'fixture-token')
        throw new Error('Internal verification details');
      return { uid: 'participant', admin: false };
    },
    submitReport: vi.fn(async () => ({ reportId: 'report', matchCount: 1 })),
    listCases: vi.fn(async () => ({ cases: [], nextCursor: null })),
    ...overrides,
  };
}

test('auth rejects missing, invalid and revoked sessions before calling a record handler', async () => {
  const api = mockApi();
  const client = request(createApp(api));
  await client
    .get('/api/cases')
    .expect(401)
    .expect('WWW-Authenticate', 'Bearer');
  const rejected = await client
    .get('/api/cases')
    .auth('revoked-token', { type: 'bearer' })
    .expect(401);
  expect(rejected.text).not.toContain('Internal verification details');
  expect(api.listCases).not.toHaveBeenCalled();
});

test('blocks browser requests from other sites before mutating state', async () => {
  const api = mockApi();
  const client = request(createApp(api));
  await client
    .post('/api/reports')
    .auth('fixture-token', { type: 'bearer' })
    .set('Sec-Fetch-Site', 'cross-site')
    .send({ ...baseReport, type: 'lost' })
    .expect(403)
    .expect('Cache-Control', 'no-store');
  await client
    .post('/api/demo')
    .set('Sec-Fetch-Site', 'cross-site')
    .expect(403);
  expect(api.submitReport).not.toHaveBeenCalled();
});

test('accepts binary photo uploads and bounds the multipart body before handling a report', async () => {
  const api = mockApi();
  const client = request(createApp(api));
  const jpeg = await sharp({
    create: { width: 2, height: 2, channels: 3, background: '#abcdef' },
  })
    .jpeg()
    .toBuffer();
  function upload(photo: Buffer, mimeType = 'image/jpeg') {
    return client
      .post('/api/reports')
      .auth('fixture-token', { type: 'bearer' })
      .field('report', JSON.stringify({ ...baseReport, type: 'found' }))
      .attach('photo', photo, { filename: 'bag.jpg', contentType: mimeType });
  }
  await upload(jpeg, 'image/png').expect(400);
  await upload(Buffer.alloc(maxPhotoBytes + 1)).expect(413);
  await client
    .post('/api/reports')
    .auth('fixture-token', { type: 'bearer' })
    .type('text/plain')
    .send('wrong format')
    .expect(415);
  await client
    .post('/api/reports')
    .auth('fixture-token', { type: 'bearer' })
    .field('report', '{bad json')
    .attach('photo', jpeg, { filename: 'bag.jpg', contentType: 'image/jpeg' })
    .expect(400);
  await client
    .post('/api/reports')
    .auth('fixture-token', { type: 'bearer' })
    .field('report', JSON.stringify({ ...baseReport, type: 'found' }))
    .field('ownerId', 'unexpected field')
    .attach('photo', jpeg, { filename: 'bag.jpg', contentType: 'image/jpeg' })
    .expect(400);
  expect(api.submitReport).not.toHaveBeenCalled();
  const maximumSizeJpeg = Buffer.concat([
    jpeg,
    Buffer.alloc(maxPhotoBytes - jpeg.length),
  ]);
  await upload(maximumSizeJpeg).expect(201);
  expect(api.submitReport).toHaveBeenCalledWith(
    'participant',
    expect.objectContaining({
      type: 'found',
      photo: expect.objectContaining({ mimeType: 'image/webp' }),
    }),
    expect.any(Buffer),
  );
});

test('rejects bad JSON, invalid properties, wrong photo types and oversized uploads', async () => {
  const api = mockApi();
  const client = request(createApp(api));
  function post() {
    return client
      .post('/api/reports')
      .auth('fixture-token', { type: 'bearer' });
  }
  await post().type('json').send('{').expect(400);
  await post()
    .send({ ...baseReport, type: 'lost', ownerId: 'someone else' })
    .expect(400);
  await post()
    .send({ ...baseReport, type: 'found' })
    .expect(400);
  await post()
    .send({
      ...baseReport,
      type: 'found',
      photo: { mimeType: 'image/png', data: 'iVBORw0KGgo=' },
    })
    .expect(400);
  await post()
    .send({
      ...baseReport,
      type: 'found',
      photo: { mimeType: 'image/svg+xml', data: 'AAAA' },
    })
    .expect(400);
  await post()
    .send({
      ...baseReport,
      type: 'found',
      photo: {
        mimeType: 'image/png',
        data: Buffer.alloc(4 * 1024 * 1024 + 1).toString('base64'),
      },
    })
    .expect(400);
  await post()
    .type('json')
    .send(' '.repeat(6 * 1024 * 1024 + 1))
    .expect(413);
  expect(api.submitReport).not.toHaveBeenCalled();
});

test('accepts lost reports without photos and converts real found photos to private resized WebP data', async () => {
  const api = mockApi();
  const client = request(createApp(api));
  function post() {
    return client
      .post('/api/reports')
      .auth('fixture-token', { type: 'bearer' });
  }
  await post()
    .send({ ...baseReport, type: 'lost' })
    .expect(201);
  expect(api.submitReport).toHaveBeenCalledWith(
    'participant',
    expect.objectContaining({ type: 'lost' }),
    undefined,
  );
  const jpeg = await sharp({
    create: { width: 1800, height: 1500, channels: 3, background: '#abcdef' },
  })
    .jpeg()
    .toBuffer();
  await post()
    .send({
      ...baseReport,
      type: 'found',
      photo: { mimeType: 'image/png', data: jpeg.toString('base64') },
    })
    .expect(400);
  await post()
    .send({
      ...baseReport,
      type: 'found',
      photo: { mimeType: 'image/jpeg', data: jpeg.toString('base64') },
    })
    .expect(201);
  const [, body, photo] = vi.mocked(api.submitReport).mock.calls[1]!;
  expect(body.photo?.mimeType).toBe('image/webp');
  expect(body.photo?.data).toBe(photo?.toString('base64'));
  expect(await sharp(photo).metadata()).toMatchObject({
    format: 'webp',
    width: 1200,
    height: 1000,
  });
});

test('only exposes allowlisted case fields and never forwards finder photos, answers, or raw prompts', async () => {
  const row = {
    id,
    reportType: 'lost',
    score: 0.7,
    breakdown: {
      similarity: 1,
      location: 1,
      time: 0,
      category: 0,
      privateDetails: 'secret',
    },
    evidenceFor: ['sameLocation', 'secret'],
    evidenceAgainst: ['apartInTime'],
    privateDetails: ['secret'],
    photoPath: 'secret',
    foundPhoto: 'secret',
    workflow: {
      phase: 'verifying',
      attemptsRemaining: 1,
      timeline: [
        { kind: 'questions', at: 1000 },
        { kind: 'secret', at: 1001 },
      ],
      questions: ['secret', 'secret', 'secret'],
      handoverCode: 'secret',
    },
  };
  const api = mockApi({
    async listCases() {
      return { cases: [row as unknown as CaseFile], nextCursor: null };
    },
  });
  const client = request(createApp(api));
  await client
    .get('/api/cases')
    .query({ ownerId: 'other' })
    .auth('fixture-token', { type: 'bearer' })
    .expect(400);
  const response = await client
    .get('/api/cases')
    .auth('fixture-token', { type: 'bearer' })
    .expect(200)
    .expect('Cache-Control', 'no-store');
  expect(response.text).not.toContain('secret');
  expect(response.body.cases[0]).toMatchObject({
    id,
    evidenceFor: ['sameLocation'],
    workflow: { phase: 'verifying' },
  });
});

test('limits report requests per verified account without trusting forwarded addresses', async () => {
  const client = request(createApp(mockApi()));
  for (let i = 0; i < 8; i++)
    await client
      .post('/api/reports')
      .auth('fixture-token', { type: 'bearer' })
      .send({ ...baseReport, type: 'lost' })
      .expect(201);
  const response = await client
    .post('/api/reports')
    .auth('fixture-token', { type: 'bearer' })
    .set('X-Forwarded-For', '192.0.2.1')
    .send({ ...baseReport, type: 'lost' })
    .expect(429);
  expect(Number(response.headers['retry-after'])).toBeGreaterThan(0);
});

test('workflow routes check authentication and validate all action inputs', async () => {
  const workflow = vi.fn(async () => {});
  const client = request(createApp(mockApi({ workflow })));
  const url = '/api/cases/' + id + '/actions';
  await client.post(url).send({ action: 'prepare' }).expect(401);
  await client
    .post(url)
    .auth('fixture-token', { type: 'bearer' })
    .send({ action: 'return', code: 'abc123' })
    .expect(400);
  await client
    .post(url)
    .auth('fixture-token', { type: 'bearer' })
    .send({ action: 'answer', attempt: 3, answers: ['A', 'B', 'C'] })
    .expect(400);
  expect(workflow).not.toHaveBeenCalled();
  await client
    .post(url)
    .auth('fixture-token', { type: 'bearer' })
    .send({ action: 'prepare' })
    .expect(204);
  expect(workflow).toHaveBeenCalledWith(id, 'participant', {
    action: 'prepare',
  });
});

test('only present and past report timestamps are accepted', async () => {
  const client = request(createApp(mockApi()));
  const post = (date: Date) =>
    client
      .post('/api/reports')
      .auth('fixture-token', { type: 'bearer' })
      .send({ ...baseReport, type: 'lost', occurredAt: date.toISOString() });

  await post(new Date(Date.now() - 86_400_000)).expect(201);
  await post(new Date()).expect(201);
  await post(new Date(Date.now() + 60_000)).expect(400, {
    error: 'Choose a date and time that have already occurred.',
  });
});

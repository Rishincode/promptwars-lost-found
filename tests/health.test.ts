import request from 'supertest';
import { expect, test } from 'vitest';
import { createApp } from '../server/app.js';

test('health and the API send defensive headers and avoid caching private responses', async () => {
  const app = request(createApp());
  const health = await app
    .get('/health')
    .expect(200)
    .expect('Cache-Control', 'no-store');
  expect(health.body).toEqual({ status: 'ok' });
  expect(health.headers['content-security-policy']).toContain(
    "frame-ancestors 'none'",
  );
  expect(health.headers['x-content-type-options']).toBe('nosniff');
  expect(health.headers['referrer-policy']).toBe('no-referrer');
  await app.get('/api/config').expect(503).expect('Cache-Control', 'no-store');
  await app.get('/api/unknown').expect('Cache-Control', 'no-store');
});

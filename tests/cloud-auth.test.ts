import request from 'supertest';
import { expect, test, vi } from 'vitest';

const verifyIdToken = vi.hoisted(() => vi.fn());
vi.mock('firebase-admin/auth', () => ({ getAuth: () => ({ verifyIdToken }) }));

import { configureReports } from '../services/cloud.js';
import { createApp } from '../server/app.js';

const settings = {
  GOOGLE_CLOUD_PROJECT: 'fixture-project',
  GOOGLE_CLOUD_LOCATION: 'global',
  GEMINI_GENERATION_MODEL: 'fixture-generation',
  GEMINI_EMBEDDING_MODEL: 'fixture-embedding',
  FIRESTORE_DATABASE_ID: '(default)',
  STORAGE_BUCKET: 'fixture-bucket',
  FIREBASE_WEB_API_KEY: 'fixture',
  FIREBASE_APP_ID: 'fixture',
  FIREBASE_AUTH_DOMAIN: 'fixture',
};

test('live reporting stays disabled until the handover key is configured', async () => {
  const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    await request(createApp(configureReports(settings)))
      .get('/api/config')
      .expect(503);
  } finally {
    warning.mockRestore();
  }
});

test('signed Firebase ID tokens are checked for revocation and restricted to anonymous sessions', async () => {
  const api = configureReports({
    ...settings,
    HANDOVER_SECRET: Buffer.alloc(32, 7).toString('hex'),
  });
  expect(api).toBeDefined();
  const client = request(createApp(api));
  verifyIdToken.mockRejectedValueOnce(new Error('revoked'));
  await client
    .get('/api/cases')
    .auth('fixture-test', { type: 'bearer' })
    .expect(401);
  expect(verifyIdToken).toHaveBeenCalledWith('fixture-test', true);
  verifyIdToken.mockResolvedValueOnce({
    uid: 'some-user',
    firebase: { sign_in_provider: 'password' },
  });
  await client
    .get('/api/cases')
    .auth('wrong-provider', { type: 'bearer' })
    .expect(401);
  verifyIdToken.mockResolvedValueOnce({
    uid: 'reporter',
    firebase: { sign_in_provider: 'anonymous' },
  });
  await expect(api?.verifyToken('good-token')).resolves.toEqual({
    uid: 'reporter',
    admin: false,
  });
});

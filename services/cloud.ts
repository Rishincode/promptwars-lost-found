import { Firestore } from '@google-cloud/firestore';
import { Storage } from '@google-cloud/storage';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { z } from 'zod';

import { createIntakeAgent } from '../agents/intake.js';
import { createHandoverAgent } from '../agents/handover.js';
import { createVerificationAgent } from '../agents/verification.js';
import type { ReportsApi } from '../routes/reports.js';
import { createReportService } from './reports.js';
import { createVertexClient } from './vertex.js';
import { createCaseService } from './workflow.js';
import { createAdminService } from './admin.js';
import { createAdminPinGate } from './admin-pin.js';
import { checkQuota } from './quota.js';

const projectConfig = z.object({
  GOOGLE_CLOUD_PROJECT: z.string().regex(/^[a-z][a-z0-9-]+$/),
  GOOGLE_CLOUD_LOCATION: z.string().regex(/^[a-z][a-z0-9-]+$/),
  GEMINI_GENERATION_MODEL: z.string().regex(/^[a-zA-Z0-9._@-]+$/),
  GEMINI_EMBEDDING_MODEL: z.string().regex(/^[a-zA-Z0-9._@-]+$/),
  FIRESTORE_DATABASE_ID: z.string().min(1),
  STORAGE_BUCKET: z.string().min(1),
  FIREBASE_WEB_API_KEY: z.string().min(1),
  FIREBASE_APP_ID: z.string().min(1),
  FIREBASE_AUTH_DOMAIN: z.string().min(1),
  HANDOVER_SECRET: z.string().regex(/^[a-f0-9]{64}$/i),
});

export function configureReports(
  env: NodeJS.ProcessEnv,
): ReportsApi | undefined {
  const result = projectConfig.safeParse(env);
  if (!result.success) {
    console.warn(
      JSON.stringify({
        severity: 'WARNING',
        message: 'Reporting configuration is incomplete',
        fields: result.error.issues.map((issue) => issue.path.join('.')),
      }),
    );
    return undefined;
  }

  const config = result.data;
  const projectId = config.GOOGLE_CLOUD_PROJECT;
  const app =
    getApps().find((existing) => existing.name === projectId) ??
    initializeApp({ projectId }, projectId);
  const firebaseAuth = getAuth(app);
  const database = new Firestore({
    projectId,
    databaseId: config.FIRESTORE_DATABASE_ID,
  });
  const bucket = new Storage({ projectId }).bucket(config.STORAGE_BUCKET);
  const vertex = createVertexClient(projectId, config.GOOGLE_CLOUD_LOCATION);
  const intake = createIntakeAgent(
    vertex,
    config.GEMINI_GENERATION_MODEL,
    config.GEMINI_EMBEDDING_MODEL,
  );
  const secret = Buffer.from(config.HANDOVER_SECRET, 'hex');
  const codes = createHandoverAgent(secret);
  const pin = z
    .string()
    .regex(/^\d{8,12}$/)
    .safeParse(env.ADMIN_REVIEW_PIN);
  const adminPin = pin.success
    ? createAdminPinGate(secret, pin.data, async (ownerId) => {
        await database.runTransaction(async (transaction) => {
          const consume = await checkQuota(
            database,
            transaction,
            'admin-pin',
            ownerId,
            Date.now(),
          );
          consume();
        });
      })
    : undefined;

  return {
    ...createReportService(database, bucket, intake, codes),
    admin: createAdminService(database, codes),
    ...(adminPin ? { adminPin } : {}),
    workflow: createCaseService(
      database,
      createVerificationAgent(vertex, config.GEMINI_GENERATION_MODEL),
      codes,
    ),
    firebase: {
      apiKey: config.FIREBASE_WEB_API_KEY,
      appId: config.FIREBASE_APP_ID,
      authDomain: config.FIREBASE_AUTH_DOMAIN,
      projectId,
    },
    async verifyToken(token) {
      const decoded = await firebaseAuth.verifyIdToken(token, true);
      if (decoded.firebase.sign_in_provider !== 'anonymous')
        throw new Error('Unsupported sign-in provider');
      return { uid: decoded.uid, admin: decoded.admin === true };
    },
  };
}

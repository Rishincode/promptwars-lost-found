import { json, Router } from 'express';
import { z } from 'zod';

import { evidenceText } from '../domain/contracts.js';
import type { CasePage, ReportReceipt } from '../domain/contracts.js';
import { reportSchema } from '../domain/reports.js';
import { futureReportMessage } from '../domain/report-time.js';
import type { ReportInput } from '../domain/reports.js';
import { normalizePhoto } from '../services/photos.js';
import type { WorkflowAction } from '../domain/workflow.js';
import { workflowActionSchema } from './workflow-input.js';
import { requireSession } from './auth.js';
import type { VerifyToken } from './auth.js';
import { rateLimit } from './rate-limit.js';
import { isSafeQuestion } from '../agents/verification.js';
import type { createAdminService } from '../services/admin.js';
import type { createAdminPinGate } from '../services/admin-pin.js';

export const caseIdSchema = z.string().regex(/^[a-f0-9]{64}_[a-f0-9]{64}$/);
export const pageSchema = z.strictObject({
  before: z
    .string()
    .regex(/^\d{1,13}:[a-f0-9]{64}_[a-f0-9]{64}$/)
    .optional(),
});

export interface ReportsApi {
  firebase: {
    apiKey: string;
    appId: string;
    authDomain: string;
    projectId: string;
  };
  verifyToken: VerifyToken;
  submitReport(
    ownerId: string,
    report: ReportInput,
    photo: Buffer | undefined,
  ): Promise<ReportReceipt>;
  listCases(ownerId: string, before?: string): Promise<CasePage>;
  workflow?(id: string, ownerId: string, action: WorkflowAction): Promise<void>;
  admin?: ReturnType<typeof createAdminService>;
  adminPin?: ReturnType<typeof createAdminPinGate>;
}

export function reportsRouter(api: ReportsApi | undefined) {
  const router = Router();

  router.use((_request, response, next) => {
    response.set('Cache-Control', 'no-store');
    if (!api) {
      response.status(503).json({
        error: 'Reporting is unavailable. Check the service configuration.',
      });
      return;
    }
    next();
  });
  if (!api) return router;

  const requireOwner = requireSession(api.verifyToken);
  const ownerKey = (locals: Record<string, unknown>) => String(locals.ownerId);

  router.get('/config', (_request, response) => {
    const { apiKey, appId, authDomain, projectId } = api.firebase;
    response.json({ apiKey, appId, authDomain, projectId });
  });

  router.post(
    '/reports',
    requireOwner,
    rateLimit(8, ownerKey),
    json({ limit: '6mb', inflate: false }),
    async (request, response) => {
      const result = reportSchema.safeParse(request.body);
      if (!result.success) {
        const issue = result.error.issues[0];
        const errors: Record<string, string> = {
          description: 'Enter a description up to 1,500 characters.',
          location: 'Enter a location up to 160 characters.',
          occurredAt:
            issue?.message === futureReportMessage
              ? futureReportMessage
              : 'Enter a valid date and time.',
          verificationClues:
            'Enter up to 600 characters of private clues on a found report.',
          photo:
            'Add a JPEG, PNG or WebP photo up to 4 MB. Found reports require a photo.',
        };
        response.status(400).json({
          error:
            errors[String(issue?.path[0])] ?? 'Check the report and try again.',
        });
        return;
      }

      const photo =
        result.data.photo && (await normalizePhoto(result.data.photo));
      if (result.data.photo && !photo) {
        response.status(400).json({
          error: 'Choose a valid JPEG, PNG or WebP photo up to 4 MB.',
        });
        return;
      }

      const { reportId, matchCount } = await api.submitReport(
        response.locals.ownerId,
        photo
          ? {
              ...result.data,
              photo: { mimeType: 'image/webp', data: photo.toString('base64') },
            }
          : result.data,
        photo,
      );
      response.status(201).json({ reportId, matchCount });
    },
  );

  router.get(
    '/cases',
    requireOwner,
    rateLimit(30, ownerKey),
    async (request, response) => {
      const query = pageSchema.safeParse(request.query);
      if (!query.success) {
        response.status(400).json({ error: 'Invalid case page.' });
        return;
      }
      const { cases, nextCursor } = await api.listCases(
        response.locals.ownerId,
        query.data.before,
      );
      response.json({
        nextCursor,
        cases: cases.map(
          ({
            id,
            reportType,
            score,
            breakdown,
            evidenceFor,
            evidenceAgainst,
            workflow,
          }) => ({
            id,
            reportType,
            score,
            breakdown: {
              similarity: breakdown.similarity,
              location: breakdown.location,
              time: breakdown.time,
              category: breakdown.category,
            },
            evidenceFor: evidenceFor.filter((entry) =>
              Object.hasOwn(evidenceText, entry),
            ),
            evidenceAgainst: evidenceAgainst.filter((entry) =>
              Object.hasOwn(evidenceText, entry),
            ),
            ...(workflow && {
              workflow: {
                phase: workflow.phase,
                attemptsRemaining: workflow.attemptsRemaining,
                timeline: workflow.timeline.map(({ kind, at }) => ({
                  kind,
                  at,
                })),
                expiresAt: workflow.expiresAt,
                handoverExpired: workflow.handoverExpired,
                ...(reportType === 'lost' && {
                  questions:
                    workflow.phase === 'verifying' &&
                    workflow.questions?.length === 3 &&
                    workflow.questions.every(isSafeQuestion)
                      ? workflow.questions
                      : undefined,
                  handoverCode:
                    workflow.phase === 'verified' &&
                    !workflow.handoverExpired &&
                    /^\d{6}$/.test(workflow.handoverCode ?? '')
                      ? workflow.handoverCode
                      : undefined,
                }),
              },
            }),
          }),
        ),
      });
    },
  );

  router.post(
    '/cases/:id/actions',
    requireOwner,
    rateLimit(18, ownerKey),
    json({ limit: '4kb', inflate: false }),
    async (request, response) => {
      const id = String(request.params.id);
      if (!caseIdSchema.safeParse(id).success) {
        response.status(404).json({ error: 'Case not found.' });
        return;
      }
      if (!api.workflow) {
        response.status(503).json({
          error:
            'Verification is unavailable. Check the service configuration.',
        });
        return;
      }
      const action = workflowActionSchema.safeParse(request.body);
      if (!action.success) {
        response.status(400).json({
          error: 'Check your answers or the six-digit code and try again.',
        });
        return;
      }
      await api.workflow(id, response.locals.ownerId, action.data);
      response.sendStatus(204);
    },
  );

  return router;
}

import { json, Router } from 'express';
import { z } from 'zod';
import { requireSession } from './auth.js';
import type { ReportsApi } from './reports.js';
import { caseIdSchema, pageSchema } from './reports.js';
import { rateLimit } from './rate-limit.js';

const reviewSchema = z.strictObject({
  decision: z.enum(['approve', 'reject']),
  reason: z.string().trim().min(8).max(500),
});
const pinSchema = z.strictObject({ pin: z.string().regex(/^\d{8,12}$/) });

export function adminRouter(api?: ReportsApi) {
  const router = Router();
  router.use((_request, response, next) => {
    if (!api) {
      response
        .status(503)
        .json({ error: 'Administrative services are unavailable.' });
      return;
    }
    next();
  });
  if (!api) return router;
  const service = api.admin;
  const gate = api.adminPin;
  router.use(requireSession(api.verifyToken));
  router.use((_request, response, next) => {
    if (!response.locals.admin) {
      response.status(403).json({ error: 'Administrator access is required.' });
      return;
    }
    next();
  });
  router.use(rateLimit(25, (locals) => String(locals.ownerId)));
  router.use((_request, response, next) => {
    if (!service || !gate) {
      response
        .status(503)
        .json({ error: 'Administrator PIN access has not been configured.' });
      return;
    }
    next();
  });
  if (!service || !gate) return router;

  router.post(
    '/unlock',
    json({ limit: '1kb', inflate: false }),
    async (request, response) => {
      const input = pinSchema.safeParse(request.body);
      if (!input.success) {
        response
          .status(400)
          .json({ error: 'Enter an 8- to 12-digit administrator PIN.' });
        return;
      }
      response.json(await gate.unlock(response.locals.ownerId, input.data.pin));
    },
  );

  router.use('/reviews', (request, response, next) => {
    if (!gate.allows(response.locals.ownerId, request.get('X-Admin-Unlock'))) {
      response
        .status(403)
        .json({ error: 'Unlock Admin review with your PIN.' });
      return;
    }
    next();
  });

  router.get('/reviews', async (request, response) => {
    const page = pageSchema.safeParse(request.query);
    if (!page.success) {
      response.status(400).json({ error: 'Invalid review page.' });
      return;
    }
    const { cases, nextCursor } = await service.queue(
      response.locals.ownerId,
      page.data.before,
    );
    response.json({
      nextCursor,
      cases: cases.map(
        ({
          id,
          createdAt,
          score,
          attempts,
          lostDescription,
          foundDescription,
          foundPrivateDetails,
        }) => ({
          id,
          createdAt,
          score,
          attempts,
          lostDescription,
          foundDescription,
          foundPrivateDetails,
        }),
      ),
    });
  });
  router.post(
    '/reviews/:id',
    json({ limit: '4kb', inflate: false }),
    async (request, response) => {
      const id = caseIdSchema.safeParse(request.params.id);
      if (!id.success) {
        response.status(404).json({ error: 'Review not found.' });
        return;
      }
      const decision = reviewSchema.safeParse(request.body);
      if (!decision.success) {
        response.status(400).json({
          error: 'Choose a decision and enter a reason of 8 to 500 characters.',
        });
        return;
      }
      await service.decide(response.locals.ownerId, id.data, decision.data);
      response.sendStatus(204);
    },
  );
  return router;
}

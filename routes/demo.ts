import { randomBytes, randomUUID } from 'node:crypto';
import { json, Router } from 'express';
import { z } from 'zod';

import { createHandoverAgent } from '../agents/handover.js';
import {
  matchReport,
  orchestrate,
  WorkflowError,
  workflowView,
} from '../agents/orchestrator.js';
import type { Workflow } from '../agents/orchestrator.js';
import type { Challenge } from '../agents/verification.js';
import type { MatchScore, ReportType } from '../domain/contracts.js';
import type { MatchCandidate } from '../domain/reports.js';
import type { DemoCase } from '../domain/workflow.js';
import { workflowActionSchema } from './workflow-input.js';
import { clientKey, rateLimit } from './rate-limit.js';

const challenge: Challenge = [
  { prompt: 'What initials are on the bag’s inner tag?', answer: 'MK' },
  { prompt: 'Describe the combination lock on the bag.', answer: null },
  {
    prompt: 'What small object is in the front pocket?',
    answer: 'orange keyring',
  },
];
const actionSchema = z.strictObject({
  role: z.enum(['lost', 'found']),
  request: workflowActionSchema,
});
interface DemoSession {
  match: MatchScore;
  state: Workflow;
  expiresAt: number;
}

export function demoRouter() {
  const router = Router();
  const codes = createHandoverAgent(randomBytes(32));
  const sessions = new Map<string, DemoSession>();
  router.use((_request, response, next) => {
    response.set('Cache-Control', 'no-store');
    next();
  });

  function project(id: string, session: DemoSession): DemoCase {
    function as(reportType: ReportType) {
      return {
        id,
        ...session.match,
        reportType,
        workflow: workflowView(
          session.state,
          id,
          reportType,
          Date.now(),
          codes,
        ),
      };
    }
    return { id, claimant: as('lost'), finder: as('found') };
  }

  router.post('/', rateLimit(25, clientKey), (_request, response) => {
    const now = Date.now();
    for (const [id, session] of sessions)
      if (now >= session.expiresAt) sessions.delete(id);
    if (sessions.size >= 300) {
      response
        .status(429)
        .json({ error: 'The demo is busy. Try again later.' });
      return;
    }
    const id = randomUUID();
    const lost: MatchCandidate = {
      id: 'sample-lost',
      ownerId: 'sample-owner',
      type: 'lost',
      category: 'bag',
      occurredAt: now - 60 * 60_000,
      location: 'Central Library north entrance',
      embedding: [0.99, 0.1],
    };
    const found: MatchCandidate = {
      ...lost,
      id: 'sample-found',
      ownerId: 'sample-finder',
      type: 'found',
      occurredAt: now,
      location: 'Central Library north entrance',
      embedding: [0.96, 0.25],
    };
    const [match] = matchReport(lost, [found], now, now);
    if (!match) throw new Error('Sample reports did not match');
    const { score, breakdown, evidenceFor, evidenceAgainst } = match;
    const session = {
      match: { score, breakdown, evidenceFor, evidenceAgainst },
      state: match.workflow,
      expiresAt: now + 25 * 60 * 60_000,
    };
    sessions.set(id, session);
    response.status(201).json(project(id, session));
  });

  router.post(
    '/:id/actions',
    rateLimit(120, clientKey),
    json({ limit: '4kb', inflate: false }),
    (request, response) => {
      const sessionId = z.uuidv4().safeParse(request.params.id);
      if (!sessionId.success) {
        response
          .status(404)
          .json({ error: 'This demo session has ended. Run a new demo case.' });
        return;
      }
      const id = sessionId.data;
      const session = sessions.get(id);
      const action = actionSchema.safeParse(request.body);
      if (!session || session.expiresAt <= Date.now()) {
        response
          .status(404)
          .json({ error: 'This demo session has ended. Run a new demo case.' });
        return;
      }
      if (!action.success) {
        response.status(400).json({
          error: 'Check your answers or the six-digit code and try again.',
        });
        return;
      }
      const { role, request: input } = action.data;
      try {
        session.state = orchestrate(
          session.state,
          id,
          role,
          input.action === 'prepare'
            ? { kind: 'prepare', challenge }
            : input.action === 'answer'
              ? {
                  kind: 'answer',
                  attempt: input.attempt,
                  answers: input.answers,
                }
              : { kind: 'return', code: input.code },
          Date.now(),
          codes,
        );
        if (input.action === 'return' && session.state.phase === 'verified') {
          response
            .status(409)
            .json({ error: 'That handover code did not match.' });
          return;
        }
        response.json(project(id, session));
      } catch (error) {
        if (!(error instanceof WorkflowError)) throw error;
        response.status(error.status).json({ error: error.message });
      }
    },
  );
  return router;
}

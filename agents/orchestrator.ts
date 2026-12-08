import type { ReportType } from '../domain/contracts.js';
import type { MatchCandidate, ReportInput } from '../domain/reports.js';
import type {
  CaseWorkflowView,
  TimelineEvent,
  TimelineKind,
  WorkflowPhase,
} from '../domain/workflow.js';
import type { createHandoverAgent, Handover } from './handover.js';
import type { createIntakeAgent } from './intake.js';
import { findMatches } from './matching.js';
import { gradeChallenge } from './verification.js';
import type { Challenge } from './verification.js';

export interface Workflow {
  phase: WorkflowPhase;
  attempts: number;
  timeline: TimelineEvent[];
  challenge: Challenge | null;
  handover: Handover | null;
}

export class WorkflowError extends Error {
  constructor(
    message: string,
    readonly status = 409,
  ) {
    super(message);
  }
}

export function matchedWorkflow(at: number): Workflow {
  return {
    phase: 'matched',
    attempts: 0,
    timeline: [
      { kind: 'intake', at },
      { kind: 'matched', at },
    ],
    challenge: null,
    handover: null,
  };
}

export function matchReport(
  report: MatchCandidate,
  candidates: MatchCandidate[],
  intakeAt: number,
  matchedAt: number,
) {
  const otherParticipants = candidates.filter(
    (candidate) => candidate.ownerId !== report.ownerId,
  );
  return findMatches(report, otherParticipants).map((match) => ({
    ...match,
    workflow: {
      ...matchedWorkflow(matchedAt),
      timeline: [
        { kind: 'intake', at: intakeAt },
        { kind: 'matched', at: matchedAt },
      ],
    } satisfies Workflow,
  }));
}

export async function runIntake(
  intake: ReturnType<typeof createIntakeAgent>,
  input: ReportInput,
  id: string,
  ownerId: string,
  checkpoint?: Parameters<ReturnType<typeof createIntakeAgent>>[1],
  cached?: Awaited<ReturnType<ReturnType<typeof createIntakeAgent>>>,
) {
  const result = cached ?? (await intake(input, checkpoint));
  const report: MatchCandidate = {
    id,
    ownerId,
    type: input.type,
    category: result.details.category,
    location: input.location,
    occurredAt: Date.parse(input.occurredAt),
    embedding: result.embedding,
  };
  return { ...result, report, completedAt: Date.now() };
}

type Event =
  | { kind: 'prepare'; challenge: Challenge | null }
  | { kind: 'answer'; attempt: number; answers: [string, string, string] }
  | { kind: 'return'; code: string }
  | { kind: 'review' }
  | { kind: 'decide'; decision: 'approve' | 'reject' }
  | { kind: 'close' };

export function orchestrate(
  state: Workflow,
  id: string,
  actor: ReportType | 'admin',
  event: Event,
  at: number,
  codes?: ReturnType<typeof createHandoverAgent>,
): Workflow {
  function advance(
    phase: WorkflowPhase,
    kind: TimelineKind,
    update: Partial<Pick<Workflow, 'attempts' | 'challenge' | 'handover'>> = {},
  ): Workflow {
    return {
      ...state,
      ...update,
      phase,
      timeline: [...state.timeline, { kind, at }],
    };
  }
  if (event.kind === 'close')
    return advance('closed', 'closed', { challenge: null, handover: null });
  if (event.kind === 'decide') {
    if (actor !== 'admin')
      throw new WorkflowError('Administrator access is required.', 403);
    if (state.phase !== 'manual_review')
      throw new WorkflowError('This case no longer needs a decision.');
    if (event.decision === 'approve') {
      if (!codes) throw new Error('Handover signing key is required.');
      return advance('verified', 'review_approved', {
        challenge: null,
        handover: codes.issue(id, at),
      });
    }
    return advance('closed', 'review_rejected', {
      challenge: null,
      handover: null,
    });
  }
  if (actor !== (event.kind === 'return' ? 'found' : 'lost'))
    throw new WorkflowError(
      'This action belongs to the other participant.',
      403,
    );

  switch (event.kind) {
    case 'prepare':
      if (state.phase !== 'matched') return state;
      return event.challenge
        ? advance('verifying', 'questions', { challenge: event.challenge })
        : advance('manual_review', 'review');
    case 'review':
      if (state.phase !== 'verifying') return state;
      return advance('manual_review', 'review', { challenge: null });
    case 'answer': {
      if (state.phase !== 'verifying' || !state.challenge)
        throw new WorkflowError(
          'This case is not accepting verification answers.',
        );
      const attempts = state.attempts + 1;
      if (event.attempt !== attempts)
        throw new WorkflowError(
          'This attempt was already received. Check the updated case.',
        );
      if (gradeChallenge(state.challenge, event.answers)) {
        if (!codes) throw new Error('Handover signing key is required.');
        return advance('verified', 'verified', {
          attempts,
          challenge: null,
          handover: codes.issue(id, at),
        });
      }
      if (attempts >= 2)
        return advance('manual_review', 'review', {
          attempts,
          challenge: null,
        });
      return advance('verifying', 'retry', { attempts });
    }
    case 'return': {
      if (state.phase !== 'verified' || !state.handover)
        throw new WorkflowError('This case is not awaiting handover.');
      if (at >= state.handover.expiresAt)
        throw new WorkflowError('The handover code has expired.');
      if (!codes) throw new Error('Handover signing key is required.');
      if (codes.matches(id, state.handover, event.code))
        return advance('returned', 'returned', { handover: null });
      const attempts = state.handover.attempts + 1;
      if (attempts >= 5)
        return advance('manual_review', 'review', { handover: null });
      return { ...state, handover: { ...state.handover, attempts } };
    }
  }
}

export function workflowView(
  state: Workflow,
  id: string,
  actor: ReportType,
  at: number,
  codes?: ReturnType<typeof createHandoverAgent>,
): CaseWorkflowView {
  const view: CaseWorkflowView = {
    phase: state.phase,
    timeline: state.timeline,
    attemptsRemaining: Math.max(0, 2 - state.attempts),
  };
  if (actor === 'lost' && state.phase === 'verifying' && state.challenge)
    view.questions = state.challenge.map(({ prompt }) => prompt);
  if (state.phase === 'verified' && state.handover) {
    view.expiresAt = state.handover.expiresAt;
    view.handoverExpired = at >= view.expiresAt;
    if (actor === 'lost' && codes && at < view.expiresAt)
      view.handoverCode = codes.reveal(id, state.handover);
  }
  return view;
}

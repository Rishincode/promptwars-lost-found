import { isSafeQuestion } from '../agents/verification.js';
import { evidenceText } from '../domain/contracts.js';
import type { CaseFile } from '../domain/contracts.js';
import { timelineLabels, workflowPhases } from '../domain/workflow.js';
import type { CaseWorkflowView } from '../domain/workflow.js';

function publicWorkflow(
  workflow: CaseWorkflowView,
  canClaim: boolean,
): CaseWorkflowView {
  const view: CaseWorkflowView = {
    phase: workflow.phase,
    attemptsRemaining: workflow.attemptsRemaining,
    timeline: workflow.timeline
      .filter(
        ({ kind, at }) =>
          Object.hasOwn(timelineLabels, kind) &&
          Number.isFinite(new Date(at).getTime()),
      )
      .map(({ kind, at }) => ({ kind, at })),
  };
  if (
    workflow.phase === 'verifying' &&
    canClaim &&
    workflow.questions?.length === 3 &&
    workflow.questions.every(isSafeQuestion)
  ) {
    view.questions = [...workflow.questions];
  }
  if (workflow.phase === 'verified') {
    if (typeof workflow.expiresAt === 'number')
      view.expiresAt = workflow.expiresAt;
    view.handoverExpired = workflow.handoverExpired === true;
    if (
      canClaim &&
      !view.handoverExpired &&
      workflow.handoverCode &&
      /^\d{6}$/.test(workflow.handoverCode)
    )
      view.handoverCode = workflow.handoverCode;
  }
  return view;
}

export function publicCaseFile({
  id,
  reportType,
  score,
  breakdown,
  evidenceFor,
  evidenceAgainst,
  workflow,
}: CaseFile): CaseFile {
  const { similarity, location, time, category } = breakdown;
  const summary: CaseFile = {
    id,
    reportType,
    score,
    breakdown: { similarity, location, time, category },
    evidenceFor: evidenceFor.filter((entry) =>
      Object.hasOwn(evidenceText, entry),
    ),
    evidenceAgainst: evidenceAgainst.filter((entry) =>
      Object.hasOwn(evidenceText, entry),
    ),
  };
  if (workflow && workflowPhases.includes(workflow.phase))
    summary.workflow = publicWorkflow(workflow, reportType === 'lost');
  return summary;
}

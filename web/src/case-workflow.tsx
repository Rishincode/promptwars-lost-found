import { useState } from 'react';
import type { FormEvent } from 'react';

import type { CaseFile } from '../../domain/contracts.js';
import { timelineLabels } from '../../domain/workflow.js';
import type { WorkflowAction, WorkflowPhase } from '../../domain/workflow.js';

const phases: Record<WorkflowPhase, string> = {
  matched: 'Potential match',
  verifying: 'Ownership verification',
  manual_review: 'Manual review needed',
  verified: 'Awaiting handover',
  returned: 'Item returned',
  closed: 'Case closed',
};

export function CaseWorkflow({
  match,
  onAction,
}: {
  match: CaseFile;
  onAction: (action: WorkflowAction) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const state = match.workflow;
  if (!state) return null;
  const claimant = match.reportType === 'lost';
  const expired = state.handoverExpired;

  async function perform(action: WorkflowAction) {
    setBusy(true);
    setError('');
    try {
      await onAction(action);
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : 'The case could not be updated. Try again.',
      );
    } finally {
      setBusy(false);
    }
  }

  function submitAnswers(event: FormEvent<HTMLFormElement>, attempt: number) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void perform({
      action: 'answer',
      attempt,
      answers: [
        String(form.get('answer-0')),
        String(form.get('answer-1')),
        String(form.get('answer-2')),
      ],
    });
  }

  return (
    <div className="workflow" data-phase={state.phase}>
      <h4 className="workflow-phase">
        <span aria-hidden="true" />
        {phases[state.phase]}
      </h4>
      {state.phase === 'matched' &&
        (claimant ? (
          <button
            className="primary"
            type="button"
            disabled={busy}
            onClick={() => {
              void perform({ action: 'prepare' });
            }}
          >
            {busy ? 'Preparing questions…' : 'Verify ownership'}
          </button>
        ) : (
          <p>Waiting for the claimant to verify ownership.</p>
        ))}
      {state.phase === 'verifying' &&
        (claimant && state.questions ? (
          <form
            key={state.attemptsRemaining}
            className="workflow-form"
            onSubmit={(event) =>
              submitAnswers(event, 3 - state.attemptsRemaining)
            }
          >
            <p>
              {state.attemptsRemaining}{' '}
              {state.attemptsRemaining === 1 ? 'attempt' : 'attempts'} left.
              Answer “Not present” if the item does not have a feature.
            </p>
            {state.questions.map((question, index) => (
              <label key={question} className="field">
                {question}
                <input
                  type="text"
                  name={`answer-${index}`}
                  required
                  maxLength={200}
                  autoComplete="off"
                />
              </label>
            ))}
            <button className="primary" type="submit" disabled={busy}>
              {busy ? 'Checking answers…' : 'Submit answers'}
            </button>
          </form>
        ) : claimant ? (
          <button
            className="secondary"
            type="button"
            disabled={busy}
            onClick={() => {
              void perform({ action: 'prepare' });
            }}
          >
            Send case to manual review
          </button>
        ) : (
          <p>The claimant is answering ownership questions.</p>
        ))}
      {state.phase === 'manual_review' && (
        <p>
          Automatic verification has stopped. This case needs a human review.
        </p>
      )}
      {state.phase === 'closed' && (
        <p>
          {state.timeline.some(({ kind }) => kind === 'review_rejected')
            ? 'This case was closed after manual review.'
            : 'One of these reports is already reserved for a different case.'}
        </p>
      )}
      {state.phase === 'verified' &&
        (expired ? (
          <p>The handover code has expired.</p>
        ) : claimant ? (
          <div className="workflow-form">
            <p>Share this code with the finder when they return your item.</p>
            {state.handoverCode && (
              <output className="handover-code" aria-label="Handover code">
                {state.handoverCode}
              </output>
            )}
            {state.expiresAt && (
              <p>Expires {new Date(state.expiresAt).toLocaleString()}.</p>
            )}
          </div>
        ) : (
          <form
            className="workflow-form"
            onSubmit={(event) => {
              event.preventDefault();
              const data = new FormData(event.currentTarget);
              void perform({
                action: 'return',
                code: String(data.get('code')),
              });
            }}
          >
            <label className="field">
              Claimant’s handover code
              <input
                name="code"
                inputMode="numeric"
                autoComplete="off"
                pattern="[0-9]{6}"
                maxLength={6}
                required
              />
            </label>
            <button type="submit" className="primary" disabled={busy}>
              {busy ? 'Confirming…' : 'Mark item returned'}
            </button>
          </form>
        ))}
      {state.phase === 'returned' && (
        <p>The finder confirmed that the item was handed over.</p>
      )}
      {error && (
        <p className="feedback error" role="alert">
          {error}
        </p>
      )}

      <h4 className="timeline-heading">Agent timeline</h4>
      <ol className="timeline" aria-live="polite">
        {state.timeline.map(({ kind, at }, index) => (
          <li key={`${kind}-${index}`}>
            <span>{timelineLabels[kind]}</span>
            <time dateTime={new Date(at).toISOString()}>
              {new Date(at).toLocaleTimeString([], {
                hour: 'numeric',
                minute: '2-digit',
              })}
            </time>
          </li>
        ))}
      </ol>
    </div>
  );
}

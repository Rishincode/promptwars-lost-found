import { useEffect, useId, useRef, useState } from 'react';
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

function VerificationQuestions({
  questions,
  attemptsRemaining,
  busy,
  error,
  errorId,
  onSubmit,
}: {
  questions: string[];
  attemptsRemaining: number;
  busy: boolean;
  error: string;
  errorId: string;
  onSubmit: (answers: [string, string, string]) => void;
}) {
  const baseId = useId();
  const [absent, setAbsent] = useState<[boolean, boolean, boolean]>([
    false,
    false,
    false,
  ]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const answers = [0, 1, 2].map((index) =>
      absent[index] ? 'Not present' : String(form.get(`answer-${index}`) ?? ''),
    ) as [string, string, string];
    onSubmit(answers);
  }

  return (
    <form className="workflow-form" aria-busy={busy} onSubmit={handleSubmit}>
      <p>
        {attemptsRemaining} {attemptsRemaining === 1 ? 'attempt' : 'attempts'}{' '}
        left. Check “Not present” if the item does not have a feature.
      </p>
      {questions.map((question, index) => {
        const inputId = `${baseId}-answer-${index}`;
        const labelId = `${baseId}-label-${index}`;
        const isAbsent = absent[index] === true;
        return (
          <div key={question} className="field">
            <label id={labelId} htmlFor={inputId}>
              {question}
            </label>
            <input
              id={inputId}
              type="text"
              name={`answer-${index}`}
              required={!isAbsent}
              disabled={busy || isAbsent}
              placeholder={isAbsent ? 'Not present' : undefined}
              maxLength={200}
              autoComplete="off"
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? errorId : undefined}
            />
            <label className="absent-option">
              <input
                type="checkbox"
                checked={isAbsent}
                disabled={busy}
                aria-describedby={labelId}
                onChange={(event) => {
                  const checked = event.currentTarget.checked;
                  setAbsent((current) => {
                    const next: [boolean, boolean, boolean] = [...current];
                    next[index] = checked;
                    return next;
                  });
                }}
              />
              Not present
            </label>
          </div>
        );
      })}
      <button className="primary" type="submit" disabled={busy}>
        {busy ? 'Checking answers…' : 'Submit answers'}
      </button>
    </form>
  );
}

export function CaseWorkflow({
  match,
  onAction,
}: {
  match: CaseFile;
  onAction: (action: WorkflowAction) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const errorId = useId();
  const codeInputId = useId();
  const state = match.workflow;
  const phaseHeading = useRef<HTMLHeadingElement>(null);
  const actionRequested = useRef(false);
  const phase = state?.phase;
  const attemptsRemaining = state?.attemptsRemaining;

  useEffect(() => {
    if (actionRequested.current) {
      phaseHeading.current?.focus();
      actionRequested.current = false;
    }
  }, [phase, attemptsRemaining]);

  if (!state) return null;
  const claimant = match.reportType === 'lost';
  const expired = state.handoverExpired;

  async function perform(action: WorkflowAction) {
    actionRequested.current = true;
    setBusy(true);
    setError('');
    try {
      await onAction(action);
    } catch (error) {
      actionRequested.current = false;
      setError(
        error instanceof Error
          ? error.message
          : 'The case could not be updated. Try again.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="workflow" data-phase={state.phase}>
      <h4 className="workflow-phase" tabIndex={-1} ref={phaseHeading}>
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
          <VerificationQuestions
            key={state.attemptsRemaining}
            questions={state.questions}
            attemptsRemaining={state.attemptsRemaining}
            busy={busy}
            error={error}
            errorId={errorId}
            onSubmit={(answers) => {
              void perform({
                action: 'answer',
                attempt: 3 - state.attemptsRemaining,
                answers,
              });
            }}
          />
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
            aria-busy={busy}
            onSubmit={(event) => {
              event.preventDefault();
              const data = new FormData(event.currentTarget);
              void perform({
                action: 'return',
                code: String(data.get('code')),
              });
            }}
          >
            <div className="field">
              <label htmlFor={codeInputId}>Claimant’s handover code</label>
              <input
                id={codeInputId}
                name="code"
                inputMode="numeric"
                autoComplete="off"
                pattern="[0-9]{6}"
                maxLength={6}
                required
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? errorId : undefined}
              />
            </div>
            <button type="submit" className="primary" disabled={busy}>
              {busy ? 'Confirming…' : 'Mark item returned'}
            </button>
          </form>
        ))}
      {state.phase === 'returned' && (
        <p>The finder confirmed that the item was handed over.</p>
      )}
      {error && (
        <p id={errorId} className="feedback error" role="alert">
          {error}
        </p>
      )}

      <h4 className="timeline-heading">Agent timeline</h4>
      <ol className="timeline">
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

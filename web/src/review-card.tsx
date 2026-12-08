import { useId, useState } from 'react';
import type { FormEvent } from 'react';

import type { ReviewDecision, ReviewItem } from '../../domain/admin.js';

export function ReviewCard({
  item,
  onDecision,
}: {
  item: ReviewItem;
  onDecision: (decision: ReviewDecision) => Promise<void>;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<{
    field?: 'decision' | 'reason';
    message: string;
  }>();
  const errorId = useId();
  const reasonId = useId();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const decision = data.get('decision');
    const reason = String(data.get('reason') ?? '').trim();
    if (decision !== 'approve' && decision !== 'reject') {
      setError({
        field: 'decision',
        message: 'Choose whether to approve the handover or close the case.',
      });
      return;
    }
    if (reason.length < 8) {
      setError({
        field: 'reason',
        message: 'Enter at least eight characters for the decision reason.',
      });
      return;
    }
    setSaving(true);
    setError(undefined);
    try {
      await onDecision({ decision, reason });
    } catch (failure) {
      setError({
        field: 'reason',
        message:
          failure instanceof Error
            ? failure.message
            : 'The decision could not be saved.',
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <article className="panel review-card">
      <header className="case-toolbar">
        <div>
          <h2>Case {item.id.slice(-8)}</h2>
          <p className="panel-intro">
            {new Date(item.createdAt).toLocaleString()} · {item.attempts}{' '}
            verification attempts
          </p>
        </div>
        <strong className="match-score">
          {(item.score * 100).toFixed(1)}%{' '}
          <span className="sr-only">match</span>
        </strong>
      </header>
      <details className="review-evidence" open>
        <summary>Review evidence</summary>
        <dl>
          <dt>Lost report</dt>
          <dd>{item.lostDescription || 'No description'}</dd>
          <dt>Found report</dt>
          <dd>{item.foundDescription || 'No description'}</dd>
        </dl>
        <h3>Private ownership clues</h3>
        {item.foundPrivateDetails.length ? (
          <ul>
            {item.foundPrivateDetails.map((clue, index) => (
              <li key={index}>{clue}</li>
            ))}
          </ul>
        ) : (
          <p>No clues were recorded.</p>
        )}
      </details>
      <form className="workflow-form" onSubmit={submit}>
        <fieldset
          className="type-field"
          disabled={saving}
          aria-invalid={error?.field === 'decision' || undefined}
          aria-describedby={error?.field === 'decision' ? errorId : undefined}
        >
          <legend>Decision</legend>
          <div className="report-types">
            <label>
              <input type="radio" name="decision" value="approve" required />
              Approve handover
            </label>
            <label>
              <input type="radio" name="decision" value="reject" required />
              Close case
            </label>
          </div>
        </fieldset>
        <div className="field">
          <label htmlFor={reasonId}>Decision reason</label>
          <textarea
            id={reasonId}
            name="reason"
            minLength={8}
            maxLength={500}
            rows={2}
            required
            disabled={saving}
            aria-invalid={error?.field === 'reason' || undefined}
            aria-describedby={error?.field === 'reason' ? errorId : undefined}
          />
        </div>
        <button className="primary" disabled={saving} type="submit">
          {saving ? 'Saving decision…' : 'Save decision'}
        </button>
        {error && (
          <p id={errorId} className="feedback error" role="alert">
            {error.message}
          </p>
        )}
      </form>
    </article>
  );
}

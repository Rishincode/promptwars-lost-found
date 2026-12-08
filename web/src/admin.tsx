import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { User } from '@firebase/auth';
import type {
  ReviewDecision,
  ReviewItem,
  ReviewPage,
} from '../../domain/admin.js';
import {
  adminSession,
  ApiError,
  decideReview,
  listReviews,
  unlockReview,
} from './api.js';

function ReviewCard({
  item,
  onDecision,
}: {
  item: ReviewItem;
  onDecision: (decision: ReviewDecision) => Promise<void>;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const decision = data.get('decision');
    const reason = String(data.get('reason')).trim();
    if (
      (decision !== 'approve' && decision !== 'reject') ||
      reason.length < 8
    ) {
      setError(
        'Choose a decision and enter at least eight characters for the reason.',
      );
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onDecision({ decision, reason });
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : 'The decision could not be saved.',
      );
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
        <fieldset className="type-field" disabled={saving}>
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
        <label className="field">
          Decision reason
          <textarea
            name="reason"
            minLength={8}
            maxLength={500}
            rows={2}
            required
            disabled={saving}
          />
        </label>
        <button className="primary" disabled={saving} type="submit">
          {saving ? 'Saving decision…' : 'Save decision'}
        </button>
        {error && (
          <p className="feedback error" role="alert">
            {error}
          </p>
        )}
      </form>
    </article>
  );
}

export default function Admin() {
  const [session, setSession] = useState<User>();
  const [access, setAccess] = useState<{ token: string; expiresAt: number }>();
  const [results, setResults] = useState<ReviewPage>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [page, setPage] = useState(1);
  const cursors = useRef<Array<string | undefined>>([undefined]);
  const status = useRef<HTMLDivElement>(null);

  function lock() {
    cursors.current = [undefined];
    setPage(1);
    setAccess(undefined);
    setResults(undefined);
    setNotice('');
  }

  async function load(user: User, token: string) {
    setLoading(true);
    setError('');
    try {
      setResults(await listReviews(user, token, cursors.current.at(-1)));
    } catch (error) {
      if (
        error instanceof ApiError &&
        (error.status === 401 || error.status === 403)
      )
        lock();
      setError(
        error instanceof Error
          ? error.message
          : 'The review queue could not load.',
      );
    } finally {
      setLoading(false);
    }
  }

  async function unlock(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const pin = new FormData(event.currentTarget).get('pin');
    if (typeof pin !== 'string') return;
    event.currentTarget.reset();
    setLoading(true);
    setError('');
    try {
      const user = await adminSession();
      setSession(user);
      const granted = await unlockReview(user, pin);
      setAccess(granted);
      await load(user, granted.token);
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : 'Could not unlock Admin review.',
      );
    } finally {
      setLoading(false);
    }
  }

  async function showSetupId() {
    setLoading(true);
    setError('');
    try {
      setSession(await adminSession());
    } catch (error) {
      setError(
        error instanceof Error ? error.message : 'Could not start a session.',
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    document.title = 'Admin review | PromptWars Lost & Found';
  }, []);
  useEffect(() => {
    if (!access) return;
    const timeout = window.setTimeout(
      () => {
        lock();
        setError('Admin access expired. Enter your PIN again.');
      },
      Math.max(0, access.expiresAt - Date.now()),
    );
    return () => window.clearTimeout(timeout);
  }, [access]);

  return (
    <>
      <a href="#admin-main" className="skip-link">
        Skip to main content
      </a>
      <header className="masthead">
        <div className="shell masthead-inner">
          <a href="/" className="brand">
            <span className="brand-mark" aria-hidden="true" />
            PromptWars
          </a>
          <a className="secondary button-link" href="/">
            Back to Lost &amp; Found
          </a>
        </div>
      </header>
      <main className="shell admin-main" id="admin-main" tabIndex={-1}>
        <header className="panel case-toolbar">
          <div>
            <h1>Manual review</h1>
            <p className="panel-intro">
              {access
                ? 'Review ownership cases and approve a handover or close the case.'
                : 'Enter the administrator PIN to unlock the review queue.'}
            </p>
          </div>
          {access && session && (
            <div className="hero-actions">
              <button
                type="button"
                className="secondary"
                disabled={loading}
                onClick={() => {
                  void load(session, access.token);
                }}
              >
                Refresh queue
              </button>
              <button
                type="button"
                className="secondary"
                disabled={loading}
                onClick={() => {
                  lock();
                  setError('');
                }}
              >
                Lock review
              </button>
            </div>
          )}
        </header>
        {!access && (
          <section className="panel" aria-label="Unlock Admin review">
            <form className="workflow-form" onSubmit={unlock}>
              <label className="field">
                Administrator PIN
                <input
                  name="pin"
                  type="password"
                  inputMode="numeric"
                  autoComplete="off"
                  minLength={8}
                  maxLength={12}
                  pattern="[0-9]{8,12}"
                  required
                  disabled={loading}
                />
              </label>
              <button className="primary" type="submit" disabled={loading}>
                Unlock Admin review
              </button>
              {!session && (
                <button
                  className="secondary"
                  type="button"
                  disabled={loading}
                  onClick={() => {
                    void showSetupId();
                  }}
                >
                  Get administrator setup ID
                </button>
              )}
              {session && (
                <p>
                  For first-time access, give this session ID to a project
                  administrator.{' '}
                  <code className="session-id">{session.uid}</code>
                </p>
              )}
            </form>
          </section>
        )}
        <div role="status" tabIndex={-1} ref={status}>
          {loading ? (
            <p>
              {access
                ? 'Loading review queue…'
                : 'Checking administrator access…'}
            </p>
          ) : (
            notice && <p className="feedback success">{notice}</p>
          )}
        </div>
        {error && (
          <p className="feedback error" role="alert">
            {error}
          </p>
        )}
        {access && results && !results.cases.length && !loading && (
          <p className="case-empty">No cases need review on this page.</p>
        )}
        {access &&
          session &&
          results?.cases.map((item) => (
            <ReviewCard
              key={item.id}
              item={item}
              onDecision={async (decision) => {
                await decideReview(session, access.token, item.id, decision);
                setNotice(
                  decision.decision === 'approve'
                    ? 'Handover approved.'
                    : 'Case closed.',
                );
                await load(session, access.token);
                status.current?.focus();
              }}
            />
          ))}
        {access && session && results && (page > 1 || results.nextCursor) && (
          <nav className="case-pagination" aria-label="Review pages">
            <button
              type="button"
              className="secondary"
              disabled={loading || page === 1}
              onClick={() => {
                cursors.current.pop();
                setPage((value) => value - 1);
                void load(session, access.token);
              }}
            >
              Previous
            </button>
            <span aria-live="polite">Page {page}</span>
            <button
              type="button"
              className="secondary"
              disabled={loading || !results.nextCursor}
              onClick={() => {
                if (results.nextCursor) {
                  cursors.current.push(results.nextCursor);
                  setPage((value) => value + 1);
                  void load(session, access.token);
                }
              }}
            >
              Next
            </button>
          </nav>
        )}
      </main>
    </>
  );
}

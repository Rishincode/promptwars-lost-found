import { useEffect, useId, useRef, useState } from 'react';
import type { User } from '@firebase/auth';
import type { ReviewPage } from '../../domain/admin.js';
import { AdminUnlock } from './admin-unlock.js';
import {
  adminSession,
  ApiError,
  decideReview,
  listReviews,
  unlockReview,
} from './api.js';
import { ReviewCard } from './review-card.js';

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
  const errorId = useId();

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
    } catch (failure) {
      if (
        failure instanceof ApiError &&
        (failure.status === 401 || failure.status === 403)
      )
        lock();
      setError(
        failure instanceof Error
          ? failure.message
          : 'The review queue could not load.',
      );
    } finally {
      setLoading(false);
    }
  }

  async function unlock(pin: string) {
    setLoading(true);
    setError('');
    try {
      const user = await adminSession();
      setSession(user);
      const granted = await unlockReview(user, pin);
      setAccess(granted);
      await load(user, granted.token);
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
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
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : 'Could not start a session.',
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
          <AdminUnlock
            loading={loading}
            session={session}
            errorId={errorId}
            hasError={Boolean(error)}
            onUnlock={unlock}
            onShowSetupId={showSetupId}
          />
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
          <p id={errorId} className="feedback error" role="alert">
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
            <span>Page {page}</span>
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

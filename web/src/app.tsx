import { useEffect, useRef, useState } from 'react';

import type { CaseFile as CaseFileData } from '../../domain/contracts.js';
import { actOnCase, ApiError, listCases } from './api.js';
import { CaseFile } from './case-file.js';
import { ReportForm } from './report-form.js';
import type { ReportAvailability } from './report-form.js';
import { Demo } from './demo.js';
import { Notifications } from './notifications.js';
import { CaseRadar } from './case-radar.js';

export function App() {
  const [cases, setCases] = useState<CaseFileData[]>([]);
  const [loading, setLoading] = useState(true);
  const [availability, setAvailability] =
    useState<ReportAvailability>('checking');
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const requests = useRef({
    latest: 0,
    cursors: [undefined] as Array<string | undefined>,
  });

  async function refresh(background = false) {
    const request = ++requests.current.latest;
    if (!background) {
      setLoading(true);
      setError('');
    }
    try {
      const result = await listCases(requests.current.cursors.at(-1));
      if (request === requests.current.latest) {
        setCases(result.cases);
        setNextCursor(result.nextCursor);
        setAvailability('ready');
        setError('');
      }
    } catch (failure) {
      if (request !== requests.current.latest) return;
      if (failure instanceof ApiError && failure.status === 503) {
        setAvailability('unavailable');
        setError('Live case files are unavailable.');
      } else if (!background) {
        setAvailability((previous) =>
          previous === 'ready' ? previous : 'failed',
        );
        setError('Case files could not load. Try refreshing.');
      }
    } finally {
      if (request === requests.current.latest) setLoading(false);
    }
  }

  useEffect(() => {
    const tracker = requests.current;
    let active = true;
    const onFocus = () => {
      if (active) void refresh();
    };
    queueMicrotask(onFocus);
    const interval = window.setInterval(() => {
      if (active && document.visibilityState === 'visible') void refresh(true);
    }, 8000);
    window.addEventListener('focus', onFocus);
    return () => {
      active = false;
      window.clearInterval(interval);
      tracker.latest++;
      window.removeEventListener('focus', onFocus);
    };
  }, []);

  return (
    <>
      <a href="#top" className="skip-link">
        Skip to main content
      </a>
      <header className="masthead">
        <div className="shell masthead-inner">
          <a href="#top" className="brand">
            <span className="brand-mark" aria-hidden="true" />
            <span>
              PromptWars <small>Lost &amp; Found</small>
            </span>
          </a>
          <nav aria-label="Main navigation">
            <a href="#report">Report an item</a>
            <a href="#cases">Case File</a>
          </nav>
        </div>
      </header>
      <main className="shell" id="top" tabIndex={-1}>
        <section className="hero" aria-labelledby="page-heading">
          <div className="page-intro">
            <h1 id="page-heading">
              Lost things.
              <br />
              <em>Found again.</em>
            </h1>
            <p>
              Report a lost or found item. We’ll compare the details, help
              verify ownership, and guide you through the return.
            </p>
            <div className="hero-actions">
              <a className="primary button-link" href="#report">
                File a report <span aria-hidden="true">↘</span>
              </a>
              <Demo />
            </div>
          </div>
          <CaseRadar match={cases[0]} />
        </section>
        <div className="workspace">
          <ReportForm
            availability={availability}
            checking={loading}
            onRetry={() => void refresh()}
            onSaved={() => {
              requests.current.cursors = [undefined];
              setPage(1);
              void refresh();
            }}
          />
          <section
            id="cases"
            className="panel case-panel"
            aria-labelledby="case-heading"
          >
            <div className="case-toolbar">
              <div>
                <h2 id="case-heading">Case File</h2>
                <p className="panel-intro">
                  Matches and updates for your reports.
                </p>
              </div>
              <button
                className="secondary"
                type="button"
                disabled={loading}
                onClick={() => {
                  void refresh();
                }}
              >
                <span aria-hidden="true">↻</span> Refresh
              </button>
            </div>
            <Notifications cases={cases} />
            <div role="status">
              {loading && <p className="case-empty">Checking case files…</p>}
              {error && <p className="feedback error">{error}</p>}
              {!loading && !error && cases.length === 0 && (
                <div className="case-empty">
                  <span className="empty-mark" aria-hidden="true" />
                  <h3>No matches yet</h3>
                  <p>Potential matches for your reports will appear here.</p>
                </div>
              )}
            </div>
            {cases.map((match) => (
              <CaseFile
                key={match.id}
                match={match}
                onAction={async (action) => {
                  try {
                    await actOnCase(match.id, action);
                  } finally {
                    await refresh(true);
                  }
                }}
              />
            ))}
            {(page > 1 || nextCursor) && (
              <nav className="case-pagination" aria-label="Case pages">
                <button
                  type="button"
                  className="secondary"
                  disabled={loading || page === 1}
                  onClick={() => {
                    requests.current.cursors.pop();
                    setPage((previous) => previous - 1);
                    void refresh();
                  }}
                >
                  Previous
                </button>
                <span aria-live="polite">Page {page}</span>
                <button
                  type="button"
                  className="secondary"
                  disabled={loading || !nextCursor}
                  onClick={() => {
                    if (nextCursor) {
                      requests.current.cursors.push(nextCursor);
                      setPage((previous) => previous + 1);
                      void refresh();
                    }
                  }}
                >
                  Next
                </button>
              </nav>
            )}
          </section>
        </div>
      </main>
      <footer className="shell site-footer">
        <a href="/admin">Admin review</a>
      </footer>
    </>
  );
}

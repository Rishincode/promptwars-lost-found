import { CaseFile } from './case-file.js';
import { ReportForm } from './report-form.js';
import { Demo } from './demo.js';
import { Notifications } from './notifications.js';
import { CaseRadar } from './case-radar.js';
import { useCaseFiles } from './use-case-files.js';

export function App() {
  const {
    cases,
    nextCursor,
    loading,
    availability,
    error,
    page,
    refresh,
    firstPage,
    previousPage,
    nextPage,
    act,
  } = useCaseFiles();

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
            onSaved={firstPage}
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
                onAction={(action) => act(match.id, action)}
              />
            ))}
            {(page > 1 || nextCursor) && (
              <nav className="case-pagination" aria-label="Case pages">
                <button
                  type="button"
                  className="secondary"
                  disabled={loading || page === 1}
                  onClick={previousPage}
                >
                  Previous
                </button>
                <span>Page {page}</span>
                <button
                  type="button"
                  className="secondary"
                  disabled={loading || !nextCursor}
                  onClick={nextPage}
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

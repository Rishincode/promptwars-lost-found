import { useRef, useState } from 'react';

import type { ReportType } from '../../domain/contracts.js';
import type { DemoCase, WorkflowAction } from '../../domain/workflow.js';
import { actOnDemo, startDemo } from './api.js';
import { CaseFile } from './case-file.js';
import { Notifications } from './notifications.js';

export function Demo() {
  const [demo, setDemo] = useState<DemoCase>();
  const [role, setRole] = useState<ReportType>('lost');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);

  async function start() {
    setError('');
    setBusy(true);
    try {
      setDemo(await startDemo());
      setRole('lost');
    } catch (error) {
      setError(
        error instanceof Error ? error.message : 'Could not start the demo.',
      );
    } finally {
      setBusy(false);
    }
  }

  function open() {
    dialog.current?.showModal();
    if (!demo && !busy) void start();
  }

  async function act(action: WorkflowAction) {
    if (!demo) return;
    setBusy(true);
    try {
      setDemo(await actOnDemo(demo.id, role, action));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" className="secondary demo-trigger" onClick={open}>
        <span aria-hidden="true">▷</span>{' '}
        {demo ? 'Resume demo' : 'Run demo case'}
      </button>
      <dialog
        ref={dialog}
        className="demo-dialog"
        aria-labelledby="demo-heading"
      >
        <div className="demo-shell">
          <header className="demo-header">
            <div>
              <span className="demo-tag">Sample data</span>
              <h2 id="demo-heading">Demo case</h2>
            </div>
            <button
              className="secondary close-demo"
              type="button"
              onClick={() => dialog.current?.close()}
            >
              <span aria-hidden="true">×</span>
              <span className="sr-only">Close demo</span>
            </button>
          </header>
          <section aria-label="Sample demo case" className="demo-panel">
            {!demo && busy && <p role="status">Preparing sample reports…</p>}
            {error && (
              <p className="feedback error" role="alert">
                {error}
              </p>
            )}
            {!demo && error && (
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  void start();
                }}
              >
                Try demo again
              </button>
            )}
            {demo && (
              <>
                <p>
                  Sample reports describe a navy backpack lost and found at
                  Central Library. Try each role to complete the same case.
                </p>
                <fieldset className="type-field">
                  <legend>Demo role</legend>
                  <div className="report-types">
                    <label>
                      <input
                        type="radio"
                        name="demo-role"
                        checked={role === 'lost'}
                        disabled={busy}
                        onChange={() => setRole('lost')}
                      />
                      Claimant
                    </label>
                    <label>
                      <input
                        type="radio"
                        name="demo-role"
                        checked={role === 'found'}
                        disabled={busy}
                        onChange={() => setRole('found')}
                      />
                      Finder
                    </label>
                  </div>
                </fieldset>
                {role === 'lost' &&
                  (demo.claimant.workflow?.phase === 'matched' ||
                    demo.claimant.workflow?.phase === 'verifying') && (
                    <p>
                      <strong>Sample ownership clues.</strong> The inner tag has
                      the initials MK, the front pocket holds an orange keyring,
                      and the bag has no combination lock.
                    </p>
                  )}
                {role === 'lost' &&
                  demo.claimant.workflow?.phase === 'verified' && (
                    <p>
                      Note the handover code, then switch to Finder to enter it.
                    </p>
                  )}
                <Notifications
                  cases={[role === 'lost' ? demo.claimant : demo.finder]}
                  live={false}
                />
                <CaseFile
                  key={`${demo.id}-${role}`}
                  match={role === 'lost' ? demo.claimant : demo.finder}
                  onAction={act}
                />
                <button
                  type="button"
                  className="secondary"
                  disabled={busy}
                  onClick={() => {
                    void start();
                  }}
                >
                  Run another demo case
                </button>
              </>
            )}
          </section>
        </div>
      </dialog>
    </>
  );
}

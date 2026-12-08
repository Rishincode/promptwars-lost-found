import { useId } from 'react';
import type { FormEvent } from 'react';
import type { User } from '@firebase/auth';

export function AdminUnlock({
  loading,
  session,
  errorId,
  hasError,
  onUnlock,
  onShowSetupId,
}: {
  loading: boolean;
  session?: User | undefined;
  errorId?: string | undefined;
  hasError: boolean;
  onUnlock: (pin: string) => Promise<void>;
  onShowSetupId: () => Promise<void>;
}) {
  const pinId = useId();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const pin = new FormData(form).get('pin');
    if (typeof pin !== 'string') return;
    form.reset();
    await onUnlock(pin);
  }

  return (
    <section className="panel" aria-label="Unlock Admin review">
      <form className="workflow-form" onSubmit={submit}>
        <div className="field">
          <label htmlFor={pinId}>Administrator PIN</label>
          <input
            id={pinId}
            name="pin"
            type="password"
            inputMode="numeric"
            autoComplete="off"
            minLength={8}
            maxLength={12}
            pattern="[0-9]{8,12}"
            required
            disabled={loading}
            aria-invalid={hasError || undefined}
            aria-describedby={hasError ? errorId : undefined}
          />
        </div>
        <button className="primary" type="submit" disabled={loading}>
          Unlock Admin review
        </button>
        {!session && (
          <button
            className="secondary"
            type="button"
            disabled={loading}
            onClick={() => {
              void onShowSetupId();
            }}
          >
            Get administrator setup ID
          </button>
        )}
        {session && (
          <p>
            For first-time access, give this session ID to a project
            administrator. <code className="session-id">{session.uid}</code>
          </p>
        )}
      </form>
    </section>
  );
}

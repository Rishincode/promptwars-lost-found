import { useRef, useState } from 'react';
import type { FormEvent } from 'react';

import { localReportDate } from '../../domain/report-time.js';
import type { ReportType } from '../../domain/contracts.js';
import { ApiError, submitReport } from './api.js';
import { FoundCluesFields } from './clues-fields.js';
import { PhotoPicker } from './photo-picker.js';
import { buildReportPayload } from './report-payload.js';
import type { ReportField } from './report-payload.js';
import type { ReportAvailability } from './use-case-files.js';

const reportingMessages: Record<ReportAvailability, string> = {
  checking: 'Checking live reporting…',
  ready: 'Add the details you remember about the item.',
  unavailable:
    'Live reporting is unavailable. You can fill in the form now and submit when reporting is back.',
  failed: 'Could not check live reporting. Try again to reconnect.',
};

export function ReportForm({
  availability,
  checking,
  onRetry,
  onSaved,
}: {
  availability: ReportAvailability;
  checking: boolean;
  onRetry: () => void;
  onSaved: () => void;
}) {
  const [type, setType] = useState<ReportType>('lost');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState<{
    field?: ReportField;
    message: string;
  }>();
  const [today, setToday] = useState(() => localReportDate(new Date()));
  const [selectedPhoto, setSelectedPhoto] = useState<File>();
  const photoInput = useRef<HTMLInputElement>(null);
  const submissionId = useRef<string | undefined>(undefined);
  const canSubmit = availability === 'ready' && !busy;

  function selectPhoto(file?: File) {
    submissionId.current = undefined;
    setSelectedPhoto(file);
  }

  function dropPhoto(file: File) {
    if (!photoInput.current) return;
    const transfer = new DataTransfer();
    transfer.items.add(file);
    photoInput.current.files = transfer.files;
    selectPhoto(file);
  }

  function removePhoto() {
    if (photoInput.current) {
      photoInput.current.value = '';
      photoInput.current.focus();
    }
    selectPhoto();
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit) return;
    const form = event.currentTarget;
    submissionId.current ??= crypto.randomUUID();
    const built = buildReportPayload(
      new FormData(form),
      type,
      submissionId.current,
    );

    setStatus('');
    setError(undefined);
    if (!built.ok) {
      setError({ field: built.field, message: built.message });
      return;
    }

    setBusy(true);
    try {
      const { matchCount } = await submitReport(built.report, built.photo);
      submissionId.current = undefined;
      form.reset();
      setSelectedPhoto(undefined);
      setStatus(
        matchCount === 0
          ? 'Report saved. No potential matches yet.'
          : `Report saved. ${matchCount} potential ${matchCount === 1 ? 'match' : 'matches'} found.`,
      );
      onSaved();
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 503) {
        setError({
          message: 'Live reporting is unavailable. Try again when it returns.',
        });
        onRetry();
      } else {
        setError({
          message:
            failure instanceof Error
              ? failure.message
              : 'Could not save the report. Try again.',
        });
      }
    } finally {
      setBusy(false);
    }
  }

  function fieldError(field: ReportField) {
    return error?.field === field ? 'report-error' : undefined;
  }

  return (
    <section
      id="report"
      className="panel report-panel"
      aria-labelledby="report-heading"
    >
      <h2 id="report-heading">File a report</h2>
      <p
        id="report-availability"
        className={availability === 'ready' ? 'panel-intro' : 'feedback'}
      >
        {reportingMessages[availability]}
      </p>
      {(availability === 'unavailable' || availability === 'failed') && (
        <button
          className="secondary"
          type="button"
          onClick={onRetry}
          disabled={checking}
        >
          {checking ? 'Checking reporting…' : 'Check reporting again'}
        </button>
      )}
      <form
        onSubmit={onSubmit}
        onChange={() => {
          submissionId.current = undefined;
        }}
        aria-busy={busy}
        aria-describedby="report-availability"
      >
        <fieldset className="form-fields" disabled={busy}>
          <fieldset className="type-field">
            <legend>Report type</legend>
            <div className="report-types">
              <label className="report-option">
                <input
                  type="radio"
                  name="type"
                  value="lost"
                  checked={type === 'lost'}
                  onChange={() => setType('lost')}
                />
                <span className="type-symbol" aria-hidden="true">
                  ⌕
                </span>
                <span>
                  Lost item<small>I’m looking for it</small>
                </span>
              </label>
              <label className="report-option">
                <input
                  type="radio"
                  name="type"
                  value="found"
                  checked={type === 'found'}
                  onChange={() => setType('found')}
                />
                <span className="type-symbol" aria-hidden="true">
                  ↗
                </span>
                <span>
                  Found item<small>I have the item</small>
                </span>
              </label>
            </div>
          </fieldset>

          <div className="field">
            <label htmlFor="description">Description</label>
            <textarea
              id="description"
              name="description"
              required
              maxLength={1500}
              rows={3}
              placeholder="Describe the item, including its colour and visible features."
              aria-invalid={error?.field === 'description' || undefined}
              aria-describedby={fieldError('description')}
            />
          </div>
          {type === 'found' && <FoundCluesFields />}
          <div className="field">
            <label htmlFor="location">Location</label>
            <input
              id="location"
              name="location"
              required
              maxLength={160}
              placeholder="e.g. North entrance, Central Library"
              aria-invalid={error?.field === 'location' || undefined}
              aria-describedby={fieldError('location')}
            />
          </div>
          <div>
            <div className="date-time">
              <div className="field">
                <label htmlFor="date">Date</label>
                <input
                  id="date"
                  name="date"
                  type="date"
                  max={today}
                  onFocus={() => setToday(localReportDate(new Date()))}
                  onChange={() => setToday(localReportDate(new Date()))}
                  required
                  aria-invalid={error?.field === 'date' || undefined}
                  aria-describedby={['time-zone', fieldError('date')]
                    .filter(Boolean)
                    .join(' ')}
                />
              </div>
              <div className="field">
                <label htmlFor="time">Time</label>
                <input
                  id="time"
                  name="time"
                  type="time"
                  required
                  aria-invalid={error?.field === 'time' || undefined}
                  aria-describedby={['time-zone', fieldError('time')]
                    .filter(Boolean)
                    .join(' ')}
                />
              </div>
            </div>
            <p className="hint" id="time-zone">
              Use your device’s local time. Choose today or an earlier date.
            </p>
          </div>
          <PhotoPicker
            type={type}
            busy={busy}
            photoInput={photoInput}
            selectedPhoto={selectedPhoto}
            errorId={fieldError('photo')}
            invalid={error?.field === 'photo'}
            onSelect={selectPhoto}
            onDropFile={dropPhoto}
            onRemove={removePhoto}
          />
          <button
            className="primary submit-report"
            type="submit"
            disabled={!canSubmit}
          >
            {busy
              ? 'Saving and checking for matches…'
              : `Submit ${type} report`}
          </button>
        </fieldset>
      </form>
      {error && (
        <p id="report-error" className="feedback error" role="alert">
          {error.message}
        </p>
      )}
      <div role="status">
        {status && <p className="feedback success">{status}</p>}
      </div>
    </section>
  );
}

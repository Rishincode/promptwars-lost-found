import { useRef, useState } from 'react';
import type { DragEvent, FormEvent } from 'react';

import { maxPhotoBytes, photoTypes } from '../../domain/contracts.js';
import {
  futureReportMessage,
  localReportDate,
} from '../../domain/report-time.js';
import type {
  PhotoType,
  ReportSubmission,
  ReportType,
} from '../../domain/contracts.js';
import { ApiError, submitReport } from './api.js';

export type ReportAvailability =
  'checking' | 'ready' | 'unavailable' | 'failed';

const reportingMessages: Record<ReportAvailability, string> = {
  checking: 'Checking live reporting…',
  ready: 'Add the details you remember about the item.',
  unavailable:
    'Live reporting is unavailable. You can fill in the form now and submit when reporting is back.',
  failed: 'Could not check live reporting. Try again to reconnect.',
};

function toBase64(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const data =
        typeof reader.result === 'string'
          ? reader.result.split(',')[1]
          : undefined;
      if (data) resolve(data);
      else reject(new Error('Choose the photo again. It could not be read.'));
    };
    reader.onerror = reader.onabort = () =>
      reject(new Error('Choose the photo again. It could not be read.'));
    reader.readAsDataURL(file);
  });
}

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
  const [error, setError] = useState('');
  const [today, setToday] = useState(() => localReportDate(new Date()));
  const [selectedPhoto, setSelectedPhoto] = useState<File>();
  const [dragging, setDragging] = useState(false);
  const photoInput = useRef<HTMLInputElement>(null);
  const submissionId = useRef<string | undefined>(undefined);
  const canSubmit = availability === 'ready' && !busy;

  function selectPhoto(file?: File) {
    submissionId.current = undefined;
    setSelectedPhoto(file);
  }

  function dropPhoto(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files[0];
    if (busy || !file || !photoInput.current) return;
    const transfer = new DataTransfer();
    transfer.items.add(file);
    photoInput.current.files = transfer.files;
    selectPhoto(file);
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const photo = data.get('photo');
    const date = new Date(
      `${String(data.get('date'))}T${String(data.get('time'))}:00`,
    );
    const description = String(data.get('description')).trim();
    const location = String(data.get('location')).trim();

    setStatus('');
    setError('');
    if (!description || !location || !Number.isFinite(date.getTime())) {
      setError('Enter a description, location, date and time.');
      return;
    }
    if (date.getTime() > Date.now()) {
      setError(futureReportMessage);
      return;
    }

    setBusy(true);
    try {
      submissionId.current ??= crypto.randomUUID();
      const report: ReportSubmission = {
        submissionId: submissionId.current,
        type,
        description,
        location,
        occurredAt: date.toISOString(),
      };
      const clues = data.get('verificationClues');
      if (type === 'found' && typeof clues === 'string' && clues.trim())
        report.verificationClues = clues.trim();
      if (photo instanceof File && photo.size > 0) {
        if (
          photo.size > maxPhotoBytes ||
          !photoTypes.some((mimeType) => mimeType === photo.type)
        ) {
          throw new Error('Choose a JPEG, PNG or WebP photo up to 4 MB.');
        }
        report.photo = {
          mimeType: photo.type as PhotoType,
          data: await toBase64(photo),
        };
      } else if (type === 'found') {
        throw new Error('Add a photo for a found report.');
      }

      const { matchCount } = await submitReport(report);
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
        setError('Live reporting is unavailable. Try again when it returns.');
        onRetry();
      } else {
        setError(
          failure instanceof Error
            ? failure.message
            : 'Could not save the report. Try again.',
        );
      }
    } finally {
      setBusy(false);
    }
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
        role="status"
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
            />
          </div>
          {type === 'found' && (
            <div className="field">
              <label htmlFor="verification-clues">
                Private ownership clues{' '}
                <span className="optional">(optional)</span>
              </label>
              <textarea
                id="verification-clues"
                name="verificationClues"
                rows={2}
                maxLength={600}
                aria-describedby="clues-hint"
              />
              <p className="hint" id="clues-hint">
                Add two details an owner would know and a feature you can
                confirm the item lacks.
              </p>
            </div>
          )}
          <div className="field">
            <label htmlFor="location">Location</label>
            <input
              id="location"
              name="location"
              required
              maxLength={160}
              placeholder="e.g. North entrance, Central Library"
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
                  aria-describedby="time-zone"
                />
              </div>
              <div className="field">
                <label htmlFor="time">Time</label>
                <input
                  id="time"
                  name="time"
                  type="time"
                  required
                  aria-describedby="time-zone"
                />
              </div>
            </div>
            <p className="hint" id="time-zone">
              Use your device’s local time. Choose today or an earlier date.
            </p>
          </div>
          <div className="field">
            <label htmlFor="photo">
              Photo{' '}
              {type === 'lost' && <span className="optional">(optional)</span>}
            </label>
            <div
              className="photo-drop"
              data-dragging={dragging}
              onDragOver={(event) => {
                if (!busy && event.dataTransfer.types.includes('Files')) {
                  event.preventDefault();
                  setDragging(true);
                }
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={dropPhoto}
            >
              <input
                id="photo"
                name="photo"
                type="file"
                ref={photoInput}
                required={type === 'found'}
                accept={photoTypes.join(',')}
                aria-describedby={
                  selectedPhoto ? 'photo-hint photo-selection' : 'photo-hint'
                }
                onChange={(event) =>
                  selectPhoto(event.currentTarget.files?.[0])
                }
              />
              <span aria-hidden="true" className="photo-symbol">
                ↑
              </span>
              <span aria-hidden="true">
                {selectedPhoto
                  ? 'Replace photo'
                  : 'Choose a photo or drop it here'}
              </span>
            </div>
            {selectedPhoto && (
              <div className="photo-selection">
                <span id="photo-selection" role="status">
                  {selectedPhoto.name}
                </span>
                <button
                  className="text-button"
                  type="button"
                  onClick={() => {
                    if (photoInput.current) {
                      photoInput.current.value = '';
                      photoInput.current.focus();
                    }
                    selectPhoto();
                  }}
                >
                  Remove photo
                </button>
              </div>
            )}
            <p className="hint" id="photo-hint">
              JPEG, PNG or WebP up to 4 MB.
            </p>
          </div>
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
        <p className="feedback error" role="alert">
          {error}
        </p>
      )}
      <div role="status">
        {status && <p className="feedback success">{status}</p>}
      </div>
    </section>
  );
}

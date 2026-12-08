import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';

import type { CaseFile as CaseFileData } from '../domain/contracts.js';
import { AdminUnlock } from '../web/src/admin-unlock.js';
import Admin from '../web/src/admin.js';
import { App } from '../web/src/app.js';
import { CaseFile } from '../web/src/case-file.js';
import { CaseRadar } from '../web/src/case-radar.js';
import { CaseWorkflow } from '../web/src/case-workflow.js';
import { FoundCluesFields } from '../web/src/clues-fields.js';
import { Notifications } from '../web/src/notifications.js';
import { PhotoPicker } from '../web/src/photo-picker.js';
import { ReportForm } from '../web/src/report-form.js';
import { buildReportPayload } from '../web/src/report-payload.js';
import { ReviewCard } from '../web/src/review-card.js';

const sampleMatch: CaseFileData = {
  id: 'case-12345678',
  reportType: 'lost',
  score: 0.88,
  breakdown: { similarity: 0.9, location: 1, time: 0.8, category: 1 },
  evidenceFor: ['similarItem', 'sameLocation'],
  evidenceAgainst: [],
  workflow: {
    phase: 'verifying',
    attemptsRemaining: 2,
    timeline: [
      { kind: 'matched', at: 1_700_000_000_000 },
      { kind: 'questions', at: 1_700_000_060_000 },
    ],
    questions: [
      'Describe the item’s unique identifying text or mark.',
      'Describe the item’s combination lock.',
      'Describe the item’s distinctive object inside.',
    ],
  },
};

test('buildReportPayload validates fields and extracts structured found-item clues', () => {
  const empty = new FormData();
  expect(buildReportPayload(empty, 'lost', 'sub-1')).toEqual({
    ok: false,
    field: 'description',
    message: 'Enter a description of the item.',
  });

  const future = new FormData();
  future.set('description', 'Navy backpack');
  future.set('location', 'Central Library');
  future.set('date', '2099-01-01');
  future.set('time', '12:00');
  expect(buildReportPayload(future, 'lost', 'sub-1')).toMatchObject({
    ok: false,
    field: 'date',
  });

  const missingFoundPhoto = new FormData();
  missingFoundPhoto.set('description', 'Navy backpack');
  missingFoundPhoto.set('location', 'Central Library');
  missingFoundPhoto.set('date', '2026-12-01');
  missingFoundPhoto.set('time', '10:00');
  expect(buildReportPayload(missingFoundPhoto, 'found', 'sub-1')).toEqual({
    ok: false,
    field: 'photo',
    message: 'Add a photo for a found report.',
  });

  const validFound = new FormData();
  validFound.set('description', 'Navy backpack');
  validFound.set('location', 'Central Library');
  validFound.set('date', '2026-12-01');
  validFound.set('time', '10:00');
  validFound.set('privateClueOne', 'Tag reads MK');
  validFound.set('privateClueTwo', 'Orange keyring');
  validFound.set('absentFeature', 'combination lock');
  const photo = new File([new Uint8Array([1, 2, 3])], 'bag.png', {
    type: 'image/png',
  });
  validFound.set('photo', photo);
  const built = buildReportPayload(
    validFound,
    'found',
    'sub-2',
    Date.parse('2026-12-08T12:00:00.000Z'),
  );
  expect(built.ok).toBe(true);
  if (built.ok) {
    expect(built.report.privateClues).toEqual([
      'Tag reads MK',
      'Orange keyring',
    ]);
    expect(built.report.absentFeature).toBe('combination lock');
    expect(built.photo).toBe(photo);
  }

  const missingLocation = new FormData();
  missingLocation.set('description', 'Navy backpack');
  expect(buildReportPayload(missingLocation, 'lost', 'sub-3')).toEqual({
    ok: false,
    field: 'location',
    message: 'Enter where the item was lost or found.',
  });

  const invalidDate = new FormData();
  invalidDate.set('description', 'Navy backpack');
  invalidDate.set('location', 'Central Library');
  invalidDate.set('date', '');
  expect(buildReportPayload(invalidDate, 'lost', 'sub-4')).toEqual({
    ok: false,
    field: 'date',
    message: 'Enter a valid date and time.',
  });

  const invalidTime = new FormData();
  invalidTime.set('description', 'Navy backpack');
  invalidTime.set('location', 'Central Library');
  invalidTime.set('date', '2026-12-01');
  invalidTime.set('time', 'bad');
  expect(buildReportPayload(invalidTime, 'lost', 'sub-5')).toEqual({
    ok: false,
    field: 'time',
    message: 'Enter a valid date and time.',
  });

  const badPhotoType = new FormData();
  badPhotoType.set('description', 'Navy backpack');
  badPhotoType.set('location', 'Central Library');
  badPhotoType.set('date', '2026-12-01');
  badPhotoType.set('time', '10:00');
  badPhotoType.set(
    'photo',
    new File([new Uint8Array([1])], 'doc.txt', { type: 'text/plain' }),
  );
  expect(
    buildReportPayload(
      badPhotoType,
      'lost',
      'sub-6',
      Date.parse('2026-12-08T12:00:00.000Z'),
    ),
  ).toEqual({
    ok: false,
    field: 'photo',
    message: 'Choose a JPEG, PNG or WebP photo up to 4 MB.',
  });

  const validLostWithPhoto = new FormData();
  validLostWithPhoto.set('description', 'Navy backpack');
  validLostWithPhoto.set('location', 'Central Library');
  validLostWithPhoto.set('date', '2026-12-01');
  validLostWithPhoto.set('time', '10:00');
  validLostWithPhoto.set('photo', photo);
  const lostBuilt = buildReportPayload(
    validLostWithPhoto,
    'lost',
    'sub-7',
    Date.parse('2026-12-08T12:00:00.000Z'),
  );
  expect(lostBuilt).toMatchObject({
    ok: true,
    report: { type: 'lost' },
    photo,
  });

  const oversized = new FormData();
  oversized.set('description', 'Navy backpack');
  oversized.set('location', 'Central Library');
  oversized.set('date', '2026-12-01');
  oversized.set('time', '10:00');
  const bigFile = new File([new Uint8Array([1])], 'huge.png', {
    type: 'image/png',
  });
  Object.defineProperty(bigFile, 'size', { value: 5 * 1024 * 1024 });
  oversized.set('photo', bigFile);
  expect(
    buildReportPayload(
      oversized,
      'found',
      'sub-8',
      Date.parse('2026-12-08T12:00:00.000Z'),
    ),
  ).toEqual({
    ok: false,
    field: 'photo',
    message: 'Choose a JPEG, PNG or WebP photo up to 4 MB.',
  });

  const foundWithoutClues = new FormData();
  foundWithoutClues.set('description', 'Navy backpack');
  foundWithoutClues.set('location', 'Central Library');
  foundWithoutClues.set('date', '2026-12-01');
  foundWithoutClues.set('time', '10:00');
  foundWithoutClues.set('absentFeature', 'invalid-option');
  foundWithoutClues.set('photo', photo);
  const foundPlain = buildReportPayload(
    foundWithoutClues,
    'found',
    'sub-9',
    Date.parse('2026-12-08T12:00:00.000Z'),
  );
  expect(foundPlain.ok).toBe(true);
  if (foundPlain.ok) {
    expect(foundPlain.report.privateClues).toBeUndefined();
    expect(foundPlain.report.absentFeature).toBeUndefined();
  }
});

test('React screens render expected landmarks, verification checkboxes, and admin review controls', () => {
  const homeHtml = renderToStaticMarkup(<App />);
  expect(homeHtml).toContain('Skip to main content');
  expect(homeHtml).toContain('File a report');
  expect(homeHtml).toContain('Case File');

  const formHtml = renderToStaticMarkup(
    <ReportForm
      availability="ready"
      checking={false}
      onRetry={() => {}}
      onSaved={() => {}}
    />,
  );
  expect(formHtml).toContain('Submit lost report');

  const workflowHtml = renderToStaticMarkup(
    <CaseWorkflow match={sampleMatch} onAction={async () => {}} />,
  );
  expect(workflowHtml).toContain('Ownership verification');
  expect(workflowHtml.match(/type="checkbox"/g)?.length).toBe(3);
  expect(workflowHtml).toContain('Not present');

  const caseHtml = renderToStaticMarkup(
    <CaseFile match={sampleMatch} onAction={async () => {}} />,
  );
  expect(caseHtml).toContain('88.0%');

  const adminHtml = renderToStaticMarkup(<Admin />);
  expect(adminHtml).toContain('Manual review');
  expect(adminHtml).toContain('Administrator PIN');

  const unlockErrorHtml = renderToStaticMarkup(
    <AdminUnlock
      loading={false}
      errorId="pin-err"
      hasError={true}
      onUnlock={async () => {}}
      onShowSetupId={async () => {}}
    />,
  );
  expect(unlockErrorHtml).toContain('aria-invalid="true"');
  expect(unlockErrorHtml).toContain('aria-describedby="pin-err"');

  const reviewHtml = renderToStaticMarkup(
    <ReviewCard
      item={{
        id: 'case-12345678',
        createdAt: 1_700_000_000_000,
        score: 0.78,
        attempts: 2,
        lostDescription: 'Navy bag',
        foundDescription: 'Blue backpack',
        foundPrivateDetails: ['Tag reads MK', 'Absent: combination lock'],
      }}
      onDecision={async () => {}}
    />,
  );
  expect(reviewHtml).toContain('Approve handover');
  expect(reviewHtml).toContain('Close case');
  expect(reviewHtml).toContain('Tag reads MK');

  const cluesHtml = renderToStaticMarkup(<FoundCluesFields />);
  expect(cluesHtml).toContain('Private ownership clues');
  expect(cluesHtml).toContain('No combination lock');

  const unavailableFormHtml = renderToStaticMarkup(
    <ReportForm
      availability="unavailable"
      checking={true}
      onRetry={() => {}}
      onSaved={() => {}}
    />,
  );
  expect(unavailableFormHtml).toContain('Checking reporting');

  const failedFormHtml = renderToStaticMarkup(
    <ReportForm
      availability="failed"
      checking={false}
      onRetry={() => {}}
      onSaved={() => {}}
    />,
  );
  expect(failedFormHtml).toContain('Check reporting again');

  const pickerHtml = renderToStaticMarkup(
    <PhotoPicker
      type="found"
      busy={false}
      photoInput={{ current: null }}
      selectedPhoto={
        new File([new Uint8Array([1])], 'bag.png', { type: 'image/png' })
      }
      errorId="photo-err"
      invalid={true}
      onSelect={() => {}}
      onDropFile={() => {}}
      onRemove={() => {}}
    />,
  );
  expect(pickerHtml).toContain('bag.png');
  expect(pickerHtml).toContain('Replace photo');
  expect(pickerHtml).toContain('Remove photo');

  const allTimeline = [
    { kind: 'intake' as const, at: 1 },
    { kind: 'matched' as const, at: 2 },
    { kind: 'questions' as const, at: 3 },
    { kind: 'retry' as const, at: 4 },
    { kind: 'verified' as const, at: 5 },
    { kind: 'review' as const, at: 6 },
    { kind: 'review_approved' as const, at: 7 },
    { kind: 'review_rejected' as const, at: 8 },
    { kind: 'returned' as const, at: 9 },
    { kind: 'closed' as const, at: 10 },
  ];
  const claimantNotificationsHtml = renderToStaticMarkup(
    <Notifications
      cases={[
        {
          ...sampleMatch,
          reportType: 'lost',
          workflow: {
            phase: 'returned',
            attemptsRemaining: 2,
            timeline: allTimeline,
          },
        },
      ]}
      live={false}
    />,
  );
  expect(claimantNotificationsHtml).toContain('The item was marked returned.');
  expect(claimantNotificationsHtml).toContain(
    'Your ownership questions are ready.',
  );

  const finderNotificationsHtml = renderToStaticMarkup(
    <Notifications
      cases={[
        {
          ...sampleMatch,
          id: 'case-2',
          reportType: 'found',
          workflow: {
            phase: 'returned',
            attemptsRemaining: 2,
            timeline: allTimeline,
          },
        },
      ]}
      live={false}
    />,
  );
  expect(finderNotificationsHtml).toContain(
    'Ask the claimant for their handover code',
  );

  const radarHtml = renderToStaticMarkup(<CaseRadar match={sampleMatch} />);
  expect(radarHtml).toContain('88.0% match');
  expect(radarHtml).toContain('Your case');

  const phaseSamples: CaseFileData[] = [
    {
      ...sampleMatch,
      evidenceAgainst: ['differentCategory'],
      workflow: {
        phase: 'matched',
        attemptsRemaining: 2,
        timeline: [{ kind: 'matched', at: 1 }],
      },
    },
    {
      ...sampleMatch,
      reportType: 'found',
      workflow: {
        phase: 'matched',
        attemptsRemaining: 2,
        timeline: [{ kind: 'matched', at: 1 }],
      },
    },
    {
      ...sampleMatch,
      workflow: {
        phase: 'verifying',
        attemptsRemaining: 1,
        timeline: [{ kind: 'matched', at: 1 }],
      },
    },
    {
      ...sampleMatch,
      reportType: 'found',
      workflow: {
        phase: 'verifying',
        attemptsRemaining: 2,
        timeline: [{ kind: 'questions', at: 1 }],
      },
    },
    {
      ...sampleMatch,
      workflow: {
        phase: 'manual_review',
        attemptsRemaining: 0,
        timeline: [{ kind: 'review', at: 1 }],
      },
    },
    {
      ...sampleMatch,
      workflow: {
        phase: 'closed',
        attemptsRemaining: 0,
        timeline: [{ kind: 'review_rejected', at: 1 }],
      },
    },
    {
      ...sampleMatch,
      workflow: {
        phase: 'closed',
        attemptsRemaining: 2,
        timeline: [{ kind: 'closed', at: 1 }],
      },
    },
    {
      ...sampleMatch,
      workflow: {
        phase: 'verified',
        attemptsRemaining: 2,
        handoverCode: '123456',
        expiresAt: 1_700_086_400_000,
        handoverExpired: false,
        timeline: [{ kind: 'verified', at: 1 }],
      },
    },
    {
      ...sampleMatch,
      reportType: 'found',
      workflow: {
        phase: 'verified',
        attemptsRemaining: 2,
        handoverExpired: false,
        timeline: [{ kind: 'verified', at: 1 }],
      },
    },
    {
      ...sampleMatch,
      workflow: {
        phase: 'verified',
        attemptsRemaining: 2,
        handoverExpired: true,
        timeline: [{ kind: 'verified', at: 1 }],
      },
    },
    {
      ...sampleMatch,
      workflow: {
        phase: 'returned',
        attemptsRemaining: 2,
        timeline: [{ kind: 'returned', at: 1 }],
      },
    },
  ];
  for (const item of phaseSamples) {
    const html = renderToStaticMarkup(
      <CaseFile match={item} onAction={async () => {}} />,
    );
    expect(html).toContain('Match evidence');
  }

  const sessionUnlockHtml = renderToStaticMarkup(
    <AdminUnlock
      loading={false}
      session={{ uid: 'admin-uid-123' } as never}
      hasError={false}
      onUnlock={async () => {}}
      onShowSetupId={async () => {}}
    />,
  );
  expect(sessionUnlockHtml).toContain('admin-uid-123');

  const emptyReviewCardHtml = renderToStaticMarkup(
    <ReviewCard
      item={{
        id: 'case-empty',
        createdAt: 1_700_000_000_000,
        score: 0.72,
        attempts: 0,
        lostDescription: '',
        foundDescription: '',
        foundPrivateDetails: [],
      }}
      onDecision={async () => {}}
    />,
  );
  expect(emptyReviewCardHtml).toContain('No clues were recorded.');
});

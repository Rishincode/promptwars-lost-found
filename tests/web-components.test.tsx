import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';

import type { CaseFile as CaseFileData } from '../domain/contracts.js';
import { AdminUnlock } from '../web/src/admin-unlock.js';
import Admin from '../web/src/admin.js';
import { App } from '../web/src/app.js';
import { CaseFile } from '../web/src/case-file.js';
import { CaseWorkflow } from '../web/src/case-workflow.js';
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
});

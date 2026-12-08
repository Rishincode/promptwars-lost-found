import {
  absentFeatures,
  maxPhotoBytes,
  photoTypes,
} from '../../domain/contracts.js';
import type {
  AbsentFeature,
  ReportSubmission,
  ReportType,
} from '../../domain/contracts.js';
import { futureReportMessage } from '../../domain/report-time.js';

export type ReportField =
  'description' | 'location' | 'date' | 'time' | 'photo';

export type ReportBuildResult =
  | {
      ok: true;
      report: Omit<ReportSubmission, 'photo'>;
      photo?: File | undefined;
    }
  | { ok: false; field: ReportField; message: string };

export function buildReportPayload(
  data: FormData,
  type: ReportType,
  submissionId: string,
  now = Date.now(),
): ReportBuildResult {
  const description = String(data.get('description') ?? '').trim();
  if (!description) {
    return {
      ok: false,
      field: 'description',
      message: 'Enter a description of the item.',
    };
  }
  const location = String(data.get('location') ?? '').trim();
  if (!location) {
    return {
      ok: false,
      field: 'location',
      message: 'Enter where the item was lost or found.',
    };
  }
  const datePart = String(data.get('date') ?? '');
  const timePart = String(data.get('time') ?? '');
  const date = new Date(`${datePart}T${timePart}:00`);
  if (!datePart || !Number.isFinite(date.getTime())) {
    return {
      ok: false,
      field: !datePart ? 'date' : 'time',
      message: 'Enter a valid date and time.',
    };
  }
  if (date.getTime() > now) {
    return { ok: false, field: 'date', message: futureReportMessage };
  }

  const upload = data.get('photo');
  const photo = upload instanceof File && upload.size > 0 ? upload : undefined;
  if (photo) {
    if (
      photo.size > maxPhotoBytes ||
      !photoTypes.some((mimeType) => mimeType === photo.type)
    ) {
      return {
        ok: false,
        field: 'photo',
        message: 'Choose a JPEG, PNG or WebP photo up to 4 MB.',
      };
    }
  } else if (type === 'found') {
    return {
      ok: false,
      field: 'photo',
      message: 'Add a photo for a found report.',
    };
  }

  const report: Omit<ReportSubmission, 'photo'> = {
    submissionId,
    type,
    description,
    location,
    occurredAt: date.toISOString(),
  };
  if (type === 'found') {
    const clueOne = String(data.get('privateClueOne') ?? '').trim();
    const clueTwo = String(data.get('privateClueTwo') ?? '').trim();
    const privateClues = [clueOne, clueTwo].filter(Boolean);
    if (privateClues.length) report.privateClues = privateClues;
    const absent = data.get('absentFeature');
    if (
      typeof absent === 'string' &&
      absentFeatures.some((feature) => feature === absent)
    ) {
      report.absentFeature = absent as AbsentFeature;
    }
  }
  return { ok: true, report, photo };
}

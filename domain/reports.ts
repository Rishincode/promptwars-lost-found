import { z } from 'zod';
import { futureReportMessage } from './report-time.js';

import {
  absentFeatures,
  maxPhotoBytes,
  photoTypes,
  reportTypes,
} from './contracts.js';
import type { ReportType } from './contracts.js';

export const categories = [
  'bag',
  'clothing',
  'document',
  'electronics',
  'eyewear',
  'jewelry',
  'keys',
  'sports equipment',
  'umbrella',
  'wallet',
  'other',
  'unknown',
] as const;

export const intakeSchema = z.strictObject({
  category: z.enum(categories),
  colour: z.string().trim().min(1).max(100).nullable(),
  brand: z.string().trim().min(1).max(120).nullable(),
  publicDetails: z.array(z.string().trim().min(1).max(240)).max(8),
  privateDetails: z.array(z.string().trim().min(1).max(240)).max(8),
});

export const reportSchema = z
  .strictObject({
    submissionId: z.uuidv4(),
    type: z.enum(reportTypes),
    description: z.string().trim().min(1).max(1500),
    location: z.string().trim().min(1).max(160),
    occurredAt: z.iso
      .datetime()
      .refine(
        (timestamp) => Date.parse(timestamp) <= Date.now(),
        futureReportMessage,
      ),
    verificationClues: z.string().trim().min(1).max(600).optional(),
    privateClues: z.array(z.string().trim().min(1).max(200)).max(2).optional(),
    absentFeature: z.enum(absentFeatures).optional(),
    photo: z
      .strictObject({
        mimeType: z.enum(photoTypes),
        data: z
          .base64()
          .min(4)
          .max(Math.ceil(maxPhotoBytes / 3) * 4),
      })
      .optional(),
  })
  .refine((report) => report.type === 'lost' || report.photo !== undefined, {
    path: ['photo'],
    message: 'Add a photo for a found report.',
  })
  .refine(
    (report) =>
      report.type === 'found' ||
      (report.verificationClues === undefined &&
        report.privateClues === undefined &&
        report.absentFeature === undefined),
    {
      path: ['verificationClues'],
      message: 'Only found reports can include private verification clues.',
    },
  );

export type IntakeDetails = z.infer<typeof intakeSchema>;
export type ReportInput = z.infer<typeof reportSchema>;

export interface MatchCandidate {
  id: string;
  ownerId: string;
  type: ReportType;
  category: IntakeDetails['category'];
  location: string;
  occurredAt: number;
  embedding: readonly number[];
}

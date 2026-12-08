import type { CaseWorkflowView } from './workflow.js';

export const reportTypes = ['lost', 'found'] as const;
export type ReportType = (typeof reportTypes)[number];

export const photoTypes = ['image/jpeg', 'image/png', 'image/webp'] as const;
export type PhotoType = (typeof photoTypes)[number];
export const maxPhotoBytes = 4 * 1024 * 1024;

export const scoreWeights = {
  similarity: 50,
  location: 20,
  time: 15,
  category: 15,
} as const;
export const matchThreshold = 0.7;

export type ScoreBreakdown = Record<keyof typeof scoreWeights, number>;

export const evidenceText = {
  similarItem: 'The descriptions and available photo details are similar.',
  differentItem:
    'The descriptions and available photo details have limited similarity.',
  sameLocation: 'The reported locations match.',
  relatedLocation: 'The reported locations share some words.',
  differentLocation: 'The reported locations have no words in common.',
  closeInTime: 'The reported times are within one day of each other.',
  apartInTime: 'The reported times are more than one day apart.',
  foundBeforeLost:
    'The recorded found time is earlier than the recorded lost time.',
  sameCategory: 'Both reports identify the same item category.',
  differentCategory: 'The reports identify different item categories.',
  unknownCategory: 'An item category could not be confirmed for both reports.',
} as const;

export type Evidence = keyof typeof evidenceText;

export interface MatchScore {
  score: number;
  breakdown: ScoreBreakdown;
  evidenceFor: Evidence[];
  evidenceAgainst: Evidence[];
}

export interface CaseFile extends MatchScore {
  id: string;
  reportType: ReportType;
  workflow?: CaseWorkflowView;
}

export interface CasePage {
  cases: CaseFile[];
  nextCursor: string | null;
}

export const absentFeatures = [
  'combination lock',
  'luggage tag',
  'shoulder strap',
  'zipper',
  'keychain clip',
  'charger',
  'protective case',
  'rain cover',
  'lining pocket',
  'engraving',
  'magnetic clasp',
] as const;
export type AbsentFeature = (typeof absentFeatures)[number];

export interface ReportSubmission {
  submissionId: string;
  type: ReportType;
  description: string;
  location: string;
  occurredAt: string;
  verificationClues?: string;
  privateClues?: string[];
  absentFeature?: AbsentFeature;
  photo?: { mimeType: PhotoType; data: string };
}

export interface ReportReceipt {
  reportId: string;
  matchCount: number;
}

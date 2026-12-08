export const workflowPhases = [
  'matched',
  'verifying',
  'manual_review',
  'verified',
  'returned',
  'closed',
] as const;
export type WorkflowPhase = (typeof workflowPhases)[number];

export const timelineLabels = {
  intake: 'Intake agent processed the reports',
  matched: 'Matching agent found a potential match',
  questions: 'Verification agent prepared three questions',
  retry: 'Verification agent recorded an unsuccessful attempt',
  review: 'Case sent to manual review',
  review_approved:
    'Administrator approved the review and issued a handover code',
  review_rejected: 'Administrator declined the review and closed the case',
  verified: 'Verification passed and handover code issued',
  returned: 'Finder confirmed the return',
  closed: 'Case closed because an item was reserved for another match',
} as const;

export type TimelineKind = keyof typeof timelineLabels;
export interface TimelineEvent {
  kind: TimelineKind;
  at: number;
}

export interface CaseWorkflowView {
  phase: WorkflowPhase;
  attemptsRemaining: number;
  timeline: TimelineEvent[];
  questions?: string[];
  handoverCode?: string;
  expiresAt?: number;
  handoverExpired?: boolean;
}

export type WorkflowAction =
  | { action: 'prepare' }
  | { action: 'answer'; attempt: number; answers: [string, string, string] }
  | { action: 'return'; code: string };

export interface DemoCase {
  id: string;
  claimant: import('./contracts.js').CaseFile;
  finder: import('./contracts.js').CaseFile;
}

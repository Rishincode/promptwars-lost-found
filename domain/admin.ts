export interface ReviewItem {
  id: string;
  createdAt: number;
  score: number;
  attempts: number;
  lostDescription: string;
  foundDescription: string;
  foundPrivateDetails: string[];
}

export interface ReviewPage {
  cases: ReviewItem[];
  nextCursor: string | null;
}
export interface ReviewDecision {
  decision: 'approve' | 'reject';
  reason: string;
}

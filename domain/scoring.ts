import { matchThreshold, scoreWeights } from './contracts.js';
import type { Evidence, MatchScore, ScoreBreakdown } from './contracts.js';
import type { MatchCandidate } from './reports.js';

const hourMs = 60 * 60 * 1000;
const dayMs = 24 * hourMs;
const roughTimeGraceMs = 2 * hourMs;
const earlyCutoffMs = 6 * hourMs;

export function cosineSimilarity(
  left: readonly number[],
  right: readonly number[],
): number {
  if (left.length !== right.length) return 0;

  let dot = 0;
  let leftSquared = 0;
  let rightSquared = 0;
  for (const [index, a] of left.entries()) {
    const b = right[index] ?? 0;
    dot += a * b;
    leftSquared += a * a;
    rightSquared += b * b;
  }

  const cosine = dot / Math.sqrt(leftSquared * rightSquared);
  return Number.isFinite(cosine) ? Math.max(0, Math.min(1, cosine)) : 0;
}

export function locationSimilarity(left: string, right: string): number {
  const leftWords = new Set(
    left
      .normalize('NFKC')
      .toLowerCase()
      .match(/[\p{L}\p{N}\p{M}]+/gu),
  );
  const rightWords = new Set(
    right
      .normalize('NFKC')
      .toLowerCase()
      .match(/[\p{L}\p{N}\p{M}]+/gu),
  );
  const union = new Set([...leftWords, ...rightWords]);
  const shared = leftWords.size + rightWords.size - union.size;
  return union.size === 0 ? 0 : shared / union.size;
}

export function timeSimilarity(lostAt: number, foundAt: number): number {
  if (!Number.isFinite(lostAt) || !Number.isFinite(foundAt)) return 0;
  const difference = foundAt - lostAt;
  if (difference >= 0) return Math.max(0, 1 - difference / (7 * dayMs));

  const early = -difference;
  const base = Math.max(0, 1 - early / (7 * dayMs));
  if (early <= roughTimeGraceMs) return base;
  if (early >= earlyCutoffMs) return 0;
  const penalty =
    1 - (early - roughTimeGraceMs) / (earlyCutoffMs - roughTimeGraceMs);
  return base * penalty;
}

export function weightedScore({
  similarity,
  location,
  time,
  category,
}: ScoreBreakdown): number {
  return (
    (scoreWeights.similarity * similarity +
      scoreWeights.location * location +
      scoreWeights.time * time +
      scoreWeights.category * category) /
    100
  );
}

export function isMatch(score: number): boolean {
  return score >= matchThreshold;
}

export function scorePair(
  lost: MatchCandidate,
  found: MatchCandidate,
): MatchScore {
  const categoryKnown =
    lost.category !== 'unknown' &&
    found.category !== 'unknown' &&
    lost.category !== 'other' &&
    found.category !== 'other';
  const breakdown: ScoreBreakdown = {
    similarity: cosineSimilarity(lost.embedding, found.embedding),
    location: locationSimilarity(lost.location, found.location),
    time: timeSimilarity(lost.occurredAt, found.occurredAt),
    category: Number(categoryKnown && lost.category === found.category),
  };

  const evidenceFor: Evidence[] = [];
  const evidenceAgainst: Evidence[] = [];

  if (breakdown.similarity >= 0.7) evidenceFor.push('similarItem');
  else evidenceAgainst.push('differentItem');

  if (breakdown.location === 1) evidenceFor.push('sameLocation');
  else if (breakdown.location > 0) evidenceFor.push('relatedLocation');
  else evidenceAgainst.push('differentLocation');

  if (Math.abs(lost.occurredAt - found.occurredAt) <= dayMs)
    evidenceFor.push('closeInTime');
  else evidenceAgainst.push('apartInTime');
  if (found.occurredAt < lost.occurredAt - roughTimeGraceMs)
    evidenceAgainst.push('foundBeforeLost');

  if (breakdown.category === 1) evidenceFor.push('sameCategory');
  else
    evidenceAgainst.push(
      categoryKnown ? 'differentCategory' : 'unknownCategory',
    );

  return {
    score: weightedScore(breakdown),
    breakdown,
    evidenceFor,
    evidenceAgainst,
  };
}

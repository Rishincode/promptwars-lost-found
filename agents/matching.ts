import type { MatchScore } from '../domain/contracts.js';
import type { MatchCandidate } from '../domain/reports.js';
import { isMatch, scorePair } from '../domain/scoring.js';

export interface ProposedMatch extends MatchScore {
  lostId: string;
  foundId: string;
  lostOwnerId: string;
  foundOwnerId: string;
}

export function findMatches(
  report: MatchCandidate,
  candidates: Iterable<MatchCandidate>,
): ProposedMatch[] {
  const matches: ProposedMatch[] = [];

  for (const candidate of candidates) {
    if (report.type === candidate.type) continue;

    const [lost, found] =
      report.type === 'lost' ? [report, candidate] : [candidate, report];
    const score = scorePair(lost, found);
    if (isMatch(score.score)) {
      matches.push({
        lostId: lost.id,
        foundId: found.id,
        lostOwnerId: lost.ownerId,
        foundOwnerId: found.ownerId,
        ...score,
      });
    }
  }

  return matches;
}

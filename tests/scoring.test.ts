import assert from 'node:assert/strict';
import { test } from 'vitest';

import { findMatches } from '../agents/matching.js';
import type { MatchCandidate } from '../domain/reports.js';
import {
  cosineSimilarity,
  isMatch,
  locationSimilarity,
  scorePair,
  timeSimilarity,
  weightedScore,
} from '../domain/scoring.js';

const day = 86_400_000;
const lost: MatchCandidate = {
  id: 'lost-1',
  ownerId: 'first',
  type: 'lost',
  category: 'bag',
  location: 'Main Library',
  occurredAt: 10 * day,
  embedding: [1, 0],
};
const found: MatchCandidate = {
  ...lost,
  id: 'found-1',
  ownerId: 'second',
  type: 'found',
};

test('uses the requested weights and includes exactly 0.70', () => {
  assert.equal(
    weightedScore({ similarity: 1, location: 0, time: 0, category: 0 }),
    0.5,
  );
  assert.equal(
    weightedScore({ similarity: 0, location: 1, time: 0, category: 0 }),
    0.2,
  );
  assert.equal(
    weightedScore({ similarity: 0, location: 0, time: 1, category: 0 }),
    0.15,
  );
  assert.equal(
    weightedScore({ similarity: 0, location: 0, time: 0, category: 1 }),
    0.15,
  );
  assert.equal(
    weightedScore({ similarity: 1, location: 1, time: 0, category: 0 }),
    0.7,
  );
  assert.equal(isMatch(0.7), true);
  assert.equal(isMatch(0.69999), false);
});

test('normalizes location words and handles dissimilar and unusable vectors', () => {
  assert.equal(locationSimilarity('MAIN, Library!', 'library main'), 1);
  assert.equal(locationSimilarity('Main Library', 'Library Entrance'), 1 / 3);
  assert.equal(locationSimilarity('लाइब्रेरी गेट', 'लाइब्रेरी'), 0.5);
  assert.equal(locationSimilarity('  ', '-'), 0);
  assert.equal(cosineSimilarity([1, 0], [0, 2]), 0);
  assert.equal(cosineSimilarity([1, 0], [-1, 0]), 0);
  assert.equal(cosineSimilarity([1], [0, 2]), 0);
  assert.equal(cosineSimilarity([0], [0]), 0);
  assert.equal(timeSimilarity(10 * day, 10 * day), 1);
  assert.equal(timeSimilarity(10 * day, 17 * day), 0);
  const hour = 60 * 60 * 1000;
  assert.ok(timeSimilarity(10 * day, 10 * day - hour) > 0.99);
  assert.ok(timeSimilarity(10 * day, 10 * day - 4 * hour) < 0.5);
  assert.equal(timeSimilarity(10 * day, 10 * day - 6 * hour), 0);
});

test('only returns qualifying opposite reports and records conflicting evidence independently', () => {
  const conflict = { ...found, occurredAt: lost.occurredAt - 2 * day };
  const score = scorePair(lost, conflict);
  assert.equal(score.breakdown.time, 0);
  assert.deepEqual(score.evidenceFor, [
    'similarItem',
    'sameLocation',
    'sameCategory',
  ]);
  assert.deepEqual(score.evidenceAgainst, ['apartInTime', 'foundBeforeLost']);
  const roughTimeScore = scorePair(lost, {
    ...found,
    occurredAt: lost.occurredAt - 60 * 60 * 1000,
  });
  assert.ok(roughTimeScore.breakdown.time > 0.99);
  assert.deepEqual(roughTimeScore.evidenceAgainst, []);
  const borderlineLost: MatchCandidate = {
    ...lost,
    category: 'other',
    embedding: [0.8, 0.6],
  };
  const borderlineEarlier = scorePair(borderlineLost, {
    ...found,
    category: 'other',
    occurredAt: lost.occurredAt - 2 * day,
    embedding: [1, 0],
  });
  assert.equal(isMatch(borderlineEarlier.score), false);
  assert.equal(
    scorePair(lost, { ...found, category: 'unknown' }).breakdown.category,
    0,
  );

  const matches = findMatches(lost, [
    lost,
    { ...found, embedding: [0, 1] },
    conflict,
  ]);
  assert.equal(matches.length, 1);
  assert.equal(matches[0]?.foundId, found.id);
  assert.deepEqual(findMatches(conflict, [lost]), matches);
});

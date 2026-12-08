import type { ReportType } from '../domain/contracts.js';
import type { StoredCase } from './reports.js';

export function caseParticipant(
  entry: StoredCase | undefined,
  owner: string,
): ReportType | undefined {
  if (
    !entry ||
    entry.participantIds.length !== 2 ||
    entry.participantIds[0] === entry.participantIds[1] ||
    !entry.participantIds.includes(entry.lostOwnerId) ||
    !entry.participantIds.includes(owner)
  )
    return undefined;
  return owner === entry.lostOwnerId ? 'lost' : 'found';
}

interface CaseItem {
  get(field: string): unknown;
}

export function caseItemsMatch(
  entry: StoredCase,
  lost: CaseItem | undefined,
  found: CaseItem | undefined,
) {
  const foundOwner = found?.get('ownerId');
  return (
    lost?.get('type') === 'lost' &&
    lost.get('ownerId') === entry.lostOwnerId &&
    found?.get('type') === 'found' &&
    typeof foundOwner === 'string' &&
    caseParticipant(entry, foundOwner) === 'found'
  );
}

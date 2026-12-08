import { createHash } from 'node:crypto';
import { Timestamp } from '@google-cloud/firestore';
import type { Firestore, Transaction } from '@google-cloud/firestore';
import { WorkflowError } from '../agents/orchestrator.js';

export async function checkQuota(
  database: Firestore,
  transaction: Transaction,
  scope: 'intake' | 'verification' | 'admin-pin',
  uid: string,
  now: number,
) {
  const window = Math.floor(now / 60_000);
  const key = createHash('sha256')
    .update(JSON.stringify([scope, uid]))
    .digest('hex');
  const reference = database.collection('quotas').doc(key);
  const previous = await transaction.get(reference);
  const count =
    previous.get('window') === window ? Number(previous.get('count')) : 0;
  if (count >= 5)
    throw new WorkflowError('Too many requests. Try again shortly.', 429);
  return () =>
    transaction.set(reference, {
      window,
      count: count + 1,
      expiresAt: Timestamp.fromMillis(now + 86_400_000),
    });
}

import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { WorkflowError } from '../agents/orchestrator.js';

const unlockDuration = 15 * 60_000;

export function createAdminPinGate(
  secret: Buffer,
  pin: string,
  countAttempt: (ownerId: string) => Promise<void>,
  clock = Date.now,
) {
  const hash = (value: string) => createHash('sha256').update(value).digest();
  const expectedPin = hash(pin);
  const key = createHmac('sha256', secret)
    .update(JSON.stringify(['admin-review-pin', pin]))
    .digest();
  const signature = (ownerId: string, expiresAt: number) =>
    createHmac('sha256', key)
      .update(JSON.stringify([ownerId, expiresAt]))
      .digest();

  return {
    async unlock(ownerId: string, submitted: string) {
      await countAttempt(ownerId);
      if (!timingSafeEqual(expectedPin, hash(submitted)))
        throw new WorkflowError('Incorrect administrator PIN.', 403);
      const expiresAt = clock() + unlockDuration;
      return {
        token: `${expiresAt}.${signature(ownerId, expiresAt).toString('hex')}`,
        expiresAt,
      };
    },
    allows(ownerId: string, token = '') {
      const match = /^(\d{1,15})\.([a-f0-9]{64})$/.exec(token);
      if (!match?.[1] || !match[2]) return false;
      const expiresAt = Number(match[1]);
      if (expiresAt <= clock()) return false;
      return timingSafeEqual(
        signature(ownerId, expiresAt),
        Buffer.from(match[2], 'hex'),
      );
    },
  };
}

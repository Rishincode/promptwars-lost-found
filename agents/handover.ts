import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export interface Handover {
  nonce: string;
  digest: string;
  expiresAt: number;
  attempts: number;
}

export function createHandoverAgent(key: Buffer) {
  function hmac(purpose: string, id: string, nonce: string, code = '') {
    return createHmac('sha256', key)
      .update(JSON.stringify([purpose, id, nonce, code]))
      .digest();
  }
  function codeFor(id: string, nonce: string) {
    return (hmac('code', id, nonce).readUInt32BE() % 1_000_000)
      .toString()
      .padStart(6, '0');
  }
  return {
    issue(id: string, at: number): Handover {
      const nonce = randomBytes(24).toString('hex');
      return {
        nonce,
        digest: hmac('verify', id, nonce, codeFor(id, nonce)).toString('hex'),
        expiresAt: at + 86_400_000,
        attempts: 0,
      };
    },
    reveal(id: string, handover: Handover) {
      return codeFor(id, handover.nonce);
    },
    matches(id: string, handover: Handover, code: string) {
      return timingSafeEqual(
        hmac('verify', id, handover.nonce, code),
        Buffer.from(handover.digest, 'hex'),
      );
    },
  };
}

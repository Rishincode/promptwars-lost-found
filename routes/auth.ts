import type { RequestHandler } from 'express';

export interface Session {
  uid: string;
  admin: boolean;
}
export type VerifyToken = (token: string) => Promise<Session>;
type SessionHandler = RequestHandler<
  Record<string, string | string[]>,
  unknown,
  unknown,
  unknown,
  { ownerId: string; admin: boolean }
>;

export function requireSession(verify: VerifyToken): SessionHandler {
  return async (request, response, next) => {
    const token = request
      .get('authorization')
      ?.match(/^Bearer ([\w.-]{1,4096})$/i)?.[1];
    if (token) {
      try {
        const session = await verify(token);
        if (session.uid) {
          response.locals.ownerId = session.uid;
          response.locals.admin = session.admin === true;
          next();
          return;
        }
      } catch {
        // Verification errors can include credentials or internal details.
      }
    }
    response.set('WWW-Authenticate', 'Bearer');
    response.status(401).json({
      error: 'Your session could not be verified. Reload and try again.',
    });
  };
}

import type { Request, RequestHandler } from 'express';

export function clientKey(_locals: Record<string, unknown>, request: Request) {
  return request.ip || request.socket.remoteAddress || 'unknown';
}

export function rateLimit(
  limit: number,
  key: (
    locals: Record<string, unknown>,
    request: Request,
  ) => string = clientKey,
): RequestHandler {
  const counters = new Map<string, number>();
  const minute = 60_000;
  let window = -1;

  return (request, response, next) => {
    const now = Date.now();
    const current = Math.floor(now / minute);
    if (current !== window) {
      counters.clear();
      window = current;
    }
    const id = key(response.locals, request);
    const count = counters.get(id) ?? 0;
    if (count >= limit || (count === 0 && counters.size >= 2000)) {
      response.set(
        'Retry-After',
        String(Math.ceil((minute - (now % minute)) / 1000)),
      );
      response
        .status(429)
        .json({ error: 'Too many requests. Try again shortly.' });
      return;
    }
    counters.set(id, count + 1);
    next();
  };
}

import type { ErrorRequestHandler } from 'express';
import { WorkflowError } from '../agents/orchestrator.js';

export const apiErrors: ErrorRequestHandler = (
  error: unknown,
  request,
  response,
  next,
) => {
  if (response.headersSent) {
    next(error);
    return;
  }
  if (error instanceof WorkflowError) {
    if (error.status === 429) response.set('Retry-After', '60');
    response.status(error.status).json({ error: error.message });
    return;
  }
  const type =
    error && typeof error === 'object' && 'type' in error
      ? error.type
      : undefined;
  if (type === 'entity.too.large') {
    response.status(413).json({ error: 'The request is too large.' });
    return;
  }
  if (type === 'encoding.unsupported' || type === 'charset.unsupported') {
    response
      .status(415)
      .json({ error: 'Use an uncompressed UTF-8 JSON request.' });
    return;
  }
  if (
    type === 'entity.parse.failed' ||
    type === 'request.size.invalid' ||
    type === 'request.aborted'
  ) {
    response.status(400).json({ error: 'The request could not be read.' });
    return;
  }
  console.error(
    JSON.stringify({
      severity: 'ERROR',
      message: 'API operation failed',
      method: request.method,
    }),
  );
  response.status(503).json({
    error: 'The service could not finish this request. Try again shortly.',
  });
};

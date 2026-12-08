import { resolve } from 'node:path';

import express from 'express';
import compression from 'compression';
import helmet from 'helmet';

import { healthRouter } from '../routes/health.js';
import { demoRouter } from '../routes/demo.js';
import { reportsRouter } from '../routes/reports.js';
import type { ReportsApi } from '../routes/reports.js';
import { apiErrors } from '../routes/api-errors.js';
import { clientKey, rateLimit } from '../routes/rate-limit.js';
import { adminRouter } from '../routes/admin.js';

export function createApp(reports?: ReportsApi) {
  const app = express();
  app.set('trust proxy', 1);

  app.use(
    helmet({
      referrerPolicy: { policy: 'no-referrer' },
      contentSecurityPolicy: {
        directives: {
          baseUri: ["'none'"],
          frameAncestors: ["'none'"],
          objectSrc: ["'none'"],
          fontSrc: ["'self'"],
          styleSrc: ["'self'"],
          styleSrcAttr: ["'none'"],
          connectSrc: [
            "'self'",
            'https://identitytoolkit.googleapis.com',
            'https://securetoken.googleapis.com',
          ],
        },
      },
    }),
  );
  app.use(healthRouter);
  app.use(
    '/api',
    (request, response, next) => {
      response.set('Cache-Control', 'no-store');
      if (
        request.get('Sec-Fetch-Site') === 'cross-site' &&
        !['GET', 'HEAD', 'OPTIONS'].includes(request.method)
      ) {
        response
          .status(403)
          .json({ error: 'Open the app to make this request.' });
        return;
      }
      next();
    },
    rateLimit(360, clientKey),
  );
  app.use('/api/demo', demoRouter());
  app.use('/api/admin', adminRouter(reports));
  app.use('/api', reportsRouter(reports));
  app.use('/api', (_request, response) => {
    response.status(404).json({ error: 'Not found' });
  });
  app.use('/api', apiErrors);
  app.use(compression());
  app.use(
    '/assets',
    express.static(resolve('dist/web/assets'), {
      dotfiles: 'deny',
      immutable: true,
      maxAge: '1y',
      index: false,
      redirect: false,
    }),
  );
  app.use(
    express.static(resolve('dist/web'), {
      dotfiles: 'deny',
      setHeaders: (response) => response.setHeader('Cache-Control', 'no-cache'),
    }),
  );
  app.get('/admin', (_request, response) =>
    response.sendFile(resolve('dist/web/index.html'), {
      cacheControl: false,
      headers: { 'Cache-Control': 'no-cache' },
    }),
  );
  app.use((_request, response) => {
    response.status(404).json({ error: 'Not found' });
  });

  return app;
}

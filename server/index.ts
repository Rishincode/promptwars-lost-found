import { createApp } from './app.js';
import { configureReports } from '../services/cloud.js';

const port = Number(process.env.PORT ?? '8080');

if (!Number.isInteger(port) || port < 1 || port > 65_535) {
  throw new Error('PORT must be an integer between 1 and 65535');
}

const server = createApp(configureReports(process.env)).listen(
  port,
  '0.0.0.0',
  () => {
    console.log(
      JSON.stringify({
        severity: 'INFO',
        message: 'HTTP server listening',
        port,
      }),
    );
  },
);

process.once('SIGTERM', () => server.close());

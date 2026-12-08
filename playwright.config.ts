import { defineConfig, devices } from '@playwright/test';

const port = 43179;
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: './e2e',
  workers: 1,
  use: { ...devices['Desktop Chrome'], baseURL, trace: 'retain-on-failure' },
  webServer: {
    command: 'node dist/server/index.js',
    url: `${baseURL}/health`,
    env: { PORT: String(port), GOOGLE_CLOUD_PROJECT: '' },
  },
});

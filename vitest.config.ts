import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.{ts,tsx}'],
    clearMocks: true,
    coverage: {
      include: [
        'agents/**/*.ts',
        'domain/**/*.ts',
        'routes/**/*.ts',
        'services/**/*.ts',
        'server/app.ts',
        'web/src/**/*.{ts,tsx}',
      ],
      exclude: ['web/src/main.tsx'],
      reporter: ['text-summary', 'html'],
      thresholds: {
        '{agents,domain,routes,services,server}/**/*.ts': {
          statements: 88,
          branches: 80,
          functions: 90,
          lines: 90,
        },
        'web/src/api.ts': {
          statements: 90,
          branches: 80,
          functions: 90,
          lines: 90,
        },
        'web/src/report-payload.ts': {
          statements: 90,
          branches: 85,
          functions: 100,
          lines: 90,
        },
        'web/src/**/*.{ts,tsx}': {
          statements: 44,
          branches: 50,
          functions: 44,
          lines: 45,
        },
      },
    },
  },
});

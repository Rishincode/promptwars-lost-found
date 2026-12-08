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
      ],
      reporter: ['text-summary', 'html'],
      thresholds: { statements: 88, branches: 80, functions: 90, lines: 90 },
    },
  },
});

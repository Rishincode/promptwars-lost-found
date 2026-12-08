import { fileURLToPath } from 'node:url';

import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

const workspace = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig(({ mode }) => {
  const { PORT = '8080' } = loadEnv(mode, workspace, 'PORT');
  const server = `http://127.0.0.1:${PORT}`;

  return {
    root: 'web',
    plugins: [react()],
    server: {
      proxy: {
        '/api': server,
        '/health': server,
      },
    },
    build: {
      outDir: '../dist/web',
      emptyOutDir: true,
    },
  };
});

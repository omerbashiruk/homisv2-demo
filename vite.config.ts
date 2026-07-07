import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// `@homis/core` is the shared domain in packages/core. Alias it to the package
// source so Vite (web) and Vitest transpile it as project source rather than a
// pre-bundled node_modules dependency.
const homisCore = fileURLToPath(new URL('./packages/core/src/index.ts', import.meta.url));

export default defineConfig({
  plugins: [react()],
  base: '/homis/',
  resolve: {
    alias: {
      '@homis/core': homisCore,
    },
  },
  server: {
    host: true,
    port: 5173,
  },
  test: {
    include: ['src/**/*.test.ts', 'packages/**/src/**/*.test.ts'],
    environment: 'node',
  },
});

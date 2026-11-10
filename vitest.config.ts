import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// App tests only. The content pipeline has its own vitest config for verify/ and scripts/.
export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    setupFiles: ['src/test/setup.ts'],
    css: false,
    restoreMocks: true,
    testTimeout: 30_000,
    // This machine often runs other builds; fewer workers start more reliably.
    maxWorkers: 2,
    // Worker threads start reliably here; forked processes time out when the box is saturated.
    pool: 'threads',
  },
});

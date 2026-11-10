// Tests for the content pipeline itself: npx vitest run --config scripts/vitest.scripts.config.ts
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['scripts/__tests__/**/*.test.ts'],
    environment: 'node',
    globals: false,
    watch: false,
    testTimeout: 60_000,
    hookTimeout: 120_000,
    cache: false,
  },
});

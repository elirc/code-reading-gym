import { defineConfig } from '@playwright/test';

const PORT = 4317;
const REAL = /real\.spec\.ts$/;

export default defineConfig({
  testDir: './e2e',
  testMatch: /.*\.spec\.ts$/,
  outputDir: 'test-results',
  fullyParallel: true,
  forbidOnly: true,
  retries: 0,
  reporter: [['list']],
  // Generous on purpose: this box often runs other builds at the same time.
  timeout: 120_000,
  expect: { timeout: 10_000 },
  workers: 2,
  use: {
    baseURL: `http://127.0.0.1:${PORT}/`,
    trace: 'retain-on-failure',
  },
  projects: [
    {
      // Fixture data (e2e/fixtures/data), phone.
      name: 'phone',
      testIgnore: REAL,
      use: {
        browserName: 'chromium',
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 2,
        hasTouch: true,
        isMobile: true,
      },
    },
    {
      // Fixture data, desktop.
      name: 'desktop',
      testIgnore: REAL,
      use: { browserName: 'chromium', viewport: { width: 1280, height: 800 } },
    },
    {
      // The REAL compiled library in public/data (copied into dist by the build), nothing mocked.
      // Skips itself with a message when public/data is absent.
      name: 'real',
      testMatch: REAL,
      use: { browserName: 'chromium', viewport: { width: 1280, height: 800 } },
    },
  ],
  webServer: {
    // `npm run build` also compiles and validates the content library. CRG_APP_BUILD_ONLY=1 builds just
    // the app (type-check + bundle) against whatever public/data already holds, for working on the app
    // while content is mid-edit.
    command: `${process.env.CRG_APP_BUILD_ONLY === 'bundle' ? 'npx vite build' : process.env.CRG_APP_BUILD_ONLY ? 'npx tsc -p tsconfig.app.json --noEmit && npx vite build' : 'npm run build'} && npx vite preview --host 127.0.0.1 --port ${PORT} --strictPort`,
    url: `http://127.0.0.1:${PORT}/`,
    reuseExistingServer: false,
    timeout: 600_000,
    stdout: 'ignore',
    stderr: 'pipe',
  },
});

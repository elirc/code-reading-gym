// Vitest config for snippet harnesses (verify/typescript, verify/node, verify/react).
// Used by `npm run verify`, which passes --root, --environment (jsdom for react) and file filters.
// To run one harness by hand (React needs --environment jsdom; the others run in node):
//   CRG_TARGET=original npx vitest run --config scripts/vitest.verify.config.ts verify/node/node-mid-001/
//   CRG_TARGET=original npx vitest run --config scripts/vitest.verify.config.ts --environment jsdom verify/react/react-mid-001/
// Prefer `npm run verify -- --only <id>`: it also extracts the files and runs the sabotage pass.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Harness files are .ts/.tsx/.mjs; JSX uses the automatic runtime (no `import React` needed).
  oxc: { jsx: { runtime: 'automatic', importSource: 'react' } },
  test: {
    include: ['verify/{typescript,node,react}/*/**/*.test.{ts,tsx}'],
    exclude: ['**/node_modules/**'],
    setupFiles: ['./verify/_lib/setup.ts'],
    globals: false,
    watch: false,
    passWithNoTests: false,
    // Generous: harnesses often run while other work loads the machine.
    testTimeout: 30_000,
    hookTimeout: 30_000,
    // Each harness file gets a fresh module graph, so CRG_TARGET-dependent imports never leak.
    isolate: true,
    cache: false,
  },
});

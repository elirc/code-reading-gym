// Vitest setup for every TypeScript / Node / React harness (scripts/vitest.verify.config.ts).
// - Every test must make at least one assertion (expect.hasAssertions), so a test body that only
//   calls the code cannot pass.
// - In jsdom (React harnesses) it registers the jest-dom matchers and unmounts rendered trees
//   after each test.
import { afterEach, beforeEach, expect } from 'vitest';

beforeEach(() => {
  expect.hasAssertions();
});

if (typeof document !== 'undefined') {
  await import('@testing-library/jest-dom/vitest');
  const { cleanup } = await import('@testing-library/react');
  afterEach(() => cleanup());
}

// Vitest setup for every TypeScript / Node / React harness (scripts/vitest.verify.config.ts).
// In jsdom (React harnesses) it registers the jest-dom matchers and unmounts rendered trees
// after each test; in the node environment it does nothing.
import { afterEach } from 'vitest';

if (typeof document !== 'undefined') {
  await import('@testing-library/jest-dom/vitest');
  const { cleanup } = await import('@testing-library/react');
  afterEach(() => cleanup());
}

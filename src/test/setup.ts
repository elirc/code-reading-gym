import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach } from 'vitest';
import { clearDataCacheForTest } from '../lib/data';
import { resetPrefsForTest } from '../lib/prefs';
import { resetSessionForTest } from '../lib/session';
import { resetProgressForTest } from '../progress/state';

// jsdom has no matchMedia. Tests choose the layout through this switch.
export const viewport = { desktop: false, dark: false };

Object.defineProperty(window, 'matchMedia', {
  configurable: true,
  writable: true,
  value: (query: string): MediaQueryList =>
    ({
      media: query,
      get matches() {
        if (query.includes('min-width')) return viewport.desktop;
        if (query.includes('max-width')) return !viewport.desktop; // phone widths
        if (query.includes('prefers-color-scheme: dark')) return viewport.dark;
        return false;
      },
      onchange: null,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => false,
    }) as MediaQueryList,
});

beforeEach(() => {
  viewport.desktop = false;
  viewport.dark = false;
  window.localStorage.clear();
  window.location.hash = '';
  document.title = 'Code Reading Gym';
  resetPrefsForTest();
  resetProgressForTest();
  resetSessionForTest();
  clearDataCacheForTest();
});

afterEach(() => {
  cleanup();
});

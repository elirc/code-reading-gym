// State that lasts for this page load only (not a preference, not progress).
import { useSyncExternalStore } from 'react';

let query = '';
let focusSearch = false;
const listeners = new Set<() => void>();

export const getSearchQuery = () => query;
export function setSearchQuery(q: string): void {
  query = q;
  listeners.forEach((l) => l());
}
export function useSearchQuery(): string {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    getSearchQuery,
    getSearchQuery,
  );
}

/** Set by the "/" shortcut when it has to navigate to Browse first. */
export function requestSearchFocus(): void {
  focusSearch = true;
}
export function takeSearchFocusRequest(): boolean {
  const v = focusSearch;
  focusSearch = false;
  return v;
}

export function resetSessionForTest(): void {
  query = '';
  focusSearch = false;
}

// State that lasts for this page load only (not a preference, not progress).
import { useSyncExternalStore } from 'react';
import type { Filters, Prefs, StatusFilter } from './prefs';

let query = '';
let focusSearch = false;
/** True when the current exercise was opened from a list (Browse or a shared set): only then do the
 * previous / next arrows mean something. Opening from Home or "Next exercise" clears it. */
let fromList = false;
/**
 * A status filter for this visit only, set by links such as "Revisit missed" so Browse opens on
 * "Missed" without changing the learner's saved filters. null = use the saved status filter.
 */
let sessionStatus: StatusFilter[] | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

export const getSearchQuery = () => query;
export function setSearchQuery(q: string): void {
  query = q;
  emit();
}
export function useSearchQuery(): string {
  return useSyncExternalStore(subscribe, getSearchQuery, getSearchQuery);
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

export function setFromList(v: boolean): void {
  fromList = v;
}
export const isFromList = () => fromList;

/** Opens Browse on these statuses for this visit only; null goes back to the saved filter. */
export function setSessionStatus(statuses: StatusFilter[] | null): void {
  sessionStatus = statuses === null ? null : [...new Set(statuses)];
  emit();
}
export const getSessionStatus = () => sessionStatus;
export function useSessionStatus(): StatusFilter[] | null {
  return useSyncExternalStore(subscribe, getSessionStatus, getSessionStatus);
}

/** The filters a list (Browse, and previous / next from it) applies: saved filters, with the session status on top. */
export function browseFilters(prefs: Pick<Prefs, 'filters'>, status: StatusFilter[] | null = sessionStatus): Filters {
  return status === null ? prefs.filters : { ...prefs.filters, statuses: status };
}

export function resetSessionForTest(): void {
  query = '';
  focusSearch = false;
  fromList = false;
  sessionStatus = null;
}

import { useEffect, useRef, useSyncExternalStore } from 'react';

/** Two panes and the side panel need real width: below this the tabbed layout is used. */
export const DESKTOP_QUERY = '(min-width: 1024px)';
/** Below this, wrapping is on by default. */
export const NARROW_QUERY = '(max-width: 767px)';

function mql(query: string): MediaQueryList | null {
  try {
    return typeof window.matchMedia === 'function' ? window.matchMedia(query) : null;
  } catch {
    return null;
  }
}

export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (listener) => {
      const m = mql(query);
      m?.addEventListener?.('change', listener);
      return () => m?.removeEventListener?.('change', listener);
    },
    () => mql(query)?.matches ?? false,
    () => false,
  );
}

export const useIsDesktop = () => useMediaQuery(DESKTOP_QUERY);
export const useIsNarrow = () => useMediaQuery(NARROW_QUERY);

/** True while focus is somewhere the learner is typing, so single-key shortcuts must stay quiet. */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') {
    const type = (target as HTMLInputElement).type;
    return !['checkbox', 'radio', 'button', 'submit', 'reset', 'range'].includes(type);
  }
  return false;
}

export type Shortcuts = Partial<Record<string, () => void>>;

/** Single-key shortcuts on the document. Ignored while typing or with a modifier held. */
export function useShortcuts(shortcuts: Shortcuts): void {
  const ref = useRef(shortcuts);
  ref.current = shortcuts;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      if (isTypingTarget(e.target)) return;
      // Letters match with Shift held or Caps Lock on.
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      const handler = ref.current[key];
      if (!handler) return;
      e.preventDefault();
      handler();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
}

export function useDocumentTitle(title: string): void {
  useEffect(() => {
    document.title = title ? `${title} · Code Reading Gym` : 'Code Reading Gym';
  }, [title]);
}

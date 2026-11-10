import codeTheme from '../code-theme.json';
import type { ThemePref } from './prefs';

export type ResolvedTheme = 'light' | 'dark';

function systemDark(): boolean {
  try {
    return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches;
  } catch {
    return false;
  }
}

export function resolveTheme(pref: ThemePref): ResolvedTheme {
  if (pref === 'light' || pref === 'dark') return pref;
  return systemDark() ? 'dark' : 'light';
}

/**
 * Sets data-theme on <html> and the code-surface colors from src/code-theme.json.
 * The code background is exactly `bg`; every tinted line background is exactly `bgTint`
 * (token colors are contrast-checked against those two values by the content build).
 */
export function applyTheme(pref: ThemePref): ResolvedTheme {
  const theme = resolveTheme(pref);
  const root = document.documentElement;
  root.dataset.theme = theme;
  const c = codeTheme[theme];
  root.style.setProperty('--code-bg', c.bg);
  root.style.setProperty('--code-tint', c.bgTint);
  root.style.setProperty('--code-fg', c.fg);
  root.style.colorScheme = theme;
  return theme;
}

/** Re-applies the theme when the system setting changes (only matters while pref is "system"). */
export function watchSystemTheme(onChange: () => void): () => void {
  try {
    const m = window.matchMedia?.('(prefers-color-scheme: dark)');
    m?.addEventListener?.('change', onChange);
    return () => m?.removeEventListener?.('change', onChange);
  } catch {
    return () => undefined;
  }
}

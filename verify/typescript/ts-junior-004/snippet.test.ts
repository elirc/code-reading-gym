// Clean harness: each reader returns the stored value when it is valid and its default otherwise.
// Expected values are what the snippet does today; the "garbage" cases are the ones a reader
// that cast stored text (`as Theme`) would get wrong.
import { describe, expect, it } from 'vitest';
import { loadTarget } from '../../_lib/target';

const mod = await loadTarget<typeof import('./original')>(import.meta.url);

function storeWith(entries: Record<string, string>) {
  const map = new Map(Object.entries(entries));
  return { getItem: (key: string) => map.get(key) ?? null };
}

const empty = storeWith({});

describe('readTheme', () => {
  it('returns a saved theme', () => {
    expect(mod.readTheme(storeWith({ 'settings.theme': 'dark' }))).toBe('dark');
    expect(mod.readTheme(storeWith({ 'settings.theme': 'light' }))).toBe('light');
  });

  it('falls back to system for a missing or unknown value', () => {
    expect(mod.readTheme(empty)).toBe('system');
    expect(mod.readTheme(storeWith({ 'settings.theme': 'solarized' }))).toBe('system');
    expect(mod.readTheme(storeWith({ 'settings.theme': 'Dark' }))).toBe('system');
    expect(mod.readTheme(storeWith({ 'settings.theme': '' }))).toBe('system');
  });
});

describe('readWeekStart', () => {
  it('returns a saved choice and falls back to monday', () => {
    expect(mod.readWeekStart(storeWith({ 'settings.weekStart': 'sunday' }))).toBe('sunday');
    expect(mod.readWeekStart(storeWith({ 'settings.weekStart': 'saturday' }))).toBe('monday');
    expect(mod.readWeekStart(empty)).toBe('monday');
  });

  it('reads its own key, not the theme key', () => {
    expect(mod.readWeekStart(storeWith({ 'settings.theme': 'sunday' }))).toBe('monday');
  });
});

describe('readReduceMotion', () => {
  it('is true only for the stored string "true"', () => {
    expect(mod.readReduceMotion(storeWith({ 'settings.reduceMotion': 'true' }))).toBe(true);
    expect(mod.readReduceMotion(storeWith({ 'settings.reduceMotion': 'false' }))).toBe(false);
    expect(mod.readReduceMotion(storeWith({ 'settings.reduceMotion': 'yes' }))).toBe(false);
    expect(mod.readReduceMotion(empty)).toBe(false);
  });
});

describe('getFontScale', () => {
  it('returns a saved scale inside the allowed range, bounds included', () => {
    expect(mod.getFontScale(storeWith({ 'settings.fontScale': '1.25' }))).toBe(1.25);
    expect(mod.getFontScale(storeWith({ 'settings.fontScale': '0.8' }))).toBe(0.8);
    expect(mod.getFontScale(storeWith({ 'settings.fontScale': '1.6' }))).toBe(1.6);
  });

  it('falls back to 1 for a missing, empty, unparsable or out-of-range value', () => {
    for (const saved of ['', 'big', 'NaN', '0', '0.79', '1.61', '10', '-1', 'Infinity']) {
      expect(mod.getFontScale(storeWith({ 'settings.fontScale': saved })), saved).toBe(1);
    }
    expect(mod.getFontScale(empty)).toBe(1);
  });
});

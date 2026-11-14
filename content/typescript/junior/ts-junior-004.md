---
id: ts-junior-004
title: Display preferences reader
headline: Every reader narrows stored text to its declared type and falls back on anything else
lang: typescript
level: junior
kind: clean
topic: api-naming
tags: [settings, narrowing, safe-defaults, naming-consistency]
smells: []
refactorings: []
bug_class: null
domain: user-settings
context: Reads the user's display preferences when the web app starts. `store` wraps `localStorage`; the settings screen writes these keys, and values saved by older versions of the app can still be there.
est_minutes: 4
clean_style: nits
path: types-that-lie
notice_first: L11-18
---

## Code

```typescript
export type Theme = 'light' | 'dark' | 'system';
export type WeekStart = 'monday' | 'sunday';

export interface SettingsStore {
  getItem(key: string): string | null;
}

const MIN_FONT_SCALE = 0.8;
const MAX_FONT_SCALE = 1.6;

function readChoice<T extends string>(
  store: SettingsStore,
  key: string,
  choices: readonly T[],
  fallback: T,
): T {
  const saved: string | null = store.getItem(key);
  return choices.find((choice) => choice === saved) ?? fallback;
}

export function readTheme(store: SettingsStore): Theme {
  return readChoice(store, 'settings.theme', ['light', 'dark', 'system'], 'system');
}

export function readWeekStart(store: SettingsStore): WeekStart {
  return readChoice(store, 'settings.weekStart', ['monday', 'sunday'], 'monday');
}

export function readReduceMotion(store: SettingsStore): boolean {
  return store.getItem('settings.reduceMotion') === 'true';
}

export function getFontScale(store: SettingsStore): number {
  const saved = Number.parseFloat(store.getItem('settings.fontScale') ?? '');
  return saved >= MIN_FONT_SCALE && saved <= MAX_FONT_SCALE ? saved : 1;
}
```

## Review

- L11-18 | praise | `find` with an equality test turns the stored string into a `T` without a cast, so a theme saved by an older version, or typed into dev tools, falls back instead of reaching the UI as a `Theme` that does not exist. `store.getItem(key) as Theme` would compile just as well, and the type would lie.
- L17 | nit | The `: string | null` annotation repeats what `getItem` already returns, and line 34 leaves the same job to inference. Dropping it makes the two readers look alike. Not blocking.
- L21-27 | praise | The choices and the fallback are checked against the return type: a typo such as `'sytem'` in either place widens `T`, and the function no longer compiles. The list of valid values cannot drift from the `Theme` union unnoticed.
- L33 | nit | `getFontScale` is the only reader not called `read...`. When every function in a module has the same shape, a different verb sends the next reader looking for a difference, such as caching, that is not there. Rename it to `readFontScale` while it has few callers. Not blocking.
- L34-35 | praise | A missing key becomes `''`, `parseFloat` turns that and any text that does not start with a number into `NaN`, and `NaN` fails both comparisons, so missing and unreadable values reach the default by the same rule. The range check also keeps a stray `10` from blowing up the layout.

## Write-up

### What to notice
The question for any settings reader is what happens to a value this code did not write: a missing key, a value saved by an older version, something hand-edited in storage. Follow each reader with three inputs: `null`, a valid value, and garbage.

`readChoice` returns the matching choice or the fallback, because `find` gives `undefined` for both `null` and `'solarized'`. `readReduceMotion` is true only for `'true'`. `getFontScale` turns a missing key into `''`, and both that and `'big'` parse to `NaN`, which fails the range check. Every path ends in a value of the declared type. That is the main thing to verify, and it holds.

What is left are two small things: a redundant annotation and one function name that breaks the pattern. Neither affects behavior. The right call is to approve and leave both as comments marked non-blocking, so the author can fix them now or in the next change.

### Why it matters
Stored settings outlive the code that wrote them. A reader that casts, `store.getItem('settings.theme') as Theme`, lets a removed theme flow into a `switch` with no case for it, and some users get a broken screen that no one else can reproduce. Here the return types tell the truth: a function that says it returns a `Theme` does.

Holding a pull request over naming has a cost too. Marking nits as nits keeps the review honest about what matters.

### What makes this good
The narrowing is written once, in `readChoice`, and each enum setting is one line that names its key, its choices and its default. The limits have names. The readers take a two-method `SettingsStore` instead of reaching for `localStorage`, so a test can pass a `Map` and server rendering can pass an empty store.

### Takeaways
- Treat stored values as input: check them against the type you return, never cast them into it.
- Follow a reader with a missing value, a valid value and garbage; each should land on a value of the declared type.
- Say which comments are nits. "Approve with nits" is the most common good review outcome.

### Go deeper
- TypeScript Handbook, "Narrowing".
- Google Engineering Practices, "How to write code review comments", on labelling comments such as "Nit:".

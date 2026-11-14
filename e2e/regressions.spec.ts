// Regression tests for the council review findings (review/council/app-spec.md, app-ux.md).
// Each test names the finding it pins down.
import { expect, test, type Page } from '@playwright/test';
import type { IndexFile } from '../src/types';
import { blockFonts, expectNoHorizontalScroll, firstGlyphOffsets, indexFile, isPhone, loadSnippet, mockData, openExercise, overrideIndex, overrideSnippet, pageText, storageText, makeCall, revealNow } from './helpers';

const GOLD = 'py-mid-017';
const LONG = 'node-senior-012';
const PROGRESS_KEY = 'crg.progress.v1';

test.beforeEach(async ({ context }) => {
  await mockData(context);
  await blockFonts(context);
});

const progress = (page: Page) => page.evaluate((k) => JSON.parse(window.localStorage.getItem(k) ?? '{}') as Record<string, Record<string, unknown>>, PROGRESS_KEY);

test.describe('progress model', () => {
  test('spec #1: a second tab cannot wipe what the first tab saved, and the tabs converge', async ({ context, page }) => {
    const tabB = await context.newPage();
    await tabB.goto('./#/browse'); // tab B loads while storage is empty
    await expect(tabB.locator('.rows .row')).toHaveCount(indexFile.snippets.length);

    await openExercise(page, GOLD);
    await revealNow(page);
    await page.getByRole('button', { name: 'Bookmark' }).click();
    await page.getByRole('textbox', { name: 'Your note' }).fill('two flags');
    await page.getByRole('textbox', { name: 'Your note' }).blur();
    await expect.poll(async () => (await progress(page))[GOLD]?.note).toBe('two flags');

    // Tab B follows along without a reload (storage event)...
    await expect(tabB.locator('.rows .row', { hasText: 'Shipping cost calculator' })).toContainText('Revealed');
    // ...and a mere visit there keeps tab A's record.
    await tabB.goto('./#/s/ts-junior-003');
    await expect(tabB.getByRole('region', { name: /^Code:/ })).toBeVisible();
    await expect.poll(async () => Object.keys(await progress(tabB)).sort()).toEqual([GOLD, 'ts-junior-003']);
    expect((await progress(tabB))[GOLD]).toMatchObject({ status: 'revealed', note: 'two flags', bookmarked: true });

    await page.reload();
    await expect(page.getByRole('region', { name: 'Verdict' })).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Your note' })).toHaveValue('two flags');
    await expect(page.getByRole('button', { name: 'Bookmark' })).toHaveAttribute('aria-pressed', 'true');
  });

  test('spec #2: pasting a later "visit" from another device keeps reveal, answers, note and bookmark', async ({ page }) => {
    await openExercise(page, GOLD);
    await page.getByRole('button', { name: 'Questions (3)' }).click();
    await page.getByRole('dialog', { name: 'Questions' }).getByText('Nothing', { exact: true }).click();
    await revealNow(page);
    await page.getByRole('button', { name: 'Bookmark' }).click();
    await page.getByRole('textbox', { name: 'Your note' }).fill('keep me');

    await page.goto('./#/settings');
    const later = new Date(Date.now() + 60_000).toISOString();
    const farFuture = '9999-01-01T00:00:00.000Z';
    await page.getByRole('textbox', { name: 'Paste progress' }).fill(JSON.stringify({ [GOLD]: { status: 'opened', updatedAt: later }, 'ts-junior-003': { status: 'opened', updatedAt: farFuture }, 'zz-not-a-snippet': { status: 'revealed', updatedAt: later }, constructor: { status: 'revealed', updatedAt: later } }));
    await page.getByRole('button', { name: 'Import' }).click();
    await expect(page.getByText(/2 invalid or unknown entries were ignored/)).toBeVisible();
    const stored = await progress(page);
    expect(Object.keys(stored).sort()).toEqual([GOLD, 'ts-junior-003']); // spec #12: unknown ids are dropped
    expect(stored[GOLD]).toMatchObject({ status: 'revealed', note: 'keep me', bookmarked: true, answers: { q1: { value: 1, correct: true } } });
    // A timestamp from the future is clamped to now.
    expect(Date.parse(String(stored['ts-junior-003']?.updatedAt))).toBeLessThanOrEqual(Date.now() + 1000);

    await page.goto(`./#/s/${GOLD}`);
    await expect(page.getByRole('region', { name: 'Verdict' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Reveal review' })).toHaveCount(0);
  });

  test('spec #3: correctness is not in storage or in Copy progress before reveal', async ({ page }) => {
    // No clipboard at all (the normal case in a sandboxed frame): the export text is shown on screen.
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', { configurable: true, get: () => undefined });
      document.execCommand = () => false;
    });
    await openExercise(page, LONG); // a clean trap: "Is there a bug ...?"
    await page.getByRole('button', { name: 'Questions (1)' }).click();
    const panel = page.getByRole('dialog', { name: 'Questions' });
    const seen: string[] = [];
    for (let option = 0; option < 3; option++) {
      await panel.locator('.qoption').nth(option).click();
      const kept = await storageText(page);
      expect(kept).not.toContain('correct');
      seen.push(JSON.stringify((await progress(page))[LONG]?.answers).replace(/"at":"[^"]+"/g, ''));
    }
    // The three stored answers differ only by the chosen option.
    expect(new Set(seen.map((s) => s.replace(/"value":\d/, '"value":N'))).size).toBe(1);

    await panel.locator('.qoption').nth(2).click();
    await page.goto('./#/settings');
    await page.getByRole('button', { name: 'Copy progress' }).click();
    const exportBox = page.getByRole('textbox', { name: 'Progress export text' });
    await expect(exportBox).toBeVisible();
    const exported = await exportBox.inputValue();
    expect(exported).toContain(LONG);
    expect(exported).not.toContain('correct');
    expect(await pageText(page)).not.toContain('"correct"');

    // After reveal the verdict exists, and only then.
    await page.goto(`./#/s/${LONG}`);
    await revealNow(page);
    await expect(page.getByRole('region', { name: 'Verdict' }).getByText('Questions: 1 of 1 correct')).toBeVisible();
    expect((await progress(page))[LONG]).toMatchObject({ answers: { q1: { value: 2, correct: true } } });
  });

  test('spec #4 / #9: the app does not wait for a slow synced store, and merges it when it arrives', async ({ page }) => {
    const remoteDoc = { status: 'revealed', updatedAt: '2026-11-01T10:00:00.000Z', note: 'from the phone', noteAt: '2026-11-01T10:00:00.000Z', bookmarked: true, bookmarkedAt: '2026-11-01T10:00:00.000Z', answers: { q1: { value: 1, correct: true, at: '2026-11-01T10:00:00.000Z' } } };
    await page.addInitScript(
      ({ id, doc }) => {
        const docs: Record<string, unknown> = { [id]: doc };
        (window as unknown as { __remoteDocs: typeof docs }).__remoteDocs = docs;
        const slow = <T,>(v: T) => new Promise<T>((r) => setTimeout(() => r(v), 4000));
        (window as unknown as { claude: unknown }).claude = {
          use: (name: string) =>
            slow(
              name === 'user'
                ? { id: async () => 'viewer_1' }
                : {
                    collection: () => ({
                      doc: (docId: string) => ({ set: async (data: unknown) => void (docs[docId] = data) }),
                      limit: () => ({ get: async () => ({ docs: Object.entries(docs).map(([docId, data]) => ({ id: docId, exists: true, data: () => data })) }) }),
                    }),
                  },
            ),
        };
      },
      { id: GOLD, doc: remoteDoc },
    );
    const t0 = Date.now();
    await page.goto('./');
    await expect(page.getByRole('button', { name: 'Next exercise' })).toBeVisible();
    expect(Date.now() - t0, 'Home is usable long before the remote answers').toBeLessThan(3500);

    // The learner opens the snippet before the remote has answered: still unrevealed locally.
    await openExercise(page, GOLD);
    await expect(page.getByRole('button', { name: 'Reveal review' })).toBeVisible();
    // When the remote arrives it is merged in, live, and it is not overwritten by the visit.
    await expect(page.getByRole('region', { name: 'Verdict' })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('textbox', { name: 'Your note' })).toHaveValue('from the phone');
    const docs = await page.evaluate(() => (window as unknown as { __remoteDocs: Record<string, { status: string; note?: string }> }).__remoteDocs);
    expect(docs[GOLD]).toMatchObject({ status: 'revealed', note: 'from the phone' });

    await page.goto('./#/settings');
    await expect(page.locator('.sync-status')).toHaveText('Synced');
  });

  test('spec #9: a synced store that fails shows "Sync unavailable" and the app keeps working', async ({ page }) => {
    await page.addInitScript(() => {
      (window as unknown as { claude: unknown }).claude = { use: async () => null }; // capability not granted
    });
    await page.goto('./#/settings');
    await expect(page.locator('.sync-status')).toHaveText('Sync unavailable');
    await openExercise(page, GOLD);
    await revealNow(page);
    await expect(page.getByRole('region', { name: 'Verdict' })).toBeVisible();
    expect((await progress(page))[GOLD]).toMatchObject({ status: 'revealed' });
  });

  test('without a synced store Settings says "Local only"', async ({ page }) => {
    await page.goto('./#/settings');
    await expect(page.locator('.sync-status')).toHaveText('Local only');
  });

  test('spec #5: a note survives a reload without a blur', async ({ page }) => {
    await openExercise(page, GOLD);
    await revealNow(page);
    const note = page.getByRole('textbox', { name: 'Your note' });
    await note.click();
    await page.keyboard.type('typed but never blurred');
    await expect(note).toBeFocused();
    await expect.poll(async () => (await progress(page))[GOLD]?.note, { timeout: 5000 }).toBe('typed but never blurred');
    await page.keyboard.type(' at all'); // inside the debounce window: saved by pagehide
    await page.reload();
    await expect(page.getByRole('textbox', { name: 'Your note' })).toHaveValue('typed but never blurred at all');
  });

  test('spec #6: importing a full library of records does not freeze the page', async ({ page }) => {
    const many: IndexFile = { ...indexFile, snippets: Array.from({ length: 800 }, (_, i) => ({ ...indexFile.snippets[i % indexFile.snippets.length]!, id: `gen-${String(i).padStart(4, '0')}`, title: `Generated ${i}` })) };
    await overrideIndex(page, many);
    await page.goto('./#/settings');
    const records: Record<string, unknown> = {};
    for (const m of many.snippets) records[m.id] = { status: 'revealed', updatedAt: '2026-11-01T10:00:00.000Z', note: 'n'.repeat(120), noteAt: '2026-11-01T10:00:00.000Z', answers: { q1: { value: 1, correct: true, at: '2026-11-01T10:00:00.000Z' } } };
    await page.getByRole('textbox', { name: 'Paste progress' }).fill(JSON.stringify(records));
    const writes = await page.evaluate(() => {
      let n = 0;
      const original = Storage.prototype.setItem;
      Storage.prototype.setItem = function (k: string, v: string) {
        if (k === 'crg.progress.v1') n += 1;
        return original.call(this, k, v);
      };
      (window as unknown as { __writes: () => number }).__writes = () => n;
      return n;
    });
    expect(writes).toBe(0);
    const t0 = Date.now();
    await page.getByRole('button', { name: 'Import' }).click();
    await expect(page.getByText(/Read 800 records; 800 had something new/)).toBeVisible();
    expect(Date.now() - t0).toBeLessThan(5000);
    expect(await page.evaluate(() => (window as unknown as { __writes: () => number }).__writes())).toBe(1);
    expect(Object.keys(await progress(page))).toHaveLength(800);
  });

  test('spec #11: a full storage is reported, not called "saved"', async ({ page }) => {
    await openExercise(page, GOLD);
    await page.evaluate(() => {
      const original = Storage.prototype.setItem;
      Storage.prototype.setItem = function (k: string, v: string) {
        if (k === 'crg.progress.v1') throw new DOMException('full', 'QuotaExceededError');
        return original.call(this, k, v);
      };
    });
    await revealNow(page);
    await expect(page.getByRole('region', { name: 'Verdict' })).toBeVisible();
    await page.getByRole('link', { name: 'Back to browse' }).click();
    await page.getByRole('link', { name: 'Settings' }).click();
    await expect(page.getByText(/storage is full, so progress is not being saved/)).toBeVisible();
    await expect(page.getByText(/is saved on this device/)).toHaveCount(0);
  });
});

test.describe('robustness and behaviour', () => {
  test('spec #7: a snippet file with the wrong shape shows the retry card, not a blank page', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.route('**/data/s/ts-junior-003.json', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"id":"ts-junior-003"}' }));
    await page.goto('./#/s/ts-junior-003');
    await expect(page.getByRole('heading', { name: 'This exercise did not load' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
    expect((await progress(page))['ts-junior-003']).toBeUndefined();
    expect(errors).toEqual([]);
    await page.unroute('**/data/s/ts-junior-003.json');
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByRole('region', { name: /^Code:/ })).toBeVisible();
  });

  test('spec #10: reveal and tab switches keep the highlighted line and the scroll position', async ({ page }, info) => {
    await openExercise(page, LONG);
    const code = page.getByRole('region', { name: /^Code:/ });
    await page.getByPlaceholder('Line').fill('150');
    await page.getByRole('button', { name: 'Go' }).click();
    const line150 = code.getByRole('button', { name: 'Line 150', exact: true });
    await expect(line150).toHaveAttribute('aria-pressed', 'true');
    const scrollTop = await code.evaluate((el) => el.scrollTop);
    expect(scrollTop).toBeGreaterThan(500);
    await code.evaluate((el) => ((el as HTMLElement & { __same?: boolean }).__same = true));

    await page.keyboard.press('r'); // no call yet: opens "Your review" (A10)
    await page.getByRole('dialog', { name: 'Your review' }).getByRole('button', { name: 'Skip and reveal' }).click();
    await expect(page.getByRole('region', { name: 'Verdict' })).toBeVisible();
    if (isPhone(info)) {
      await expect(code).toBeHidden();
      await page.getByRole('tab', { name: 'Write-up' }).click();
      await page.getByRole('tab', { name: 'Code' }).click();
    }
    await expect(code).toBeVisible();
    expect(await code.evaluate((el) => (el as HTMLElement & { __same?: boolean }).__same), 'same DOM node, never remounted').toBe(true);
    await expect(line150).toHaveAttribute('aria-pressed', 'true');
    const after = await code.evaluate((el) => el.scrollTop);
    // The pane gets narrower/shorter on reveal, so allow the browser's own clamping, not a reset.
    expect(Math.abs(after - scrollTop)).toBeLessThan(isPhone(info) ? 120 : 400);
    expect(after).toBeGreaterThan(500);
  });

  test('spec #14 + #15 (A10): a half-ticked multi saves as the answer, a stale search does not disable arrows, Shift+R reveals after a call', async ({ page }, info) => {
    await page.goto('./#/browse');
    // Open from the list, so the previous / next arrows apply (a session flag: hash moves keep it).
    await page.getByRole('link', { name: /Paginated list helper/ }).click();
    await expect(page.getByRole('region', { name: /^Code:/ })).toBeVisible();
    await page.evaluate(() => (window.location.hash = '#/browse'));
    await page.getByRole('searchbox', { name: 'Search snippets' }).fill('zzz no such title');
    await expect(page.getByText(/No snippets match/)).toBeVisible();
    await page.evaluate(() => (window.location.hash = '#/s/ts-junior-003'));
    await expect(page.getByRole('region', { name: /^Code:/ })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Next in list' })).toBeEnabled();
    await expect(page.getByRole('button', { name: 'Previous in list' })).toBeEnabled();

    await page.getByRole('button', { name: 'Questions (2)' }).click();
    const panel = page.getByRole('dialog', { name: 'Questions' });
    await panel.getByRole('button', { name: 'Question 2' }).click();
    await panel.locator('.qoption').first().click();
    await page.keyboard.press('Escape');
    await makeCall(page, 'Bug', 'Leaning');
    if (isPhone(info)) await revealNow(page);
    else await page.keyboard.press('Shift+R');
    await expect(page.getByRole('region', { name: 'Verdict' }).getByText(/Questions: \d of 1 correct, 1 skipped/)).toBeVisible();
  });

  test('decision 4: a line question takes at most five lines', async ({ page }, info) => {
    await openExercise(page, GOLD);
    await page.getByRole('button', { name: 'Questions (3)' }).click();
    const panel = page.getByRole('dialog', { name: 'Questions' });
    await panel.getByRole('button', { name: 'Question 2' }).click();
    await expect(panel.getByText(/Pick only the lines you mean \(up to 5\)/)).toBeVisible();
    const code = page.getByRole('region', { name: /^Code:/ });
    for (const n of [1, 2, 3, 4, 5, 6, 7]) {
      const line = code.getByRole('button', { name: `Line ${n}`, exact: true });
      if (isPhone(info)) await line.tap();
      else await line.click();
    }
    await expect(code.locator('.cl.is-picked')).toHaveCount(5);
    await expect(panel.getByText(/Selected: line 1–5 \(5 of 5/)).toBeVisible();
  });

  test('spec #8: Browse stays responsive with 800 snippets on a slow phone', async ({ page }, info) => {
    test.skip(!isPhone(info), 'phone only');
    const many: IndexFile = { ...indexFile, snippets: Array.from({ length: 800 }, (_, i) => ({ ...indexFile.snippets[i % indexFile.snippets.length]!, id: `gen-${String(i).padStart(4, '0')}`, title: `Generated exercise ${i} about ${['billing', 'shipping', 'caching', 'search'][i % 4]}` })) };
    await overrideIndex(page, many);
    await page.goto('./');
    await page.evaluate((ids) => {
      const rec: Record<string, unknown> = {};
      ids.forEach((id, i) => (rec[id] = { status: i % 2 ? 'revealed' : 'opened', updatedAt: '2026-11-01T10:00:00.000Z' }));
      window.localStorage.setItem('crg.progress.v1', JSON.stringify(rec));
    }, many.snippets.slice(0, 780).map((m) => m.id));
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });

    const t0 = Date.now();
    await page.goto('./#/browse');
    await page.reload();
    await expect(page.getByText('800 of 800 snippets')).toBeVisible();
    const loadMs = Date.now() - t0;
    await expect(page.locator('.rows .row')).toHaveCount(60);
    expect(await page.evaluate(() => document.querySelectorAll('*').length)).toBeLessThan(2500);

    // Typing: each keystroke must reach the input promptly, and the list must catch up.
    const search = page.getByRole('searchbox', { name: 'Search snippets' });
    await search.focus();
    // Measured inside the page (key down → two frames later), so the test harness is not in the number.
    await page.evaluate(() => {
      const lat: number[] = [];
      (window as unknown as { __lat: number[] }).__lat = lat;
      document.addEventListener(
        'keydown',
        () => {
          const t = performance.now();
          requestAnimationFrame(() => requestAnimationFrame(() => lat.push(Math.round(performance.now() - t))));
        },
        true,
      );
    });
    for (const ch of 'shipping') {
      await page.keyboard.type(ch);
      await page.waitForTimeout(120);
    }
    await expect(search).toHaveValue('shipping');
    await expect.poll(() => page.evaluate(() => (window as unknown as { __lat: number[] }).__lat.length)).toBe(8);
    const keyTimes = await page.evaluate(() => (window as unknown as { __lat: number[] }).__lat);
    await expect(page.getByText('200 of 800 snippets')).toBeVisible();
    await expect(page.locator('.rows .row')).toHaveCount(60);
    await page.getByRole('button', { name: 'Show 60 more' }).tap();
    await expect(page.locator('.rows .row')).toHaveCount(120);
    // Growing the result set back was the slow case.
    // Timed inside the page too: from the input event to the list showing the full count again.
    await page.evaluate(() => {
      const w = window as unknown as { __back?: number };
      const count = document.querySelector('.result-count')!;
      let t0 = 0;
      document.addEventListener('input', () => (t0 = performance.now()), { capture: true, once: true });
      new MutationObserver(() => {
        if (t0 && w.__back === undefined && count.textContent?.startsWith('800 of 800')) w.__back = Math.round(performance.now() - t0);
      }).observe(count, { childList: true, characterData: true, subtree: true });
    });
    await search.fill('');
    await expect(page.getByText('800 of 800 snippets')).toBeVisible();
    await expect(page.locator('.rows .row')).toHaveCount(60);
    const backMs = await page.evaluate(() => (window as unknown as { __back?: number }).__back ?? -1);
    expect(backMs).toBeGreaterThanOrEqual(0);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    info.annotations.push({ type: 'timing', description: `browse load ${loadMs} ms, keystrokes ${keyTimes.join('/')} ms, clear ${backMs} ms (4x CPU throttle)` });
    // The review measured 110-960 ms per keystroke (1.2 s for the first) before the fix.
    // Median for the typical keystroke; a generous ceiling for the worst one, because this box is
    // usually running other builds on top of the 4x throttle.
    const sorted = [...keyTimes].sort((x, y) => x - y);
    expect(sorted[Math.floor(sorted.length / 2)]!, `keystrokes: ${keyTimes.join(', ')} ms`).toBeLessThan(300);
    expect(Math.max(...keyTimes), `keystrokes: ${keyTimes.join(', ')} ms`).toBeLessThan(900);
    expect(backMs).toBeLessThan(2500);
    await expectNoHorizontalScroll(page, 'browse with 800 snippets');
  });
});

test.describe('layout and reading', () => {
  test('ux M3: a wrapped line never shows a blank first row beside its number', async ({ page }, info) => {
    test.skip(!isPhone(info), 'phone only');
    for (const width of [390, 360]) {
      await page.setViewportSize({ width, height: 800 });
      for (const id of ['react-mid-008', LONG, GOLD]) {
        await openExercise(page, id);
        await expect(page.getByRole('region', { name: /^Code:/ })).toHaveClass(/is-wrap/);
        const offsets = await firstGlyphOffsets(page, '#code-region');
        expect(offsets.length).toBeGreaterThan(20);
        const bad = offsets.filter((o) => Math.abs(o.offset) > 0.5);
        expect(bad, `${id} at ${width}px: lines whose text starts a row below the number`).toEqual([]);
        // Wrapped rows exist, so the check above is not vacuous.
        const wrapped = await page.evaluate(() => {
          const rows = [...document.querySelectorAll<HTMLElement>('#code-region .cl')];
          const base = Math.min(...rows.map((r) => r.offsetHeight).filter((h) => h > 0));
          return rows.filter((r) => r.offsetHeight > base * 1.5).length;
        });
        expect(wrapped).toBeGreaterThan(0);
        await expectNoHorizontalScroll(page, `${id} wrapped at ${width}`);
      }
      // The annotated copy is narrower still.
      await openExercise(page, 'react-mid-008');
      await revealNow(page);
      await expect(page.getByRole('region', { name: /Annotated copy/ })).toBeVisible();
      const annotated = await firstGlyphOffsets(page, '.code-annotated');
      expect(annotated.filter((o) => Math.abs(o.offset) > 0.5)).toEqual([]);
      await page.evaluate(() => window.localStorage.clear());
      await page.reload();
    }
  });

  test('recheck M1/M2: selecting wrapped code yields the exact source text (real selection, original and annotated)', async ({ page }, info) => {
    test.skip(!isPhone(info), 'phone only: wrap mode at 390px');
    /** Selects from (line a, start) to (line b, end) inside `scope` and returns what the browser would copy. */
    const select = (scope: string, a: number, b: number, startOffset = 0, endFromEnd = 0) =>
      page.evaluate(
        ({ scope, a, b, startOffset, endFromEnd }) => {
          const container = document.querySelector(scope)!;
          const lc = (n: number) => container.querySelector(`.cl[data-line="${n}"] .lc`)!;
          const point = (el: Element, offset: number): [Node, number] => {
            const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
            let left = offset;
            let last: Text | null = null;
            for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
              last = n;
              if (left <= n.data.length) return [n, left];
              left -= n.data.length;
            }
            return last ? [last, last.data.length] : [el, 0];
          };
          const range = document.createRange();
          const length = (lc(b).textContent ?? '').length;
          range.setStart(...point(lc(a), startOffset));
          range.setEnd(...point(lc(b), length - endFromEnd));
          const sel = window.getSelection()!;
          sel.removeAllRanges();
          sel.addRange(range);
          // What a real copy would put on the clipboard (the app's copy handler included).
          const dt = new DataTransfer();
          const ev = new ClipboardEvent('copy', { clipboardData: dt, bubbles: true, cancelable: true });
          (range.commonAncestorContainer instanceof Element ? range.commonAncestorContainer : range.commonAncestorContainer.parentElement!).dispatchEvent(ev);
          return { selection: sel.toString(), copied: ev.defaultPrevented ? dt.getData('text/plain') : null };
        },
        { scope, a, b, startOffset, endFromEnd },
      );
    const selectAll = (scope: string) =>
      page.evaluate((scope) => {
        const range = document.createRange();
        range.selectNodeContents(document.querySelector(scope)!);
        const sel = window.getSelection()!;
        sel.removeAllRanges();
        sel.addRange(range);
        return sel.toString();
      }, scope);

    for (const id of [GOLD, 'react-mid-008', LONG]) {
      const source = loadSnippet(id).code.source;
      const lines = source.split('\n');
      await openExercise(page, id);
      await expect(page.getByRole('region', { name: /^Code:/ })).toHaveClass(/is-wrap/);
      // Select everything in the code: exactly the source, blank lines and indentation included.
      expect(await selectAll('#code-region .code-body'), `select-all on ${id}`).toBe(source);
      // A few lines, starting and ending mid-line.
      const part = await select('#code-region .code-body', 2, 6, 3, 2);
      const expected = [lines[1]!.slice(3), ...lines.slice(2, 5), lines[5]!.slice(0, lines[5]!.length - 2)].join('\n');
      expect(part.selection, `partial selection on ${id}`).toBe(expected);
      expect(part.copied, `copy handler on ${id}`).toBe(expected);
      // Inside one line the browser's own copy runs (no handler involvement), and is right.
      const one = await select('#code-region .code-body', 3, 3, 0, 0);
      expect(one).toEqual({ selection: lines[2], copied: null });
    }

    // The annotated copy: same guarantee between two review cards, and line by line everywhere.
    const gold = loadSnippet(GOLD);
    const goldLines = gold.code.source.split('\n');
    await openExercise(page, GOLD);
    await revealNow(page);
    await expect(page.getByRole('region', { name: /Annotated copy/ })).toHaveClass(/is-wrap/);
    const between = await select('.code-annotated .code-body', 7, 19); // no card between lines 7 and 19
    expect(between.selection).toBe(goldLines.slice(6, 19).join('\n'));
    expect(between.copied).toBe(goldLines.slice(6, 19).join('\n'));
    for (const n of [1, 4, 8, 23, 28, 31]) expect((await select('.code-annotated .code-body', n, n)).selection, `annotated line ${n}`).toBe(goldLines[n - 1]);
    // A selection that takes in a review card is left to the browser (the comment text is wanted too).
    const across = await select('.code-annotated .code-body', 3, 6);
    expect(across.copied).toBeNull();
    expect(across.selection).toContain('Weight is a fact about the order');

    // The write-up's improved version, also wrapped.
    await page.getByRole('tab', { name: 'Write-up' }).click();
    const improved = page.getByRole('region', { name: 'Improved code' });
    await improved.scrollIntoViewIfNeeded();
    expect(await selectAll('.code-embedded .code-body')).toBe(gold.improved!.source);
  });

  test('recheck m13: on a short viewport a line question keeps its prompt and picked lines in view', async ({ page }, info) => {
    test.skip(!isPhone(info), 'phone only (landscape)');
    await page.setViewportSize({ width: 844, height: 390 });
    await openExercise(page, GOLD);
    await expect(page.locator('.line-bar')).toHaveCount(0);
    const questions = page.getByRole('button', { name: 'Questions (3)' });
    await questions.scrollIntoViewIfNeeded();
    await questions.click();
    const panel = page.getByRole('dialog', { name: 'Questions' });
    await panel.getByRole('button', { name: 'Question 2' }).click();
    const bar = page.locator('.line-bar');
    await expect(bar).toContainText('Which line restates a business rule');
    await expect(bar).toContainText('Tap lines to pick (up to 5)');
    // Scroll up to the code: the sheet is far below, the bar is still at the top of the screen.
    const line28 = page.getByRole('region', { name: /^Code:/ }).getByRole('button', { name: 'Line 28', exact: true });
    await line28.scrollIntoViewIfNeeded();
    await expect(panel.getByText(/Pick only the lines you mean \(up to 5\)/)).not.toBeInViewport();
    await expect(bar).toBeInViewport();
    expect((await bar.boundingBox())!.y).toBeLessThan(2);
    await line28.tap();
    await expect(bar).toContainText('Picked: line 28');
    await expect(bar).toBeInViewport();
    await expectNoHorizontalScroll(page, 'line bar at 844x390');
    // Not shown for other question types, nor at normal heights.
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator('.line-bar')).toHaveCount(0);
  });

  test('ux M1: on a short viewport the screen scrolls as a page, and nothing is unreachable (400% zoom)', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 256 });
    await openExercise(page, GOLD);
    await expectNoHorizontalScroll(page, '320x256 reading');
    const doc = await page.evaluate(() => ({ scroll: document.documentElement.scrollHeight, client: document.documentElement.clientHeight }));
    expect(doc.scroll).toBeGreaterThan(doc.client * 2);
    const code = page.getByRole('region', { name: /^Code:/ });
    expect((await code.boundingBox())!.height).toBeGreaterThan(400); // all of the code is laid out, not a 19px sliver
    const last = code.getByRole('button', { name: 'Line 31', exact: true });
    await last.scrollIntoViewIfNeeded();
    await expect(last).toBeInViewport();
    const reveal = page.getByRole('button', { name: 'Reveal review' });
    await reveal.scrollIntoViewIfNeeded();
    await reveal.click(); // no call yet: opens "Your review" (A10)
    await page.getByRole('dialog', { name: 'Your review' }).getByRole('button', { name: 'Skip and reveal' }).click();
    const verdict = page.getByRole('region', { name: 'Verdict' });
    await expect(verdict).toBeVisible();
    const lastThread = page.getByRole('region', { name: /Annotated copy/ }).getByRole('article').last();
    await lastThread.scrollIntoViewIfNeeded();
    await expect(lastThread).toBeInViewport();
    await expectNoHorizontalScroll(page, '320x256 review');
    await page.getByRole('tab', { name: 'Write-up' }).scrollIntoViewIfNeeded();
    await page.getByRole('tab', { name: 'Write-up' }).click();
    const takeaways = page.getByRole('heading', { level: 3, name: 'Takeaways' });
    await takeaways.scrollIntoViewIfNeeded();
    await expect(takeaways).toBeInViewport();
    await expectNoHorizontalScroll(page, '320x256 write-up');
  });

  test('ux M1: on a small phone the question sheet leaves room to read, and the context gets out of the way', async ({ page }, info) => {
    test.skip(!isPhone(info), 'phone only');
    await page.setViewportSize({ width: 360, height: 640 });
    await overrideSnippet(page, LONG, (s) => ({ ...s, context: 'Outbound webhook sender in a payments platform. Several replicas run this worker against one Postgres-backed queue. Each delivery is signed, retried with backoff and abandoned after a fixed number of attempts, and the worker must shut down without losing work in flight.' }));
    await openExercise(page, LONG);
    const code = page.getByRole('region', { name: /^Code:/ });
    const before = (await code.boundingBox())!.height;
    await page.getByRole('button', { name: 'Questions (1)' }).click();
    await expect(page.getByRole('dialog', { name: 'Questions' })).toBeVisible();
    await expect(page.locator('.ex-sub')).toHaveClass(/is-collapsed/);
    const contextHeight = (await page.locator('#ex-context').boundingBox())!.height;
    expect(contextHeight).toBeLessThan(30); // one line
    const withSheet = (await code.boundingBox())!.height;
    expect(withSheet, `code height with the sheet open (was ${before} before)`).toBeGreaterThan(150);
    await page.getByRole('button', { name: 'Show context' }).tap();
    await expect(page.locator('.ex-sub')).not.toHaveClass(/is-collapsed/);
    await expectNoHorizontalScroll(page, '360x640 sheet');

    // Landscape phone: the page scrolls instead of squeezing the code into 157px.
    await page.setViewportSize({ width: 844, height: 390 });
    await page.keyboard.press('Escape');
    expect((await code.boundingBox())!.height).toBeGreaterThan(1000);
    await expectNoHorizontalScroll(page, '844x390');
  });

  test('ux M2: 768 to 1023px gets the tabbed layout, not two cramped panes', async ({ page }, info) => {
    test.skip(isPhone(info), 'desktop project, resized');
    await page.setViewportSize({ width: 800, height: 1024 });
    await openExercise(page, GOLD);
    await expect(page.locator('.ex-bar').getByRole('button', { name: 'Reveal review' })).toBeVisible();
    await page.getByRole('button', { name: 'Questions (3)' }).click();
    const panel = page.getByRole('dialog', { name: 'Questions' });
    const code = page.getByRole('region', { name: /^Code:/ });
    expect((await panel.boundingBox())!.y).toBeGreaterThan((await code.boundingBox())!.y); // a sheet below, not a side panel
    expect((await code.boundingBox())!.width).toBeGreaterThan(700);
    await page.keyboard.press('Escape');
    await page.keyboard.press('r'); // no call yet: opens "Your review" (A10)
    await page.getByRole('dialog', { name: 'Your review' }).getByRole('button', { name: 'Skip and reveal' }).click();
    await expect(page.getByRole('tablist', { name: 'Exercise views' })).toBeVisible();
    await expect(page.getByRole('separator')).toHaveCount(0);
    await page.getByRole('tab', { name: 'Write-up' }).click();
    const para = page.locator('.prose p').first();
    expect((await para.boundingBox())!.width).toBeGreaterThan(500);
    await expectNoHorizontalScroll(page, '800 write-up');

    await page.setViewportSize({ width: 1024, height: 800 });
    await expect(page.getByRole('separator', { name: 'Resize the review pane' })).toBeVisible();
    await expect(page.getByRole('region', { name: /^Code:/ })).toBeVisible();
    // Home / End on the splitter.
    const splitter = page.getByRole('separator', { name: 'Resize the review pane' });
    await splitter.focus();
    await page.keyboard.press('Home');
    await expect(splitter).toHaveAttribute('aria-valuenow', '70');
    await page.keyboard.press('End');
    await expect(splitter).toHaveAttribute('aria-valuenow', '30');
  });

  test('ux M4: line numbers are one tab stop; skip links reach the code and the review', async ({ page }, info) => {
    test.skip(isPhone(info), 'keyboard: desktop only');
    await openExercise(page, LONG);
    expect(await page.locator('#code-region button.ln[tabindex="0"]').count()).toBe(1);
    // From the top of the page, Reveal and the code are a handful of Tab presses away, not 218.
    await page.locator('h1').focus();
    let presses = 0;
    for (; presses < 40; presses++) {
      await page.keyboard.press('Tab');
      if (await page.evaluate(() => document.activeElement?.classList.contains('ln'))) break;
    }
    expect(presses).toBeLessThan(20);
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await expect(page.locator('#code-region button.ln:focus')).toHaveText('3');
    await page.keyboard.press('Tab'); // leaves the code in one press
    expect(await page.evaluate(() => document.activeElement?.classList.contains('ln'))).toBe(false);

    await page.keyboard.press('r'); // no call yet: opens "Your review" (A10)
    await page.getByRole('dialog', { name: 'Your review' }).getByRole('button', { name: 'Skip and reveal' }).click();
    await expect(page.getByRole('region', { name: 'Verdict' })).toBeVisible();
    await page.reload(); // the case the review called out: a reload of a revealed snippet
    await expect(page.getByRole('region', { name: 'Verdict' })).toBeVisible();
    const skip = page.getByRole('button', { name: 'Skip to review' });
    await skip.focus();
    await expect(skip).toBeInViewport();
    expect((await skip.boundingBox())!.height).toBeGreaterThanOrEqual(40);
    await page.keyboard.press('Enter');
    await expect(page.locator('#verdict-heading')).toBeFocused();
    await page.getByRole('button', { name: 'Skip to code' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#code-region')).toBeFocused();
  });

  test('ux M5 + minor 2: whole-file comments do not tint; Comments only shows full ranges and expandable gaps', async ({ page }) => {
    await openExercise(page, GOLD);
    await revealNow(page);
    const annotated = page.getByRole('region', { name: /Annotated copy/ });
    await expect(annotated.getByRole('article')).toHaveCount(7);
    await expect(page.getByText('Annotated copy', { exact: true })).toBeVisible();
    const tinted = await annotated.locator('.cl.is-tint .ln').allTextContents();
    expect(tinted).not.toContain('21'); // only the whole-file praise covers line 21
    expect(tinted).not.toContain('30');
    expect(tinted).toContain('23');
    await expect(annotated.getByRole('article', { name: /whole file/i })).toBeVisible();

    await openExercise(page, LONG);
    await revealNow(page);
    await page.getByRole('switch', { name: 'Comments only' }).click();
    const shown = async () => (await annotated.locator('.cl > .ln').allTextContents()).map(Number);
    const lines = await shown();
    expect(lines.length).toBeLessThan(218);
    for (let n = 140; n <= 181; n++) expect(lines, `line ${n} of the 142-179 range`).toContain(n); // the whole range, plus context
    const gap = annotated.getByRole('button', { name: /^Show lines 67–99/ });
    await gap.scrollIntoViewIfNeeded();
    await gap.click();
    expect(await shown()).toContain(80);
    await expectNoHorizontalScroll(page, 'comments only with a gap open');
  });

  test('ux minors: ligatures, diff rows, placeholder, measure, title, context, live region, table', async ({ page }, info) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    const longTitle = 'Single sign-on login and callback handlers for the partner administration console';
    await overrideIndex(page, { ...indexFile, snippets: indexFile.snippets.map((m) => (m.id === LONG ? { ...m, title: longTitle } : m)) });
    await overrideSnippet(page, LONG, (s) => ({
      ...s,
      title: longTitle,
      context: 'See https://example.invalid/a/very/long/path/that/does/not/break/anywhere/at/all/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa for details.',
      writeup: s.writeup.map((w, i) => (i === 1 ? { ...w, html: `${w.html}<table><thead><tr><th>Attempt</th><th>Minimum delay</th><th>Maximum delay</th><th>Notes for the reader</th></tr></thead><tbody><tr><td>1</td><td>1000 ms</td><td>2000 ms</td><td>Half the cap is the floor</td></tr><tr><td>2</td><td>2000 ms</td><td>4000 ms</td><td>Doubles until maxBackoffMs</td></tr></tbody></table>` } : w)),
    }));
    await openExercise(page, LONG);

    // minor 8: the whole title shows, wrapped, never cut.
    const h1 = page.getByRole('heading', { level: 1 });
    await expect(h1).toHaveText(longTitle);
    expect(await h1.evaluate((el) => ({ clipped: el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1, clamp: getComputedStyle(el).webkitLineClamp }))).toEqual({ clipped: false, clamp: 'none' });
    // minor 4: a long unbroken string in the context wraps instead of being cut off.
    const ctx = page.locator('#ex-context');
    expect(await ctx.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await expectNoHorizontalScroll(page, 'long title and context');
    // minor 5: the jump placeholder passes contrast in the dark theme (uses the checked --text-3 token).
    const placeholder = await page.getByPlaceholder('Line').evaluate((el) => {
      const probe = document.createElement('span');
      probe.style.color = 'var(--text-3)';
      document.body.appendChild(probe);
      const want = getComputedStyle(probe).color;
      probe.remove();
      return { got: getComputedStyle(el, '::placeholder').color, want };
    });
    expect(placeholder.got).toBe(placeholder.want);

    // minor 1: no ligatures in inline code (question options, prose).
    await page.getByRole('button', { name: 'Questions (1)' }).click();
    const inlineCode = page.getByRole('dialog', { name: 'Questions' }).locator('code').first();
    expect(await inlineCode.evaluate((el) => getComputedStyle(el).fontVariantLigatures)).toBe('none');
    // minor 11 (A10): Reveal is outlined, not filled, until a call exists.
    if (isPhone(info)) {
      const call = await page.getByRole('button', { name: 'Your call' }).evaluate((el) => getComputedStyle(el).backgroundColor);
      const reveal = await page.getByRole('button', { name: 'Reveal review' }).evaluate((el) => getComputedStyle(el).backgroundColor);
      expect(reveal).not.toBe(call);
    }
    await page.keyboard.press('Escape');

    // minor 10: the reveal is announced, kind included.
    await revealNow(page);
    await expect(page.locator('[role="status"]', { hasText: /^Review revealed: Clean\./ })).toHaveCount(1);

    // minor 7: a table gets borders and scrolls inside itself.
    await page.getByRole('tab', { name: 'Write-up' }).click();
    const table = page.locator('.prose table');
    await table.scrollIntoViewIfNeeded();
    const t = await table.evaluate((el) => ({ overflowX: getComputedStyle(el).overflowX, border: getComputedStyle(el.querySelector('td')!).borderTopWidth, fits: el.getBoundingClientRect().right <= document.documentElement.clientWidth }));
    expect(t).toEqual({ overflowX: 'auto', border: '1px', fits: true });
    await expectNoHorizontalScroll(page, 'write-up with a table');
    // minor 6: prose measure is about 70 characters (34rem), not 93.
    const widths = await page.locator('.prose > p').evaluateAll((els) => els.map((el) => el.getBoundingClientRect().width));
    expect(Math.max(...widths)).toBeLessThanOrEqual(544.5);
    expect(await page.locator('.prose code').first().evaluate((el) => getComputedStyle(el).fontVariantLigatures)).toBe('none');

    // minor 3: diff rows are tinted differently and numbered.
    await openExercise(page, GOLD);
    await revealNow(page);
    await page.getByRole('tab', { name: 'Write-up' }).click();
    await page.getByRole('group', { name: 'Code version' }).getByRole('button', { name: 'Diff' }).click();
    const diff = page.getByRole('region', { name: /^Diff between/ });
    const bg = (sel: string) => diff.locator(sel).first().evaluate((el) => getComputedStyle(el).backgroundColor);
    const [add, del, same] = [await bg('.cl.diff-add'), await bg('.cl.diff-del'), await bg('.cl:not(.diff-add):not(.diff-del)')];
    expect(new Set([add, del, same]).size).toBe(3);
    expect(await diff.locator('.cl.diff-del .diff-no').first().textContent()).toBe('1');
    expect(await diff.locator('.cl.diff-add .diff-no').nth(1).textContent()).toBe('1');
    expect(await diff.locator('.cl.diff-add .diff-no').first().textContent()).toBe('');
    await expectNoHorizontalScroll(page, 'diff');
  });

  test('spec #16: the context line renders inline code instead of literal backticks', async ({ page }) => {
    await openExercise(page, 'node-mid-005');
    await expect(page.locator('#ex-context code')).toHaveText('POST /me/avatar');
    expect(await page.locator('#ex-context').textContent()).not.toContain('`');
  });
});

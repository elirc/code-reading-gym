import { expect, test } from '@playwright/test';
import { blockFonts, codeTheme, hexToRgb, storageText, expectNoHorizontalScroll, indexFile, isPhone, loadSnippet, mockData, openExercise, pageText, trackExternalRequests, revealNow } from './helpers';

const GOLD = 'py-mid-017';
const gold = loadSnippet(GOLD);
const metas = indexFile.snippets;


test.beforeEach(async ({ page }) => {
  await mockData(page);
  await blockFonts(page);
});

test('home → next → answer → reveal → review / write-up → diff → reload → browse', async ({ page }, info) => {
  test.setTimeout(240_000); // one long journey
  const phone = isPhone(info);
  const external = trackExternalRequests(page);
  const dialogs: string[] = [];
  page.on('dialog', (d) => {
    dialogs.push(d.type());
    void d.dismiss();
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));

  // ---- Home ----
  await page.goto('./');
  const next = page.getByRole('button', { name: 'Next exercise' });
  await expect(next).toBeVisible();
  await expect(page.getByText(`${metas.length} new snippets match your filters.`)).toBeVisible();
  await expectNoHorizontalScroll(page, 'home');

  await next.click();
  await expect(page).toHaveURL(/#\/s\/[a-z0-9-]+$/);
  await expect(page.getByRole('region', { name: /^Code:/ })).toBeVisible();
  await expectNoHorizontalScroll(page, 'exercise from Next');

  // ---- Read ----
  await openExercise(page, GOLD);
  const code = page.getByRole('region', { name: /^Code:/ });
  await expect(page.getByRole('heading', { level: 1, name: gold.title })).toBeVisible();
  await expect(page.getByText(gold.context)).toBeVisible();
  await expect(code.getByRole('button', { name: /^Line \d+$/ })).toHaveCount(31);
  // Wrap: on by default on a phone, off on desktop.
  if (phone) await expect(code).toHaveClass(/is-wrap/);
  else await expect(code).not.toHaveClass(/is-wrap/);
  // The code surface is exactly the highlighter background.
  expect(await code.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(hexToRgb(codeTheme.light.bg));
  await expectNoHorizontalScroll(page, 'exercise before reveal');

  const reveal = page.getByRole('button', { name: 'Reveal review' });
  const revealBox = (await reveal.boundingBox())!;
  if (phone) {
    // Thumb reach: the reveal button lives in the bottom bar.
    expect(revealBox.y).toBeGreaterThan(844 * 0.8);
    expect(revealBox.height).toBeGreaterThanOrEqual(44);
  } else {
    expect(revealBox.y).toBeLessThan(80); // header toolbar
  }

  // Tap a line number to highlight it; the tint is exactly the build-time tint color.
  const line6 = code.getByRole('button', { name: 'Line 6', exact: true });
  await line6.click();
  await expect(line6).toHaveAttribute('aria-pressed', 'true');
  expect(await line6.evaluate((el) => getComputedStyle(el.parentElement!).backgroundColor)).toBe(hexToRgb(codeTheme.light.bgTint));
  await line6.click();

  // ---- Answer ----
  await page.getByRole('button', { name: 'Questions (3)' }).click();
  const panel = page.getByRole('dialog', { name: 'Questions' });
  await expect(panel).toBeVisible();
  await expectNoHorizontalScroll(page, 'questions open');
  const panelBox = (await panel.boundingBox())!;
  const codeBox = (await code.boundingBox())!;
  if (phone) {
    // Bottom sheet: below the code, which stays visible and tappable above it.
    expect(panelBox.y).toBeGreaterThanOrEqual(codeBox.y + codeBox.height - 1);
    expect(codeBox.height).toBeGreaterThan(120);
  } else {
    // Side panel on the right, code on the left.
    expect(panelBox.x).toBeGreaterThanOrEqual(codeBox.x + codeBox.width - 1);
  }

  await panel.getByText('Nothing', { exact: true }).click();
  // Locked, but no verdict on the answer and no explanation yet.
  await expect(page.getByText(/^(Correct|Missed)$/)).toHaveCount(0);
  expect(await pageText(page)).not.toContain('zeroes the cost');

  await panel.getByRole('button', { name: 'Next question' }).click();
  const line28 = code.getByRole('button', { name: 'Line 28', exact: true });
  await line28.scrollIntoViewIfNeeded();
  if (phone) await line28.tap();
  else await line28.click();
  await expect(panel.getByText('Selected: line 28')).toBeVisible();
  await expect(line28).toHaveAttribute('aria-pressed', 'true');
  await expect(panel.getByText('2 of 3 answered')).toBeVisible();

  // ---- Reveal: without a call it asks for one first ----
  await reveal.click();
  const yours = page.getByRole('dialog', { name: 'Your review' });
  await expect(yours.getByText(/Make your call first/)).toBeVisible();
  await yours.getByRole('radio', { name: /^Smell/ }).check();
  await yours.getByRole('button', { name: 'Sure', exact: true }).click();
  await yours.getByRole('button', { name: 'Reveal review' }).click();
  const verdict = page.getByRole('region', { name: 'Verdict' });
  await expect(verdict.getByRole('heading', { name: gold.headline })).toBeVisible();
  await expect(verdict.getByText('Smell', { exact: true })).toBeVisible();
  await expect(verdict.getByText('Questions: 2 of 2 correct, 1 skipped')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Reveal review' })).toHaveCount(0);
  await expectNoHorizontalScroll(page, 'after reveal (review)');

  const annotated = page.getByRole('region', { name: /Annotated copy/ });
  await expect(annotated.getByRole('article')).toHaveCount(gold.review.length);
  await expect(page.getByRole('region', { name: 'Question results' }).getByText('Correct', { exact: true })).toHaveCount(2);

  if (phone) {
    const tabs = page.getByRole('tablist', { name: 'Exercise views' });
    await expect(tabs.getByRole('tab', { name: 'Review' })).toHaveAttribute('aria-selected', 'true');
    await expect(code).toBeHidden(); // parked, not unmounted
    // The original code view is a separate tab and carries no comments.
    await tabs.getByRole('tab', { name: 'Code' }).click();
    await expect(code).toBeVisible();
    await expect(code.getByRole('article')).toHaveCount(0);
    await expect(page.locator('.thread')).toHaveCount(0);
    await expectNoHorizontalScroll(page, 'code tab after reveal');
    await tabs.getByRole('tab', { name: 'Review' }).click();
  } else {
    // Two panes: original on the left, reveal panel on the right.
    await expect(code).toBeVisible();
    await expect(code.getByRole('article')).toHaveCount(0);
    const left = (await code.boundingBox())!;
    const right = (await annotated.boundingBox())!;
    expect(right.x).toBeGreaterThan(left.x + left.width);
  }

  // A thread card sits right under its last referenced line and stays inside the viewport width.
  const firstThread = annotated.getByRole('article').first();
  await expect(firstThread.getByText('Smell', { exact: true })).toBeVisible();
  const threadBox = (await firstThread.boundingBox())!;
  expect(threadBox.x + threadBox.width).toBeLessThanOrEqual(page.viewportSize()!.width);

  await page.getByRole('switch', { name: 'Comments only' }).click();
  // Every line of this snippet sits in or next to a focused comment, so nothing collapses here
  // (the whole-file praise does not count); the cards all stay.
  await expect(annotated.getByRole('article')).toHaveCount(gold.review.length);
  await expect(annotated.getByRole('button', { name: 'Whole file' })).toBeVisible();
  await expectNoHorizontalScroll(page, 'comments only');

  // ---- Write-up + diff ----
  await page.getByRole('tab', { name: 'Write-up' }).click();
  await expect(page.getByRole('heading', { level: 3, name: 'What to notice' })).toBeVisible();
  await expectNoHorizontalScroll(page, 'write-up');
  const version = page.getByRole('group', { name: 'Code version' });
  await version.scrollIntoViewIfNeeded();
  await expect(page.getByRole('region', { name: 'Improved code' })).toContainText('class Speed(Enum):');
  await version.getByRole('button', { name: 'Diff' }).click();
  const diff = page.getByRole('region', { name: /^Diff between/ });
  await expect(diff.locator('.diff-add')).toHaveCount(gold.diff!.filter((d) => d.t === '+').length);
  await expect(diff.locator('.diff-del')).toHaveCount(gold.diff!.filter((d) => d.t === '-').length);
  await expectNoHorizontalScroll(page, 'diff');
  await version.getByRole('button', { name: 'Original' }).click();
  await expect(page.getByRole('region', { name: 'Original code' })).toContainText('def calculate_shipping');
  await expectNoHorizontalScroll(page, 'original in write-up');

  // ---- Reload: progress persisted ----
  await page.reload();
  await expect(page.getByRole('region', { name: 'Verdict' }).getByText('Questions: 2 of 2 correct, 1 skipped')).toBeVisible();
  await expect(page.getByRole('region', { name: /Annotated copy/ }).getByRole('article')).toHaveCount(gold.review.length);
  await expectNoHorizontalScroll(page, 'after reload');

  // ---- Browse: filter and search ----
  await page.goto('./#/browse');
  const rows = page.locator('.rows .row');
  await expect(rows).toHaveCount(metas.length);
  await expectNoHorizontalScroll(page, 'browse');
  if (phone) await page.getByRole('button', { name: /^Filters/ }).click();
  await page.getByRole('group', { name: 'Language' }).getByRole('button', { name: 'Python' }).click();
  await expect(rows).toHaveCount(metas.filter((m) => m.lang === 'python').length);
  await page.getByRole('group', { name: 'Status' }).getByRole('button', { name: 'Revealed' }).click();
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText(gold.title);
  await expectNoHorizontalScroll(page, 'browse with filters open');
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(rows).toHaveCount(metas.length);

  const search = page.getByRole('searchbox', { name: 'Search snippets' });
  await search.fill('pricing rules'); // headline of the revealed snippet
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText(gold.headline);
  await search.fill('loses its last row'); // headline of a snippet that is still unrevealed
  await expect(rows).toHaveCount(0);
  await expect(page.getByText(/No snippets match/)).toBeVisible();
  await search.fill('paginated');
  await expect(rows).toHaveCount(1);
  await expectNoHorizontalScroll(page, 'browse search');

  // Filters persisted across a reload (device preference).
  await search.fill('');
  if (phone && !(await page.getByRole('group', { name: 'Track' }).isVisible())) await page.getByRole('button', { name: /^Filters/ }).click();
  await page.getByRole('group', { name: 'Track' }).getByRole('button', { name: 'Senior' }).click();
  await page.reload();
  await expect(rows).toHaveCount(metas.filter((m) => m.level === 'senior').length);

  // ---- Home again: progress and Continue ----
  await openExercise(page, 'node-mid-005'); // opened, not revealed
  await page.goto('./#/');
  // The per-language meters sit in the folded "Library coverage" section (round 2).
  await page.locator('summary', { hasText: 'Library coverage' }).click();
  await expect(page.getByRole('progressbar', { name: 'Python reviewed' })).toHaveAttribute('aria-valuenow', '1');
  await expect(page.getByRole('region', { name: 'Continue' }).getByRole('link').first()).toBeVisible();
  await expectNoHorizontalScroll(page, 'home with progress');

  // ---- Settings ----
  await page.goto('./#/settings');
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
  await expectNoHorizontalScroll(page, 'settings');
  await page.getByRole('group', { name: 'Theme' }).getByRole('button', { name: 'Dark' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('button', { name: 'Copy progress' }).click();
  await expect(page.getByText(/Copied progress|clipboard is not available/)).toBeVisible();
  await expectNoHorizontalScroll(page, 'settings after copy');

  expect(dialogs, 'no alert/confirm/prompt').toEqual([]);
  expect(external, 'no external requests besides Google Fonts').toEqual([]);
  expect(errors, 'no uncaught page errors').toEqual([]);
});

test('pre-reveal DOM, title and URL carry no spoilers', async ({ page }) => {
  const strip = (html: string) => html.replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').toLowerCase();
  const libraryWide = metas.flatMap((m) => [m.headline, ...m.tags]).map((s) => s.toLowerCase());
  const kindWord = /\b(bug|smell|clean)\b/;

  // Home and Browse: no headline or tag of any snippet, and no kind word at all.
  await page.goto('./');
  await expect(page.getByRole('button', { name: 'Next exercise' })).toBeVisible();
  let text = await pageText(page);
  for (const s of libraryWide) expect(text, `"${s}" on Home`).not.toContain(s);
  expect(text).not.toMatch(kindWord);

  await page.goto('./#/browse');
  await expect(page.locator('.rows .row')).toHaveCount(metas.length);
  const filters = page.getByRole('button', { name: /^Filters/ });
  if (await filters.isVisible()) await filters.click();
  await page.getByRole('searchbox', { name: 'Search snippets' }).fill('a');
  text = await pageText(page);
  for (const s of libraryWide) expect(text, `"${s}" on Browse`).not.toContain(s);
  expect(text).not.toMatch(kindWord);
  // Searching for a headline or tag of an unrevealed snippet finds nothing.
  for (const probe of ['flag arguments', 'magic-literals', 'missing await', 'stale-closure']) {
    await page.getByRole('searchbox', { name: 'Search snippets' }).fill(probe);
    await expect(page.locator('.rows .row')).toHaveCount(0);
  }

  // Every exercise, before reveal, with the questions panel closed and then open.
  for (const m of metas) {
    const s = loadSnippet(m.id);
    await openExercise(page, m.id);
    await expect(page.getByRole('heading', { level: 1, name: m.title })).toBeVisible();
    const spoilers = [s.headline, ...s.tags, ...s.smells, ...s.refactorings, ...(s.bugClass ? [s.bugClass] : []), ...s.review.map((c) => strip(c.html).slice(0, 30)), ...s.writeup.map((w) => strip(w.html).slice(0, 40))].map((x) => x.toLowerCase());
    text = await pageText(page);
    for (const sp of spoilers) expect(text, `"${sp}" on ${m.id} before reveal`).not.toContain(sp);
    expect(text, `kind word on ${m.id}`).not.toMatch(new RegExp(`\\b${s.kind}\\b`));
    expect(text).not.toContain('pill-');
    // Storage is part of the surface: no spoiler text and no answer correctness before reveal.
    const kept = await storageText(page);
    for (const sp of spoilers) expect(kept, `"${sp}" in storage for ${m.id}`).not.toContain(sp);
    expect(kept).not.toContain('correct');
    expect(await page.locator('.thread, .verdict, .writeup, [data-crg-improved]').count()).toBe(0);

    const q = page.getByRole('button', { name: /^Questions \(/ });
    expect(await q.count()).toBe(m.hasQuestions ? 1 : 0);
    if (m.hasQuestions) {
      await q.click();
      await expect(page.getByRole('dialog', { name: 'Questions' })).toBeVisible();
      text = await pageText(page);
      for (const sp of spoilers) expect(text, `"${sp}" on ${m.id} with questions open`).not.toContain(sp);
      for (const question of s.questions) expect(text).not.toContain(strip(question.explanation));
    }
  }
});

test('long snippet: jump to line, sticky gutter, no sideways page scroll in any wrap mode', async ({ page }, info) => {
  const phone = isPhone(info);
  await openExercise(page, 'node-senior-012');
  const code = page.getByRole('region', { name: /^Code:/ });
  await expectNoHorizontalScroll(page, 'long snippet, default wrap');

  // Jump to line
  await page.getByLabel('Jump to line').fill('150');
  await page.getByRole('button', { name: 'Go' }).click();
  const line150 = code.getByRole('button', { name: 'Line 150', exact: true });
  await expect(line150).toBeInViewport();
  await expect(line150).toHaveAttribute('aria-pressed', 'true');
  expect(await code.evaluate((el) => el.scrollTop)).toBeGreaterThan(500);

  // Force wrap off: the code scrolls sideways inside its own box, the gutter stays put, the page does not move.
  const wrap = page.getByRole('button', { name: 'Wrap' });
  if ((await wrap.getAttribute('aria-pressed')) === 'true') await wrap.click();
  await expect(code).not.toHaveClass(/is-wrap/);
  const font = page.getByRole('button', { name: 'Larger code text' });
  for (let i = 0; i < 6 && (await font.isEnabled()); i++) await font.click();
  await expect(font).toBeDisabled();
  expect(await code.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
  await expectNoHorizontalScroll(page, 'long snippet, wrap off, 18px');
  const before = (await line150.boundingBox())!;
  await code.evaluate((el) => el.scrollBy(240, 0));
  expect(await code.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
  const after = (await line150.boundingBox())!;
  expect(Math.abs(after.x - before.x)).toBeLessThan(1);
  await expectNoHorizontalScroll(page, 'long snippet after sideways scroll');

  // Wrap on: nothing overflows, and a wrapped line shows its number once.
  await wrap.click();
  await expect(code).toHaveClass(/is-wrap/);
  expect(await code.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await expectNoHorizontalScroll(page, 'long snippet, wrap on, 18px');
  if (phone) {
    const tall = await code.evaluate((el) => {
      const rows = [...el.querySelectorAll<HTMLElement>('.cl')];
      const base = Math.min(...rows.map((r) => r.offsetHeight).filter((h) => h > 0));
      return rows.filter((r) => r.offsetHeight > base * 1.5).length;
    });
    expect(tall).toBeGreaterThan(0);
    await expect(code.getByRole('button', { name: /^Line \d+$/ })).toHaveCount(218);
  }

  // Reveal the long one and check both tabs.
  await revealNow(page);
  await expect(page.getByRole('region', { name: 'Verdict' })).toBeVisible();
  await expectNoHorizontalScroll(page, 'long snippet review');
  await page.getByRole('tab', { name: 'Write-up' }).click();
  await expect(page.getByRole('group', { name: 'Code version' })).toHaveCount(0);
  await expectNoHorizontalScroll(page, 'long snippet write-up');
});

test('touch targets are at least 44 px on the phone', async ({ page }, info) => {
  test.skip(!isPhone(info), 'phone only');
  const tooSmall = async () =>
    page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('button, a[href], input, textarea, [role="tab"], [role="switch"]')]
        .filter((el) => !el.classList.contains('ln')) // line numbers are as tall as a line of code by design
        .filter((el) => !el.classList.contains('skip-link')) // off-screen until focused
        .filter((el) => !el.closest('.qoption')) // the whole option row is the target, not the bare input
        .map((el) => ({ el, r: el.getBoundingClientRect() }))
        .filter(({ r }) => r.width > 0 && r.height > 0 && (r.height < 43.5 || r.width < 43.5))
        .map(({ el, r }) => `${el.tagName} "${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 30)}" ${Math.round(r.width)}x${Math.round(r.height)}`),
    );
  await page.goto('./');
  await expect(page.getByRole('button', { name: 'Next exercise' })).toBeVisible();
  expect(await tooSmall(), 'home').toEqual([]);
  await page.goto('./#/browse');
  await page.getByRole('button', { name: /^Filters/ }).click();
  expect(await tooSmall(), 'browse').toEqual([]);
  await page.goto('./#/settings');
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
  expect(await tooSmall(), 'settings').toEqual([]);
  await openExercise(page, 'node-senior-012');
  await page.getByRole('button', { name: /^Questions/ }).click();
  expect(await tooSmall(), 'exercise').toEqual([]);
  const option = page.locator('.qoption').first();
  expect((await option.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await revealNow(page);
  await expect(page.getByRole('region', { name: 'Verdict' })).toBeVisible();
  expect(await tooSmall(), 'review').toEqual([]);
});

test('desktop: keyboard shortcuts and a resizable, remembered split', async ({ page }, info) => {
  test.skip(isPhone(info), 'desktop only');
  await openExercise(page, GOLD);
  // Before reveal the code sits centered at a comfortable width.
  const code = page.getByRole('region', { name: /^Code:/ });
  const box = (await code.boundingBox())!;
  expect(box.width).toBeLessThan(1100);
  expect(Math.abs(box.x + box.width / 2 - 640)).toBeLessThan(12);

  await page.keyboard.press('q');
  await expect(page.getByRole('dialog', { name: 'Questions' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Questions' })).toHaveCount(0);
  // A10: without a call, r opens "Your review" (nothing revealed yet); with a call, r reveals.
  await page.keyboard.press('r');
  const yours = page.getByRole('dialog', { name: 'Your review' });
  await expect(yours).toBeVisible();
  await expect(page.getByRole('region', { name: 'Verdict' })).toHaveCount(0);
  await yours.getByRole('radio', { name: /^Smell/ }).check();
  await page.keyboard.press('Escape');
  await expect(yours).toHaveCount(0);
  await page.keyboard.press('r');
  await expect(page.getByRole('region', { name: 'Verdict' })).toBeVisible();

  // Focus rings are visible for keyboard users.
  await page.keyboard.press('Tab');
  const outline = await page.evaluate(() => {
    const el = document.activeElement as HTMLElement;
    const cs = getComputedStyle(el);
    return { style: cs.outlineStyle, width: parseFloat(cs.outlineWidth), tag: el.tagName };
  });
  expect(outline.style).toBe('solid');
  expect(outline.width).toBeGreaterThanOrEqual(2);

  // Drag the splitter; the width sticks after a reload.
  const splitter = page.getByRole('separator', { name: 'Resize the review pane' });
  const start = (await splitter.boundingBox())!;
  expect(Number(await splitter.getAttribute('aria-valuenow'))).toBe(50);
  await page.mouse.move(start.x + start.width / 2, start.y + 300);
  await page.mouse.down();
  await page.mouse.move(start.x - 180, start.y + 300, { steps: 6 });
  await page.mouse.up();
  const moved = (await splitter.boundingBox())!;
  expect(moved.x).toBeLessThan(start.x - 120);
  const pane = Number(await splitter.getAttribute('aria-valuenow'));
  expect(pane).toBeGreaterThan(55);
  await expectNoHorizontalScroll(page, 'after resizing the split');
  await page.reload();
  await expect(page.getByRole('separator', { name: 'Resize the review pane' })).toHaveAttribute('aria-valuenow', String(pane));

  // A10: j / k move through the list only when the exercise was opened from one; "/" jumps to search.
  await page.locator('h1').click();
  await page.keyboard.press('j');
  await page.waitForTimeout(300);
  await expect(page).toHaveURL(/#\/s\/py-mid-017$/); // opened by URL: no list, j does nothing
  await page.goto('./#/browse');
  await page.getByRole('link', { name: /Shipping cost calculator/ }).click();
  await expect(page).toHaveURL(/#\/s\/py-mid-017$/);
  await page.locator('h1').click();
  await page.keyboard.press('j');
  await expect(page).toHaveURL(/#\/s\/ts-junior-003$/);
  await page.keyboard.press('k');
  await expect(page).toHaveURL(/#\/s\/py-mid-017$/);
  await page.keyboard.press('/');
  await expect(page.getByRole('searchbox', { name: 'Search snippets' })).toBeFocused();
  await page.keyboard.type('jqrk');
  await expect(page).toHaveURL(/#\/browse$/);
  await expect(page.getByRole('searchbox', { name: 'Search snippets' })).toHaveValue('jqrk');
});

test('works inside a sandboxed iframe where localStorage throws', async ({ page }) => {
  // A sandboxed frame has an opaque origin, so its module script and stylesheet are CORS requests.
  // Any real static host for such a frame sends this header; vite preview does not by default.
  await page.route('**/assets/**', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, headers: { ...response.headers(), 'access-control-allow-origin': '*' } });
  });
  await page.goto('./');
  await page.setContent(
    `<!doctype html><html><body style="margin:0"><iframe title="app" sandbox="allow-scripts" src="${new URL('./#/s/py-mid-017', page.url().replace(/#.*$/, '')).href}" style="border:0;width:100vw;height:100vh"></iframe></body></html>`,
  );
  const frame = page.frameLocator('iframe');
  await expect(frame.getByRole('region', { name: /^Code:/ })).toBeVisible();
  expect(await frame.locator('html').evaluate(() => {
    try {
      window.localStorage.getItem('x');
      return 'accessible';
    } catch {
      return 'throws';
    }
  })).toBe('throws');
  await frame.getByRole('button', { name: 'Reveal review' }).click();
  await frame.getByRole('dialog', { name: 'Your review' }).getByRole('button', { name: 'Skip and reveal' }).click();
  await expect(frame.getByRole('region', { name: 'Verdict' })).toBeVisible();
});

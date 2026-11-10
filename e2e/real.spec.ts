// Runs against the REAL compiled library (public/data, copied into dist by the build). Nothing is
// mocked. Project "real" in playwright.config.ts; skipped with a message when the library is absent.
//
// For every real snippet: open it cold, grep everything readable (DOM incl. attributes, title, URL,
// localStorage) for spoilers, then reveal and check the review and write-up render.
// Set CRG_REAL_SAMPLE=<n> to check an evenly spaced sample of n snippets instead of all of them.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import type { IndexFile, Snippet } from '../src/types';
import { blockFonts, expectNoHorizontalScroll, pageText, REAL_DATA_DIR, spoilersOf, storageText, stripHtml } from './helpers';

const indexPath = join(REAL_DATA_DIR, 'index.json');
const present = existsSync(indexPath);
const index: IndexFile = present ? (JSON.parse(readFileSync(indexPath, 'utf8')) as IndexFile) : { version: 1, builtAt: '', snippets: [] };

function sample<T>(all: T[]): T[] {
  const n = Number(process.env.CRG_REAL_SAMPLE ?? 0);
  if (!n || n >= all.length) return all;
  return Array.from({ length: n }, (_, i) => all[Math.floor((i * all.length) / n)]!);
}
const metas = sample(index.snippets);

test.describe('real compiled library', () => {
  test.skip(!present, 'public/data/index.json is absent: run `npm run content` (or `npm run compile`) to build the real library, then rerun.');
  test.skip(present && index.snippets.length === 0, 'public/data/index.json has no snippets yet.');

  test('home and browse load the real index without spoilers', async ({ page }) => {
    await blockFonts(page);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto('./');
    await expect(page.getByRole('button', { name: 'Next exercise' })).toBeVisible();
    await expect(page.getByText(new RegExp(`^${index.snippets.length} unread snippets? match`))).toBeVisible();
    await page.goto('./#/browse');
    await expect(page.locator('.rows .row').first()).toBeVisible();
    await expect(page.getByText(`${index.snippets.length} of ${index.snippets.length} ${index.snippets.length === 1 ? 'snippet' : 'snippets'}`)).toBeVisible();
    const text = await pageText(page);
    // Only rows that are rendered could leak; the list is paged, so check those.
    const shown = await page.locator('.rows .row').count();
    for (const m of index.snippets.slice(0, shown)) {
      expect(text, `headline of ${m.id} on Browse`).not.toContain(m.headline.toLowerCase());
    }
    expect(text).not.toContain('pill-');
    expect(errors).toEqual([]);
  });

  test(`open → spoiler grep → reveal for ${metas.length} real snippet(s)`, async ({ page }) => {
    test.setTimeout(60_000 + metas.length * 8_000);
    await blockFonts(page);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));

    for (const m of metas) {
      const s = JSON.parse(readFileSync(join(REAL_DATA_DIR, 's', `${m.id}.json`), 'utf8')) as Snippet;
      await test.step(m.id, async () => {
        await page.goto(`./#/s/${m.id}`);
        const code = page.getByRole('region', { name: /^Code:/ });
        await expect(code).toBeVisible();
        await expect(page.getByRole('heading', { level: 1, name: s.title })).toBeVisible();
        await expect(code.getByRole('button', { name: /^Line \d+$/ })).toHaveCount(s.lines);

        // ---- before reveal: nothing revealing anywhere
        const spoilers = spoilersOf(s);
        const check = async (label: string, kindWord: boolean) => {
          const text = await pageText(page);
          // A tag or canonical name can legitimately occur in the code or the context the learner
          // is shown (e.g. a tag "retry" in a retry helper). Those are not leaks, so only strings
          // that are absent from the neutral material are checked.
          const neutral = [s.title, s.context, s.code.source, ...s.questions.flatMap((q) => [stripHtml(q.prompt), ...('options' in q ? q.options.map(stripHtml) : [])])].join('\n').toLowerCase();
          for (const sp of spoilers) {
            if (neutral.includes(sp)) continue;
            expect(text, `"${sp}" readable on ${m.id} (${label})`).not.toContain(sp);
          }
          if (kindWord && !new RegExp(`\\b${s.kind}\\b`).test(neutral)) expect(text, `kind word on ${m.id} (${label})`).not.toMatch(new RegExp(`\\b${s.kind}\\b`));
          expect(text).not.toContain('pill-');
          expect(await page.locator('.thread, .verdict, .writeup, [data-crg-improved]').count()).toBe(0);
          // Storage: this snippet's record holds no verdict yet (earlier, revealed snippets may).
          const record = await page.evaluate((id) => JSON.stringify((JSON.parse(window.localStorage.getItem('crg.progress.v1') ?? '{}') as Record<string, unknown>)[id] ?? null), m.id);
          expect(record, `correctness stored before reveal on ${m.id}`).not.toContain('correct');
          expect(await storageText(page)).not.toContain(s.headline.toLowerCase());
        };
        await check('reading', true);

        const questions = page.getByRole('button', { name: /^Questions \(/ });
        expect(await questions.count()).toBe(s.questions.length > 0 ? 1 : 0);
        if (s.questions.length > 0) {
          await questions.click();
          const panel = page.getByRole('dialog', { name: 'Questions' });
          await expect(panel).toBeVisible();
          // Lock the first question in if it is a choice question: storage must still hold no verdict.
          const first = s.questions[0]!;
          if (first.type === 'mcq' || first.type === 'multi') {
            await panel.locator('.qoption').first().click();
            await panel.getByRole('button', { name: 'Lock in answer' }).click();
            await expect(panel.getByText(/Answer locked in/)).toBeVisible();
          }
          await check('questions open', false);
          const text = await pageText(page);
          for (const q of s.questions) expect(text, `explanation of ${q.id} on ${m.id}`).not.toContain(stripHtml(q.explanation));
          await page.keyboard.press('Escape');
        }
        await expectNoHorizontalScroll(page, `${m.id} before reveal`);

        // ---- reveal
        await page.getByRole('button', { name: 'Reveal review' }).click();
        const verdict = page.getByRole('region', { name: 'Verdict' });
        await expect(verdict.getByRole('heading', { name: s.headline })).toBeVisible();
        const annotated = page.getByRole('region', { name: /Annotated copy/ });
        await expect(annotated.getByRole('article')).toHaveCount(s.review.length);
        // The original view is still there and carries no comments.
        await expect(code).toBeVisible();
        await expect(code.getByRole('article')).toHaveCount(0);
        await expectNoHorizontalScroll(page, `${m.id} review`);

        await page.getByRole('tab', { name: 'Write-up' }).click();
        await expect(page.locator('.writeup-section')).toHaveCount(s.writeup.length);
        await expect(page.getByRole('heading', { level: 3, name: s.writeup[0]!.section, exact: true })).toBeVisible();
        const toggle = page.getByRole('group', { name: 'Code version' });
        if (s.improved) {
          await expect(toggle).toHaveCount(1);
          await toggle.getByRole('button', { name: 'Diff' }).click();
          await expect(page.getByRole('region', { name: /^Diff between/ }).locator('.cl')).toHaveCount(s.diff!.length);
        } else {
          await expect(toggle).toHaveCount(0);
        }
        await expect(page.locator('[data-crg-improved]')).toHaveCount(0);
        await expectNoHorizontalScroll(page, `${m.id} write-up`);
      });
    }
    expect(errors, 'no uncaught page errors').toEqual([]);
  });
});

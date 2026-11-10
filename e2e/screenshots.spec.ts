// Captures the review screenshots into e2e/screenshots/ for both projects (phone and desktop).
// Fonts are allowed through here so the shots show the real typography when the network is available.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { expectNoHorizontalScroll, mockData, openExercise, SCREENSHOT_DIR } from './helpers';

const GOLD = 'py-mid-017';

async function settle(page: Page) {
  await page.evaluate(() => Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 4000))]));
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.());
}

test('capture screenshots', async ({ page }, info) => {
  test.setTimeout(120_000);
  mkdirSync(SCREENSHOT_DIR, { recursive: true });
  const shot = async (name: string) => {
    await settle(page);
    await expectNoHorizontalScroll(page, `screenshot ${name}`);
    await page.screenshot({ path: join(SCREENSHOT_DIR, `${info.project.name}-${name}.png`) });
  };
  await mockData(page);
  await page.emulateMedia({ colorScheme: 'light' });

  // Some history so Home has something to show.
  await page.goto('./');
  await page.evaluate(() => {
    const at = (d: number) => new Date(Date.UTC(2026, 10, d, 9)).toISOString();
    window.localStorage.setItem('crg.prefs.v1', JSON.stringify({ seed: 'screens', filters: { levels: ['junior', 'mid'] } }));
    window.localStorage.setItem(
      'crg.progress.v1',
      JSON.stringify({
        'ts-junior-003': { status: 'revealed', updatedAt: at(5), answers: { q1: { correct: true, value: [15] }, q2: { correct: false, value: [0] } } },
        'react-junior-002': { status: 'revealed', updatedAt: at(6) },
        'node-mid-005': { status: 'opened', updatedAt: at(8), bookmarked: true },
      }),
    );
  });
  await page.reload();
  await expect(page.getByRole('link', { name: /Continue/ })).toBeVisible();
  await shot('home-light');

  await page.goto('./#/browse');
  await expect(page.locator('.rows .row').first()).toBeVisible();
  await shot('browse-light');

  // Exercise before reveal
  await openExercise(page, GOLD);
  await shot('exercise-light');

  // Questions open, on the line question with a line selected
  await page.getByRole('button', { name: 'Questions (3)' }).click();
  const panel = page.getByRole('dialog', { name: 'Questions' });
  await panel.getByText('Nothing', { exact: true }).click();
  await panel.getByRole('button', { name: 'Lock in answer' }).click();
  await shot('questions-mcq-light');
  await panel.getByRole('button', { name: 'Next question' }).click();
  const line28 = page.getByRole('region', { name: /^Code:/ }).getByRole('button', { name: 'Line 28', exact: true });
  await line28.scrollIntoViewIfNeeded();
  await line28.click();
  await shot('questions-light');
  await panel.getByRole('button', { name: 'Lock in answer' }).click();

  // After reveal: review
  await page.getByRole('button', { name: 'Reveal review' }).click();
  await expect(page.getByRole('region', { name: 'Verdict' })).toBeVisible();
  await shot('review-light');
  const annotated = page.getByRole('region', { name: /Annotated copy/ });
  await annotated.scrollIntoViewIfNeeded();
  await annotated.getByRole('article').nth(2).scrollIntoViewIfNeeded();
  await shot('review-threads-light');

  // Write-up with the diff
  await page.getByRole('tab', { name: 'Write-up' }).click();
  await expect(page.getByRole('heading', { level: 3, name: 'What to notice' })).toBeVisible();
  await page.getByRole('heading', { level: 3, name: 'What to notice' }).scrollIntoViewIfNeeded();
  await shot('writeup-light');
  const version = page.getByRole('group', { name: 'Code version' });
  await version.getByRole('button', { name: 'Diff' }).click();
  await page.getByRole('heading', { level: 3, name: 'Improved version' }).evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await shot('writeup-diff-light');

  // Dark theme
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await shot('writeup-diff-dark');
  await page.getByRole('tab', { name: 'Review' }).click();
  await page.getByRole('region', { name: /Annotated copy/ }).getByRole('article').nth(2).scrollIntoViewIfNeeded();
  await shot('review-dark');
  await openExercise(page, 'node-senior-012');
  await shot('exercise-long-dark');
  await page.goto('./#/');
  await expect(page.getByRole('button', { name: 'Next exercise' })).toBeVisible();
  await shot('home-dark');
  await page.goto('./#/settings');
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
  await shot('settings-dark');
});

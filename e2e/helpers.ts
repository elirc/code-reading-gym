import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, type BrowserContext, type Page, type TestInfo } from '@playwright/test';
import type { IndexFile, Snippet } from '../src/types';

const here = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = join(here, '..');
export const FIXTURE_DIR = join(here, 'fixtures', 'data');
export const REAL_DATA_DIR = join(REPO_ROOT, 'public', 'data');
/** Untracked (.cache/ is gitignored): a run never dirties the working tree. */
export const SCREENSHOT_DIR = join(REPO_ROOT, '.cache', 'e2e-screenshots');

export const indexFile = JSON.parse(readFileSync(join(FIXTURE_DIR, 'index.json'), 'utf8')) as IndexFile;
export const loadSnippet = (id: string) => JSON.parse(readFileSync(join(FIXTURE_DIR, 's', `${id}.json`), 'utf8')) as Snippet;

export const codeTheme = JSON.parse(readFileSync(join(here, '..', 'src', 'code-theme.json'), 'utf8')) as Record<'light' | 'dark', { bg: string; bgTint: string; fg: string }>;
export const hexToRgb = (hex: string) => `rgb(${parseInt(hex.slice(1, 3), 16)}, ${parseInt(hex.slice(3, 5), 16)}, ${parseInt(hex.slice(5, 7), 16)})`;

export const isPhone = (info: TestInfo) => info.project.name === 'phone';

const JSON_HEADERS = { 'Access-Control-Allow-Origin': '*' };

/** Serve the hand-built fixture library for every ./data/ request, whatever public/data holds. */
export async function mockData(target: Page | BrowserContext): Promise<void> {
  await target.route('**/data/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    const rel = decodeURIComponent(path.slice(path.lastIndexOf('/data/') + '/data/'.length));
    const file = normalize(join(FIXTURE_DIR, rel));
    if (!file.startsWith(FIXTURE_DIR + sep) || !existsSync(file)) return route.fulfill({ status: 404, body: 'not found' });
    return route.fulfill({ status: 200, contentType: 'application/json', headers: JSON_HEADERS, body: readFileSync(file) });
  });
}

/** Replace one snippet file with a modified copy (routes added later win over mockData). */
export async function overrideSnippet(page: Page, id: string, change: (s: Snippet) => unknown): Promise<void> {
  await page.route(`**/data/s/${id}.json`, (route) => route.fulfill({ status: 200, contentType: 'application/json', headers: JSON_HEADERS, body: JSON.stringify(change(loadSnippet(id))) }));
}

export async function overrideIndex(page: Page, index: IndexFile): Promise<void> {
  await page.route('**/data/index.json', (route) => route.fulfill({ status: 200, contentType: 'application/json', headers: JSON_HEADERS, body: JSON.stringify(index) }));
}

/** Keeps the smoke run hermetic: the app must work without its web fonts. */
export async function blockFonts(target: Page | BrowserContext): Promise<void> {
  await target.route(/fonts\.(googleapis|gstatic)\.com/, (route) => route.abort());
}

/** Fails if anything other than the fixtures, the app itself or Google Fonts is requested. */
export function trackExternalRequests(page: Page): string[] {
  const external: string[] = [];
  page.on('request', (req) => {
    const url = req.url();
    if (url.startsWith('data:') || url.startsWith('blob:')) return;
    const host = new URL(url).host;
    if (host === '127.0.0.1:4317' || /fonts\.(googleapis|gstatic)\.com$/.test(host)) return;
    external.push(url);
  });
  return external;
}

export async function expectNoHorizontalScroll(page: Page, label: string): Promise<void> {
  const m = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
    bodyScrollWidth: document.body.scrollWidth,
  }));
  expect(m.scrollWidth, `page scrolls sideways at: ${label}`).toBeLessThanOrEqual(m.clientWidth);
  expect(m.bodyScrollWidth, `body is wider than the viewport at: ${label}`).toBeLessThanOrEqual(m.clientWidth);
}

/** Everything readable from the page: DOM (attributes included), title and URL. */
export async function pageText(page: Page): Promise<string> {
  const html = await page.evaluate(() => document.documentElement.outerHTML);
  return [html, await page.title(), page.url()].join('\n').toLowerCase();
}

/** Everything the page has put in localStorage. */
export async function storageText(page: Page): Promise<string> {
  return (await page.evaluate(() => Object.keys(window.localStorage).map((k) => `${k}=${window.localStorage.getItem(k)}`).join('\n'))).toLowerCase();
}

export const stripHtml = (html: string) => html.replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').toLowerCase();

/** Strings that must not be readable before reveal. */
export function spoilersOf(s: Snippet): string[] {
  return [s.headline, ...s.tags, ...s.smells, ...s.refactorings, ...(s.bugClass ? [s.bugClass] : []), ...s.review.map((c) => stripHtml(c.html).slice(0, 30)), ...s.writeup.map((w) => stripHtml(w.html).slice(0, 40))]
    .map((x) => x.toLowerCase().trim())
    .filter((x) => x.length >= 4);
}

/**
 * Reveal. Without a call, Reveal opens "Your review" first: this takes the "Skip and reveal" link
 * there, unless the test made a call already.
 */
export async function revealNow(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Reveal review' }).first().click();
  const skip = page.getByRole('button', { name: 'Skip and reveal' });
  if (await skip.isVisible().catch(() => false)) await skip.click();
}

/** Make a call in "Your review" (opens and closes the panel). */
export async function makeCall(page: Page, kind: 'Bug' | 'Smell' | 'Looks fine', confidence?: 'Guess' | 'Leaning' | 'Sure'): Promise<void> {
  await page.getByRole('button', { name: /^Your (call|review)$/ }).first().click();
  const panel = page.getByRole('dialog', { name: 'Your review' });
  await panel.getByRole('radio', { name: new RegExp(`^${kind}`) }).check();
  if (confidence) await panel.getByRole('button', { name: confidence, exact: true }).click();
  await page.keyboard.press('Escape');
}

export async function openExercise(page: Page, id: string): Promise<void> {
  await page.goto(`./#/s/${id}`);
  await expect(page.getByRole('region', { name: /^Code:/ })).toBeVisible();
}

/**
 * For each code row in `scope`, how far below its line number the first glyph of text starts, in
 * line heights. A value near 0 is right; about 1 means "blank first row, code starts a row down".
 */
export async function firstGlyphOffsets(page: Page, scope: string): Promise<{ line: number; offset: number }[]> {
  return page.evaluate((sel) => {
    const out: { line: number; offset: number }[] = [];
    for (const row of document.querySelectorAll<HTMLElement>(`${sel} .cl`)) {
      const ln = row.querySelector<HTMLElement>('.ln');
      // The first character of an indented line sits in .lh (kept with the indentation), else in .lt.
      const lt = row.querySelector<HTMLElement>('.lh') ?? row.querySelector<HTMLElement>('.lt');
      if (!ln || !lt) continue;
      const walker = document.createTreeWalker(lt, NodeFilter.SHOW_TEXT);
      let node = walker.nextNode() as Text | null;
      while (node && !/\S/.test(node.data)) node = walker.nextNode() as Text | null;
      if (!node) continue;
      const range = document.createRange();
      const at = node.data.search(/\S/);
      range.setStart(node, at);
      range.setEnd(node, at + 1);
      const glyph = range.getClientRects()[0];
      if (!glyph) continue;
      const lineHeight = parseFloat(getComputedStyle(lt).lineHeight);
      out.push({ line: Number(ln.textContent), offset: (glyph.top - ln.getBoundingClientRect().top) / lineHeight });
    }
    return out;
  }, scope);
}

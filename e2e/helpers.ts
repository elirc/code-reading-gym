import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, type Page, type TestInfo } from '@playwright/test';
import type { IndexFile, Snippet } from '../src/types';

const here = dirname(fileURLToPath(import.meta.url));
export const FIXTURE_DIR = join(here, 'fixtures', 'data');
export const SCREENSHOT_DIR = join(here, 'screenshots');

export const indexFile = JSON.parse(readFileSync(join(FIXTURE_DIR, 'index.json'), 'utf8')) as IndexFile;
export const loadSnippet = (id: string) => JSON.parse(readFileSync(join(FIXTURE_DIR, 's', `${id}.json`), 'utf8')) as Snippet;

export const codeTheme = JSON.parse(readFileSync(join(here, '..', 'src', 'code-theme.json'), 'utf8')) as Record<'light' | 'dark', { bg: string; bgTint: string; fg: string }>;

export const isPhone = (info: TestInfo) => info.project.name === 'phone';

/** Serve the hand-built fixture library for every ./data/ request, whatever public/data holds. */
export async function mockData(page: Page): Promise<void> {
  await page.route('**/data/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    const rel = decodeURIComponent(path.slice(path.lastIndexOf('/data/') + '/data/'.length));
    const file = normalize(join(FIXTURE_DIR, rel));
    if (!file.startsWith(FIXTURE_DIR + sep) || !existsSync(file)) return route.fulfill({ status: 404, body: 'not found' });
    return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: readFileSync(file) });
  });
}

/** Keeps the smoke run hermetic: the app must work without its web fonts. */
export async function blockFonts(page: Page): Promise<void> {
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (route) => route.abort());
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

export async function openExercise(page: Page, id: string): Promise<void> {
  await page.goto(`./#/s/${id}`);
  await expect(page.getByRole('region', { name: /^Code:/ })).toBeVisible();
}

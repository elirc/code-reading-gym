// Screenshots of the small-fix UI: phone and desktop reveal (note under verdict, What next), Home Continue, Browse note, shortcut overlay.
import { chromium } from '@playwright/test';

const BASE = process.argv[2] ?? 'http://127.0.0.1:4520/';
const OUT = process.argv[3];
const progress = {
  'ts-mid-001': { status: 'opened', updatedAt: '2026-11-10T00:00:00.000Z' },
  'node-senior-008': { status: 'opened', updatedAt: '2026-11-11T00:00:00.000Z' },
  'react-mid-006': { status: 'revealed', updatedAt: '2026-11-09T00:00:00.000Z', note: 'Cleanup belongs to the run that started the work', answers: { q1: { value: [0], correct: false } } },
};

const browser = await chromium.launch();
for (const [name, opts] of [
  ['phone', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true }],
  ['desktop', { viewport: { width: 1280, height: 800 } }],
]) {
  const ctx = await browser.newContext(opts);
  await ctx.addInitScript((p) => {
    if (!localStorage.getItem('crg.progress.v1')) localStorage.setItem('crg.progress.v1', JSON.stringify(p));
  }, progress);
  const page = await ctx.newPage();
  await page.goto(BASE);
  await page.getByRole('button', { name: 'Next exercise' }).waitFor();
  await page.screenshot({ path: `${OUT}/${name}-home.png`, fullPage: true });
  await page.goto(`${BASE}#/browse`);
  await page.getByRole('searchbox').waitFor();
  await page.screenshot({ path: `${OUT}/${name}-browse.png`, fullPage: true });
  await page.goto(`${BASE}#/s/py-mid-017`);
  await page.getByRole('button', { name: 'Reveal review' }).click();
  await page.getByRole('region', { name: 'Verdict' }).waitFor();
  await page.screenshot({ path: `${OUT}/${name}-reveal-top.png` });
  await page.getByRole('region', { name: 'What next' }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${OUT}/${name}-what-next.png` });
  if (name === 'desktop') {
    await page.keyboard.press('?');
    await page.getByRole('dialog', { name: 'Keyboard shortcuts' }).waitFor();
    await page.screenshot({ path: `${OUT}/${name}-shortcuts.png` });
  }
  await ctx.close();
}
await browser.close();
console.log('done');

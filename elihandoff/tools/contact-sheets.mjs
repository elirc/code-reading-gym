// One contact sheet per screen from shots-browser.mjs output: phone light | phone dark on top (1x),
// desktop light | desktop dark below (half size). Full-page shots are cropped to 1400 CSS px tall.
//   node elihandoff/tools/contact-sheets.mjs <shotsDir> <sheetsDir> [name,name]
import { readdirSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from '@playwright/test';

const [IN, OUT, only] = process.argv.slice(2);
mkdirSync(OUT, { recursive: true });
const names = [...new Set(readdirSync(IN).filter((f) => f.endsWith('.png')).map((f) => f.replace(/^(phone|desktop)-(light|dark)-/, '').replace(/\.png$/, '')))].filter((n) => !only || only.split(',').includes(n));
const uri = (f) => {
  try {
    return `data:image/png;base64,${readFileSync(join(IN, f)).toString('base64')}`;
  } catch {
    return '';
  }
};
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1290, height: 800 } });
for (const n of names) {
  const img = (combo, w) => {
    const src = uri(`${combo}-${n}.png`);
    return src ? `<div class="c"><b>${combo}</b><div class="f" style="width:${w}px"><img src="${src}" style="width:${w}px"></div></div>` : `<div class="c"><b>${combo} (missing)</b></div>`;
  };
  await page.setContent(`<style>body{margin:0;font:12px sans-serif;background:#888}.r{display:flex;gap:6px;padding:3px}.f{max-height:1400px;overflow:hidden}img{display:block}b{display:block;color:#fff}</style>
    <div class="r">${img('phone-light', 390)}${img('phone-dark', 390)}</div><div class="r">${img('desktop-light', 640)}${img('desktop-dark', 640)}</div>`);
  await page.waitForLoadState('load');
  await page.screenshot({ path: join(OUT, `${n}.png`), fullPage: true });
}
await browser.close();
console.log(`sheets: ${names.length}`);

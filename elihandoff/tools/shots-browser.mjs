// Screenshots of the A10 UI in a real browser: phone (390x844, touch) and desktop (1280x800), light and dark.
//
//   bash elihandoff/tools/heavy.sh <label> bash -c "npx vite build && node elihandoff/tools/shots-browser.mjs [outDir] [only]"
//
// Serves dist/ with vite preview on port 4319 (stopped at the end) and the e2e fixture library, augmented
// with the new fields (why, points, noticeFirst, falseAlarm, proof) plus a hand-built diff exercise and a
// multi-file exercise that follow src/types.ts. Nothing here reads public/data.
// `only` (optional) is a comma list of combo names, e.g. "phone-light,desktop-dark".
import { readFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { preview } from 'vite';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const FIX = join(ROOT, 'e2e', 'fixtures', 'data');
const OUT = process.argv[2] ?? join(ROOT, 'elihandoff', 'shots');
const ONLY = process.argv[3]?.split(',');
const PORT = 4319;
const BASE = `http://127.0.0.1:${PORT}/`;
mkdirSync(OUT, { recursive: true });

const read = (rel) => JSON.parse(readFileSync(join(FIX, rel), 'utf8'));
const index = read('index.json');
const snip = Object.fromEntries(index.snippets.map((m) => [m.id, read(`s/${m.id}.json`)]));

// ---- fixture augmentation (new A10 fields) ----
const span = (t) => `<span style="--sl:#1f2933;--sd:#d7dde5">${t.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</span>`;
{
  const g = snip['py-mid-017'];
  g.noticeFirst = [23, 28];
  g.findings = g.review.filter((c) => c.severity !== 'praise').length;
  const q1 = g.questions.find((q) => q.type === 'mcq');
  q1.why = q1.options.map((_, i) => (i === 0 ? 'Tempting because the flag reads like it only adds a surcharge, so it looks additive.' : i === 1 ? '' : 'Tempting if you trace the express branch first and stop there.'));
  q1.why[1] = 'Tempting if you assume the free-shipping flag wins over everything, which it does not here.';
  const short = g.questions.find((q) => q.type === 'short');
  if (short) short.points = ['Names the business rule that is duplicated', 'Says where the rule should live instead', 'Mentions the change that would break it'];
  g.proof = {
    file: 'test_shipping.py',
    language: 'python',
    test: 'def test_free_shipping_ignores_express():\n    order = Order(weight_kg=2.0, country="DE")\n    assert calculate_shipping(order, False, True) == 0',
    testHtml: ['def test_free_shipping_ignores_express():', '    order = Order(weight_kg=2.0, country="DE")', '    assert calculate_shipping(order, False, True) == 0'].map(span),
    checks: [
      { name: 'pytest:original', detail: 'passed: 33 passed' },
      { name: 'pytest:improved', detail: 'passed: 33 passed' },
    ],
  };
  snip['py-junior-004'].falseAlarm = '<p>A reviewer is tempted to say the <code>for</code> loop should be a comprehension. It reads fine as it is, and the early <code>continue</code> keeps the skip rule visible.</p>';
}
// Index metadata the scheduler and Home need (smells, bug class, findings, primary).
for (const m of index.snippets) {
  const s = snip[m.id];
  m.smells = s.smells;
  m.bugClass = s.bugClass;
  const findings = s.review.map((c, i) => ({ c, i })).filter(({ c }) => c.severity !== 'praise');
  m.findings = findings.length;
  m.primary = findings.length ? findings.sort((a, b) => (a.c.severity === 'bug' ? -1 : 0) - (b.c.severity === 'bug' ? -1 : 0))[0].i : null;
  if (s.noticeFirst) m.noticeFirst = s.noticeFirst;
}
// A diff exercise: the PR turns the correct paginate into the buggy one.
{
  const base = snip['ts-junior-003'];
  const id = 'ts-mid-901';
  const s = structuredClone(base);
  Object.assign(s, {
    id,
    title: 'Pagination helper refactor (pull request)',
    level: 'mid',
    format: 'diff',
    context: 'A pull request against a shared TypeScript utilities package. Review the change as you would on GitHub.',
    contextHtml: undefined,
    pr: {
      description: 'Simplify `paginate` so it computes the end index once.',
      descriptionHtml: '<p>Simplify <code>paginate</code> so it computes the end index once, and clamp the page number before slicing. No behaviour change intended; existing callers pass 1-based pages.</p>',
      base: { source: base.improved.source, html: base.improved.html },
      diff: base.diff.map((d) => ({ ...d, t: d.t === '+' ? '-' : d.t === '-' ? '+' : ' ' })),
    },
  });
  delete s.contextHtml;
  snip[id] = s;
  index.snippets.push({ ...index.snippets.find((m) => m.id === base.id), id, title: s.title, level: 'mid', format: 'diff' });
}
// A multi-file exercise: the order table split into a types file and the component.
{
  const base = snip['react-mid-008'];
  const id = 'react-mid-902';
  const s = structuredClone(base);
  Object.assign(s, {
    id,
    title: 'Order table across two files',
    format: 'multi-file',
    files: [
      { name: 'src/orders/types.ts', start: 1, end: 8 },
      { name: 'src/orders/OrderTable.tsx', start: 9, end: 64 },
    ],
  });
  snip[id] = s;
  index.snippets.push({ ...index.snippets.find((m) => m.id === base.id), id, title: s.title, format: 'multi-file' });
}

async function serveData(ctx) {
  await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  await ctx.route('**/data/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    const rel = decodeURIComponent(path.slice(path.lastIndexOf('/data/') + 6));
    let body;
    if (rel === 'index.json') body = index;
    else {
      const m = /^s\/(.+)\.json$/.exec(rel);
      body = m && snip[m[1]];
    }
    if (!body) return route.fulfill({ status: 404, body: 'not found' });
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
}

const iso = (minsAgo) => new Date(Date.now() - minsAgo * 60000).toISOString();
const seededProgress = () => ({
  'py-mid-017': { status: 'revealed', updatedAt: iso(50), revealedAt: iso(50), call: { kind: 'smell', confidence: 'sure', final: true, at: iso(51) }, checks: { 0: { mark: 'caught', at: iso(49) }, 2: { mark: 'partly', at: iso(49) }, 3: { mark: 'missed', at: iso(49) } }, answers: { q1: { value: 1, correct: true, final: true, at: iso(52) } } },
  'ts-junior-003': { status: 'revealed', updatedAt: iso(40), revealedAt: iso(40), call: { kind: 'clean', confidence: 'sure', final: true, at: iso(41) }, checks: { 3: { mark: 'missed', at: iso(39) } }, answers: { q1: { value: [14], correct: false, final: true, at: iso(42) } } },
  'react-junior-002': { status: 'revealed', updatedAt: iso(30), revealedAt: iso(30), call: { kind: 'bug', confidence: 'leaning', final: true, at: iso(31) }, checks: { 0: { mark: 'caught', at: iso(29) } } },
  'py-junior-004': { status: 'revealed', updatedAt: iso(20), revealedAt: iso(20), call: { kind: 'bug', confidence: 'guess', final: true, at: iso(21) }, note: 'The skip rule was fine, I over-read the loop.', noteAt: iso(19) },
  'node-mid-005': { status: 'opened', updatedAt: iso(10) },
});
const seededPrefs = (extra = {}) => ({ onboarded: true, ...extra });

const COMBOS = [
  ['phone-light', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, colorScheme: 'light' }],
  ['phone-dark', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, colorScheme: 'dark' }],
  ['desktop-light', { viewport: { width: 1280, height: 800 }, colorScheme: 'light' }],
  ['desktop-dark', { viewport: { width: 1280, height: 800 }, colorScheme: 'dark' }],
].filter(([n]) => !ONLY || ONLY.includes(n));

const problems = [];
/** Overflow, small tap targets and clipped text on what is on screen now. */
async function audit(page, label, phone) {
  const r = await page.evaluate((phone) => {
    const out = [];
    const de = document.documentElement;
    if (de.scrollWidth > de.clientWidth + 1) out.push(`page scrolls sideways (${de.scrollWidth} > ${de.clientWidth})`);
    const vw = de.clientWidth;
    for (const el of document.querySelectorAll('button, a[href], input, select, textarea, summary, [role="tab"], [role="switch"], label.yr-choice')) {
      const b = el.getBoundingClientRect();
      if (b.width === 0 || b.height === 0) continue;
      const st = getComputedStyle(el);
      if (st.visibility === 'hidden') continue;
      const name = (el.getAttribute('aria-label') ?? el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40);
      if (b.right > vw + 1 && !el.closest('.code-scroll, .code-body, .diff, pre, .table-wrap, .prose table')) out.push(`off the right edge: ${el.tagName} "${name}" right=${Math.round(b.right)}`);
      if (phone && !el.classList.contains('ln') && !el.classList.contains('skip-link') && !el.closest('.qoption') && !el.closest('.prose') && !(el.tagName === 'A' && el.closest('p, li') && !el.classList.contains('btn')) && (b.height < 43.5 || b.width < 43.5)) {
        if (el.tagName === 'INPUT' && (el.type === 'radio' || el.type === 'checkbox') && el.closest('label')) continue;
        out.push(`small target ${el.tagName}.${[...el.classList].join('.')} "${name}" ${Math.round(b.width)}x${Math.round(b.height)}`);
      }
    }
    return out;
  }, phone);
  for (const x of r) problems.push(`${label}: ${x}`);
}

const server = await preview({ root: ROOT, logLevel: 'warn', preview: { port: PORT, host: '127.0.0.1', strictPort: true } });
const browser = await chromium.launch();
try {
  for (const [combo, opts] of COMBOS) {
    const phone = combo.startsWith('phone');
    const shot = async (page, name, full = false) => {
      await page.waitForTimeout(150);
      await page.screenshot({ path: join(OUT, `${combo}-${name}.png`), fullPage: full });
      await audit(page, `${combo}-${name}`, phone);
    };
    const step = async (name, fn) => {
      try {
        await fn();
      } catch (e) {
        problems.push(`${combo} [${name}]: FAILED ${String(e).split('\n')[0]}`);
      }
    };
    const fresh = async ({ progress = null, prefs = seededPrefs() } = {}) => {
      const ctx = await browser.newContext(opts);
      await serveData(ctx);
      await ctx.addInitScript(({ progress, prefs }) => {
        if (sessionStorage.getItem('shots-seeded')) return;
        sessionStorage.setItem('shots-seeded', '1');
        localStorage.clear();
        if (progress) localStorage.setItem('crg.progress.v1', JSON.stringify(progress));
        if (prefs) localStorage.setItem('crg.prefs.v1', JSON.stringify(prefs));
      }, { progress, prefs });
      const page = await ctx.newPage();
      page.on('pageerror', (e) => problems.push(`${combo}: page error ${e}`));
      return { ctx, page };
    };
    const tapLine = async (page, n) => {
      const l = page.getByRole('region', { name: /^Code:/ }).getByRole('button', { name: `Line ${n}`, exact: true });
      await l.scrollIntoViewIfNeeded();
      if (phone) await l.tap();
      else await l.click();
    };

    // ---- Home: first run (placement) ----
    await step('Home: first run (placement)', async () => {
      const { ctx, page } = await fresh({ prefs: null });
      await page.goto(BASE);
      await page.getByRole('button', { name: 'Next exercise' }).waitFor();
      await shot(page, 'home-first-run', true);
      await ctx.close();
    });
    // ---- Home with history: workouts, review again, skill rates; workout summary; set; glossary ----
    await step('Home with history: workouts, review agai', async () => {
      const done = ['py-mid-017', 'ts-junior-003', 'react-junior-002'];
      const { ctx, page } = await fresh({ progress: seededProgress(), prefs: seededPrefs({ workout: { target: 3, done, startedAt: iso(55), finishedAt: iso(30) } }) });
      await page.goto(BASE);
      await page.getByRole('button', { name: 'Next exercise' }).waitFor();
      await shot(page, 'home-progress', true);
      await page.goto(`${BASE}#/workout`);
      await page.getByRole('heading', { level: 1, name: 'Workout summary' }).waitFor();
      await shot(page, 'workout-summary', true);
      await page.goto(`${BASE}#/set/py-mid-017,node-mid-005,ts-mid-901,react-mid-902`);
      await page.locator('h1').first().waitFor();
      await shot(page, 'set', true);
      await page.goto(`${BASE}#/glossary`);
      await page.locator('h1').first().waitFor();
      await shot(page, 'glossary', false);
      await page.goto(`${BASE}#/glossary/Flag%20Argument`);
      await page.locator('h1').first().waitFor();
      await page.waitForTimeout(300);
      await shot(page, 'glossary-term');
      await page.goto(`${BASE}#/browse`);
      await page.getByRole('searchbox').waitFor();
      await shot(page, 'browse', false);
      // Settings: interview mode on, reset confirm open.
      await page.goto(`${BASE}#/settings`);
      await page.getByRole('heading', { level: 1, name: 'Settings' }).waitFor();
      await shot(page, 'settings', true);
      await page.getByRole('switch', { name: 'Interview mode' }).click();
      const reset = page.getByRole('button', { name: /^Reset progress/ }).first();
      await reset.scrollIntoViewIfNeeded();
      await reset.click();
      await page.waitForTimeout(200);
      await shot(page, 'settings-reset-confirm', true);
      await ctx.close();
    });
    // ---- The learning loop on the gold: your review, questions, reveal, compare ----
    await step('The learning loop on the gold: your revi', async () => {
      const { ctx, page } = await fresh();
      await page.goto(`${BASE}#/s/py-mid-017`);
      await page.getByRole('region', { name: /^Code:/ }).waitFor();
      await shot(page, 'ex-reading');
      await page.getByRole('button', { name: 'Reveal review' }).first().click();
      const yr = page.getByRole('dialog', { name: 'Your review' });
      await yr.waitFor();
      await shot(page, 'yr-need-call');
      await yr.getByRole('radio', { name: /^Smell/ }).check();
      await yr.getByRole('button', { name: 'Sure' }).click();
      await yr.getByRole('button', { name: 'Add a comment' }).click();
      await tapLine(page, 23);
      await tapLine(page, 25);
      await yr.getByRole('combobox').selectOption({ index: 3 });
      await yr.getByRole('textbox', { name: 'Comment' }).fill('The free-shipping rule is repeated here and in the express branch; one change will miss the other.');
      await yr.getByRole('button', { name: 'Comment', exact: false }).first().scrollIntoViewIfNeeded().catch(() => {});
      await shot(page, 'yr-draft');
      await yr.getByRole('button', { name: 'Save comment' }).click();
      await yr.getByRole('button', { name: 'Add a comment' }).click();
      await tapLine(page, 1);
      await yr.getByRole('textbox', { name: 'Comment' }).fill('Two booleans in the signature.');
      await yr.getByRole('button', { name: 'Save comment' }).click();
      await yr.getByRole('heading', { name: 'Your review' }).scrollIntoViewIfNeeded();
      await shot(page, 'yr-with-call');
      await page.keyboard.press('Escape');
      // Questions: answer all three.
      await page.getByRole('button', { name: 'Questions (3)' }).click();
      const qp = page.getByRole('dialog', { name: 'Questions' });
      await qp.locator('.qoption').nth(1).click();
      await qp.getByRole('button', { name: 'Next question' }).click();
      await tapLine(page, 28);
      await qp.getByRole('button', { name: 'Next question' }).click();
      await qp.getByRole('textbox').first().fill('The rule for free shipping lives in two places; it should be one function.');
      await shot(page, 'questions-short');
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: 'Reveal review' }).first().click();
      const verdict = page.getByRole('region', { name: 'Verdict' });
      await verdict.waitFor();
      await shot(page, 'reveal-top');
      const compare = page.locator('.compare');
      await compare.scrollIntoViewIfNeeded();
      await shot(page, 'compare');
      const marks = compare.getByRole('button', { name: 'Caught it' });
      await marks.first().click();
      await compare.getByRole('button', { name: 'Partly' }).nth(1).click();
      await compare.getByRole('button', { name: 'Missed it' }).nth(2).click();
      await compare.locator('.compare-finding').nth(2).scrollIntoViewIfNeeded();
      await shot(page, 'compare-marked');
      await page.locator('.code-annotated .code-start').first().scrollIntoViewIfNeeded().catch(() => {});
      await shot(page, 'annotated-start-here');
      await page.locator('.thread-mine').first().scrollIntoViewIfNeeded();
      await shot(page, 'annotated-you-thread');
      const results = page.getByRole('region', { name: 'Question results' });
      await results.scrollIntoViewIfNeeded();
      await shot(page, 'question-results');
      await results.locator('.option-review summary').first().click().catch(() => {});
      await results.locator('.option-review').first().scrollIntoViewIfNeeded().catch(() => {});
      await shot(page, 'question-why');
      await results.locator('.point').first().scrollIntoViewIfNeeded().catch(() => {});
      await results.locator('.point input').first().check().catch(() => {});
      await shot(page, 'question-points');
      await page.getByRole('region', { name: 'What next' }).scrollIntoViewIfNeeded();
      await shot(page, 'what-next');
      await page.getByRole('tab', { name: 'Write-up' }).click();
      await shot(page, 'writeup-top');
      const proof = page.getByText(/How this was proven/).first();
      if (await proof.count()) {
        await proof.scrollIntoViewIfNeeded();
        await shot(page, 'writeup-proof');
      }
      // ? overlay (a physical keyboard; the phone project still gets a look at the layout).
      await page.locator('h1').first().click();
      await page.keyboard.press('?');
      const help = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
      if (await help.isVisible().catch(() => false)) await shot(page, 'shortcuts');
      else problems.push(`${combo}: "?" did not open the shortcut overlay`);
      await ctx.close();
    });
    // ---- Clean snippet called "Bug": false alarm ----
    await step('Clean snippet called "Bug": false alarm', async () => {
      const { ctx, page } = await fresh();
      await page.goto(`${BASE}#/s/py-junior-004`);
      await page.getByRole('region', { name: /^Code:/ }).waitFor();
      await page.getByRole('button', { name: 'Your call' }).first().click();
      const yr = page.getByRole('dialog', { name: 'Your review' });
      await yr.getByRole('radio', { name: /^Bug/ }).check();
      await yr.getByRole('button', { name: 'Leaning' }).click();
      await yr.getByRole('button', { name: 'Reveal review' }).click();
      await page.getByRole('region', { name: 'Verdict' }).waitFor();
      await page.locator('.compare').scrollIntoViewIfNeeded();
      await shot(page, 'compare-false-alarm');
      await ctx.close();
    });
    // ---- Interview mode: timer and ranked comments ----
    await step('Interview mode: timer and ranked comment', async () => {
      const { ctx, page } = await fresh({ prefs: seededPrefs({ interview: true }) });
      await page.goto(`${BASE}#/s/node-mid-005`);
      await page.getByRole('region', { name: /^Code:/ }).waitFor();
      await page.waitForTimeout(1500);
      await shot(page, 'interview-reading');
      await page.getByRole('button', { name: 'Your call' }).first().click();
      const yr = page.getByRole('dialog', { name: 'Your review' });
      await yr.getByRole('radio', { name: /^Bug/ }).check();
      for (const [n, t] of [[37, 'Not awaited: the reply goes out before the write.'], [8, 'Unused import.']]) {
        await yr.getByRole('button', { name: 'Add a comment' }).click();
        await tapLine(page, n);
        await yr.getByRole('textbox', { name: 'Comment' }).fill(t);
        await yr.getByRole('button', { name: 'Save comment' }).click();
      }
      await yr.getByRole('heading', { name: 'Your review' }).scrollIntoViewIfNeeded();
      await shot(page, 'interview-ranked');
      await yr.getByRole('button', { name: 'Reveal review' }).click();
      await page.locator('.compare').scrollIntoViewIfNeeded();
      await shot(page, 'interview-compare');
      await ctx.close();
    });
    // ---- Diff exercise: PR panel ----
    await step('Diff exercise: PR panel', async () => {
      const { ctx, page } = await fresh();
      await page.goto(`${BASE}#/s/ts-mid-901`);
      await page.getByRole('region', { name: /^Code:/ }).waitFor();
      await shot(page, 'pr-reading');
      await page.locator('.pr-diff summary').click();
      await page.locator('.pr-diff').scrollIntoViewIfNeeded();
      await shot(page, 'pr-diff-open');
      await page.getByRole('button', { name: 'Reveal review' }).first().click();
      await page.getByRole('button', { name: 'Skip and reveal' }).click();
      await page.getByRole('region', { name: 'Verdict' }).waitFor();
      await shot(page, 'pr-revealed');
      await page.getByRole('region', { name: 'What next' }).scrollIntoViewIfNeeded();
      await page.locator('.more-like .chip').first().click().catch(() => {});
      await shot(page, 'pr-what-next-chips');
      await ctx.close();
    });
    // ---- Multi-file exercise: file headers ----
    await step('Multi-file exercise: file headers', async () => {
      const { ctx, page } = await fresh();
      await page.goto(`${BASE}#/s/react-mid-902`);
      await page.getByRole('region', { name: /^Code:/ }).waitFor();
      await shot(page, 'multi-reading');
      await tapLine(page, 12);
      await shot(page, 'multi-second-file');
      await page.getByRole('button', { name: 'Reveal review' }).first().click();
      await page.getByRole('button', { name: 'Skip and reveal' }).click();
      await page.getByRole('region', { name: 'Verdict' }).waitFor();
      await page.locator('.code-annotated').scrollIntoViewIfNeeded();
      await shot(page, 'multi-annotated');
      await ctx.close();
    });
  }
} finally {
  await browser.close();
  await new Promise((r) => server.httpServer.close(r));
}
console.log(problems.length ? `PROBLEMS (${problems.length}):\n${[...new Set(problems)].join('\n')}` : 'no audit problems');
console.log('done');

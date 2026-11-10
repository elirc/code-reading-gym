// Throwaway generator for the hand-built fixture library used by unit tests, Playwright and
// `npm run dev` before the real content pipeline has produced public/data.
// Run: node e2e/fixtures/build-fixtures.mjs
// It deliberately does not import anything from scripts/ (the real pipeline).
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const srcDir = join(here, 'src');
const outDir = join(here, 'data');

// ---------- tiny highlighter (stand-in for Shiki) ----------
const COLORS = {
  plain: ['#1f2933', '#d7dde5'],
  keyword: ['#7b3fc4', '#c4a7ff'],
  string: ['#0b6b45', '#7ee2a8'],
  number: ['#8f4a00', '#f0b072'],
  comment: ['#586574', '#8f9bab'],
  func: ['#0b57a4', '#79b8ff'],
  type: ['#0f6674', '#6fd3e0'],
};
const KEYWORDS = {
  python: 'def return if elif else for in not and or import from as class raise yield None True False is with try except finally while lambda pass'.split(' '),
  js: 'import from export const let var function return if else for while of in new class extends async await try catch finally throw typeof interface type readonly private public switch case default continue break null undefined true false void as'.split(' '),
};

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const span = (kind, text) => `<span style="--sl:${COLORS[kind][0]};--sd:${COLORS[kind][1]}">${esc(text)}</span>`;

function highlightLine(line, language) {
  if (line === '') return '';
  const py = language === 'python';
  const kw = new Set(py ? KEYWORDS.python : KEYWORDS.js);
  const re = py
    ? /(#.*$)|("""[\s\S]*?"""|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')|(\b\d[\d_]*(?:\.\d+)?\b)|([A-Za-z_][A-Za-z0-9_]*)|(\s+)|(.)/g
    : /(\/\/.*$|\/\*.*?\*\/)|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`)|(\b\d[\d_]*(?:\.\d+)?\b)|([A-Za-z_$][A-Za-z0-9_$]*)|(\s+)|(.)/g;
  let out = '';
  let pending = '';
  const flush = () => {
    if (pending) out += span('plain', pending);
    pending = '';
  };
  let m;
  while ((m = re.exec(line))) {
    const [tok, comment, str, num, ident, ws] = m;
    if (comment) { flush(); out += span('comment', tok); }
    else if (str) { flush(); out += span('string', tok); }
    else if (num) { flush(); out += span('number', tok); }
    else if (ident) {
      const next = line[re.lastIndex];
      if (kw.has(tok)) { flush(); out += span('keyword', tok); }
      else if (next === '(') { flush(); out += span('func', tok); }
      else if (/^[A-Z][a-z]/.test(tok)) { flush(); out += span('type', tok); }
      else pending += tok;
    } else if (ws) pending += tok;
    else pending += tok;
  }
  flush();
  return out;
}
const highlight = (source, language) => source.split('\n').map((l) => highlightLine(l, language));

// ---------- line diff (LCS) ----------
function diffLines(a, b, language) {
  const n = a.length, m = b.length;
  const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { out.push({ t: ' ', html: highlightLine(a[i], language) }); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) out.push({ t: '-', html: highlightLine(a[i++], language) });
    else out.push({ t: '+', html: highlightLine(b[j++], language) });
  }
  while (i < n) out.push({ t: '-', html: highlightLine(a[i++], language) });
  while (j < m) out.push({ t: '+', html: highlightLine(b[j++], language) });
  return out;
}

// ---------- tiny inline markdown ----------
const inline = (s) => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*([^*]+)\*/g, '<em>$1</em>');
const p = (...paras) => paras.map((t) => `<p>${inline(t)}</p>`).join('\n');
const ul = (...items) => `<ul>\n${items.map((t) => `<li>${inline(t)}</li>`).join('\n')}\n</ul>`;
const codeBlock = (source, language) =>
  `<pre class="crg-code" data-lang="${language}"><code>${highlight(source, language).map((h) => `<span class="line">${h}</span>`).join('\n')}</code></pre>`;
const IMPROVED_MARKER = '<div data-crg-improved></div>';

const read = (name) => readFileSync(join(srcDir, name), 'utf8').replace(/\r\n/g, '\n').replace(/\n+$/, '');

// ---------- the fixture library ----------
const defs = [
  {
    id: 'py-mid-017', title: 'Shipping cost calculator', headline: 'Two flag arguments hide six pricing rules',
    lang: 'python', level: 'mid', kind: 'smell', topic: 'refactoring', language: 'python',
    tags: ['flag-argument', 'repeated-switches', 'magic-literals', 'primitive-obsession'],
    smells: ['Flag Argument', 'Repeated Switches', 'Magic Literals'],
    refactorings: ['Remove Flag Argument', 'Replace Conditional with Lookup Table', 'Split Phase'],
    bugClass: null, domain: 'shipping', estMinutes: 6,
    context: 'Pricing helper in a Django storefront, called from checkout and the cart preview.',
    improved: 'file',
    questions: [
      { type: 'mcq', prompt: 'A member in the US picks standard shipping on a $40 order. What do they pay?',
        options: ['The standard US rate minus 10%', 'Nothing', 'The full standard US rate', '$5.00 flat'], correct: [1],
        explanation: 'Line 23 zeroes the cost for US members on standard shipping. The 10% discount on line 26 only applies to the other cases.' },
      { type: 'line', prompt: 'Which line restates a business rule that already appears elsewhere in the function?', accept: [28, 28],
        explanation: 'Line 28 repeats the "US and not express" test from line 23. Free shipping is one policy written in two places.' },
      { type: 'short', prompt: 'Product wants to add an "EU" zone with its own rates. Name the two changes to this function that would make that a one-line edit.',
        modelAnswer: 'Move the rates into a lookup table keyed by zone and speed, and map countries to zones in one place.',
        explanation: 'Today a new zone means a new branch with its own nested `if express`. With a table, it means one new entry.' },
    ],
    review: [
      [1, 1, 'smell', 'Two booleans in the signature. Call sites read `calculate_shipping(order, True, False)`, and nobody can tell which flag is which without opening this file. Replace `express` with a `Speed` enum and pass the customer (or a `is_member` keyword-only argument).'],
      [2, 4, 'design', 'Weight is a fact about the order, computed here by reaching into its dict. Give the order a `total_weight_kg` property so every caller gets the same answer.'],
      [6, 20, 'smell', 'Six rates encoded as nested branches with bare numbers. This is data dressed up as control flow. A table keyed by `(zone, speed)` makes the rates reviewable at a glance and adding a zone a one-line change.'],
      [23, 23, 'smell', '"US and standard shipping" is a policy concept, and it appears again on line 28. Name it once (`domestic_standard`) so the two free-shipping rules can\'t drift apart.'],
      [22, 29, 'design', 'Pricing (rate times weight) and promotions (member discount, free shipping) are tangled. Split them into two phases: compute the base cost, then apply rules. The free-shipping checks can then run first and return early.'],
      [31, 31, 'question', 'Floats for money: `round()` rounds half to even, and floats can\'t represent most cents exactly (`round(2.675, 2)` is `2.67`). Is that acceptable for checkout totals? `Decimal` with `ROUND_HALF_UP` is the usual choice. That\'s a behavior change, so ship it separately from the refactor.'],
      [1, 31, 'praise', 'The function is pure: no I/O, no globals, deterministic. That makes the refactor safe to do with a characterization test, so keep that property.'],
    ],
    writeup: [
      ['Verdict', p('This function prices shipping correctly, but it hides six rates and two promotions inside nested conditionals driven by boolean flags. The fix is to turn the rates into data and separate pricing from promotions.')],
      ['What to notice', p(
        'Start with the signature: two boolean defaults are the strongest early clue that one function is doing several jobs. Then scan the shape. Lines 6 to 20 repeat the same `if express` split three times with only the numbers changing, which signals a table, not logic. Finally, search for repeated conditions: `country == "US" and not express` appears on lines 23 and 28. Repeated predicates are where rules drift apart.',
        'Notice also what you did not need to read closely. The weight loop on lines 2 to 4 is ordinary, and the arithmetic in each branch is the same formula, a base fee plus a per-kilogram rate. A skilled reviewer skims those and spends their attention on the structure: how many independent decisions the function makes (zone, speed, membership, order size) and whether each decision is made in exactly one place.')],
      ['Why it matters', p(
        'Pricing code changes often, usually under deadline. Adding an EU zone today means a new branch with its own nested flag check, and adding a third speed means editing every branch (Shotgun Surgery inside one function). The duplicated free-shipping condition is a latent bug: if marketing changes the threshold rule, someone will update line 28 and miss line 23.',
        'The flags cost something at every call site too. A reader of `calculate_shipping(order, True, False)` in the checkout view cannot tell an express order for a non-member from a standard order for a member without opening this file.') +
        '\n<p>The call site reads like this today:</p>\n' + codeBlock('cost = calculate_shipping(order, True, False)  # which flag is which?', 'python')],
      ['Improved version', p('Behavior is preserved except for the move to `Decimal`, which you would land as a separate commit.') + '\n' + IMPROVED_MARKER],
      ['Takeaways', ul(
        'Boolean parameters are a smell at the call site first: if the call reads `f(x, True, False)`, reach for an enum or keyword-only arguments.',
        'When branches differ only in their numbers, the numbers want to be a table.',
        'A condition written twice is a rule waiting to drift. Name it once.',
        'Split "compute the price" from "apply the promotions": each phase becomes small enough to test on its own.')],
      ['Go deeper', ul('Martin Fowler, *Refactoring* (2nd ed.), "Remove Flag Argument" and "Split Phase".', 'Python docs, `decimal` module, "Quick-start tutorial".')],
    ],
  },
  {
    id: 'py-junior-004', title: 'Retry delay schedule', headline: 'The range(attempts - 1) is right: n attempts need n - 1 waits',
    lang: 'python', level: 'junior', kind: 'clean', topic: 'fundamentals', language: 'python',
    tags: ['fencepost', 'generators', 'retry-policy'], smells: [], refactorings: [], bugClass: null,
    domain: 'job-queues', estMinutes: 4,
    context: 'Helper used by an HTTP client wrapper in a data-import service. Callers sleep for each yielded delay between attempts.',
    questions: [
      { type: 'mcq', prompt: 'A caller asks for `attempts=3`. How many delays does the generator yield?', options: ['3', '2', '4'], correct: [1],
        explanation: 'Three attempts have two gaps between them. The loop runs `attempts - 1` times.' },
      { type: 'short', prompt: 'Is line 13 an off-by-one? Answer in one sentence.',
        modelAnswer: 'No. The delays sit between attempts, so n attempts need n - 1 waits.',
        explanation: 'This is the fencepost shape: count the gaps, not the posts. The docstring on line 9 says "before each retry", which matches.' },
    ],
    review: [
      [8, 8, 'praise', 'Keyword-only `rng` makes the function deterministic in tests without a global seed.'],
      [10, 11, 'praise', 'Rejects a meaningless input up front with a message that names the parameter.'],
      [13, 13, 'praise', 'Looks like an off-by-one, but it is correct: there is no wait after the final attempt.'],
      [14, 14, 'nit', 'The cap expression appears again on line 21. A two-line `_ceiling(attempt)` helper would keep them in step.'],
      [18, 23, 'design', 'Worth having: callers can check the bound against their own request timeout before they start.'],
    ],
    writeup: [
      ['Verdict', p('A small generator that yields capped exponential backoff delays with full jitter. It is correct, including the loop bound that looks suspicious at first read.')],
      ['What to notice', p('Read the docstring before the loop. "The wait before each retry" tells you the unit being counted is the gap between attempts, which is why the range stops at `attempts - 1`.')],
      ['Why it matters', p('Reviewers who assume every snippet has a defect will "fix" line 13 and add a pointless sleep after the last failure. Checking the count against the contract takes ten seconds and avoids that.')],
      ['What makes this good', p('Named constants, an injectable random source, input validation, and a companion function that states the worst case. Nothing here needs a comment to be understood.')],
      ['Takeaways', ul('Count gaps, not posts.', 'Inject randomness and time so tests can pin them.')],
      ['Go deeper', ul('AWS Architecture Blog, "Exponential Backoff And Jitter".')],
    ],
  },
  {
    id: 'ts-junior-003', title: 'Paginated list helper', headline: 'Every page silently loses its last row',
    lang: 'typescript', level: 'junior', kind: 'bug', topic: 'logic', language: 'typescript',
    tags: ['off-by-one', 'slice-bounds', 'pagination'], smells: [], refactorings: [], bugClass: 'off-by-one',
    domain: 'search', estMinutes: 4,
    context: 'Shared helper behind the admin tables in a TypeScript dashboard. Every list view calls it.',
    improved: (code) => code.replace('start + pageSize - 1)', 'start + pageSize)'),
    questions: [
      { type: 'line', prompt: 'Which line decides how many rows end up on a page?', accept: [15, 15],
        explanation: '`slice` already excludes its end index, so subtracting one drops the last row of every full page.' },
      { type: 'multi', prompt: 'Which calls return fewer rows than the caller expects? Select all that apply.',
        options: ['`paginate(tenRows, 1, 5)`', '`paginate(threeRows, 1, 5)`', '`paginate([], 1, 5)`', '`paginate(tenRows, 2, 5)`'], correct: [0, 3],
        explanation: 'Full pages lose a row. A short final page is unaffected because `slice` stops at the end of the array anyway.' },
    ],
    review: [
      [8, 8, 'design', '`page` is 1-based here while most array code is 0-based. Say so in the name (`pageNumber`) or a doc comment.'],
      [9, 11, 'nit', 'Good guard. `Number.isInteger(pageSize)` would also reject `2.5`.'],
      [12, 13, 'praise', 'Clamping the page into range means a stale `?page=99` link still renders something sensible.'],
      [15, 15, 'bug', '`slice(start, end)` excludes `end`. With `- 1` each full page returns `pageSize - 1` rows, so row 5, 10, 15... never appear on any page.'],
      [24, 32, 'nit', 'This could be `Array.from({ length: last - first + 1 }, (_, i) => first + i)`, though the loop is perfectly readable.'],
    ],
    writeup: [
      ['Verdict', p('A pagination helper whose slice end is off by one. Every full page drops its final row, and those rows are unreachable from the UI.')],
      ['What to notice', p('Half-open ranges are the thing to check in any slicing code. Ask of each bound: inclusive or exclusive? `Array.prototype.slice` is exclusive at the end, so `start + pageSize` is already correct.')],
      ['Why it matters', p('Nothing crashes. The page count is right, the pager works, and one row in every five is invisible. That is the kind of defect that survives for months and surfaces as "the export has more rows than the screen".')],
      ['Fixed version', p('One character class of change: drop the `- 1`.') + '\n' + IMPROVED_MARKER],
      ['Takeaways', ul('Know which of your range functions are half-open.', 'Test pagination with a total that is an exact multiple of the page size.')],
      ['Go deeper', ul('MDN, "Array.prototype.slice()".')],
    ],
  },
  {
    id: 'react-junior-002', title: 'Session countdown', headline: 'The interval callback only ever sees the first render',
    lang: 'react', level: 'junior', kind: 'bug', topic: 'logic', language: 'tsx',
    tags: ['stale-closure', 'effect-deps', 'timers'], smells: [], refactorings: [], bugClass: 'stale-closure',
    domain: 'auth-sessions', estMinutes: 5,
    context: 'Shown in the idle-warning dialog of a banking dashboard. The parent passes the seconds left before sign-out.',
    improved: 'file',
    questions: [],
    review: [
      [12, 19, 'bug', 'The callback closes over `remaining` from the first render. It computes `seconds - 1` every tick, so the display moves once and then sticks.'],
      [21, 21, 'bug', 'The empty dependency list is what freezes the closure. It also hides a second stale value: `onExpire`.'],
      [24, 24, 'nit', '`padStart` on the seconds is the right call; `1:5` would read as a typo.'],
      [27, 27, 'praise', '`role="timer"` with `aria-live="off"` avoids a screen reader announcement every second.'],
    ],
    writeup: [
      ['Verdict', p('A countdown that renders once, ticks once and stops. The interval callback reads a stale `remaining`.')],
      ['What to notice', p('Whenever an effect has an empty dependency list, list the values its callback reads. Here it reads `remaining` and `onExpire`, and neither is in the list.')],
      ['Why it matters', p('The session never expires on screen, so `onExpire` never fires and the user stays signed in past the policy limit.')],
      ['Fixed version', p('Re-arm a one-second timeout whenever `remaining` changes. Each timeout sees the current value.') + '\n' + IMPROVED_MARKER],
      ['Takeaways', ul('An empty dependency list is a claim that the effect reads nothing that changes.', 'Prefer a timeout per tick, or the updater form `setRemaining((r) => r - 1)`.')],
      ['Go deeper', ul('React docs, "Removing Effect Dependencies".')],
    ],
  },
  {
    id: 'react-mid-008', title: 'Order table with filters', headline: 'Two effects keep copies of values that could be computed',
    lang: 'react', level: 'mid', kind: 'smell', topic: 'refactoring', language: 'tsx',
    tags: ['derived-state', 'effect-chains', 'extra-renders'],
    smells: ['Derived State in useEffect', 'Effect Chains'], refactorings: ['Derive Instead of Sync'], bugClass: null,
    domain: 'inventory', estMinutes: 7,
    context: 'Warehouse back-office screen. The parent refetches orders every 30 seconds and passes them down.',
    improved: 'file',
    questions: [],
    review: [
      [18, 19, 'smell', '`visible` and `totalCents` are functions of `orders`, `query` and `status`. Storing them as state means they can be out of date for a render.'],
      [21, 30, 'smell', 'This effect exists only to copy a computed value into state. Compute it during render (wrap it in `useMemo` if profiling says so).'],
      [15, 34, 'design', 'Each keystroke now costs three renders: the query change, then `visible`, then `totalCents`. The middle render shows the new query with the old rows.'],
      [32, 34, 'smell', 'A second effect that reacts to the first one\'s state. Chains like this are hard to follow and easy to loop.'],
      [44, 44, 'nit', 'The cast is avoidable with a small `isStatus` type guard.'],
      [55, 61, 'praise', 'Stable `key` from the order id, and a real `button` for the row action.'],
    ],
    writeup: [
      ['Verdict', p('The component works, but it stores two derived values in state and syncs them with chained effects. Computing them during render removes both effects and two of every three renders.')],
      ['What to notice', p('Look at each `useState` and ask whether the value can be calculated from props and other state. Then look at each `useEffect` and ask what external system it synchronizes with. Here the answer to the second question is "none".')],
      ['Why it matters', p('For one frame after every change the count, the total and the rows disagree with the filter controls. On a slow device that flicker is visible, and any test that reads the DOM right after typing sees stale rows.')],
      ['Improved version', p('Behavior is preserved. The list and the total are now computed in the same render as the inputs they depend on.') + '\n' + IMPROVED_MARKER],
      ['Takeaways', ul('If it can be computed from props and state, it is not state.', 'An effect that only calls a setter is a derived value in disguise.')],
      ['Go deeper', ul('React docs, "You Might Not Need an Effect".')],
    ],
  },
  {
    id: 'node-mid-005', title: 'Avatar upload handler', headline: 'A missing await lets the write fail outside the try block',
    lang: 'node', level: 'mid', kind: 'bug', topic: 'errors', language: 'javascript',
    tags: ['missing-await', 'unhandled-rejection', 'partial-write'], smells: [], refactorings: [], bugClass: 'missing-await',
    domain: 'user-settings', estMinutes: 6,
    context: 'Fastify route in a community forum backend, registered as `POST /me/avatar`. Files are stored on a shared volume and served by nginx.',
    improved: (code) => code.replace('    writeFile(target, resized);', '    await writeFile(target, resized);'),
    questions: [
      { type: 'mcq', prompt: 'The disk is full when a user uploads a valid PNG. What does the client receive?',
        options: ['A 500 with "could not save avatar"', 'A 201 with an `avatarUrl` that points at a file that does not exist', 'A 413', 'Nothing; the request hangs'], correct: [1],
        explanation: 'The write is not awaited, so its rejection never reaches the `catch`. The handler records the new name and replies 201.' },
      { type: 'line', prompt: 'Which line starts work that nothing waits for?', accept: [37, 37],
        explanation: '`writeFile` returns a promise. Without `await`, the `try` block moves on immediately.' },
    ],
    review: [
      [8, 8, 'nit', 'Reading `process.env` at module scope is fine for one value, but move it to the config module once there are two.'],
      [27, 30, 'perf', 'The whole upload is buffered before the size check. The multipart plugin can enforce `limits.fileSize` while streaming.'],
      [37, 37, 'bug', 'No `await`. A failed write becomes an unhandled rejection, the database points at a missing file, and the previous avatar is deleted on line 40.'],
      [38, 41, 'design', 'Even with the await, a crash between `setAvatar` and `rm` leaves an orphaned file. A periodic sweep of unreferenced uploads is the usual answer.'],
      [43, 45, 'praise', 'The error path logs with context, removes the partial file with `force`, and returns a message that leaks nothing.'],
    ],
    writeup: [
      ['Verdict', p('An upload handler with careful validation and one missing `await`. A failed disk write is reported to the user as success.')],
      ['What to notice', p('Inside a `try` block, check every call that returns a promise. A promise that is not awaited (or returned) is outside the `try` no matter where it is written.')],
      ['Why it matters', p('The user sees a broken image, their old avatar is gone, and the process logs an unhandled rejection that, depending on flags, may terminate it.')],
      ['Fixed version', p('Await the write so its failure reaches the existing `catch`.') + '\n' + IMPROVED_MARKER],
      ['Takeaways', ul('`try` only covers what you `await`.', 'Turn on the `no-floating-promises` lint rule.')],
      ['Go deeper', ul('Node.js docs, "Process: unhandledRejection event".')],
    ],
  },
  {
    id: 'node-senior-012', title: 'Webhook delivery worker', headline: 'A bounded worker loop that gets shutdown, retries and signing right',
    lang: 'node', level: 'senior', kind: 'clean', topic: 'errors', language: 'typescript',
    tags: ['graceful-shutdown', 'backoff-jitter', 'idempotent-delivery', 'timing-safe-compare'], smells: [], refactorings: [], bugClass: null,
    domain: 'payments-webhooks', estMinutes: 14,
    context: 'Outbound webhook sender in a payments platform. Several replicas run this worker against one Postgres-backed queue.',
    questions: [
      { type: 'mcq', prompt: 'Is there a bug in how the retry delay is chosen on lines 173 and 174?',
        options: ['Yes: a large `Retry-After` can exceed `maxBackoffMs`', 'Yes: the jitter can produce a zero delay', 'No: honouring the endpoint is intended, and the jitter floor is half the cap'], correct: [2],
        explanation: '`backoffMs` returns between half and all of the capped value, and a server-provided `Retry-After` is deliberately allowed to be longer.' },
    ],
    review: [
      [40, 44, 'praise', 'The timestamp is inside the signed string, so a captured request cannot be replayed with a fresh timestamp header.'],
      [46, 58, 'praise', 'Length check before `timingSafeEqual` (which throws on unequal lengths), and the comparison is constant-time.'],
      [60, 64, 'nit', '"Equal jitter" rather than full jitter. Fine, and the injectable `random` makes it testable; a one-line comment naming the strategy would help.'],
      [102, 106, 'praise', 'Shutdown order is right: stop claiming, wait for the loop to exit, then wait for in-flight work.'],
      [111, 115, 'design', 'Waiting on `Promise.race(this.inFlight)` gives back-pressure without a semaphore library. Tasks never reject because `process` catches, so the race cannot throw.'],
      [142, 179, 'design', 'Every outcome ends in exactly one store call. If you add a fourth outcome, the exhaustive `switch` will not compile until it is handled.'],
      [183, 196, 'praise', '`redirect: "error"` avoids posting signed payloads to wherever a 302 points, and the delivery id doubles as an idempotency key.'],
    ],
    writeup: [
      ['Verdict', p('A webhook delivery worker with bounded concurrency, capped jittered backoff, signed payloads and an orderly shutdown. There is nothing here a reviewer should block on.')],
      ['What to notice', p('In a worker loop, read the lifecycle first: how does it start, how does it stop, and what happens to work in flight? Then follow one delivery through `process` and confirm every branch records an outcome.')],
      ['Why it matters', p('Workers like this fail in production through leaks and lost work: a loop that never exits, a delivery that is claimed and never marked. Seeing the shape done well makes those defects easier to spot elsewhere.')],
      ['What makes this good', p('Outcomes are a discriminated union, time and randomness are injectable, and the retry policy is two small pure functions. The class owns orchestration only.')],
      ['Takeaways', ul('Model outcomes as a union and switch exhaustively.', 'Stop claiming before you wait for in-flight work.', 'Sign the timestamp with the body.')],
      ['Go deeper', ul('Node.js docs, "AbortSignal.timeout()".', 'OWASP Cheat Sheet Series, "Webhook Security".')],
    ],
  },
];

const LANG_ORDER = ['python', 'typescript', 'react', 'node'];
const LEVEL_ORDER = ['junior', 'mid', 'senior'];

rmSync(outDir, { recursive: true, force: true });
mkdirSync(join(outDir, 's'), { recursive: true });

const metas = [];
for (const d of defs) {
  const source = read(`${d.id}.code.txt`);
  const codeLines = source.split('\n');
  const lines = codeLines.length;
  const meta = {
    id: d.id, title: d.title, lang: d.lang, level: d.level, lines,
    lengthBucket: lines <= 40 ? 'short' : lines <= 120 ? 'medium' : 'long',
    estMinutes: d.estMinutes, hasQuestions: d.questions.length > 0, domain: d.domain,
    kind: d.kind, topic: d.topic, tags: d.tags, headline: d.headline,
  };
  metas.push(meta);

  let improved, diff;
  if (d.improved) {
    const improvedSource = d.improved === 'file' ? read(`${d.id}.improved.txt`) : d.improved(source);
    if (improvedSource === source) throw new Error(`${d.id}: improved is identical to code`);
    improved = { source: improvedSource, html: highlight(improvedSource, d.language) };
    diff = diffLines(codeLines, improvedSource.split('\n'), d.language);
  }

  const questions = d.questions.map((q, i) => {
    const base = { id: `q${i + 1}`, type: q.type, prompt: inline(q.prompt) };
    if (q.type === 'mcq' || q.type === 'multi') return { ...base, options: q.options.map(inline), correct: q.correct, explanation: inline(q.explanation) };
    if (q.type === 'line') return { ...base, accept: q.accept, explanation: inline(q.explanation) };
    return { ...base, modelAnswer: inline(q.modelAnswer), explanation: inline(q.explanation) };
  });
  const review = d.review
    .map(([start, end, severity, text]) => {
      if (start < 1 || end > lines || start > end) throw new Error(`${d.id}: bad review range ${start}-${end}`);
      return { start, end, severity, html: `<p>${inline(text)}</p>` };
    })
    .sort((a, b) => a.end - b.end || a.start - b.start);

  const snippet = {
    ...meta,
    context: d.context,
    ...(d.context.includes('`') ? { contextHtml: inline(d.context) } : {}),
    code: { source, language: d.language, html: highlight(source, d.language) },
    questions,
    review,
    writeup: d.writeup.map(([section, html]) => ({ section, html })),
    ...(improved ? { improved, diff } : {}),
    smells: d.smells, refactorings: d.refactorings, bugClass: d.bugClass,
  };
  writeFileSync(join(outDir, 's', `${d.id}.json`), JSON.stringify(snippet));
}

metas.sort((a, b) => LANG_ORDER.indexOf(a.lang) - LANG_ORDER.indexOf(b.lang) || LEVEL_ORDER.indexOf(a.level) - LEVEL_ORDER.indexOf(b.level) || a.id.localeCompare(b.id));
writeFileSync(join(outDir, 'index.json'), JSON.stringify({ version: 1, builtAt: '2026-11-09T00:00:00.000Z', snippets: metas }, null, 1));
console.log(`wrote ${metas.length} fixtures:`, metas.map((m) => `${m.id}(${m.lines})`).join(' '));

import { describe, expect, it } from 'vitest';
import { buildReviewItems, isBroad, narrowestCover, rangeLabel, sortComments, visibleLines } from '../components/AnnotatedCode';
import { indentWidth, splitIndent } from '../components/CodeView';
import { numberDiff } from '../components/Writeup';
import { isUsableSnippet } from './data';
import type { ProgressMap, SnippetProgress } from '../progress/types';
import { metas, snippet } from '../test/fixtures';
import type { Question, ReviewComment } from '../types';
import { accuracyByTopic, filterSnippets, isMissed, matchesSearch, neighbours, pickContinue, pickContinueList, pickNext, progressByGroup, retestPick, seededOrder } from './library';
import { EMPTY_FILTERS, effectiveFilters, effectiveReveal, sanitizePrefs, type Filters } from './prefs';
import { checkAnswer, formatLines, hasMissedQuestion, hasValue, MAX_LINE_PICKS, score, toDraft, toStoredValue } from './questions';
import { hrefFor, parseHash } from './router';
import { browseFilters, getSessionStatus, setSessionStatus } from './session';

const f = (patch: Partial<Filters> = {}): Filters => ({ ...EMPTY_FILTERS, ...patch });
const ids = (list: { id: string }[]) => list.map((m) => m.id);
const opened = (t = '2026-11-01T00:00:00.000Z'): SnippetProgress => ({ status: 'opened', updatedAt: t });
const revealed = (extra: Partial<SnippetProgress> = {}): SnippetProgress => ({ status: 'revealed', updatedAt: '2026-11-02T00:00:00.000Z', ...extra });
const gold = metas.find((m) => m.id === 'py-mid-017')!;
const AT = '2026-11-01T00:00:00.000Z';
const ans = (value: unknown, correct?: boolean) => (correct === undefined ? { value, at: AT } : { value, correct, at: AT });

describe('fixture library', () => {
  it('covers what the tests rely on', () => {
    expect(metas.length).toBeGreaterThanOrEqual(6);
    expect(new Set(metas.map((m) => m.kind))).toEqual(new Set(['bug', 'smell', 'clean']));
    expect(new Set(metas.map((m) => m.lang))).toEqual(new Set(['python', 'typescript', 'react', 'node']));
    const all = metas.map((m) => snippet(m.id));
    expect(new Set(all.flatMap((s) => s.questions.map((q) => q.type)))).toEqual(new Set(['mcq', 'multi', 'line', 'short']));
    expect(all.some((s) => s.questions.length === 0)).toBe(true);
    expect(all.some((s) => s.lines >= 200)).toBe(true);
    expect(all.some((s) => s.kind === 'clean' && !s.improved)).toBe(true);
    for (const s of all) {
      expect(s.code.html).toHaveLength(s.lines);
      expect(Boolean(s.improved)).toBe(Boolean(s.diff));
      for (const c of s.review) expect(c.end).toBeLessThanOrEqual(s.lines);
    }
  });
});

describe('filters', () => {
  it('returns everything with no filters', () => {
    expect(filterSnippets(metas, {}, f(), false)).toHaveLength(metas.length);
  });

  it('filters by language, track and length (AND across groups, OR within)', () => {
    expect(ids(filterSnippets(metas, {}, f({ langs: ['python'] }), false))).toEqual(['py-junior-004', 'py-mid-017']);
    expect(ids(filterSnippets(metas, {}, f({ langs: ['python', 'node'], levels: ['mid'] }), false))).toEqual(['py-mid-017', 'node-mid-005']);
    expect(ids(filterSnippets(metas, {}, f({ lengths: ['long'] }), false))).toEqual(['node-senior-012']);
  });

  it('applies topic and kind only in practice mode', () => {
    const filters = f({ kinds: ['clean'], topics: ['fundamentals'] });
    expect(filterSnippets(metas, {}, filters, false)).toHaveLength(metas.length);
    expect(ids(filterSnippets(metas, {}, filters, true))).toEqual(['py-junior-004']);
  });

  it('filters by status', () => {
    const progress: ProgressMap = {
      'py-mid-017': revealed({ answers: { q1: ans(0, false) } }),
      'ts-junior-003': opened(),
      'node-mid-005': { ...opened(), bookmarked: true },
    };
    expect(ids(filterSnippets(metas, progress, f({ statuses: ['revealed'] }), false))).toEqual(['py-mid-017']);
    expect(ids(filterSnippets(metas, progress, f({ statuses: ['read'] }), false))).toEqual(['ts-junior-003', 'node-mid-005']);
    expect(ids(filterSnippets(metas, progress, f({ statuses: ['bookmarked'] }), false))).toEqual(['node-mid-005']);
    expect(ids(filterSnippets(metas, progress, f({ statuses: ['missed'] }), false))).toEqual(['py-mid-017']);
    expect(filterSnippets(metas, progress, f({ statuses: ['new'] }), false)).toHaveLength(metas.length - 3);
    expect(filterSnippets(metas, progress, f({ statuses: ['new', 'read'] }), false)).toHaveLength(metas.length - 1);
  });

  it('"missed a question" only considers revealed snippets and graded answers', () => {
    const wrong = { q1: ans(0, false) };
    expect(hasMissedQuestion({ status: 'opened', updatedAt: 'x', answers: wrong })).toBe(false);
    expect(hasMissedQuestion(revealed({ answers: wrong }))).toBe(true);
    expect(hasMissedQuestion(revealed({ answers: { q1: ans(1, true) } }))).toBe(false);
    // No verdict yet (ungraded short answer, or synced in without one): not a miss.
    expect(hasMissedQuestion(revealed({ answers: { q3: ans('hm') } }))).toBe(false);
    expect(hasMissedQuestion(revealed({ answers: { q3: ans('hm', false) } }))).toBe(true);
    // An unlocked answer is not an answer.
    expect(hasMissedQuestion(revealed({ answers: { q1: { cleared: true, at: AT } } }))).toBe(false);
    expect(hasMissedQuestion(undefined)).toBe(false);
  });
});

describe('search (spoiler-safe)', () => {
  it('matches titles for everyone', () => {
    expect(matchesSearch(gold, undefined, 'shipping calc')).toBe(true);
    expect(matchesSearch(gold, opened(), 'SHIPPING')).toBe(true);
  });

  it('matches headline and tags only after reveal', () => {
    for (const q of ['flag arguments', 'pricing rules', 'magic-literals', 'repeated']) {
      expect(matchesSearch(gold, undefined, q)).toBe(false);
      expect(matchesSearch(gold, opened(), q)).toBe(false);
      expect(matchesSearch(gold, revealed(), q)).toBe(true);
    }
  });

  it('never matches kind or topic through search', () => {
    expect(matchesSearch(gold, revealed(), 'smell')).toBe(false);
    expect(filterSnippets(metas, {}, f(), false, 'refactoring')).toHaveLength(0);
  });

  it('cannot be used to probe unrevealed headlines across the library', () => {
    for (const m of metas) {
      const word = m.headline.split(' ').find((w) => w.length > 5 && !m.title.toLowerCase().includes(w.toLowerCase()));
      if (word) expect(ids(filterSnippets(metas, {}, f(), false, word))).not.toContain(m.id);
    }
  });
});

describe('previous / next in the filtered list', () => {
  it('walks library order', () => {
    const list = filterSnippets(metas, {}, f(), false);
    expect(neighbours(metas, list, metas[0]!.id)).toEqual({ prev: null, next: metas[1] });
    expect(neighbours(metas, list, metas[1]!.id)).toEqual({ prev: metas[0], next: metas[2] });
    expect(neighbours(metas, list, metas.at(-1)!.id).next).toBeNull();
  });

  it('still works when the current snippet has dropped out of the list', () => {
    const progress: ProgressMap = { [metas[1]!.id]: opened() };
    const list = filterSnippets(metas, progress, f({ statuses: ['new'] }), false);
    expect(ids(list)).not.toContain(metas[1]!.id);
    expect(neighbours(metas, list, metas[1]!.id)).toEqual({ prev: metas[0], next: metas[2] });
  });
});

describe('next exercise', () => {
  it('picks a new snippet that matches the filters before any opened one', () => {
    const progress: ProgressMap = { 'py-mid-017': opened() };
    const pick = pickNext(metas, progress, f({ langs: ['python'] }), false, 'seed-a');
    expect(pick?.id).toBe('py-junior-004');
  });

  it('comes back to opened, unrevealed snippets once no new ones are left (peeking never uses one up)', () => {
    const progress: ProgressMap = { 'py-mid-017': opened(), 'py-junior-004': revealed() };
    expect(pickNext(metas, progress, f({ langs: ['python'] }), false, 'seed-a')?.id).toBe('py-mid-017');
    expect(pickNext(metas, progress, f({ langs: ['python'] }), false, 'seed-a', 'py-mid-017')).toBeNull();
    expect(pickNext(metas, { ...progress, 'py-mid-017': revealed() }, f({ langs: ['python'] }), false, 'seed-a')).toBeNull();
  });

  it('is stable for a seed and differs between seeds (not always the first row)', () => {
    const firsts = new Set<string>();
    for (let i = 0; i < 40; i++) {
      const seed = `device-${i}`;
      const a = pickNext(metas, {}, f(), false, seed);
      expect(pickNext(metas, {}, f(), false, seed)).toBe(a);
      firsts.add(a!.id);
    }
    expect(firsts.size).toBeGreaterThan(2);
    expect(ids(seededOrder(metas, 's')).sort()).toEqual(ids(metas).sort());
  });

  it('can exclude the current snippet and honours practice-mode filters', () => {
    const first = pickNext(metas, {}, f(), false, 'x')!;
    expect(pickNext(metas, {}, f(), false, 'x', first.id)?.id).not.toBe(first.id);
    expect(pickNext(metas, {}, f({ kinds: ['bug'] }), true, 'x')?.kind).toBe('bug');
  });

  it('offers the most recently opened, unrevealed snippet to continue', () => {
    const progress: ProgressMap = {
      'py-mid-017': opened('2026-11-01T00:00:00.000Z'),
      'ts-junior-003': opened('2026-11-03T00:00:00.000Z'),
      'node-mid-005': { status: 'revealed', updatedAt: '2026-11-05T00:00:00.000Z' },
    };
    expect(pickContinue(metas, progress)?.id).toBe('ts-junior-003');
    expect(pickContinue(metas, {})).toBeNull();
    expect(ids(pickContinueList(metas, progress))).toEqual(['ts-junior-003', 'py-mid-017']);
    expect(ids(pickContinueList(metas, progress, 3, 'ts-junior-003'))).toEqual(['py-mid-017']);
    expect(ids(pickContinueList(metas, progress, 1))).toEqual(['ts-junior-003']);
  });
});

describe('stats', () => {
  it('counts revealed snippets per track and language', () => {
    const g = progressByGroup(metas, { 'py-mid-017': revealed(), 'py-junior-004': opened() });
    expect(g.langs.python).toEqual({ revealed: 1, total: 2 });
    expect(g.levels.mid.revealed).toBe(1);
    expect(g.levels.junior.revealed).toBe(0);
    expect(Object.values(g.langs).reduce((n, t) => n + t.total, 0)).toBe(metas.length);
  });

  it('reports topic accuracy for revealed snippets only', () => {
    const answers = { q1: ans(1, true), q2: ans([3], false), q3: ans('x') };
    expect(accuracyByTopic(metas, { 'py-mid-017': { status: 'opened', updatedAt: 'x', answers } })).toEqual([]);
    expect(accuracyByTopic(metas, { 'py-mid-017': revealed({ answers }) })).toEqual([{ topic: 'refactoring', correct: 1, graded: 2 }]);
  });
});

describe('answer checking', () => {
  const qs = (id: string) => snippet(id).questions;
  const mcq = qs('py-mid-017')[0] as Question;
  const line = qs('py-mid-017')[1] as Question;
  const short = qs('py-mid-017')[2] as Question;
  const multi = qs('ts-junior-003')[1] as Question;

  it('mcq: exact match', () => {
    expect(checkAnswer(mcq, 1)).toBe(true);
    expect(checkAnswer(mcq, 0)).toBe(false);
    expect(checkAnswer(mcq, undefined)).toBe(false);
  });
  it('multi: exact set match', () => {
    expect(checkAnswer(multi, [3, 0])).toBe(true);
    expect(checkAnswer(multi, [0])).toBe(false);
    expect(checkAnswer(multi, [0, 1, 3])).toBe(false);
  });
  it('line: every selected line inside the accepted range', () => {
    expect(checkAnswer(line, [28])).toBe(true);
    expect(checkAnswer(line, [3, 28, 30])).toBe(false); // a right line among wrong ones is not an answer
    expect(checkAnswer({ ...line, accept: [10, 12] } as Question, [10, 11, 12])).toBe(true);
    expect(checkAnswer({ ...line, accept: [10, 12] } as Question, [11, 13])).toBe(false);
    expect(checkAnswer(line, [27, 29])).toBe(false);
    expect(checkAnswer({ ...line, accept: [10, 12] } as Question, [12])).toBe(true);
    expect(checkAnswer(line, [])).toBe(false);
  });
  it('line: selecting (nearly) everything is not a correct answer; at most 5 lines count (council)', () => {
    const everything = Array.from({ length: 31 }, (_, i) => i + 1);
    expect(checkAnswer(line, everything)).toBe(false);
    expect(checkAnswer(line, [24, 25, 26, 27, 28, 29])).toBe(false);
    expect(checkAnswer(line, [24, 25, 26, 27, 28])).toBe(false);
    expect(hasValue(line, everything)).toBe(false);
    expect(MAX_LINE_PICKS).toBe(5);
  });
  it('short: no automatic verdict, and not counted until self-graded', () => {
    expect(checkAnswer(short, 'a lookup table')).toBeUndefined();
    expect(toStoredValue(short, '  a lookup table ')).toBe('a lookup table');
    expect(toDraft(short, ans('a lookup table'))).toBe('a lookup table');
    expect(score({ status: 'revealed', updatedAt: 'x', answers: { q3: ans('a') } })).toEqual({ correct: 0, graded: 0, answered: 1 });
    expect(score({ status: 'revealed', updatedAt: 'x', answers: { q3: ans('a', true) } })).toEqual({ correct: 1, graded: 1, answered: 1 });
  });
  it('stored values are normalised and carry no verdict', () => {
    expect(toStoredValue(multi, [3, 0, 3])).toEqual([0, 3]);
    expect(toStoredValue(line, [28, 4])).toEqual([4, 28]);
    expect(toStoredValue(mcq, 2)).toBe(2);
    expect(toDraft(mcq, { cleared: true, at: AT })).toBeUndefined();
  });
  it('knows when a draft can be locked in', () => {
    expect(hasValue(mcq, undefined)).toBe(false);
    expect(hasValue(mcq, 0)).toBe(true);
    expect(hasValue(multi, [])).toBe(false);
    expect(hasValue(line, [4])).toBe(true);
    expect(hasValue(short, '   ')).toBe(false);
  });
  it('formats line selections as ranges', () => {
    expect(formatLines([28])).toBe('28');
    expect(formatLines([5, 3, 4, 9, 11, 10])).toBe('3–5, 9–11');
  });
});

describe('review layout', () => {
  const c = (start: number, end: number, severity: ReviewComment['severity'] = 'nit'): ReviewComment => ({ start, end, severity, html: '<p>x</p>' });
  const flat = (items: ReturnType<typeof buildReviewItems>) =>
    items.map((i) => (i.type === 'line' ? `L${i.n}` : i.type === 'thread' ? `T${i.comment.start}-${i.comment.end}` : i.type === 'mine' ? `M${i.flag.start}-${i.flag.end}` : `gap${i.from}-${i.to}`));

  it('puts each thread directly under its last referenced line, in line order', () => {
    const f = flat(buildReviewItems([c(1, 31), c(22, 29), c(23, 23), c(1, 1)], 31, false));
    expect(f.slice(0, 3)).toEqual(['L1', 'T1-1', 'L2']);
    expect(f.slice(f.indexOf('L23'), f.indexOf('L23') + 2)).toEqual(['L23', 'T23-23']);
    expect(f.slice(f.indexOf('L29'), f.indexOf('L29') + 2)).toEqual(['L29', 'T22-29']);
    expect(f.slice(-2)).toEqual(['L31', 'T1-31']);
    expect(f.filter((x) => x.startsWith('L'))).toHaveLength(31);
  });

  it('"comments only" shows every commented range in full plus two lines of context (council ux minor 2)', () => {
    expect([...visibleLines([c(10, 11)], 40)]).toEqual([8, 9, 10, 11, 12, 13]);
    // A 16-line range is shown whole: nothing inside a commented range is ever hidden.
    const long = visibleLines([c(10, 25)], 60);
    for (let n = 8; n <= 27; n++) expect(long.has(n)).toBe(true);
    expect(long.has(7) || long.has(28)).toBe(false);
    const items = buildReviewItems([c(10, 11), c(30, 30)], 40, true);
    expect(flat(items).filter((x) => x.startsWith('gap'))).toEqual(['gap1-7', 'gap14-27', 'gap33-40']);
    expect(items.filter((i) => i.type === 'thread')).toHaveLength(2);
  });

  it('never collapses a stretch shorter than three lines', () => {
    // Ranges 5-6 and 11-12 leave lines 9 hidden (1 line): shown instead. Lines 1-2 (2 lines): shown.
    const keep = visibleLines([c(5, 6), c(11, 12)], 30);
    expect(keep.has(9)).toBe(true);
    expect(keep.has(1) && keep.has(2)).toBe(true);
    const f = flat(buildReviewItems([c(5, 6), c(11, 12)], 30, true));
    expect(f.filter((x) => x.startsWith('gap'))).toEqual(['gap15-30']);
  });

  it('gaps expand one at a time', () => {
    const closed = flat(buildReviewItems([c(10, 11), c(30, 30)], 40, true));
    expect(closed).not.toContain('L20');
    const open = flat(buildReviewItems([c(10, 11), c(30, 30)], 40, true, new Set([14])));
    expect(open).toContain('L14');
    expect(open).toContain('L27');
    expect(open.filter((x) => x.startsWith('gap'))).toEqual(['gap1-7', 'gap33-40']);
  });

  it('a whole-file or more-than-half-file comment is neither tinted nor counted as a commented range (council ux M5)', () => {
    const review = sortComments(snippet('py-mid-017').review);
    const total = 31;
    const whole = review.find((r) => r.start === 1 && r.end === 31)!;
    expect(isBroad(whole, total)).toBe(true);
    expect(rangeLabel(whole, total)).toBe('Whole file');
    expect(isBroad(c(1, 16), 31)).toBe(true); // 16 of 31 lines
    expect(isBroad(c(6, 20), 31)).toBe(false); // 15 of 31 lines
    expect(rangeLabel(c(6, 20), 31)).toBe('Lines 6–20');
    expect(rangeLabel(c(23, 23), 31)).toBe('Line 23');
    // Line 21 is covered only by the whole-file comment: no mark, no tint.
    const cover = narrowestCover(review, total);
    expect(cover[21]).toBeUndefined();
    expect(cover[23]).toBe(review.findIndex((r) => r.start === 23 && r.end === 23));
    // The card still shows, under the last line.
    const f = flat(buildReviewItems(review, total, true));
    expect(f.slice(-3)).toEqual(['L31', 'T1-31', 'T31-31']);
    // And with only a whole-file comment, "Comments only" really collapses.
    const only = flat(buildReviewItems([c(1, 100, 'praise')], 100, true));
    expect(only).toEqual(['gap1-97', 'L98', 'L99', 'L100', 'T1-100']);
  });

  it('handles overlapping ranges and comments that end on the same line', () => {
    const items = buildReviewItems([c(5, 9), c(2, 9), c(8, 9), c(7, 12)], 40, true);
    const threads = items.filter((i) => i.type === 'thread').map((i) => (i.type === 'thread' ? `${i.comment.start}-${i.comment.end}` : ''));
    expect(threads).toEqual(['2-9', '5-9', '8-9', '7-12']);
    const lines = items.filter((i) => i.type === 'line').map((i) => (i.type === 'line' ? i.n : 0));
    expect(lines).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]);
  });
});

describe('code line rendering helpers', () => {
  it('splits a highlighted line into indentation, first character and rest without losing a character', () => {
    const html = '<span style="--sl:#111;--sd:#eee">        order.customer</span><span style="--sl:#222;--sd:#ddd">.toLowerCase()</span>';
    expect(splitIndent(html)).toEqual({
      indent: '        ',
      head: '<span style="--sl:#111;--sd:#eee">o</span>', // keeps its token colour
      rest: '<span style="--sl:#111;--sd:#eee">rder.customer</span><span style="--sl:#222;--sd:#ddd">.toLowerCase()</span>',
    });
    expect(splitIndent('<span style="x">  </span><span style="y">\tfoo  bar</span>')).toEqual({ indent: '  \t', head: '<span style="y">f</span>', rest: '<span style="x"></span><span style="y">oo  bar</span>' });
    expect(splitIndent('<span style="x">    &lt;T&gt;</span>')).toEqual({ indent: '    ', head: '<span style="x">&lt;</span>', rest: '<span style="x">T&gt;</span>' });
    expect(splitIndent('')).toEqual({ indent: '', head: '', rest: '' });
    // No indentation: nothing to keep together, the line is passed through untouched.
    expect(splitIndent('<span style="x">x = 1</span>')).toEqual({ indent: '', head: '', rest: '<span style="x">x = 1</span>' });
    expect(splitIndent('<span style="x">    </span>')).toEqual({ indent: '    ', head: '', rest: '<span style="x"></span>' });
    expect(indentWidth('    ', 4)).toBe(4);
    expect(indentWidth('\t\t', 2)).toBe(4);
    expect(indentWidth('  \t', 4)).toBe(4); // a tab advances to the next tab stop
    expect(indentWidth(' \t ', 4)).toBe(5);
    // Every real line round-trips: indentation + first character + rest equals the source line.
    const text = (h: string) => h.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
    for (const m of metas) {
      const s = snippet(m.id);
      const lines = s.code.source.split('\n');
      s.code.html.forEach((h, i) => {
        const p = splitIndent(h);
        expect(p.indent + text(p.head) + text(p.rest)).toBe(lines[i]);
        if (p.indent !== '' && lines[i]!.trim() !== '') expect(text(p.head)).toHaveLength(1);
      });
    }
  });

  it('numbers diff rows on both sides (council ux minor 3)', () => {
    const rows = numberDiff([
      { t: ' ', html: 'a' },
      { t: '-', html: 'b' },
      { t: '+', html: 'B' },
      { t: '+', html: 'C' },
      { t: ' ', html: 'd' },
    ]);
    expect(rows.map((r) => [r.oldNo, r.newNo])).toEqual([
      [1, 1],
      [2, undefined],
      [undefined, 2],
      [undefined, 3],
      [3, 4],
    ]);
  });

  it('accepts real snippets and rejects files with the wrong shape (council spec #7)', () => {
    for (const m of metas) expect(isUsableSnippet(snippet(m.id), m.id)).toBe(true);
    const good = snippet('ts-junior-003');
    expect(isUsableSnippet({ id: 'ts-junior-003' }, 'ts-junior-003')).toBe(false);
    expect(isUsableSnippet(good, 'py-mid-017')).toBe(false);
    expect(isUsableSnippet({ ...good, code: { ...good.code, html: 'nope' } }, good.id)).toBe(false);
    expect(isUsableSnippet({ ...good, questions: undefined }, good.id)).toBe(false);
    expect(isUsableSnippet({ ...good, review: [{ start: 'x' }] }, good.id)).toBe(false);
    expect(isUsableSnippet({ ...good, writeup: {} }, good.id)).toBe(false);
    expect(isUsableSnippet(null, good.id)).toBe(false);
    expect(isUsableSnippet('<!doctype html>', good.id)).toBe(false);
  });
});

describe('prefs and routes', () => {
  it('sanitizes anything into valid prefs', () => {
    const p = sanitizePrefs({ theme: 'neon', fontSize: 99, wrap: 'maybe', paneWidth: 5, showKind: 'yes', filters: { langs: ['python', 'cobol'], kinds: 'bug' }, seed: 7 });
    expect(p).toMatchObject({ theme: 'system', fontSize: 18, wrap: 'auto', paneWidth: 30, practiceMode: false, onboarded: false, workout: null, focus: null, interview: false });
    expect(p).not.toHaveProperty('showKind');
    // The old "show kind before reading" folds into practice mode; a stray workout is dropped.
    expect(sanitizePrefs({ showKind: true }).practiceMode).toBe(true);
    expect(sanitizePrefs({ workout: { target: 7, done: [] } }).workout).toBeNull();
    expect(sanitizePrefs({ workout: { target: 3, done: ['a', 'a', 'b'], startedAt: 'x', triage: true } }).workout).toEqual({ target: 3, done: ['a', 'b'], startedAt: 'x', triage: true });
    expect(p.filters).toEqual(f({ langs: ['python'] }));
    expect(p.seed).toMatch(/^[a-z0-9]+$/);
    expect(sanitizePrefs(null).fontSize).toBe(13); // the test viewport is a phone
  });

  it('parses the four routes and rejects the rest', () => {
    expect(parseHash('')).toEqual({ name: 'home' });
    expect(parseHash('#/')).toEqual({ name: 'home' });
    expect(parseHash('#/browse')).toEqual({ name: 'browse' });
    expect(parseHash('#/settings')).toEqual({ name: 'settings' });
    expect(parseHash('#/s/py-mid-017')).toEqual({ name: 'exercise', id: 'py-mid-017' });
    expect(parseHash('#/glossary')).toEqual({ name: 'glossary' });
    expect(parseHash('#/glossary/Flag%20Argument')).toEqual({ name: 'glossary', term: 'Flag Argument' });
    expect(parseHash('#/workout')).toEqual({ name: 'workout' });
    expect(parseHash('#/set/a,b')).toEqual({ name: 'set', ids: ['a', 'b'] });
    expect(parseHash('#/s/')).toEqual({ name: 'unknown' });
    expect(parseHash('#/nope')).toEqual({ name: 'unknown' });
    expect(parseHash('#/browse?x=1')).toEqual({ name: 'browse' });
    expect(parseHash('#/again/py-mid-017')).toEqual({ name: 'again', id: 'py-mid-017' });
    expect(parseHash(hrefFor.again('py-mid-017'))).toEqual({ name: 'again', id: 'py-mid-017' });
    expect(parseHash('#/again/')).toEqual({ name: 'unknown' });
  });

  it('accepts old prefs without reading checks or paths, and keeps valid ones', () => {
    const old = sanitizePrefs({ theme: 'dark', filters: { langs: ['node'] } });
    expect(old.checks).toBe('auto');
    expect(old.filters.paths).toEqual([]);
    expect(sanitizePrefs({ checks: 'never' }).checks).toBe('never');
    expect(sanitizePrefs({ checks: 'sometimes' }).checks).toBe('auto');
    expect(sanitizePrefs({ filters: { paths: ['async', 'nope', 'react-ui'] } }).filters.paths).toEqual(['async', 'react-ui']);
  });

  it('a running Triage workout means a short reveal and short snippets; anything else is full', () => {
    const base = sanitizePrefs({});
    expect(effectiveReveal(base)).toBe('full');
    const triage = sanitizePrefs({ workout: { target: 10, done: [], startedAt: 'x', triage: true } });
    expect(effectiveReveal(triage)).toBe('short');
    expect(effectiveFilters(triage).lengths).toEqual(['short']);
    const finished = sanitizePrefs({ workout: { target: 10, done: [], startedAt: 'x', triage: true, finishedAt: 'y' } });
    expect(effectiveReveal(finished)).toBe('full');
    expect(effectiveReveal(sanitizePrefs({ workout: { target: 5, done: [], startedAt: 'x' } }))).toBe('full');
  });
});

describe('round 2: Missed, paths and the session status filter', () => {
  const call = (kind: 'bug' | 'smell' | 'clean') => ({ kind, at: AT, final: true as const });

  it('"Missed" also matches a wrong call or a missed main finding, on revealed snippets only', () => {
    const progress: ProgressMap = {
      'ts-junior-003': revealed({ call: call('clean') }), // a bug called clean
      'react-junior-002': revealed({ call: call('bug') }), // right
      'node-mid-005': { ...opened(), call: { kind: 'clean', at: AT } }, // not revealed: never "missed"
    };
    expect(ids(filterSnippets(metas, progress, f({ statuses: ['missed'] }), false))).toEqual(['ts-junior-003']);
    const withPrimary = metas.map((m) => (m.id === 'react-junior-002' ? { ...m, primary: 0 } : m));
    progress['react-junior-002'] = revealed({ call: call('bug'), checks: { '0': { mark: 'missed', at: AT } } });
    expect(ids(filterSnippets(withPrimary, progress, f({ statuses: ['missed'] }), false))).toEqual(['ts-junior-003', 'react-junior-002']);
    expect(isMissed(gold, revealed({ call: call('smell') }))).toBe(false);
    expect(isMissed(gold, { ...opened(), call: { kind: 'bug', at: AT } })).toBe(false);
  });

  it('filters by path in practice mode only', () => {
    const withPaths = metas.map((m, i) => ({ ...m, path: i % 2 === 0 ? 'async' : undefined }));
    expect(filterSnippets(withPaths, {}, f({ paths: ['async'] }), false)).toHaveLength(metas.length);
    expect(ids(filterSnippets(withPaths, {}, f({ paths: ['async'] }), true))).toEqual(withPaths.filter((m) => m.path === 'async').map((m) => m.id));
  });

  it('a session status filter overrides the saved one for this visit only', () => {
    const prefs = { filters: f({ langs: ['python'], statuses: ['new'] }) };
    expect(browseFilters(prefs)).toEqual(prefs.filters);
    setSessionStatus(['missed']);
    expect(getSessionStatus()).toEqual(['missed']);
    expect(browseFilters(prefs)).toEqual(f({ langs: ['python'], statuses: ['missed'] }));
    setSessionStatus(null);
    expect(browseFilters(prefs).statuses).toEqual(['new']);
  });

  it('retestPick finds the sibling for a missed concept, or nothing', () => {
    const lib = metas.map((m) => (m.id === 'ts-junior-003' ? { ...m, bugClass: 'off-by-one' } : m.id === 'node-mid-005' ? { ...m, bugClass: 'off-by-one' } : m));
    const progress: ProgressMap = { 'ts-junior-003': revealed({ call: call('clean'), revealedAt: AT }) };
    expect(retestPick(lib, progress, EMPTY_FILTERS, false, 's', 'off-by-one')?.id).toBe('node-mid-005');
    expect(retestPick(lib, progress, EMPTY_FILTERS, false, 's', 'falsy-zero')).toBeNull();
    progress['node-mid-005'] = opened();
    expect(retestPick(lib, progress, EMPTY_FILTERS, false, 's', 'off-by-one')).toBeNull();
  });
});

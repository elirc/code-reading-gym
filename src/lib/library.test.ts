import { describe, expect, it } from 'vitest';
import { buildReviewItems, visibleLines } from '../components/AnnotatedCode';
import type { ProgressMap, SnippetProgress } from '../progress/types';
import { metas, snippet } from '../test/fixtures';
import type { Question, ReviewComment } from '../types';
import { accuracyByTopic, filterSnippets, matchesSearch, neighbours, pickContinue, pickNext, progressByGroup, seededOrder } from './library';
import { EMPTY_FILTERS, sanitizePrefs, type Filters } from './prefs';
import { checkAnswer, formatLines, hasMissedQuestion, hasValue, score, toAnswerRecord } from './questions';
import { parseHash } from './router';

const f = (patch: Partial<Filters> = {}): Filters => ({ ...EMPTY_FILTERS, ...patch });
const ids = (list: { id: string }[]) => list.map((m) => m.id);
const opened = (t = '2026-11-01T00:00:00.000Z'): SnippetProgress => ({ status: 'opened', updatedAt: t });
const revealed = (extra: Partial<SnippetProgress> = {}): SnippetProgress => ({ status: 'revealed', updatedAt: '2026-11-02T00:00:00.000Z', ...extra });
const gold = metas.find((m) => m.id === 'py-mid-017')!;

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
      'py-mid-017': revealed({ answers: { q1: { correct: false, value: 0 } } }),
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
    const wrong = { q1: { correct: false, value: 0 } };
    expect(hasMissedQuestion({ status: 'opened', updatedAt: 'x', answers: wrong })).toBe(false);
    expect(hasMissedQuestion(revealed({ answers: wrong }))).toBe(true);
    expect(hasMissedQuestion(revealed({ answers: { q1: { correct: true, value: 1 } } }))).toBe(false);
    expect(hasMissedQuestion(revealed({ answers: { q3: { correct: false, value: { text: 'hm', graded: false } } } }))).toBe(false);
    expect(hasMissedQuestion(revealed({ answers: { q3: { correct: false, value: { text: 'hm', graded: true } } } }))).toBe(true);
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
  it('picks an unread snippet that matches the filters', () => {
    const progress: ProgressMap = { 'py-mid-017': opened() };
    const pick = pickNext(metas, progress, f({ langs: ['python'] }), false, 'seed-a');
    expect(pick?.id).toBe('py-junior-004');
    expect(pickNext(metas, { ...progress, 'py-junior-004': revealed() }, f({ langs: ['python'] }), false, 'seed-a')).toBeNull();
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
    const answers = { q1: { correct: true, value: 1 }, q2: { correct: false, value: [3] }, q3: { correct: false, value: { text: 'x', graded: false } } };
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
  it('line: any selected line inside the accepted range', () => {
    expect(checkAnswer(line, [28])).toBe(true);
    expect(checkAnswer(line, [3, 28, 30])).toBe(true);
    expect(checkAnswer(line, [27, 29])).toBe(false);
    expect(checkAnswer({ ...line, accept: [10, 12] } as Question, [12])).toBe(true);
    expect(checkAnswer(line, [])).toBe(false);
  });
  it('short: stored ungraded, and not counted until self-graded', () => {
    const record = toAnswerRecord(short, '  a lookup table ');
    expect(record).toEqual({ correct: false, value: { text: 'a lookup table', graded: false } });
    expect(score({ status: 'revealed', updatedAt: 'x', answers: { q3: record } })).toEqual({ correct: 0, graded: 0 });
    expect(score({ status: 'revealed', updatedAt: 'x', answers: { q3: { correct: true, value: { text: 'a', graded: true } } } })).toEqual({ correct: 1, graded: 1 });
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

  it('puts each thread directly under its last referenced line, in line order', () => {
    const items = buildReviewItems([c(1, 31), c(22, 29), c(23, 23), c(1, 1)], 31, false);
    const flat = items.map((i) => (i.type === 'line' ? `L${i.n}` : i.type === 'thread' ? `T${i.comment.start}-${i.comment.end}` : 'gap'));
    expect(flat.slice(0, 3)).toEqual(['L1', 'T1-1', 'L2']);
    expect(flat.slice(flat.indexOf('L23'), flat.indexOf('L23') + 2)).toEqual(['L23', 'T23-23']);
    expect(flat.slice(flat.indexOf('L29'), flat.indexOf('L29') + 2)).toEqual(['L29', 'T22-29']);
    expect(flat.slice(-2)).toEqual(['L31', 'T1-31']);
    expect(flat.filter((x) => x.startsWith('L'))).toHaveLength(31);
  });

  it('"comments only" keeps commented ranges with two lines of context', () => {
    expect([...visibleLines([c(10, 11)], 40)]).toEqual([8, 9, 10, 11, 12, 13]);
    expect([...visibleLines([c(1, 1), c(40, 40)], 40)]).toEqual([1, 2, 3, 38, 39, 40]);
    const items = buildReviewItems([c(10, 11), c(30, 30)], 40, true);
    expect(items[0]).toEqual({ type: 'gap', from: 1, to: 7 });
    expect(items.filter((i) => i.type === 'gap')).toHaveLength(3);
    expect(items.at(-1)).toEqual({ type: 'gap', from: 33, to: 40 });
    expect(items.filter((i) => i.type === 'thread')).toHaveLength(2);
  });

  it('handles overlapping ranges and comments that end on the same line', () => {
    const items = buildReviewItems([c(5, 9), c(2, 9), c(8, 9), c(7, 12)], 20, true);
    const threads = items.filter((i) => i.type === 'thread').map((i) => (i.type === 'thread' ? `${i.comment.start}-${i.comment.end}` : ''));
    expect(threads).toEqual(['2-9', '5-9', '8-9', '7-12']);
    const lines = items.filter((i) => i.type === 'line').map((i) => (i.type === 'line' ? i.n : 0));
    expect(lines).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]);
  });

  it('elides the middle of a very long range so the toggle still helps', () => {
    const keep = visibleLines([c(1, 100)], 100);
    expect(keep.has(1) && keep.has(100)).toBe(true);
    expect(keep.has(50)).toBe(false);
  });
});

describe('prefs and routes', () => {
  it('sanitizes anything into valid prefs', () => {
    const p = sanitizePrefs({ theme: 'neon', fontSize: 99, wrap: 'maybe', paneWidth: 5, showKind: 'yes', filters: { langs: ['python', 'cobol'], kinds: 'bug' }, seed: 7 });
    expect(p).toMatchObject({ theme: 'system', fontSize: 18, wrap: 'auto', paneWidth: 30, showKind: false, practiceMode: false });
    expect(p.filters).toEqual(f({ langs: ['python'] }));
    expect(p.seed).toMatch(/^[a-z0-9]+$/);
    expect(sanitizePrefs(null).fontSize).toBe(14);
  });

  it('parses the four routes and rejects the rest', () => {
    expect(parseHash('')).toEqual({ name: 'home' });
    expect(parseHash('#/')).toEqual({ name: 'home' });
    expect(parseHash('#/browse')).toEqual({ name: 'browse' });
    expect(parseHash('#/settings')).toEqual({ name: 'settings' });
    expect(parseHash('#/s/py-mid-017')).toEqual({ name: 'exercise', id: 'py-mid-017' });
    expect(parseHash('#/s/')).toEqual({ name: 'unknown' });
    expect(parseHash('#/nope')).toEqual({ name: 'unknown' });
  });
});

// The improvement council's learning model: calls, own comments, re-tests, skill rates, reset.
import { describe, expect, it } from 'vitest';
import { mergeRecord, mergeProgress } from '../progress/merge';
import { emptyMap, type ProgressMap, type SnippetProgress } from '../progress/types';
import { sanitizeEntry, stripUnrevealedCorrectness } from '../progress/validate';
import type { SnippetMeta } from '../types';
import { computeSkills, conceptsOf, conceptStates, pastNoteFor, pathProgress, primaryConcept, retestQueue, RETEST_INTERVALS, SECOND_PASS_AFTER, secondPassOffers, workoutMinutes, workoutWarmup } from './learning';
import { EMPTY_FILTERS } from './prefs';
import { pickNextWithReason } from './library';
import { matchFlags, primaryFinding } from './review';
import { checkAnswer } from './questions';

const meta = (id: string, over: Partial<SnippetMeta> = {}): SnippetMeta => ({
  id, title: id, lang: 'python', level: 'mid', lines: 30, lengthBucket: 'short', estMinutes: 5, hasQuestions: false, domain: 'shipping',
  kind: 'bug', topic: 'logic', tags: [], headline: 'h', ...over,
});
let t = 0;
const at = () => new Date(Date.UTC(2026, 10, 1) + ++t * 60_000).toISOString();
const revealed = (call: SnippetProgress['call'], extra: Partial<SnippetProgress> = {}): SnippetProgress => {
  const when = at();
  return { status: 'revealed', updatedAt: when, revealedAt: when, ...(call ? { call: { ...call, final: true } } : {}), ...extra };
};

describe('merging the new fields', () => {
  it('a call that was part of a reveal beats a later edit from a device that had not seen it', () => {
    const a: SnippetProgress = { status: 'revealed', updatedAt: '2026-11-02T00:00:00.000Z', call: { kind: 'bug', final: true, at: '2026-11-01T00:00:00.000Z' } };
    const b: SnippetProgress = { status: 'opened', updatedAt: '2026-11-03T00:00:00.000Z', call: { kind: 'clean', at: '2026-11-03T00:00:00.000Z' } };
    expect(mergeRecord(a, b).call?.kind).toBe('bug');
    expect(mergeRecord(b, a).call?.kind).toBe('bug');
  });

  it('own comments merge per key, and a deletion reaches other copies', () => {
    const f = { start: 3, end: 4, severity: 'bug' as const, text: 'x', at: '2026-11-01T00:00:00.000Z' };
    const a: SnippetProgress = { status: 'opened', updatedAt: f.at, flags: { k1: f } };
    const b: SnippetProgress = { status: 'opened', updatedAt: '2026-11-02T00:00:00.000Z', flags: { k1: { ...f, cleared: true, at: '2026-11-02T00:00:00.000Z' }, k2: { ...f, start: 9, end: 9 } } };
    const m = mergeRecord(a, b);
    expect(m.flags?.k1?.cleared).toBe(true);
    expect(m.flags?.k2?.start).toBe(9);
  });

  it('a reset (higher epoch) replaces an older copy entirely, and new work after it survives', () => {
    const old: SnippetProgress = { status: 'revealed', updatedAt: '2026-11-05T00:00:00.000Z', note: 'old' };
    const tomb: SnippetProgress = { status: 'opened', updatedAt: '2026-11-01T00:00:00.000Z', epoch: 1, reset: true };
    expect(mergeRecord(old, tomb)).toEqual(tomb);
    const after: SnippetProgress = { status: 'opened', updatedAt: '2026-11-06T00:00:00.000Z', epoch: 1 };
    const m = mergeRecord(tomb, after);
    expect(m.reset).toBeUndefined();
    expect(m.epoch).toBe(1);
    const map: ProgressMap = emptyMap();
    map.x = old;
    const incoming: ProgressMap = emptyMap();
    incoming.x = tomb;
    expect(mergeProgress(map, incoming).x).toEqual(tomb);
  });

  it('the first reveal time is kept, whichever copy has it', () => {
    const a: SnippetProgress = { status: 'revealed', updatedAt: 'z', revealedAt: '2026-11-03T00:00:00.000Z' };
    const b: SnippetProgress = { status: 'revealed', updatedAt: 'z', revealedAt: '2026-11-01T00:00:00.000Z' };
    expect(mergeRecord(a, b).revealedAt).toBe('2026-11-01T00:00:00.000Z');
  });
});

describe('validating the new fields', () => {
  it('keeps a call, flags and checks; drops checks, points and reveal time on an unrevealed record', () => {
    const clean = sanitizeEntry({
      status: 'opened',
      updatedAt: '2026-11-01T00:00:00.000Z',
      call: { kind: 'smell', confidence: 'sure', helped: true, at: '2026-11-01T00:00:00.000Z', final: true },
      flags: { abc: { start: 2, end: 3, severity: 'design', text: 'hm', at: '2026-11-01T00:00:00.000Z' }, 'bad key!': { start: 1, end: 1, severity: 'nit', text: '' } },
      checks: { '0': { mark: 'caught', at: '2026-11-01T00:00:00.000Z' } },
      revealedAt: '2026-11-01T00:00:00.000Z',
    })!;
    expect(clean.call).toEqual({ kind: 'smell', confidence: 'sure', helped: true, at: '2026-11-01T00:00:00.000Z' }); // final only on revealed
    expect(Object.keys(clean.flags ?? {})).toEqual(['abc']);
    expect(clean.checks).toBeUndefined();
    expect(clean.revealedAt).toBeUndefined();
    expect(sanitizeEntry({ status: 'opened', updatedAt: 'x', call: { kind: 'maybe' } })?.call).toBeUndefined();
    expect(sanitizeEntry({ status: 'opened', updatedAt: 'x', flags: { a: { start: 5, end: 2, severity: 'bug', text: '' } } })?.flags).toBeUndefined();
  });

  it('never exports correctness-adjacent data from an unrevealed record', () => {
    const p: SnippetProgress = { status: 'opened', updatedAt: 'x', checks: { '0': { mark: 'missed', at: 'x' } }, answers: { q1: { value: 1, points: [0], at: 'x' } } };
    const out = stripUnrevealedCorrectness(p);
    expect(out.checks).toBeUndefined();
    expect(out.answers?.q1).not.toHaveProperty('points');
  });
});

describe('comparing reviews', () => {
  const review = [
    { start: 3, end: 3, severity: 'nit' as const, html: '' },
    { start: 10, end: 12, severity: 'bug' as const, html: '' },
    { start: 1, end: 30, severity: 'praise' as const, html: '' },
  ];
  it('a learner comment within one line of an expert range is next to it; praise is never a finding', () => {
    const m = matchFlags(review, [{ start: 13, end: 13, severity: 'bug', text: '', at: '' }]);
    expect([...m.keys()]).toEqual([1]);
    expect(primaryFinding(review)).toBe(1);
  });

  it('line questions with several places need each place and nothing else', () => {
    const q = { id: 'q', type: 'line' as const, prompt: '', explanation: '', accept: [23, 23] as [number, number], ranges: [[23, 23], [28, 28]] as [number, number][] };
    expect(checkAnswer(q, [23, 28])).toBe(true);
    expect(checkAnswer(q, [23])).toBe(false);
    expect(checkAnswer(q, [23, 28, 30])).toBe(false);
  });
});

describe('skill rates', () => {
  it('counts hits per kind, false alarms on clean code, calibration, and leaves out skipped and practice calls', () => {
    const index = [meta('b1'), meta('s1', { kind: 'smell' }), meta('c1', { kind: 'clean' }), meta('c2', { kind: 'clean' }), meta('x', { kind: 'bug' }), meta('y', { kind: 'bug' })];
    const progress: ProgressMap = {
      b1: revealed({ kind: 'bug', confidence: 'sure', at: at() }),
      s1: revealed({ kind: 'bug', confidence: 'sure', at: at() }),
      c1: revealed({ kind: 'smell', confidence: 'guess', at: at(), helped: true }),
      c2: revealed({ kind: 'clean', confidence: 'leaning', at: at() }),
      x: revealed({ kind: 'skip', at: at() }),
      y: revealed({ kind: 'bug', at: at(), primed: true }),
    };
    const s = computeSkills(index, progress);
    expect(s.byKind.bug).toEqual({ hits: 1, total: 1 });
    expect(s.byKind.smell).toEqual({ hits: 0, total: 1 });
    expect(s.falseAlarms).toEqual({ hits: 1, total: 2 });
    expect(s.calibration.sure).toEqual({ hits: 1, total: 2 });
    expect(s.sureAndWrong.map((m) => m.id)).toEqual(['s1']);
    expect(s.uncounted).toBe(2);
  });
});

describe('spaced re-tests', () => {
  const missed = meta('py-1', { smells: ['Flag Argument'], kind: 'smell' });
  const sibling = meta('ts-1', { lang: 'typescript', smells: ['Flag Argument'], kind: 'smell', variantOf: 'py-1' });
  const sameLang = meta('py-2', { smells: ['Flag Argument'], kind: 'smell' });
  const others = Array.from({ length: 6 }, (_, i) => meta(`o-${i}`, { bugClass: 'off-by-one' }));

  it('a missed concept comes back after the interval, on a sibling first', () => {
    const progress: ProgressMap = { 'py-1': revealed({ kind: 'clean', confidence: 'sure', at: at() }) };
    expect(conceptsOf(missed)).toEqual(['flag argument']);
    let q = retestQueue([missed, sibling, sameLang, ...others], progress);
    expect(q).toMatchObject([{ concept: 'flag argument', box: 0, due: false }]);
    // RETEST_INTERVALS[0] more exercises later it is due.
    for (let i = 0; i < RETEST_INTERVALS[0]; i++) progress[`o-${i}`] = revealed({ kind: 'bug', at: at() });
    q = retestQueue([missed, sibling, sameLang, ...others], progress);
    expect(q[0]).toMatchObject({ concept: 'flag argument', due: true });
    const pick = pickNextWithReason([missed, sibling, sameLang, ...others], progress, EMPTY_FILTERS, false, 'seed');
    expect(pick).toMatchObject({ reason: 'retest', concept: 'flag argument' });
    expect(pick.pick?.id).toBe('ts-1');
  });

  it('hits after a miss move the concept along and finally out of the queue', () => {
    const progress: ProgressMap = { 'py-1': revealed({ kind: 'clean', at: at() }) };
    const all = [missed, sibling, sameLang, meta('ts-9', { smells: ['Flag Argument'], kind: 'smell' })];
    progress['ts-1'] = revealed({ kind: 'smell', at: at() });
    expect(retestQueue(all, progress)[0]?.box).toBe(1);
    progress['py-2'] = revealed({ kind: 'smell', at: at() });
    progress['ts-9'] = revealed({ kind: 'smell', at: at() });
    expect(retestQueue(all, progress)).toEqual([]);
  });

  it('prefers a clean snippet when none of the last four reveals was clean', () => {
    const index = [...others.slice(0, 4), meta('clean-1', { kind: 'clean' }), meta('bug-9')];
    const progress: ProgressMap = {};
    for (const m of others.slice(0, 4)) progress[m.id] = revealed({ kind: 'bug', at: at() });
    expect(pickNextWithReason(index, progress, EMPTY_FILTERS, false, 's')).toMatchObject({ reason: 'clean-spacing', pick: { id: 'clean-1' } });
  });

  it('a focus concept steers the pick; with nothing due it is otherwise a new snippet', () => {
    const index = [meta('a', { bugClass: 'off-by-one' }), meta('b', { bugClass: 'falsy-zero' })];
    expect(pickNextWithReason(index, {}, EMPTY_FILTERS, false, 's', undefined, { focus: 'falsy-zero' })).toMatchObject({ reason: 'focus', pick: { id: 'b' } });
    expect(pickNextWithReason(index, {}, EMPTY_FILTERS, false, 's').reason).toBe('new');
  });
});

describe('round 2: concept states, paths, second passes', () => {
  const carrier = (id: string, concept: string, over: Partial<SnippetMeta> = {}) => meta(id, { bugClass: concept, ...over });
  const hit = () => revealed({ kind: 'bug', at: at() });
  const miss = () => revealed({ kind: 'clean', at: at() });

  it('primaryConcept: bug class, else first smell, else first resembles; lower-cased', () => {
    expect(primaryConcept(meta('a', { bugClass: 'Off-By-One', smells: ['Long Function'] }))).toBe('off-by-one');
    expect(primaryConcept(meta('b', { kind: 'smell', smells: ['Long Function', 'Flag Argument'] }))).toBe('long function');
    expect(primaryConcept(meta('c', { kind: 'clean', resembles: ['Feature Envy'] }))).toBe('feature envy');
    expect(primaryConcept(meta('d'))).toBeUndefined();
  });

  it('met, review, solid, due and exercisesUntilDue', () => {
    const index = [carrier('a1', 'off-by-one'), carrier('a2', 'off-by-one'), carrier('b1', 'falsy-zero'), carrier('c1', 'race-condition'), carrier('c2', 'race-condition'), ...Array.from({ length: 4 }, (_, i) => meta(`x${i}`))];
    const progress: ProgressMap = {};
    progress.a1 = hit();
    progress.b1 = miss();
    progress.c1 = { status: 'revealed', updatedAt: at(), revealedAt: at() }; // no call: met, no signal
    let st = conceptStates(index, progress);
    const by = (c: string) => st.find((s) => s.concept === c);
    expect(by('off-by-one')).toMatchObject({ level: 'met', due: false });
    expect(by('race-condition')).toMatchObject({ level: 'met' });
    expect(by('falsy-zero')).toMatchObject({ level: 'review', due: false, exercisesUntilDue: RETEST_INTERVALS[0] - 1 });
    expect(by('falsy-zero')?.missedOn?.id).toBe('b1');
    expect(by('off-by-one')?.seenOn.map((m) => m.id)).toEqual(['a1']);
    // Concepts only on unrevealed snippets are not listed.
    expect(st.map((s) => s.concept).sort()).toEqual(['falsy-zero', 'off-by-one', 'race-condition']);
    progress.a2 = hit();
    progress.x0 = hit();
    st = conceptStates(index, progress);
    expect(by('off-by-one')).toMatchObject({ level: 'solid' }); // caught on two different snippets
    expect(by('falsy-zero')).toMatchObject({ level: 'review', due: true, exercisesUntilDue: 0 });
    expect(st[0]?.concept).toBe('falsy-zero'); // review first
  });

  it('a concept that cleared the schedule is solid; a later miss puts it back in review', () => {
    const index = [carrier('m', 'race-condition'), carrier('h1', 'race-condition'), carrier('h2', 'race-condition'), carrier('h3', 'race-condition'), carrier('m2', 'race-condition')];
    const progress: ProgressMap = { m: miss(), h1: hit(), h2: hit() };
    expect(conceptStates(index, progress)[0]).toMatchObject({ level: 'review' });
    progress.h3 = hit();
    expect(conceptStates(index, progress)[0]).toMatchObject({ level: 'solid' });
    progress.m2 = miss();
    expect(conceptStates(index, progress)[0]).toMatchObject({ level: 'review', missedOn: { id: 'm2' } });
  });

  it('a second pass is one more event: a hit moves the concept up a box, a miss resets it', () => {
    const index = [carrier('m', 'race-condition'), ...Array.from({ length: 3 }, (_, i) => meta(`x${i}`))];
    const progress: ProgressMap = { m: miss(), x0: hit(), x1: hit() };
    expect(retestQueue(index, progress)[0]).toMatchObject({ concept: 'race-condition', box: 0, due: true });
    progress.m = { ...progress.m!, recall: { hit: true, n: 1, at: at() } };
    expect(retestQueue(index, progress)[0]).toMatchObject({ concept: 'race-condition', box: 1, due: false, lastAt: 2 });
    expect(conceptStates(index, progress)[0]).toMatchObject({ level: 'review', exercisesUntilDue: RETEST_INTERVALS[1] });
    progress.m = { ...progress.m!, recall: { hit: false, n: 2, at: at() } };
    expect(retestQueue(index, progress)[0]).toMatchObject({ box: 0, due: false });
  });

  it('pathProgress counts revealed snippets per path and the ones caught', () => {
    const index = [meta('a', { path: 'async' }), meta('b', { path: 'async' }), meta('c', { path: 'operations' }), meta('d', { path: 'async' })];
    const progress: ProgressMap = { a: hit(), b: miss(), d: { status: 'opened', updatedAt: at() } };
    expect(pathProgress(index, progress)).toEqual([{ path: 'async', met: 2, caught: 1 }]);
  });

  it('computeSkills counts the main finding only', () => {
    const index = [meta('a', { findings: 3, primary: 1 }), meta('b', { findings: 2, primary: 0 }), meta('c', { findings: 2 })];
    const mark = (m: 'caught' | 'partly' | 'missed') => ({ mark: m, at: at() });
    const progress: ProgressMap = {
      a: revealed({ kind: 'bug', at: at() }, { checks: { '0': mark('missed'), '1': mark('caught'), '2': mark('missed') } }),
      b: revealed({ kind: 'bug', at: at() }, { checks: { '0': mark('partly'), '1': mark('caught') } }),
      c: revealed({ kind: 'bug', at: at() }, { checks: { '0': mark('caught') } }),
    };
    expect(computeSkills(index, progress).findings).toEqual({ caught: 1, partly: 1, total: 2 });
  });

  it('offers a sure-and-wrong snippet for a second pass after five more reveals, until a pass finds it', () => {
    const index = [meta('s'), ...Array.from({ length: 6 }, (_, i) => meta(`x${i}`))];
    const progress: ProgressMap = { s: revealed({ kind: 'clean', confidence: 'sure', at: at() }) };
    for (let i = 0; i < SECOND_PASS_AFTER - 1; i++) progress[`x${i}`] = hit();
    expect(secondPassOffers(index, progress)).toEqual([]);
    progress[`x${SECOND_PASS_AFTER - 1}`] = hit();
    expect(secondPassOffers(index, progress).map((m) => m.id)).toEqual(['s']);
    progress.s = { ...progress.s!, recall: { hit: false, n: 1, at: at() } };
    expect(secondPassOffers(index, progress)).toEqual([]);
    progress.s = { ...progress.s!, recall: { hit: true, n: 2, at: at() } };
    expect(secondPassOffers(index, progress)).toEqual([]);
  });

  it('the workout warm-up names a concept in review only when the next exercise does not carry it', () => {
    const index = [carrier('m', 'off-by-one'), carrier('n1', 'off-by-one'), carrier('n2', 'falsy-zero')];
    const progress: ProgressMap = { m: miss() };
    expect(workoutWarmup(index, progress, 'n1')).toBeNull();
    const w = workoutWarmup(index, progress, 'n2');
    expect(w?.concept).toBe('off-by-one');
    expect(w?.lookFor.length).toBeGreaterThan(10);
    expect(workoutWarmup(index, {}, 'n2')).toBeNull();
  });

  it('workout time is the sum of gaps between reveals, each capped at 15 minutes', () => {
    const t0 = Date.UTC(2026, 10, 1, 10, 0);
    const iso = (min: number) => new Date(t0 + min * 60_000).toISOString();
    expect(workoutMinutes(iso(0), [iso(4), iso(9), iso(60), iso(62)])).toBe(4 + 5 + 15 + 2);
    expect(workoutMinutes(iso(0), [])).toBe(0);
    expect(workoutMinutes(iso(0), [iso(0.2)])).toBe(1);
  });
});

describe('your note from last time (F3)', () => {
  const now = meta('now', { bugClass: 'off-by-one', smells: [] });
  it('returns the latest note on a revealed snippet with the same primary concept', () => {
    const index = [now, meta('a', { bugClass: 'off-by-one' }), meta('b', { bugClass: 'off-by-one' }), meta('c', { bugClass: 'null-handling' })];
    const progress: ProgressMap = {
      a: revealed(undefined, { note: 'Walk the last item.' }),
      b: revealed(undefined, { note: '  Check the end bound.  ' }),
      c: revealed(undefined, { note: 'unrelated' }),
    };
    expect(pastNoteFor(now, index, progress)).toMatchObject({ meta: { id: 'b' }, note: 'Check the end bound.', concept: 'off-by-one' });
  });
  it('ignores this snippet, unrevealed snippets and empty notes', () => {
    const index = [now, meta('a', { bugClass: 'off-by-one' }), meta('b', { bugClass: 'off-by-one' })];
    const progress: ProgressMap = { now: revealed(undefined, { note: 'mine' }), a: { status: 'opened', updatedAt: at(), note: 'draft' }, b: revealed(undefined, { note: '   ' }) };
    expect(pastNoteFor(now, index, progress)).toBeNull();
  });
  it('prefers the primary concept over a shared secondary one', () => {
    const cur = meta('cur', { bugClass: 'off-by-one', resembles: ['magic-number'] });
    const index = [cur, meta('p', { bugClass: 'off-by-one' }), meta('s', { kind: 'smell', smells: ['magic-number'] })];
    const progress: ProgressMap = { p: revealed(undefined, { note: 'primary' }), s: revealed(undefined, { note: 'secondary, newer' }) };
    expect(pastNoteFor(cur, index, progress)?.note).toBe('primary');
  });
});

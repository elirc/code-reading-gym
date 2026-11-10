// npm run dedupe [-- --json]
// Flags pairs of snippets in the same language that are too alike (spec, "Merge and dedupe").
// The `## Code` block is tokenised (scripts/lib/tokenize.ts): comments (and Python docstrings) are
// dropped, whitespace is ignored, every string literal becomes `"s"`, every number `0`; punctuation
// and operators are kept. A shingle set is the set of all runs of k consecutive tokens; similarity
// is the Jaccard index |A ∩ B| / |A ∪ B|.
//
//   Rule 1, shared code (identifiers kept, lower-cased; k = 5).
//       above 0.40: listed for review (honest snippets on one framework skeleton land here)
//       above 0.60: fails
//   Rule 2, renamed copy (identifier-blind: every identifier that is not a language keyword
//       becomes `id`; k = 12). Above 0.65: fails. Renaming variables does not hide a copy from
//       this pass, and unrelated snippets that share boilerplate stay well below it.
//   Rule 3, same scenario: same lang, level, domain and primary issue (first entry of `smells`,
//       canonical spelling, or `bug_class`). Fails. Same domain + primary issue on different
//       levels is listed for review. Clean snippets have no primary issue.
//
// Exits non-zero when any pair fails; review items are printed and do not fail.
import { canonicalSmellAnyLang } from './lib/catalog.ts';
import { isMain, loadAll, parseArgs } from './lib/load.ts';
import { resolveRoot } from './lib/paths.ts';
import { familyOf, tokenize } from './lib/tokenize.ts';

export const SHINGLE_SIZE = 5;
export const REVIEW_THRESHOLD = 0.4;
export const FAIL_THRESHOLD = 0.6;
export const BLIND_SHINGLE_SIZE = 12;
export const BLIND_FAIL_THRESHOLD = 0.65;
/** Kept for callers of the first version; equals the review threshold. */
export const DEFAULT_THRESHOLD = REVIEW_THRESHOLD;

const PY_KEYWORDS = new Set('False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield match case self cls'.split(' '));
const JS_KEYWORDS = new Set('abstract any as async await boolean break case catch class const continue debugger declare default delete do else enum export extends false finally for from function get if implements import in infer instanceof interface is keyof let never new null number object of private protected public readonly return satisfies set static string super switch symbol this throw true try type typeof undefined unknown var void while with yield'.split(' '));

export function normalizedTokens(source: string, fenceLang: string, opts: { blind?: boolean } = {}): string[] {
  const out: string[] = [];
  const keywords = fenceLang === 'python' ? PY_KEYWORDS : JS_KEYWORDS;
  for (const t of tokenize(source, familyOf(fenceLang))) {
    if (t.type === 'comment') continue;
    if (t.type === 'string') out.push('"s"');
    else if (t.type === 'number') out.push('0');
    else if (t.type === 'ident' && opts.blind) out.push(keywords.has(t.text) ? t.text : 'id');
    else out.push(t.text.toLowerCase());
  }
  return out;
}

export function shingles(tokens: string[], size = SHINGLE_SIZE): Set<string> {
  const set = new Set<string>();
  for (let i = 0; i + size <= tokens.length; i++) set.add(tokens.slice(i, i + size).join('\u0001'));
  return set;
}

export function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  const [small, large] = a.size <= b.size ? [a, b] : [b, a];
  let inter = 0;
  for (const x of small) if (large.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}

export interface DupePair {
  a: string;
  b: string;
  lang: string;
  rule: 'code-overlap' | 'renamed-copy' | 'same-scenario';
  /** fail = the build fails; review = printed for a human to look at. */
  level: 'fail' | 'review';
  detail: string;
}

interface Entry {
  id: string;
  lang: string;
  level: string;
  domain: string;
  primary: string | null;
  shingles: Set<string>;
  blind: Set<string>;
}

export function findDuplicates(opts: { root?: string } = {}): { pairs: DupePair[]; count: number } {
  const root = resolveRoot(opts.root);
  const entries: Entry[] = [];
  const seen = new Set<string>();
  for (const l of loadAll(root)) {
    const f = l.snippet.front;
    if (!l.snippet.code || typeof f.lang !== 'string' || seen.has(l.id)) continue;
    seen.add(l.id);
    let primary: string | null = null;
    if (f.kind === 'smell' && Array.isArray(f.smells) && typeof f.smells[0] === 'string') {
      primary = `smell:${canonicalSmellAnyLang(f.smells[0]) ?? f.smells[0]}`;
    } else if (f.kind === 'bug' && typeof f.bug_class === 'string') {
      primary = `bug:${f.bug_class}`;
    }
    const { source, lang } = l.snippet.code;
    entries.push({
      id: l.id,
      lang: f.lang,
      level: String(f.level ?? ''),
      domain: String(f.domain ?? ''),
      primary,
      shingles: shingles(normalizedTokens(source, lang)),
      blind: shingles(normalizedTokens(source, lang, { blind: true }), BLIND_SHINGLE_SIZE),
    });
  }
  entries.sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));

  const pct = (n: number) => `${(n * 100).toFixed(1)}%`;
  const pairs: DupePair[] = [];
  for (let i = 0; i < entries.length; i++) {
    for (let j = i + 1; j < entries.length; j++) {
      const a = entries[i]!;
      const b = entries[j]!;
      if (a.lang !== b.lang) continue;
      const base = { a: a.id, b: b.id, lang: a.lang };
      const sim = jaccard(a.shingles, b.shingles);
      if (sim > FAIL_THRESHOLD) pairs.push({ ...base, rule: 'code-overlap', level: 'fail', detail: `${pct(sim)} of 5-token shingles shared (fails above ${pct(FAIL_THRESHOLD)})` });
      else if (sim > REVIEW_THRESHOLD) pairs.push({ ...base, rule: 'code-overlap', level: 'review', detail: `${pct(sim)} of 5-token shingles shared (review above ${pct(REVIEW_THRESHOLD)})` });
      const blind = jaccard(a.blind, b.blind);
      if (blind > BLIND_FAIL_THRESHOLD) pairs.push({ ...base, rule: 'renamed-copy', level: 'fail', detail: `${pct(blind)} of identifier-blind 12-token shingles shared (fails above ${pct(BLIND_FAIL_THRESHOLD)}): the same code with other names` });
      if (a.primary && a.primary === b.primary && a.domain === b.domain) {
        const issue = a.primary.replace(/^\w+:/, '');
        if (a.level === b.level) pairs.push({ ...base, rule: 'same-scenario', level: 'fail', detail: `same domain (${a.domain}), primary issue (${issue}) and track (${a.level})` });
        else pairs.push({ ...base, rule: 'same-scenario', level: 'review', detail: `same domain (${a.domain}) and primary issue (${issue}) on different tracks (${a.level}, ${b.level})` });
      }
    }
  }
  return { pairs, count: entries.length };
}

export async function main(argv: string[]): Promise<number> {
  const args = parseArgs(argv, ['root']);
  const { pairs, count } = findDuplicates({ root: args.values.get('root') });
  const failing = pairs.filter((p) => p.level === 'fail');
  const review = pairs.filter((p) => p.level === 'review');
  if (args.flags.has('json')) {
    console.log(JSON.stringify({ ok: failing.length === 0, snippets: count, pairs }, null, 2));
    return failing.length ? 1 : 0;
  }
  for (const p of failing) console.log(`dupe    ${p.a}  ${p.b}  [${p.rule}]  ${p.detail}`);
  for (const p of review) console.log(`review  ${p.a}  ${p.b}  [${p.rule}]  ${p.detail}`);
  console.log(`dedupe: ${count} snippet${count === 1 ? '' : 's'} compared, ${failing.length} pair${failing.length === 1 ? '' : 's'} failed, ${review.length} to review`);
  return failing.length ? 1 : 0;
}

if (isMain(import.meta.url)) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
}

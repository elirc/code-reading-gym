// npm run dedupe [-- --threshold 0.4] [--json]
// Flags pairs of snippets in the same language that are too alike (spec, "Merge and dedupe"):
//
//   Rule 1, code overlap. Each snippet's `## Code` block is tokenised (scripts/lib/tokenize.ts):
//     comments (and Python docstrings) are dropped, whitespace is ignored, identifiers and keywords
//     are lower-cased, every string literal becomes the token `"s"` and every number the token `0`;
//     punctuation and operators are kept as tokens. The snippet's shingle set is the set of all
//     runs of 5 consecutive tokens. Two snippets are flagged when the Jaccard similarity of their
//     sets, |A ∩ B| / |A ∪ B|, is greater than 0.40.
//
//   Rule 2, same scenario. Two snippets are flagged when they share lang, level, domain and primary
//     issue. The primary issue is the first entry of `smells` (canonical spelling) for a smell
//     snippet and `bug_class` for a bug snippet. Clean snippets have no primary issue and are only
//     subject to rule 1.
//
// Exits non-zero when any pair is flagged.
import { canonicalSmellAnyLang } from './lib/catalog.ts';
import { isMain, loadAll, parseArgs } from './lib/load.ts';
import { resolveRoot } from './lib/paths.ts';
import { familyOf, tokenize } from './lib/tokenize.ts';

export const SHINGLE_SIZE = 5;
export const DEFAULT_THRESHOLD = 0.4;

export function normalizedTokens(source: string, fenceLang: string): string[] {
  const out: string[] = [];
  for (const t of tokenize(source, familyOf(fenceLang))) {
    if (t.type === 'comment') continue;
    if (t.type === 'string') out.push('"s"');
    else if (t.type === 'number') out.push('0');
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
  rule: 'code-overlap' | 'same-scenario';
  detail: string;
}

interface Entry {
  id: string;
  lang: string;
  level: string;
  domain: string;
  primary: string | null;
  shingles: Set<string>;
}

export function findDuplicates(opts: { root?: string; threshold?: number } = {}): { pairs: DupePair[]; count: number } {
  const root = resolveRoot(opts.root);
  const threshold = opts.threshold ?? DEFAULT_THRESHOLD;
  const entries: Entry[] = [];
  for (const l of loadAll(root)) {
    const f = l.snippet.front;
    if (!l.snippet.code || typeof f.lang !== 'string') continue;
    let primary: string | null = null;
    if (f.kind === 'smell' && Array.isArray(f.smells) && typeof f.smells[0] === 'string') {
      primary = `smell:${canonicalSmellAnyLang(f.smells[0]) ?? f.smells[0]}`;
    } else if (f.kind === 'bug' && typeof f.bug_class === 'string') {
      primary = `bug:${f.bug_class}`;
    }
    entries.push({
      id: l.id,
      lang: f.lang,
      level: String(f.level ?? ''),
      domain: String(f.domain ?? ''),
      primary,
      shingles: shingles(normalizedTokens(l.snippet.code.source, l.snippet.code.lang)),
    });
  }
  entries.sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));

  const pairs: DupePair[] = [];
  for (let i = 0; i < entries.length; i++) {
    for (let j = i + 1; j < entries.length; j++) {
      const a = entries[i]!;
      const b = entries[j]!;
      if (a.lang !== b.lang) continue;
      const sim = jaccard(a.shingles, b.shingles);
      if (sim > threshold) {
        pairs.push({ a: a.id, b: b.id, lang: a.lang, rule: 'code-overlap', detail: `${(sim * 100).toFixed(1)}% of 5-token shingles shared (limit ${(threshold * 100).toFixed(0)}%)` });
      }
      if (a.primary && a.primary === b.primary && a.domain === b.domain && a.level === b.level) {
        pairs.push({ a: a.id, b: b.id, lang: a.lang, rule: 'same-scenario', detail: `same domain (${a.domain}), primary issue (${a.primary.replace(/^\w+:/, '')}) and track (${a.level})` });
      }
    }
  }
  return { pairs, count: entries.length };
}

export async function main(argv: string[]): Promise<number> {
  const args = parseArgs(argv, ['root', 'threshold']);
  const threshold = args.values.has('threshold') ? Number(args.values.get('threshold')) : undefined;
  const { pairs, count } = findDuplicates({ root: args.values.get('root'), threshold });
  if (args.flags.has('json')) {
    console.log(JSON.stringify({ ok: pairs.length === 0, snippets: count, pairs }, null, 2));
    return pairs.length ? 1 : 0;
  }
  for (const p of pairs) console.log(`dupe  ${p.a}  ${p.b}  [${p.rule}]  ${p.detail}`);
  console.log(`dedupe: ${count} snippet${count === 1 ? '' : 's'} compared, ${pairs.length} pair${pairs.length === 1 ? '' : 's'} flagged`);
  return pairs.length ? 1 : 0;
}

if (isMain(import.meta.url)) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
}

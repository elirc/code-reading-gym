// Writes original.<ext> / improved.<ext> into each harness directory (docs/authoring.md,
// "Harness contract"). Library used by verify; also runnable: `tsx scripts/extract.ts [--only …]`.
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ALL_EXTS } from './lib/catalog.ts';
import { type Loaded, extOf, frontEnums, hasErrors, improvedFence, isMain, loadAll, matchesOnly, parseArgs } from './lib/load.ts';
import { harnessDir, resolveRoot } from './lib/paths.ts';

export interface Extracted {
  id: string;
  dir: string;
  ext: string;
  original: string;
  /** null for clean snippets. */
  improved: string | null;
}

function writeIfChanged(file: string, content: string): void {
  if (existsSync(file) && readFileSync(file, 'utf8') === content) return;
  writeFileSync(file, content);
}

/** Returns the extracted files, or a string describing why the snippet cannot be extracted. */
export function extractSnippet(root: string, l: Loaded): Extracted | string {
  const s = l.snippet;
  const { lang, kind } = frontEnums(s);
  if (hasErrors(l.parseIssues)) return 'snippet has parse errors (run npm run validate)';
  if (!lang || !kind) return 'front matter `lang` / `kind` missing or invalid';
  if (!s.code) return 'no `## Code` block';
  const ext = extOf(s);
  if (!ext) return `fence language \`${s.code.lang}\` has no harness extension`;
  const dir = harnessDir(root, lang, l.id);
  if (!existsSync(dir)) return `harness directory verify/${lang}/${l.id}/ does not exist`;

  const improved = improvedFence(s);
  if (kind !== 'clean' && !improved) return `no fenced ${kind === 'bug' ? 'fixed' : 'improved'} version in the write-up`;

  // Drop stale generated files (other extensions, or an improved file a clean snippet no longer has).
  for (const name of readdirSync(dir)) {
    const m = /^(original|improved)\.([a-z]+)$/.exec(name);
    if (!m || !ALL_EXTS.includes(m[2]!)) continue;
    if (m[2] !== ext || (m[1] === 'improved' && !improved)) rmSync(join(dir, name));
  }
  const original = join(dir, `original.${ext}`);
  writeIfChanged(original, s.code.source + '\n');
  let improvedPath: string | null = null;
  if (improved) {
    improvedPath = join(dir, `improved.${ext}`);
    writeIfChanged(improvedPath, improved.source + '\n');
  }
  return { id: l.id, dir, ext, original, improved: improvedPath };
}

export async function main(argv: string[]): Promise<number> {
  const args = parseArgs(argv, ['only', 'root']);
  const root = resolveRoot(args.values.get('root'));
  let failed = 0;
  let done = 0;
  for (const l of loadAll(root)) {
    if (!matchesOnly(args.values.get('only'), { id: l.id, lang: l.snippet.front.lang, level: l.snippet.front.level })) continue;
    const r = extractSnippet(root, l);
    if (typeof r === 'string') { console.log(`error  ${l.relFile}  ${r}`); failed++; } else done++;
  }
  console.log(`extract: ${done} harness${done === 1 ? '' : 'es'} written, ${failed} failed`);
  return failed ? 1 : 0;
}

if (isMain(import.meta.url)) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
}

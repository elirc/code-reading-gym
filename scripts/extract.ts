// Writes original.<ext> / improved.<ext> into each harness directory (docs/authoring.md,
// "Harness contract"). Library used by verify; also runnable: `tsx scripts/extract.ts [--only …]`.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { ALL_EXTS } from './lib/catalog.ts';
import { type Loaded, extOf, frontEnums, hasErrors, improvedFence, improvedFiles, isMain, loadAll, matchesOnly, parseArgs } from './lib/load.ts';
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
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
}

/** The stub that makes `<folder>.<ext>` stand for the entry file of a multi-file snippet. */
function reExport(folder: 'original' | 'improved', entryPath: string, ext: string): string {
  const mod = entryPath.replace(/\.(tsx?|mjs|js|py)$/, '');
  return ext === 'py' ? `from ${folder}.${mod.replace(/\//g, '.')} import *  # noqa: F401,F403\n` : `export * from './${folder}/${mod}';\n`;
}

/** A `file=` path from a fence, kept inside its folder (no absolute paths, no `..`). */
export function safeName(name: string): string | null {
  if (!name || /^[a-zA-Z]:/.test(name)) return null;
  const n = normalize(name).replace(/\\/g, '/');
  return n && n !== '.' && !n.startsWith('/') && !n.split('/').includes('..') ? n : null;
}

/**
 * Rewrites a per-file folder (original/ or improved/) to hold exactly these files. Python folders
 * are packages (an `__init__.py` in the root unless the snippet has one), so the re-export stub's
 * `from original.<mod> import *` finds the folder rather than original.py itself, and relative
 * imports between the files resolve inside it.
 */
function writeTree(folder: string, files: { name: string; source: string }[], ext: string): void {
  const want = new Map(files.map((f) => [f.name, `${f.source}\n`]));
  if (ext === 'py' && !want.has('__init__.py')) want.set('__init__.py', '');
  if (existsSync(folder)) {
    for (const rel of listTree(folder)) if (!want.has(rel)) rmSync(join(folder, rel), { force: true });
  }
  for (const [name, content] of want) writeIfChanged(join(folder, name), content);
}

function listTree(dir: string, prefix = ''): string[] {
  const out: string[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) out.push(...listTree(join(dir, e.name), `${prefix}${e.name}/`));
    else out.push(`${prefix}${e.name}`);
  }
  return out;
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

  const format = s.front.format;
  const multi = format === 'multi-file' && s.files.length > 0;
  const improvedSet = multi && improved ? improvedFiles(s) : [];
  if (multi && improved && improvedSet.length === 0) return 'a multi-file improved version needs `file=<path>` on each of its fences';
  for (const f of [...s.files, ...improvedSet]) {
    if (!safeName(f.name)) return `file name \`${f.name}\` must be a relative path inside the snippet`;
  }

  // Drop stale generated files: other extensions, an improved file a clean snippet no longer has,
  // a base file of a snippet that is no longer a diff, per-file folders of one no longer multi-file.
  for (const name of readdirSync(dir)) {
    const m = /^(original|improved|base)\.([a-z]+)$/.exec(name);
    if (!m || !ALL_EXTS.includes(m[2]!)) continue;
    if (m[2] !== ext || (m[1] === 'improved' && !improved) || (m[1] === 'base' && !(format === 'diff' && s.base))) rmSync(join(dir, name));
  }
  if (!multi) rmSync(join(dir, 'original'), { recursive: true, force: true });
  if (!multi || !improved) rmSync(join(dir, 'improved'), { recursive: true, force: true });

  const original = join(dir, `original.${ext}`);
  if (multi) {
    // Every file goes to original/<path>. original.<ext> re-exports the first (entry) file, so the
    // entry's imports of its sibling files resolve inside original/. Entry files use named exports.
    writeTree(join(dir, 'original'), s.files.map((f) => ({ name: safeName(f.name)!, source: s.codeLines.slice(f.start - 1, f.end).join('\n') })), ext);
    writeIfChanged(original, reExport('original', safeName(s.files[0]!.name)!, ext));
  } else {
    writeIfChanged(original, s.code.source + '\n');
  }
  // Diff exercises: the version before the change, for harnesses that compare the two.
  if (format === 'diff' && s.base) writeIfChanged(join(dir, `base.${ext}`), s.base.source + '\n');
  let improvedPath: string | null = null;
  if (improved) {
    improvedPath = join(dir, `improved.${ext}`);
    if (multi) {
      // The `file=` fences of the improved section, plus the files it leaves unchanged, go to
      // improved/<path>; improved.<ext> re-exports the same entry file as original.<ext>.
      writeTree(join(dir, 'improved'), improvedSet.map((f) => ({ name: safeName(f.name)!, source: f.source })), ext);
      writeIfChanged(improvedPath, reExport('improved', safeName(s.files[0]!.name)!, ext));
    } else {
      writeIfChanged(improvedPath, improved.source + '\n');
    }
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

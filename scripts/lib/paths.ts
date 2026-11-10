import { existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The repository this script lives in. Tools (node_modules, .venv) always come from here. */
export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

/**
 * The content root: the directory holding content/, verify/, plan/ and public/.
 * Defaults to the repository; tests point it at a temp copy (option or CRG_ROOT).
 */
export function resolveRoot(root?: string): string {
  return resolve(root ?? process.env.CRG_ROOT ?? REPO_ROOT);
}

export const contentDir = (root: string) => join(root, 'content');
export const verifyDir = (root: string) => join(root, 'verify');
export const planFile = (root: string) => join(root, 'plan', 'slots.yaml');
export const dataDir = (root: string) => join(root, 'public', 'data');
export const cacheDir = (root: string) => join(root, '.cache');
export const harnessDir = (root: string, lang: string, id: string) => join(root, 'verify', lang, id);

export function posix(p: string): string {
  return p.split(sep).join('/');
}
export function rel(root: string, file: string): string {
  return posix(relative(root, file));
}

/** Every .md under content/, sorted, as absolute paths. */
export function listSnippetFiles(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    if (!existsSync(dir)) return;
    for (const name of readdirSync(dir).sort()) {
      const full = join(dir, name);
      const st = statSync(full);
      if (st.isDirectory()) walk(full);
      else if (name.endsWith('.md')) out.push(full);
    }
  };
  walk(contentDir(root));
  return out;
}

export function pythonExe(): string {
  const win = join(REPO_ROOT, '.venv', 'Scripts', 'python.exe');
  if (existsSync(win)) return win;
  return join(REPO_ROOT, '.venv', 'bin', 'python');
}

// Shared loader for TypeScript, Node and React harnesses. See docs/authoring.md.
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export type Target = 'original' | 'improved';

const raw = process.env.CRG_TARGET ?? 'original';
if (raw !== 'original' && raw !== 'improved') {
  throw new Error(`CRG_TARGET must be 'original' or 'improved', got '${raw}'`);
}
export const TARGET: Target = raw;

const EXTS = ['ts', 'tsx', 'mjs'];

/** Import original.<ext> or improved.<ext> that sits beside the calling test file. */
export async function loadTarget<T = Record<string, unknown>>(testFileUrl: string, name: Target = TARGET): Promise<T> {
  const dir = dirname(fileURLToPath(testFileUrl));
  for (const ext of EXTS) {
    const file = join(dir, `${name}.${ext}`);
    if (existsSync(file)) return (await import(/* @vite-ignore */ pathToFileURL(file).href)) as T;
  }
  throw new Error(`${name}.{${EXTS.join(',')}} not found in ${dir}. Run the extract step (npm run verify) first.`);
}

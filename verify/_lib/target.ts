// Shared loader for TypeScript, Node and React harnesses. See docs/authoring.md.
//
// Sabotage mode: with CRG_SABOTAGE=1 the loader hands the test a "blackhole" instead of the snippet.
// A harness that really exercises the extracted file must then FAIL; one that still passes never
// depended on the published code. The runner does one sabotage run per harness and rejects
// harnesses that stay green. Never read CRG_SABOTAGE in a test.
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export type Target = 'original' | 'improved';

const raw = process.env.CRG_TARGET ?? 'original';
if (raw !== 'original' && raw !== 'improved') {
  throw new Error(`CRG_TARGET must be 'original' or 'improved', got '${raw}'`);
}
export const TARGET: Target = raw;

export const SABOTAGE = process.env.CRG_SABOTAGE === '1';

/**
 * Every property exists, every call or `new` returns another blackhole, nothing compares equal.
 * It is not thenable, so `await blackhole` resolves at once instead of hanging the test.
 */
export function blackhole(): unknown {
  const target = (() => undefined) as unknown as object;
  const proxy: unknown = new Proxy(target, {
    get(_t, prop) {
      if (prop === 'then') return undefined;
      if (prop === Symbol.toPrimitive) return () => Number.NaN;
      if (prop === 'toString' || prop === 'toJSON') return () => '[crg sabotage blackhole]';
      if (prop === Symbol.iterator) return function* empty() { /* nothing to iterate */ };
      if (prop === Symbol.asyncIterator) return async function* empty() { /* nothing to iterate */ };
      if (typeof prop === 'symbol') return undefined;
      return blackhole();
    },
    apply: () => blackhole(),
    construct: () => blackhole() as object,
    has: () => true,
    ownKeys: () => [],
    getOwnPropertyDescriptor: () => undefined,
    set: () => true,
  });
  return proxy;
}

const EXTS = ['ts', 'tsx', 'mjs'];

/**
 * Import original.<ext> or improved.<ext> that sits beside the calling test file.
 * Pass `'original'` as the second argument to always load the original (characterization tests
 * take their expected values from it).
 */
export async function loadTarget<T = Record<string, unknown>>(testFileUrl: string, name: Target = TARGET): Promise<T> {
  if (SABOTAGE) return blackhole() as T;
  const dir = dirname(fileURLToPath(testFileUrl));
  for (const ext of EXTS) {
    const file = join(dir, `${name}.${ext}`);
    if (existsSync(file)) return (await import(/* @vite-ignore */ pathToFileURL(file).href)) as T;
  }
  throw new Error(`${name}.{${EXTS.join(',')}} not found in ${dir}. Run the extract step (npm run verify) first.`);
}

/**
 * Multi-file snippets (A10): import one file of the version under test by its path in the snippet,
 * e.g. `loadFile(import.meta.url, 'src/pricing.ts')` loads original/src/pricing.ts or
 * improved/src/pricing.ts. Sabotage hands back a blackhole, as loadTarget does.
 */
export async function loadFile<T = Record<string, unknown>>(testFileUrl: string, relPath: string, name: Target = TARGET): Promise<T> {
  if (SABOTAGE) return blackhole() as T;
  const file = join(dirname(fileURLToPath(testFileUrl)), name, relPath);
  if (!existsSync(file)) throw new Error(`${name}/${relPath} not found. Run the extract step (npm run verify) first.`);
  return (await import(/* @vite-ignore */ pathToFileURL(file).href)) as T;
}

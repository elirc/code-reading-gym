// npm run content [-- --skip-verify] [--only <id|lang|lang/level>] [--jobs n] [--timeout s] [--no-cache]
// Runs the whole pipeline in order: validate -> verify -> dedupe -> compile. Stops at the first
// stage that fails.
//
// validate, dedupe and compile always cover the WHOLE library; `--only` narrows verify alone.
// compile is gated: it writes nothing unless the whole library validates and every snippet holds a
// passing verify result for its current content (a cache hit counts). So `--only` and
// `--skip-verify` save time but can never publish something unchecked.
// Warnings are printed, not hidden. The library may be partial during the build-out: only
// `npm run coverage -- --strict` demands all 800 snippets.
import { main as compile } from './compile.ts';
import { main as dedupe } from './dedupe.ts';
import { isMain, parseArgs } from './lib/load.ts';
import { main as validate } from './validate.ts';
import { main as verify } from './verify.ts';

export async function main(argv: string[]): Promise<number> {
  const args = parseArgs(argv, ['only', 'root', 'concurrency', 'jobs', 'timeout', 'batch']);
  const pass = (keys: string[]): string[] => keys.flatMap((k) => (args.values.has(k) ? [`--${k}`, args.values.get(k)!] : []));
  const flags = (keys: string[]): string[] => keys.filter((k) => args.flags.has(k)).map((k) => `--${k}`);
  const stages: [string, () => Promise<number>][] = [
    ['validate', () => validate(pass(['root']))],
  ];
  if (!args.flags.has('skip-verify')) {
    stages.push(['verify', () => verify([...pass(['only', 'root', 'concurrency', 'jobs', 'timeout', 'batch']), ...flags(['changed', 'no-cache']), '--quiet'])]);
  }
  stages.push(['dedupe', () => dedupe(pass(['root']))]);
  stages.push(['compile', () => compile([...pass(['root']), ...flags(['no-cache'])])]);

  const started = Date.now();
  for (const [name, stage] of stages) {
    console.log(`\n== ${name} ==`);
    const code = await stage();
    if (code !== 0) {
      console.log(`\ncontent: FAILED at ${name}`);
      return code;
    }
  }
  console.log(`\ncontent: ok (${stages.map(([n]) => n).join(' -> ')}) in ${((Date.now() - started) / 1000).toFixed(1)}s`);
  return 0;
}

if (isMain(import.meta.url)) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (e) => { console.error(e); process.exitCode = 2; });
}

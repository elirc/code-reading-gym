// npm run content [-- --skip-verify] [--only <id|lang|lang/level>] [--concurrency n] [--timeout s] [--no-cache]
// Runs the whole pipeline in order: validate -> verify -> dedupe -> compile. Stops at the first
// stage that fails. `--only` narrows validate and verify; dedupe and compile always cover the whole
// library (they are cheap and their output must be complete). The library may be partial during the
// build-out: only `npm run coverage -- --strict` demands all 800 snippets.
import { main as compile } from './compile.ts';
import { main as dedupe } from './dedupe.ts';
import { isMain, parseArgs } from './lib/load.ts';
import { main as validate } from './validate.ts';
import { main as verify } from './verify.ts';

export async function main(argv: string[]): Promise<number> {
  const args = parseArgs(argv, ['only', 'root', 'concurrency', 'timeout', 'batch']);
  const pass = (keys: string[]): string[] => keys.flatMap((k) => (args.values.has(k) ? [`--${k}`, args.values.get(k)!] : []));
  const stages: [string, () => Promise<number>][] = [
    ['validate', () => validate([...pass(['only', 'root']), '--quiet'])],
  ];
  if (!args.flags.has('skip-verify')) {
    stages.push(['verify', () => verify([...pass(['only', 'root', 'concurrency', 'timeout', 'batch']), ...(args.flags.has('changed') ? ['--changed'] : []), ...(args.flags.has('no-cache') ? ['--no-cache'] : []), '--quiet'])]);
  }
  stages.push(['dedupe', () => dedupe(pass(['root']))]);
  stages.push(['compile', () => compile(pass(['root']))]);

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

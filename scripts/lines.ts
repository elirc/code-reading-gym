// npm run lines -- <id> [--improved]
// Prints the snippet's `## Code` block with the line numbers that review comments (`L12-14`) and
// line answers (`answer: 12`) refer to. Blank lines are marked: a reference may not start or end on one.
import { improvedFence, isMain, loadAll, parseArgs } from './lib/load.ts';
import { resolveRoot } from './lib/paths.ts';

export function numbered(source: string): string {
  const lines = source.split('\n');
  const width = String(lines.length).length;
  return lines.map((text, i) => `${String(i + 1).padStart(width)}${text.trim() === '' ? ' ·' : ' |'} ${text}`.trimEnd()).join('\n');
}

export async function main(argv: string[]): Promise<number> {
  const args = parseArgs(argv, ['root']);
  const id = args.rest[0];
  if (!id) {
    console.log('usage: npm run lines -- <id> [--improved]');
    return 1;
  }
  const l = loadAll(resolveRoot(args.values.get('root'))).find((x) => x.id === id);
  if (!l) {
    console.log(`lines: no snippet with id ${id} under content/`);
    return 1;
  }
  const fence = args.flags.has('improved') ? improvedFence(l.snippet) : l.snippet.code;
  if (!fence) {
    console.log(`lines: ${l.relFile} has no ${args.flags.has('improved') ? 'improved / fixed' : '`## Code`'} block`);
    return 1;
  }
  console.log(`${l.relFile}  (${args.flags.has('improved') ? 'improved' : 'code'}, ${fence.source.split('\n').length} lines, ${fence.lang})`);
  console.log(numbered(fence.source));
  return 0;
}

if (isMain(import.meta.url)) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
}

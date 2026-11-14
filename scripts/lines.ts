// npm run lines -- <id> [--improved]
// Prints the snippet's `## Code` block with the line numbers that review comments (`L12-14`) and
// line answers (`answer: 12`) refer to. Blank lines are marked: a reference may not start or end on one.
import { improvedFence, improvedFiles, improvedSource, isMain, loadAll, parseArgs } from './lib/load.ts';
import { resolveRoot } from './lib/paths.ts';

/** `files` (multi-file): a header line is printed above the first line of each file. */
export function numbered(source: string, files: { name: string; start: number }[] = []): string {
  const lines = source.split('\n');
  const width = String(lines.length).length;
  return lines.flatMap((text, i) => {
    const row = `${String(i + 1).padStart(width)}${text.trim() === '' ? ' ·' : ' |'} ${text}`.trimEnd();
    const file = files.find((f) => f.start === i + 1);
    return file ? [`${' '.repeat(width)} = ${file.name}`, row] : [row];
  }).join('\n');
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
  // Multi-file: the files joined, numbered as the app numbers them, with a header per file.
  const improved = args.flags.has('improved');
  const source = improved ? improvedSource(l.snippet) ?? fence.source : fence.source;
  let files: { name: string; start: number }[] = l.snippet.files;
  if (improved) {
    let next = 1;
    files = improvedFiles(l.snippet).map((f) => { const start = next; next += f.source.split('\n').length; return { name: f.name, start }; });
  }
  console.log(`${l.relFile}  (${improved ? 'improved' : 'code'}, ${source.split('\n').length} lines, ${fence.lang})`);
  console.log(numbered(source, files));
  return 0;
}

if (isMain(import.meta.url)) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
}

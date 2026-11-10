// Formats code blocks with prettier in one process (scripts/lib/format.ts feeds it JSON on stdin).
// Input:  [{ key, source, filepath }]
// Output: [{ key, formatted }] or [{ key, error }]
import prettier from 'prettier';

export const OPTIONS = { singleQuote: true, printWidth: 100 };

let input = '';
process.stdin.setEncoding('utf8');
for await (const chunk of process.stdin) input += chunk;
const out = [];
for (const job of JSON.parse(input)) {
  try {
    out.push({ key: job.key, formatted: await prettier.format(job.source, { ...OPTIONS, filepath: job.filepath }) });
  } catch (e) {
    out.push({ key: job.key, error: String(e instanceof Error ? e.message : e).split('\n')[0] });
  }
}
process.stdout.write(JSON.stringify(out));

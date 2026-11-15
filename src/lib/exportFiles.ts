// Files the learner can keep: the progress export and their notes as Markdown.
import type { ProgressMap } from '../progress/types';
import type { SnippetMeta } from '../types';
import { LANG_LABEL, LEVEL_LABEL } from './labels';

/** Offers `text` as a download. Returns false where downloads are blocked (some sandboxed frames). */
export function saveFile(name: string, text: string, type: string): boolean {
  try {
    if (typeof URL.createObjectURL !== 'function') return false;
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    return true;
  } catch {
    return false;
  }
}

/** Every non-empty note, newest first, with the snippet's title (and headline once revealed). */
export function notesMarkdown(progress: ProgressMap, index: SnippetMeta[]): string {
  const byId = new Map(index.map((m) => [m.id, m]));
  const rows = Object.entries(progress)
    .filter(([, p]) => p.note && p.note.trim() && !p.reset)
    .sort(([, a], [, b]) => ((b.noteAt ?? '') > (a.noteAt ?? '') ? 1 : -1));
  const out = ['# Code Reading Gym notes', ''];
  if (rows.length === 0) out.push('No notes yet.', '');
  for (const [id, p] of rows) {
    const m = byId.get(id);
    out.push(`## ${m?.title ?? id}`, '');
    if (m) out.push(`${LANG_LABEL[m.lang]} · ${LEVEL_LABEL[m.level]} · \`${id}\``, '');
    if (m && p.status === 'revealed') out.push(`*${m.headline}*`, '');
    out.push(p.note!.trim(), '');
  }
  return out.join('\n');
}

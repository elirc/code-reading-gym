// A shared set: a list of exercises chosen by someone else (a mentor, a study group), opened by link.
// SPOILER RULE: the same as Browse rows: neutral fields only, headlines just for revealed snippets.
import { useState } from 'react';
import { MAIN_ID, TopNav } from '../components/ui';
import { copyText } from '../lib/clipboard';
import { useDocumentTitle } from '../lib/hooks';
import { LANG_LABEL, LEVEL_LABEL } from '../lib/labels';
import { statusOf } from '../lib/library';
import { hrefFor } from '../lib/router';
import { useProgress } from '../progress/state';
import type { SnippetMeta } from '../types';

const STATUS = { new: 'New', read: 'Started', revealed: 'Revealed' } as const;

export function SetView({ index, ids }: { index: SnippetMeta[]; ids: string[] }) {
  useDocumentTitle('Shared set');
  const progress = useProgress();
  const byId = new Map(index.map((m) => [m.id, m]));
  const items = ids.map((id) => byId.get(id)).filter((m): m is SnippetMeta => m !== undefined);
  const missing = ids.length - items.length;
  const firstOpen = items.find((m) => progress[m.id]?.status !== 'revealed');
  const done = items.filter((m) => progress[m.id]?.status === 'revealed').length;
  const [notice, setNotice] = useState('');

  const copy = async () => {
    const ok = await copyText(window.location.href);
    setNotice(ok ? 'Link copied.' : `Copy this link: ${window.location.href}`);
  };

  return (
    <div className="page">
      <TopNav current="none" />
      <main className="page-main set" id={MAIN_ID} tabIndex={-1}>
        <h1>Shared set</h1>
        <p className="section-hint">
          {items.length} {items.length === 1 ? 'exercise' : 'exercises'}, {done} revealed by you.{missing > 0 ? ` ${missing} in the link ${missing === 1 ? 'is' : 'are'} not in this library.` : ''} Talk about each one only after everyone has made their own call.
        </p>
        <div className="field-actions">
          {firstOpen && (
            <a className="btn btn-primary" href={hrefFor.exercise(firstOpen.id)}>
              {done === 0 ? 'Start the set' : 'Continue the set'}
            </a>
          )}
          <button type="button" className="btn" onClick={() => void copy()}>
            Copy link to this set
          </button>
        </div>
        <p className="note-status" role="status">
          {notice}
        </p>
        <ol className="rows">
          {items.map((m) => {
            const status = statusOf(progress[m.id]);
            return (
              <li key={m.id}>
                <a className="row" href={hrefFor.exercise(m.id)}>
                  <span className="row-main">
                    <span className="row-title">{m.title}</span>
                    {status === 'revealed' && <span className="row-headline">{m.headline}</span>}
                    <span className="row-meta">
                      {LANG_LABEL[m.lang]} · {LEVEL_LABEL[m.level]} · {m.lines} lines · {STATUS[status]}
                    </span>
                  </span>
                </a>
              </li>
            );
          })}
        </ol>
      </main>
    </div>
  );
}

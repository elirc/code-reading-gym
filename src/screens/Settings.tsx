import { useRef, useState } from 'react';
import { openShortcutHelp } from '../components/ShortcutHelp';
import { MAIN_ID, Segmented, Switch, TopNav } from '../components/ui';
import { copyText, readClipboardText } from '../lib/clipboard';
import { useDocumentTitle } from '../lib/hooks';
import { FONT_MAX, FONT_MIN, setPrefs, usePrefs, type ChecksPref, type ThemePref, type WrapPref } from '../lib/prefs';
import { getProgress, importProgress, resetAllProgress, useProgress, useStorageInfo } from '../progress/state';
import { notesMarkdown, saveFile } from '../lib/exportFiles';
import type { SnippetMeta } from '../types';
import type { SyncStatus } from '../progress/types';
import { parseProgressImport, serializeProgress } from '../progress/validate';

type Notice = { tone: 'ok' | 'error'; text: string } | null;

const SYNC_LABEL: Record<SyncStatus, string> = {
  synced: 'Synced',
  local: 'Local only',
  connecting: 'Local only (connecting to sync…)',
  unavailable: 'Sync unavailable',
};
const SYNC_HINT: Record<SyncStatus, string> = {
  synced: 'Progress is also saved to your account and follows you to other devices.',
  local: 'Progress stays in this browser. Use Copy and Paste progress to move it to another device.',
  connecting: 'Progress is saved in this browser while the synced copy loads.',
  unavailable: 'The synced copy could not be reached. Progress is still saved in this browser and will sync when it can; Copy progress works meanwhile.',
};

export function Settings({ knownIds, index = null }: { knownIds: ReadonlySet<string> | null; index?: SnippetMeta[] | null }) {
  const [fileNotice, setFileNotice] = useState<Notice>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetNotice, setResetNotice] = useState<Notice>(null);
  useDocumentTitle('Settings');
  const prefs = usePrefs();
  const progress = useProgress();
  const [copyNotice, setCopyNotice] = useState<Notice>(null);
  const [exportText, setExportText] = useState<string | null>(null);
  const [pasteText, setPasteText] = useState('');
  const [pasteNotice, setPasteNotice] = useState<Notice>(null);
  const pasteRef = useRef<HTMLTextAreaElement>(null);
  const exportRef = useRef<HTMLTextAreaElement>(null);
  const { persistent, sync } = useStorageInfo();
  const count = Object.keys(progress).filter((id) => !knownIds || knownIds.has(id)).length;

  const onDownload = (what: 'json' | 'md') => {
    const ok =
      what === 'json'
        ? saveFile('code-reading-gym-progress.json', serializeProgress(getProgress()), 'application/json')
        : saveFile('code-reading-gym-notes.md', notesMarkdown(progress, index ?? []), 'text/markdown');
    setFileNotice(ok ? { tone: 'ok', text: what === 'json' ? 'Progress file saved.' : 'Notes saved as Markdown.' } : { tone: 'error', text: 'Downloads are blocked here. Use Copy progress instead.' });
  };
  const onReset = () => {
    const n = resetAllProgress();
    setConfirmReset(false);
    setResetNotice({ tone: 'ok', text: `Reset ${n} ${n === 1 ? 'snippet' : 'snippets'}. Every exercise is new again, here and on devices this syncs with.` });
  };

  const onCopy = async () => {
    // The raw map, reset markers included, so a reset also reaches the device this is pasted into.
    const text = serializeProgress(getProgress());
    const ok = await copyText(text);
    if (ok) {
      setExportText(null);
      setCopyNotice({ tone: 'ok', text: `Copied progress for ${count} ${count === 1 ? 'snippet' : 'snippets'}. Paste it into Settings on your other device.` });
    } else {
      // Clipboard blocked (common inside sandboxed frames): show the text so it can be copied by hand.
      setExportText(text);
      setCopyNotice({ tone: 'error', text: 'The clipboard is not available here. Select the text below and copy it yourself.' });
      window.setTimeout(() => exportRef.current?.select(), 0);
    }
  };

  const onPasteFromClipboard = async () => {
    const text = await readClipboardText();
    if (text === null) {
      setPasteNotice({ tone: 'error', text: 'The clipboard cannot be read here. Paste into the box with your keyboard or a long press, then choose Import.' });
      pasteRef.current?.focus();
      return;
    }
    setPasteText(text);
    setPasteNotice(null);
  };

  const onImport = () => {
    if (!knownIds) {
      setPasteNotice({ tone: 'error', text: 'The library has not loaded yet, so records cannot be checked against it. Try again in a moment.' });
      return;
    }
    // Records for ids that are not in the loaded library are dropped.
    const result = parseProgressImport(pasteText, { knownIds });
    if (!result.ok) {
      setPasteNotice({ tone: 'error', text: result.error });
      return;
    }
    const changed = importProgress(result.progress);
    setPasteText('');
    setPasteNotice({
      tone: 'ok',
      text: `Read ${result.count} ${result.count === 1 ? 'record' : 'records'}; ${changed} had something new and ${changed === 1 ? 'was' : 'were'} merged.${
        result.skipped > 0 ? ` ${result.skipped} invalid or unknown ${result.skipped === 1 ? 'entry was' : 'entries were'} ignored.` : ''
      }`,
    });
  };

  return (
    <div className="page">
      <TopNav current="settings" />
      <main className="page-main settings" id={MAIN_ID} tabIndex={-1}>
        <h1>Settings</h1>

        <section className="panel" aria-labelledby="set-appearance">
          <h2 id="set-appearance">Appearance</h2>
          <div className="field">
            <span className="field-label">Theme</span>
            <Segmented<ThemePref>
              label="Theme"
              value={prefs.theme}
              options={[
                { value: 'system', label: 'System' },
                { value: 'light', label: 'Light' },
                { value: 'dark', label: 'Dark' },
              ]}
              onChange={(theme) => setPrefs({ theme })}
            />
          </div>
          <div className="field">
            <span className="field-label">Code font size</span>
            <div className="stepper" role="group" aria-label="Code font size">
              <button type="button" className="btn" aria-label="Smaller code text" disabled={prefs.fontSize <= FONT_MIN} onClick={() => setPrefs({ fontSize: prefs.fontSize - 1 })}>
                A−
              </button>
              <output className="stepper-value" aria-live="polite">
                {prefs.fontSize} px
              </output>
              <button type="button" className="btn" aria-label="Larger code text" disabled={prefs.fontSize >= FONT_MAX} onClick={() => setPrefs({ fontSize: prefs.fontSize + 1 })}>
                A+
              </button>
            </div>
          </div>
          <div className="field">
            <span className="field-label">Wrap long lines</span>
            <Segmented<WrapPref>
              label="Wrap long lines"
              value={prefs.wrap}
              options={[
                { value: 'auto', label: 'Auto' },
                { value: 'on', label: 'On' },
                { value: 'off', label: 'Off' },
              ]}
              onChange={(wrap) => setPrefs({ wrap })}
            />
            <p className="field-hint">Auto wraps on phones and scrolls sideways on wider screens.</p>
          </div>
        </section>

        <section className="panel" aria-labelledby="set-reading">
          <h2 id="set-reading">Reading</h2>
          <Switch
            checked={prefs.interview}
            onChange={(interview) => setPrefs({ interview })}
            label="Interview mode"
            hint="Shows a timer while you read and asks you to rank your top findings. Off by default: a clock rewards guessing, so use it only to rehearse."
          />
          <div className="field">
            <span className="field-label">Reading checks before each exercise</span>
            <Segmented<ChecksPref>
              label="Reading checks before each exercise"
              value={prefs.checks}
              options={[
                { value: 'auto', label: 'Auto' },
                { value: 'always', label: 'Open' },
                { value: 'never', label: 'Folded' },
              ]}
              onChange={(checks) => setPrefs({ checks })}
            />
            <p className="field-hint">The short list of reading moves for the exercise&rsquo;s track. Auto opens it for your first few exercises at each track, then folds it. Open and Folded keep it that way.</p>
          </div>
          <p className="field-hint">Practice mode, which shows each snippet's kind and adds topic filters, is switched in Browse.</p>
          <div className="field">
            <button type="button" className="btn" onClick={openShortcutHelp}>
              Keyboard shortcuts
            </button>
            <p className="field-hint">
              Or press <kbd>?</kbd> on any screen.
            </p>
          </div>
        </section>

        <section className="panel" aria-labelledby="set-progress">
          <h2 id="set-progress">Progress</h2>
          <p className="field-hint">
            {persistent
              ? `Progress for ${count} ${count === 1 ? 'snippet is' : 'snippets is'} saved on this device.`
              : 'This browser is blocking storage or its storage is full, so progress is not being saved and lasts only until this tab closes. Copy it before you leave.'}
          </p>
          <p className="sync-line">
            <span className="field-label">Sync</span>
            <span className={`sync-status sync-${sync}`} role="status">
              {SYNC_LABEL[sync]}
            </span>
            <span className="field-hint">{SYNC_HINT[sync]}</span>
          </p>
          <div className="field">
            <button type="button" className="btn" onClick={onCopy}>
              Copy progress
            </button>
            <p className={`notice${copyNotice ? ` notice-${copyNotice.tone}` : ''}`} role="status">
              {copyNotice?.text ?? ''}
            </p>
            {exportText !== null && <textarea ref={exportRef} className="mono-area" readOnly rows={6} aria-label="Progress export text" value={exportText} />}
          </div>
          <div className="field">
            <label htmlFor="paste-progress" className="field-label">
              Paste progress
            </label>
            <textarea
              id="paste-progress"
              ref={pasteRef}
              className="mono-area"
              rows={5}
              spellCheck={false}
              placeholder="Paste the text from Copy progress on your other device"
              value={pasteText}
              onChange={(e) => {
                setPasteText(e.target.value);
                setPasteNotice(null);
              }}
            />
            <div className="field-actions">
              <button type="button" className="btn" onClick={onPasteFromClipboard}>
                Paste from clipboard
              </button>
              <button type="button" className="btn btn-primary" disabled={pasteText.trim() === ''} onClick={onImport}>
                Import
              </button>
            </div>
            <p className={`notice${pasteNotice ? ` notice-${pasteNotice.tone}` : ''}`} role="status">
              {pasteNotice?.text ?? ''}
            </p>
            <p className="field-hint">Importing merges field by field: a reveal, an answer, a note or a bookmark from either side is kept, and where both sides changed the same thing the newer change wins.</p>
          </div>
          <div className="field">
            <span className="field-label">Save a copy</span>
            <div className="field-actions">
              <button type="button" className="btn" onClick={() => onDownload('json')}>
                Download progress (.json)
              </button>
              <button type="button" className="btn" onClick={() => onDownload('md')}>
                Download notes (.md)
              </button>
            </div>
            <p className={`notice${fileNotice ? ` notice-${fileNotice.tone}` : ''}`} role="status">
              {fileNotice?.text ?? ''}
            </p>
          </div>
          <div className="field">
            <span className="field-label">Start over</span>
            {confirmReset ? (
              <>
                <p className="field-hint">This clears every reveal, call, answer, note and bookmark, on this device and on any device it syncs with. Download a copy first if you might want it back.</p>
                <div className="field-actions">
                  <button type="button" className="btn btn-danger" onClick={onReset}>
                    Reset everything
                  </button>
                  <button type="button" className="btn" onClick={() => setConfirmReset(false)}>
                    Cancel
                  </button>
                </div>
              </>
            ) : (
              <button type="button" className="btn" disabled={count === 0} onClick={() => setConfirmReset(true)}>
                Reset progress…
              </button>
            )}
            <p className={`notice${resetNotice ? ` notice-${resetNotice.tone}` : ''}`} role="status">
              {resetNotice?.text ?? ''}
            </p>
          </div>
        </section>
      </main>
    </div>
  );
}

// The "?" overlay that lists every keyboard shortcut. Opened by "?" anywhere, or from Settings.
import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useShortcuts } from '../lib/hooks';
import { Icon } from './ui';

const OPEN_EVENT = 'crg:shortcut-help';

/** Opens the overlay from anywhere (e.g. a Settings button). */
export function openShortcutHelp(): void {
  window.dispatchEvent(new Event(OPEN_EVENT));
}

export const SHORTCUTS: { group: string; keys: [string, string][] }[] = [
  {
    group: 'Anywhere',
    keys: [
      ['/', 'Search the library'],
      ['?', 'Show these shortcuts'],
    ],
  },
  {
    group: 'Home',
    keys: [['n', 'Start the next exercise']],
  },
  {
    group: 'Exercise',
    keys: [
      ['c', 'Your call and your own comments'],
      ['q', 'Open or close the questions'],
      ['1 – 9', 'Pick an answer option (questions open)'],
      ['r', 'Reveal the review (asks for your call first)'],
      ['n', 'Next exercise'],
      ['j / k', 'Next / previous in the list you came from'],
      ['Esc', 'Close the open panel'],
    ],
  },
];

export function ShortcutHelp() {
  const [open, setOpen] = useState(false);
  const uid = useId();
  const closeRef = useRef<HTMLButtonElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);

  const show = () => {
    returnTo.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setOpen(true);
  };
  const hide = () => {
    setOpen(false);
    returnTo.current?.focus();
  };

  useShortcuts({ '?': () => (open ? hide() : show()) });
  useEffect(() => {
    window.addEventListener(OPEN_EVENT, show);
    return () => window.removeEventListener(OPEN_EVENT, show);
  }, []);
  useEffect(() => {
    if (open) closeRef.current?.focus();
  }, [open]);

  if (!open) return null;

  // Keys pressed inside the overlay stay inside it, so "r" or "j" cannot act on the screen behind.
  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Tab') {
      e.preventDefault(); // the close button is the only focusable element
      return;
    }
    e.stopPropagation();
    if (e.key === 'Escape' || e.key === '?') {
      e.preventDefault();
      hide();
    }
  };

  return (
    <div className="shortcut-backdrop" onClick={hide}>
      <div className="shortcut-dialog" role="dialog" aria-modal="true" aria-labelledby={`${uid}-title`} onClick={(e) => e.stopPropagation()} onKeyDown={onKeyDown}>
        <header className="shortcut-head">
          <h2 id={`${uid}-title`}>Keyboard shortcuts</h2>
          <button ref={closeRef} type="button" className="icon-btn" aria-label="Close shortcuts" onClick={hide}>
            <Icon name="close" />
          </button>
        </header>
        {SHORTCUTS.map((g) => (
          <section key={g.group} className="shortcut-group">
            <h3 className="section-label">{g.group}</h3>
            <dl className="shortcut-list">
              {g.keys.map(([k, what]) => (
                <div key={k} className="shortcut-row">
                  <dt>
                    <kbd>{k}</kbd>
                  </dt>
                  <dd>{what}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
        <p className="section-hint">Shortcuts are off while you are typing in a text field.</p>
      </div>
    </div>
  );
}

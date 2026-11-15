// Small shared UI pieces: icons, pills, chips, tabs, switch, top navigation.
import { Component, useId, useRef, type ErrorInfo, type KeyboardEvent, type ReactNode } from 'react';
import type { Tone } from '../lib/labels';
import { hrefFor } from '../lib/router';

const PATHS = {
  back: 'M15 5l-7 7 7 7',
  prev: 'M14 6l-6 6 6 6',
  next: 'M10 6l6 6-6 6',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  close: 'M6 6l12 12M18 6L6 18',
  copy: 'M9 9h10v11H9zM5 15V4h10',
  search: 'M11 4a7 7 0 1 1 0 14 7 7 0 0 1 0-14zm5 12l4 4',
  bookmark: 'M7 4h10v16l-5-4-5 4z',
  dot: 'M12 8a4 4 0 1 1 0 8 4 4 0 0 1 0-8z',
  ring: 'M12 6a6 6 0 1 1 0 12 6 6 0 0 1 0-12z',
  list: 'M5 7h14M5 12h14M5 17h9',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, filled = false }: { name: IconName; filled?: boolean }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
      <path d={PATHS[name]} fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** A pill always carries its text label; color is never the only signal. */
export function Pill({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className={`pill pill-${tone}`}>{children}</span>;
}

export function Chip({ pressed, onClick, children }: { pressed: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className="chip" aria-pressed={pressed} onClick={onClick}>
      {children}
    </button>
  );
}

export function Switch({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  const id = useId();
  return (
    <div className="switch-row">
      <div className="switch-text">
        <span id={`${id}-l`} className="switch-label">
          {label}
        </span>
        {hint && (
          <span id={`${id}-h`} className="switch-hint">
            {hint}
          </span>
        )}
      </div>
      <button
        type="button"
        role="switch"
        className="switch"
        aria-checked={checked}
        aria-labelledby={`${id}-l`}
        aria-describedby={hint ? `${id}-h` : undefined}
        onClick={() => onChange(!checked)}
      >
        <span className="switch-track" aria-hidden="true">
          <span className="switch-thumb" />
        </span>
        <span className="switch-state" aria-hidden="true">
          {checked ? 'On' : 'Off'}
        </span>
      </button>
    </div>
  );
}

/** A group of mutually exclusive buttons (theme, wrap default, diff mode). */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" className="segment" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export interface TabDef<T extends string> {
  id: T;
  label: string;
}

/** WAI-ARIA tabs with arrow-key movement. The matching panel uses tabPanelProps(). */
export function Tabs<T extends string>({ idBase, label, tabs, active, onChange }: { idBase: string; label: string; tabs: TabDef<T>[]; active: T; onChange: (t: T) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = tabs.findIndex((t) => t.id === active);
    let j = i;
    if (e.key === 'ArrowRight') j = (i + 1) % tabs.length;
    else if (e.key === 'ArrowLeft') j = (i - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') j = 0;
    else if (e.key === 'End') j = tabs.length - 1;
    else return;
    e.preventDefault();
    const next = tabs[j];
    if (!next) return;
    onChange(next.id);
    document.getElementById(`${idBase}-tab-${next.id}`)?.focus();
  };
  return (
    <div className="tabs" role="tablist" aria-label={label} ref={ref} onKeyDown={onKeyDown}>
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          id={`${idBase}-tab-${t.id}`}
          className="tab"
          aria-selected={t.id === active}
          aria-controls={`${idBase}-panel`}
          tabIndex={t.id === active ? 0 : -1}
          onClick={() => onChange(t.id)}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

export function tabPanelProps(idBase: string, active: string) {
  return { role: 'tabpanel' as const, id: `${idBase}-panel`, 'aria-labelledby': `${idBase}-tab-${active}` };
}

export function TopNav({ current }: { current: 'home' | 'browse' | 'glossary' | 'settings' | 'none' }) {
  const link = (name: 'home' | 'browse' | 'glossary' | 'settings', label: string) => (
    <a className="nav-link" href={hrefFor[name]} aria-current={current === name ? 'page' : undefined}>
      {label}
    </a>
  );
  return (
    <header className="topnav">
      <SkipLink targetId={MAIN_ID}>Skip to content</SkipLink>
      <a className="brand" href={hrefFor.home}>
        <span className="brand-mark" aria-hidden="true">
          {'{ }'}
        </span>
        <span className="brand-name">Code Reading Gym</span>
      </a>
      <nav aria-label="Main">
        {link('home', 'Home')}
        {link('browse', 'Browse')}
        {link('glossary', 'Glossary')}
        {link('settings', 'Settings')}
      </nav>
    </header>
  );
}

export const MAIN_ID = 'main-content';

/**
 * Shown once a text field is within 10% of its limit. The field's maxLength stops typing at the
 * limit, so text is never cut silently later; this says how close the learner is.
 */
export function CharCounter({ length, max }: { length: number; max: number }) {
  if (length < max * 0.9) return null;
  return (
    <span className={`char-counter${length >= max ? ' is-full' : ''}`} role="status">
      {length.toLocaleString('en-US')} of {max.toLocaleString('en-US')} characters{length >= max ? ' (limit reached)' : ''}
    </span>
  );
}

/**
 * A skip link that is visible only while focused. Hash routing owns the URL fragment, so this is a
 * button that moves focus rather than an in-page anchor.
 */
export function SkipLink({ targetId, children, before }: { targetId: string; children: ReactNode; before?: () => void }) {
  return (
    <button
      type="button"
      className="skip-link"
      onClick={() => {
        before?.();
        // Let any state change from `before` render first.
        window.setTimeout(() => document.getElementById(targetId)?.focus(), 0);
      }}
    >
      {children}
    </button>
  );
}

/** Last line of defence: a render error shows a calm message and a way out instead of a blank page. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  private readonly reset = () => this.setState({ failed: false });

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }
  componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // Nothing to report to: there is no server. The message below is the handling.
  }
  componentDidMount(): void {
    window.addEventListener('hashchange', this.reset);
  }
  componentWillUnmount(): void {
    window.removeEventListener('hashchange', this.reset);
  }
  render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="page">
        <main className="page-main state-card" role="alert">
          <h1>Something went wrong on this screen</h1>
          <p>Your progress is stored separately and is not affected. Going back home usually clears it.</p>
          <p className="state-actions">
            <a className="btn btn-primary" href={hrefFor.home} onClick={this.reset}>
              Go home
            </a>
            <a className="btn" href={hrefFor.browse} onClick={this.reset}>
              Browse the library
            </a>
          </p>
        </main>
      </div>
    );
  }
}

export function Html({ html, as: Tag = 'span', className }: { html: string; as?: 'span' | 'div'; className?: string }) {
  return <Tag className={className} dangerouslySetInnerHTML={{ __html: html }} />;
}

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ShortcutHelp } from './components/ShortcutHelp';
import { MAIN_ID, TopNav } from './components/ui';
import { loadIndex } from './lib/data';
import { useShortcuts } from './lib/hooks';
import { usePrefs } from './lib/prefs';
import { hrefFor, navigate, useRoute } from './lib/router';
import { requestSearchFocus } from './lib/session';
import { applyTheme, watchSystemTheme } from './lib/theme';
import { initProgress, useProgressLoaded } from './progress/state';
import { Browse, SEARCH_INPUT_ID } from './screens/Browse';
import { Exercise, NotFound } from './screens/Exercise';
import { Glossary } from './screens/Glossary';
import { SecondPass } from './screens/SecondPass';
import { SetView } from './screens/SetView';
import { WorkoutSummary } from './screens/Workout';
import { Home } from './screens/Home';
import { Settings } from './screens/Settings';
import type { SnippetMeta } from './types';

type IndexState = { status: 'loading' } | { status: 'error' } | { status: 'ready'; snippets: SnippetMeta[] };

export function App() {
  return (
    <>
      <Screens />
      <ShortcutHelp />
    </>
  );
}

function Screens() {
  const route = useRoute();
  const prefs = usePrefs();
  const progressLoaded = useProgressLoaded();
  const [index, setIndex] = useState<IndexState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    applyTheme(prefs.theme);
    return watchSystemTheme(() => applyTheme(prefs.theme));
  }, [prefs.theme]);

  useEffect(() => {
    void initProgress();
  }, []);

  // A new screen opens at the top (hash routing keeps the old scroll position otherwise). A
  // glossary link to one term scrolls to that term itself.
  const screenKey = route.name === 'exercise' ? `exercise:${route.id}` : route.name === 'again' ? `again:${route.id}` : route.name === 'set' ? `set:${route.ids.join(',')}` : route.name;
  const skipScroll = route.name === 'glossary' && !!route.term;
  useEffect(() => {
    if (!skipScroll) window.scrollTo?.(0, 0);
  }, [screenKey, skipScroll]);

  useEffect(() => {
    let live = true;
    setIndex({ status: 'loading' });
    loadIndex().then(
      (data) => live && setIndex({ status: 'ready', snippets: data.snippets }),
      () => live && setIndex({ status: 'error' }),
    );
    return () => {
      live = false;
    };
  }, [attempt]);

  const knownIds = useMemo(() => (index.status === 'ready' ? new Set(index.snippets.map((m) => m.id)) : null), [index]);

  const focusSearch = useCallback(() => {
    const input = document.getElementById(SEARCH_INPUT_ID);
    if (input) {
      input.focus();
      return;
    }
    requestSearchFocus();
    navigate(hrefFor.browse);
  }, []);
  useShortcuts({ '/': focusSearch });

  if (route.name === 'settings') return <Settings knownIds={knownIds} index={index.status === 'ready' ? index.snippets : null} />;

  if (index.status === 'error') {
    return (
      <div className="page">
        <TopNav current="none" />
        <main className="page-main state-card" id={MAIN_ID} tabIndex={-1}>
          <h1>The library did not load</h1>
          <p>The connection may have dropped. Your progress is stored on this device and is not affected.</p>
          <p className="state-actions">
            <button type="button" className="btn btn-primary" onClick={() => setAttempt((n) => n + 1)}>
              Try again
            </button>
          </p>
        </main>
      </div>
    );
  }

  if (index.status === 'loading' || !progressLoaded) {
    return (
      <div className="page">
        <TopNav current="none" />
        <main className="page-main" aria-busy="true" id={MAIN_ID} tabIndex={-1}>
          <p role="status" className="loading">
            Loading the library…
          </p>
        </main>
      </div>
    );
  }

  switch (route.name) {
    case 'home':
      return <Home index={index.snippets} />;
    case 'browse':
      return <Browse index={index.snippets} />;
    case 'exercise':
      return <Exercise id={route.id} index={index.snippets} />;
    case 'again':
      return <SecondPass id={route.id} index={index.snippets} />;
    case 'glossary':
      return <Glossary index={index.snippets} term={route.term} />;
    case 'workout':
      return <WorkoutSummary index={index.snippets} />;
    case 'set':
      return <SetView index={index.snippets} ids={route.ids} />;
    default:
      return <NotFound what="That page does not exist" />;
  }
}

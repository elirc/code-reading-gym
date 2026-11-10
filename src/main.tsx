import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { ErrorBoundary } from './components/ui';
import { getPrefs } from './lib/prefs';
import { applyTheme } from './lib/theme';
import './styles/tokens.css';
import './styles/app.css';

// Set the theme before the first paint so there is no flash of the wrong one.
applyTheme(getPrefs().theme);

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </StrictMode>,
  );
}

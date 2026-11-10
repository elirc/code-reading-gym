// Hand-rolled hash router: #/ home, #/browse, #/s/<id>, #/settings.
import { useSyncExternalStore } from 'react';

export type Route =
  | { name: 'home' }
  | { name: 'browse' }
  | { name: 'settings' }
  | { name: 'exercise'; id: string }
  | { name: 'unknown' };

export function parseHash(hash: string): Route {
  const path = hash.replace(/^#/, '').replace(/\?.*$/, '').replace(/^\/+/, '').replace(/\/+$/, '');
  if (path === '') return { name: 'home' };
  if (path === 'browse') return { name: 'browse' };
  if (path === 'settings') return { name: 'settings' };
  const m = /^s\/([^/]+)$/.exec(path);
  if (m?.[1]) {
    let id = m[1];
    try {
      id = decodeURIComponent(id);
    } catch {
      // keep the raw value; it will simply not be found
    }
    return { name: 'exercise', id };
  }
  return { name: 'unknown' };
}

export const hrefFor = {
  home: '#/',
  browse: '#/browse',
  settings: '#/settings',
  exercise: (id: string) => `#/s/${encodeURIComponent(id)}`,
};

export function navigate(href: string): void {
  if (window.location.hash === href) return;
  window.location.hash = href;
}

function subscribe(listener: () => void): () => void {
  window.addEventListener('hashchange', listener);
  return () => window.removeEventListener('hashchange', listener);
}
const getHash = () => window.location.hash;

export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribe, getHash, getHash);
  return parseHash(hash);
}

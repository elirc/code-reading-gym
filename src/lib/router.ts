// Hand-rolled hash router: #/ home, #/browse, #/s/<id>, #/again/<id>, #/settings, #/glossary[/<term>], #/workout, #/set/<ids>.
import { useSyncExternalStore } from 'react';

export type Route =
  | { name: 'home' }
  | { name: 'browse' }
  | { name: 'settings' }
  | { name: 'exercise'; id: string }
  /** Second pass: a cold re-read of a revealed snippet. */
  | { name: 'again'; id: string }
  | { name: 'glossary'; term?: string }
  | { name: 'workout' }
  | { name: 'set'; ids: string[] }
  | { name: 'unknown' };

const decode = (v: string) => {
  try {
    return decodeURIComponent(v);
  } catch {
    return v;
  }
};

export function parseHash(hash: string): Route {
  const path = hash.replace(/^#/, '').replace(/\?.*$/, '').replace(/^\/+/, '').replace(/\/+$/, '');
  if (path === '') return { name: 'home' };
  if (path === 'browse') return { name: 'browse' };
  if (path === 'settings') return { name: 'settings' };
  if (path === 'glossary') return { name: 'glossary' };
  if (path === 'workout') return { name: 'workout' };
  const g = /^glossary\/(.+)$/.exec(path);
  if (g?.[1]) return { name: 'glossary', term: decode(g[1]) };
  const set = /^set\/([^/]+)$/.exec(path);
  if (set?.[1]) {
    const ids = decode(set[1]).split(',').map((x) => x.trim()).filter(Boolean).slice(0, 50);
    return ids.length > 0 ? { name: 'set', ids } : { name: 'unknown' };
  }
  const again = /^again\/([^/]+)$/.exec(path);
  if (again?.[1]) return { name: 'again', id: decode(again[1]) };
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
  again: (id: string) => `#/again/${encodeURIComponent(id)}`,
  glossary: '#/glossary',
  term: (name: string) => `#/glossary/${encodeURIComponent(name)}`,
  workout: '#/workout',
  set: (ids: string[]) => `#/set/${ids.map(encodeURIComponent).join(',')}`,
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

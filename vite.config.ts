import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve, normalize, sep } from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

const root = import.meta.dirname;
const realData = resolve(root, 'public/data/index.json');
const fixtureDir = resolve(root, 'e2e/fixtures/data');

type Next = (err?: unknown) => void;

// Dev/preview convenience only: until the content pipeline has produced public/data,
// serve the hand-built fixtures at /data so `npm run dev` shows a working app.
function fixtureData(): Plugin {
  const handler = (req: IncomingMessage, res: ServerResponse, next: Next) => {
    const url = (req.url ?? '').split('?')[0] ?? '';
    const at = url.indexOf('/data/');
    if (at === -1 || existsSync(realData)) return next();
    const file = normalize(resolve(fixtureDir, decodeURIComponent(url.slice(at + '/data/'.length))));
    if (!file.startsWith(fixtureDir + sep) || !existsSync(file) || !statSync(file).isFile()) return next();
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(readFileSync(file));
  };
  return {
    name: 'crg-fixture-data',
    configureServer(server) {
      server.middlewares.use(handler);
    },
    configurePreviewServer(server) {
      server.middlewares.use(handler);
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), fixtureData()],
  build: { outDir: 'dist', emptyOutDir: true, sourcemap: false },
});

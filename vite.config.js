import { defineConfig } from 'vite';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import tleHandler, { GROUPS, CACHE_SECONDS } from './netlify/functions/tle.mjs';

// Dev stand-in for the Netlify function at /api/tle, so `npm run dev` works without `netlify dev`.
// It runs the same handler (same whitelist, same CelesTrak URL), but adds a 2-hour cache
// in memory and on disk (OS temp dir), because CelesTrak allows one download per update
// and a plain server.proxy would re-download on every page reload.
const DEV_CACHE_DIR = join(tmpdir(), 'eclipse-tracker-celestrak');

function devTleApi() {
  const memory = new Map(); // group -> { time, body }
  return {
    name: 'dev-tle-api',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/api/tle', async (req, res) => {
        const url = new URL(req.originalUrl || req.url, 'http://localhost');
        const group = url.searchParams.get('group');
        const send = (status, body) => {
          res.statusCode = status;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(body);
        };
        try {
          let hit = null;
          if (group && Object.hasOwn(GROUPS, group)) {
            const file = join(DEV_CACHE_DIR, `${group}.json`);
            hit = memory.get(group);
            if (!hit) {
              const st = await stat(file).catch(() => null);
              if (st) hit = { time: st.mtimeMs, body: await readFile(file, 'utf8') };
            }
            if (hit && Date.now() - hit.time < CACHE_SECONDS * 1000) {
              memory.set(group, hit);
              res.setHeader('X-Dev-Cache', 'hit');
              return send(200, hit.body);
            }
          }
          const r = await tleHandler(new Request(url, { method: 'GET' }));
          const body = await r.text();
          if (r.status === 200) {
            memory.set(group, { time: Date.now(), body });
            await mkdir(DEV_CACHE_DIR, { recursive: true });
            await writeFile(join(DEV_CACHE_DIR, `${group}.json`), body);
          } else if (hit) {
            // Upstream failed: an old copy beats nothing (don't retry; CelesTrak counts errors).
            res.setHeader('X-Dev-Cache', 'stale');
            memory.set(group, { time: Date.now() - (CACHE_SECONDS - 600) * 1000, body: hit.body });
            return send(200, hit.body);
          }
          res.setHeader('X-Dev-Cache', 'miss');
          send(r.status, body);
        } catch (err) {
          send(500, JSON.stringify({ error: String(err) }));
        }
      });
    },
  };
}

// three + astronomy-engine make one ~650 kB bundle (~170 kB gzipped); that's expected.
export default defineConfig({
  plugins: [devTleApi()],
  build: { chunkSizeWarningLimit: 900 },
  worker: { format: 'es' }, // satellite.js ships an (unused) WebAssembly worker that needs ES-module workers
});

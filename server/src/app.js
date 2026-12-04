import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const clientDist = path.resolve(here, '../../client/dist');

export function createApp() {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1); // Render sits behind a proxy
  app.use(express.json({ limit: '100kb' }));

  // ---- API ----
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', time: new Date().toISOString() });
  });

  // Unknown API routes are JSON 404s, never the SPA page.
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  // ---- React app ----
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist, { index: false }));
    // SPA fallback: any other GET returns index.html so React Router can handle it.
    app.get(/.*/, (_req, res) => {
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  } else {
    app.get('/', (_req, res) => {
      res
        .type('text')
        .send('Client not built. Run "npm run build" or use "npm run dev" (Vite on :5173).');
    });
  }

  // Error handler: no stack traces to the client.
  app.use((err, _req, res, _next) => {
    console.error(err);
    res.status(err.status || 500).json({ error: 'Something went wrong' });
  });

  return app;
}

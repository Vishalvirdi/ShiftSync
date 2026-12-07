import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { sessionMiddleware } from './session.js';
import { originCheck } from './middleware/security.js';
import { HttpError } from './lib/errors.js';
import { authRouter } from './routes/auth.js';
import { jobsRouter } from './routes/jobs.js';
import { shiftsRouter } from './routes/shifts.js';
import { dashboardRouter } from './routes/dashboard.js';
import { calendarRouter, icsFeed, icsFeedLimiter } from './routes/calendar.js';
import { payslipsRouter } from './routes/payslips.js';
import { pensionRouter } from './routes/pension.js';
import { tasksRouter } from './routes/tasks.js';
import { hmrcRouter } from './routes/hmrc.js';
import { accountRouter } from './routes/account.js';
import { emailMode, fakeOutbox } from './email/mailer.js';

// Pages may only load code, styles, images and data from this site. Recharts sets inline
// style attributes, so inline styles are allowed; inline scripts are not.
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

const here = path.dirname(fileURLToPath(import.meta.url));
const clientDist = path.resolve(here, '../../client/dist');

export function createApp() {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1); // Render sits behind a proxy
  app.use((_req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
      'X-Frame-Options': 'DENY',
      'Content-Security-Policy': CONTENT_SECURITY_POLICY,
      'Permissions-Policy': 'camera=(self), microphone=(), geolocation=(), payment=()',
      'Cross-Origin-Opener-Policy': 'same-origin',
    });
    // HTTPS only, for six months, once the browser has seen the site over HTTPS (Render).
    if (process.env.NODE_ENV === 'production') res.set('Strict-Transport-Security', 'max-age=15552000');
    next();
  });

  // ---- API ----
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', time: new Date().toISOString() });
  });

  // Pay data, payslips and exports must never sit in a browser or proxy cache.
  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  app.use('/api', originCheck, express.json({ limit: '100kb' }), sessionMiddleware());
  app.use('/api/auth', authRouter);
  app.use('/api/jobs', jobsRouter);
  app.use('/api/shifts', shiftsRouter);
  app.use('/api/dashboard', dashboardRouter);
  app.use('/api/calendar', calendarRouter);
  app.use('/api/payslips', payslipsRouter);
  app.use('/api/pension', pensionRouter);
  app.use('/api/tasks', tasksRouter);
  app.use('/api/hmrc', hmrcRouter);
  app.use('/api/account', accountRouter);

  // Tests only (EMAIL_MODE=fake, never production): read the emails "sent" to an address.
  if (emailMode() === 'fake' && process.env.NODE_ENV !== 'production') {
    app.get('/api/test/emails', (req, res) => {
      res.json({ emails: fakeOutbox(String(req.query.to || '')) });
    });
  }

  // Unknown API routes are JSON 404s, never the SPA page.
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  // ---- Private calendar feed (the token in the URL is the only key) ----
  app.get('/ics/:token.ics', icsFeedLimiter, icsFeed);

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

  // Errors: known ones as JSON with their status; anything else is a 500 with no details.
  app.use((err, _req, res, _next) => {
    if (err instanceof HttpError) {
      return res.status(err.status).json({ error: err.message, ...(err.details && { details: err.details }) });
    }
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON' });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Request too large' });
    if (err.name === 'MulterError') {
      if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'That file is bigger than 5 MB' });
      return res.status(400).json({ error: 'Upload one file in the "file" field' });
    }
    console.error(err);
    res.status(500).json({ error: 'Something went wrong' });
  });

  return app;
}

# ShiftSync

A personal work diary for hourly jobs: log shifts, see hours and expected pay, check payslips, track your pension.

Build plan: `ShiftSync — Build Plan (shifts, pay, payslips, pension).docx`. Design: [design/](design/).

## Run it

```bash
npm install
cp .env.example .env          # first time only
npm run db:up                 # Postgres in Docker on localhost:5434
npm run db:migrate -w server  # apply migrations (and create new ones after editing schema.prisma)
npm run dev                   # Express on :3000, Vite on :5173 (open this one)
npm test                      # Playwright: builds, migrates, serves on :3100, runs the tests
docker compose --profile app up --build   # the production image + Postgres on :3000
```

Ports: 5432 is a local Windows Postgres and 5433 is LeaseSync, so ShiftSync's database uses **5434**.

## API (so far)

| Method | Path | |
|---|---|---|
| POST | /api/auth/register | email, password, birthMonth, birthYear |
| POST | /api/auth/login | 5 failed tries per email per 15 min, then 429 |
| POST | /api/auth/logout | |
| GET | /api/auth/me | |
| GET, POST | /api/jobs | POST needs `initialRatePence` |
| GET, PATCH, DELETE | /api/jobs/:id | someone else's job is 404 |
| POST | /api/jobs/:id/rates | adds a rate from a date; rates are never edited |
| GET | /api/shifts?from&to | shifts with minutes and pay, plus totals (max 400 days) |
| POST | /api/shifts | jobId, date, start, end ("HH:mm"), breakMins, notes |
| GET, PATCH, DELETE | /api/shifts/:id | |
| POST | /api/shifts/preview | live estimate; saves nothing |
| POST | /api/shifts/copy-week | from, to (any day in each week); skips clashes |

## Pay rules (server/src/pay)

- Shift length = end − start − unpaid break, using real UK times, so clock-change nights are 7 h or 9 h.
- If end is not after start, the shift ends the next day.
- The rate is the one in force on the shift's date. Pay rises add a rate and never change old shifts.
- Optional extras per job: Sunday, bank holiday (GOV.UK, England and Wales), night window, and weekly overtime (Monday to Sunday, per job).
  The highest one applies; they don't stack.
- The unpaid break is taken from the middle of the shift.
- Gross per shift = minutes × rate × multiplier ÷ 60, rounded once to the nearest penny. Pay is worked out on read and never stored.
- Shifts can't overlap, even across jobs.

Money is whole pence (`1271` = £12.71), dates are `YYYY-MM-DD`, and pension % is basis points (`500` = 5%).
Change requests must send JSON and an `Origin` header from this site.

## CI and deploy

Every push runs [.github/workflows/ci.yml](.github/workflows/ci.yml): Playwright against a Postgres service, plus a Docker build.
On `main`, once both pass, it calls the Render deploy hook. Render then builds the Dockerfile, runs `prisma migrate deploy`, and starts the app.

| Piece | Where |
|---|---|
| App | Render Free web service (Docker), health check `/api/health` |
| Database | Neon Free, Postgres 17, direct (not pooled) connection string |
| Secrets | Render environment variables; `RENDER_DEPLOY_HOOK_URL` in GitHub Actions secrets |

Render environment variables: `NODE_ENV=production`, `DATABASE_URL` (Neon, with `sslmode=require`), `SESSION_SECRET` and `FILE_ENCRYPTION_KEY` (from `npm run secrets`).
The app refuses to start in production if a secret is missing or too short.
Keep a copy of `FILE_ENCRYPTION_KEY` in your password manager: without it, stored payslips can't be decrypted.

Render Free sleeps after 15 minutes without traffic, so the first visit after that takes about a minute.

## Layout

```
client/   React + Vite + Tailwind + React Router + PWA
server/   Express API (src/routes), Prisma schema and migrations (prisma/); serves client/dist in production
tests/    Playwright (api/, ui/)
design/   Design spec and screenshots
docs/     LEARNINGS.md
```

## Install on your phone

Browsers only install a PWA from HTTPS or from `localhost`, so a plain `http://192.168.x.x` address won't offer "Install".
On Android, plug the phone in by USB, open `chrome://inspect` on the PC, and add a port forward from `3000` to `localhost:3000`.
Then run `npm run build && npm start` and open `localhost:3000` in Chrome on the phone. Use Add to Home screen.
The Render URL is HTTPS, so on the live app Chrome offers "Install app" (Android) and Safari offers Add to Home Screen (iPhone).

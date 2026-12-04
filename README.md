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

Money is whole pence (`1271` = £12.71), dates are `YYYY-MM-DD`, and pension % is basis points (`500` = 5%).
Change requests must send JSON and an `Origin` header from this site.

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
After Stage 3 the Render URL is HTTPS, so it installs directly.

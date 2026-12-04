# ShiftSync

A personal work diary for hourly jobs: log shifts, see hours and expected pay, check payslips, track your pension.

Build plan: `ShiftSync — Build Plan (shifts, pay, payslips, pension).docx`. Design: [design/](design/).

## Run it

```bash
npm install
cp .env.example .env          # first time only
npm run dev                   # Express on :3000, Vite on :5173 (open this one)
npm test                      # Playwright: builds the app, serves it on :3100, runs the tests
docker build -t shiftsync .   # production image
npm run db:up                 # local Postgres (from Stage 2)
```

## Layout

```
client/   React + Vite + Tailwind + React Router + PWA
server/   Express API, also serves client/dist in production
tests/    Playwright (api/, ui/)
design/   Design spec and screenshots
docs/     LEARNINGS.md
```

## Install on your phone

Browsers only install a PWA from HTTPS or from `localhost`, so a plain `http://192.168.x.x` address won't offer "Install".
On Android, plug the phone in by USB, open `chrome://inspect` on the PC, and add a port forward from `3000` to `localhost:3000`.
Then run `npm run build && npm start` and open `localhost:3000` in Chrome on the phone. Use Add to Home screen.
After Stage 3 the Render URL is HTTPS, so it installs directly.

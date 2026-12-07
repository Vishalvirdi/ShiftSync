# ShiftSync

A personal work diary for hourly jobs: log shifts, see hours and expected pay, check payslips, track your pension.

Build plan: `ShiftSync — Build Plan (shifts, pay, payslips, pension).docx`. Design: [design/](design/). Security review: [docs/SECURITY.md](docs/SECURITY.md).

Exact pay maths in whole pence with over 200 tests, AI that only reads payslips and is checked by code, encrypted payslip files, and OAuth against HMRC's sandbox.

| Home | Payslip check |
|---|---|
| ![Home: hours and pay so far, payday forecast and charts](docs/screenshots/home.png) | ![A payslip checked against the logged shifts](docs/screenshots/payslip.png) |
| **Pension** | **Shift mode** |
| ![Pension paid in against the pot value](docs/screenshots/pension.png) | ![Shift mode: big clock and the next task](docs/screenshots/shift-mode.png) |

![Demo](docs/screenshots/demo.gif)

Screenshots and the demo come from `npm run screenshots` (see [Screenshots](#screenshots)).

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
| POST | /api/auth/register | email, password, birthMonth, birthYear. Emails a 6-digit code; the account can't be used until it's typed in |
| POST | /api/auth/verify-email | code: 10 minutes, 5 wrong tries, single use (403 VERIFY_EMAIL on data routes until then) |
| POST | /api/auth/resend-code | a new code: one a minute, five an hour; older codes stop working |
| POST | /api/auth/login | 5 failed tries per email per 15 min, then 429 |
| POST | /api/auth/logout | |
| GET | /api/auth/me | |
| GET, POST | /api/jobs | POST needs `initialRatePence`; GET adds `stats` (hours, earned, avg rate, this month) per job |
| GET, PATCH, DELETE | /api/jobs/:id | someone else's job is 404; PATCH `endDate` ends a job (it can't end before its last shift), `null` reopens it |
| POST | /api/jobs/:id/rates | adds a rate from a date; rates are never edited |
| GET | /api/shifts?from&to | shifts with minutes and pay, plus totals (max 400 days) |
| POST | /api/shifts | jobId, date, start, end ("HH:mm"), breakMins, notes, source (MANUAL or SHIFT_MODE) |
| GET, PATCH, DELETE | /api/shifts/:id | |
| POST | /api/shifts/preview | live estimate; saves nothing |
| POST | /api/shifts/copy-week | from, to (any day in each week); skips clashes |
| GET | /api/dashboard?period&date | week, month or taxyear "so far" as of date: totals, take-home estimate, paydays, minimum wage warnings, charts |
| PATCH | /api/auth/me | settings: weekStartDay (0 = Sunday … 6 = Saturday) |
| GET, POST, DELETE | /api/calendar | calendar feed status; POST makes a new link (the old one stops working); DELETE turns it off |
| GET | /api/payslips?jobId&taxYear | your payslips (no file bytes), each with its adds-up check and shifts comparison |
| POST | /api/payslips | multipart: `jobId` + `file` (PDF/JPEG/PNG by first bytes, max 5 MB). Reads it and saves an encrypted DRAFT |
| GET, PATCH, DELETE | /api/payslips/:id | PATCH fixes figures (pence, minutes, ISO dates) |
| POST | /api/payslips/:id/confirm | needs pay date, period, gross and net |
| GET | /api/payslips/:id/file | the original file, decrypted for its owner (`?inline=1` to view) |
| GET | /api/pension | per job: totals paid in (yours, employer, tax relief), pot values, chart series, reminder |
| GET | /api/pension/reminders | schemes whose pot value is 30+ days old (Home banner) |
| PUT, DELETE | /api/pension/:jobId/scheme | provider, employerPercentBp, websiteUrl (https) |
| POST | /api/pension/:jobId/pots | date, valuePence (same date replaces) |
| DELETE | /api/pension/pots/:id | |
| GET, POST | /api/tasks?jobId | shift tasks: label, atMins (clock time) or afterMins (after start), repeatMins, enabled |
| PATCH, DELETE | /api/tasks/:id | |
| GET, DELETE | /api/hmrc | connection status; DELETE disconnects (tokens, UTR and imported figures) |
| POST | /api/hmrc/connect | starts HMRC sign-in: returns the URL (state + PKCE kept in your session) |
| GET | /api/hmrc/callback | HMRC sends you back here; checks state, swaps the code for tokens (saved encrypted) |
| POST | /api/hmrc/import | taxYear (start year), utr (10 digits, saved encrypted for next time) |
| GET | /api/hmrc/tax-year?year | HMRC pay per employer vs your confirmed payslips for that tax year |
| PATCH | /api/hmrc/employments/:id | jobId: link an HMRC employment to one of your jobs |
| GET | /api/account/export | "Download everything": a ZIP of your payslip files (decrypted) and CSVs of jobs, rates, shifts, payslips, pension and tasks (10 per hour) |
| DELETE | /api/account | password: deletes the account and everything in it, and ends every session |
| GET | /ics/:token.ics | no login: the token is the key. Shifts from 30 days ago to 180 days ahead. Only a SHA-256 hash of the token is stored |

## Pay rules (server/src/pay)

- Shift length = end − start − unpaid break, using real UK times, so clock-change nights are 7 h or 9 h.
- If end is not after start, the shift ends the next day.
- The rate is the one in force on the shift's date. Pay rises add a rate and never change old shifts.
- Optional extras per job: Sunday, bank holiday (GOV.UK, England and Wales), night window, and weekly overtime (Monday to Sunday, per job).
  The highest one applies; they don't stack.
- The unpaid break is taken from the middle of the shift.
- Gross per shift = minutes × rate × multiplier ÷ 60, rounded once to the nearest penny. Pay is worked out on read and never stored.
- Shifts can't overlap, even across jobs.

## Estimates (server/src/pay, rates in rates-2026-27.js)

- Take-home is worked out per job and per pay period (each job's own tax code and NI), and always labelled an estimate.
- Tax: 1257L-style codes (number × 10 + 9 a year), BR, D0, D1, 0T and NT; W1/M1 and Welsh C codes are fine. K and Scottish codes say "can't estimate".
- NI: 8% between the primary threshold and the upper earnings limit, 2% above. It is per job, never pooled.
- Pension: % of qualifying earnings. Relief at source takes 80% from pay; net pay comes off before tax; salary sacrifice before tax and NI.
- Pay periods: weekly Mon–Sun; fortnightly and 4-weekly from the job's start week; monthly by calendar month.
  Payday moves to the working day before a weekend or bank holiday. Arrears push it N periods later.
- Minimum wage: by age (from birth month and year) on each shift's date, with the rates from each 1 April.
- Update rates every April: copy rates-2026-27.js to the new year and change the numbers.

Money is whole pence (`1271` = £12.71), dates are `YYYY-MM-DD`, and pension % is basis points (`500` = 5%).
Change requests must send JSON and an `Origin` header from this site.

## Payslips (server/src/payslips, server/src/ai)

- Upload: multer in memory, 5 MB, type from the first bytes. Photos are turned upright, shrunk to 2000 px and re-saved without metadata (sharp).
- PDF text is extracted (unpdf) and the NI number and employer PAYE / Accounts Office references are blanked out before the AI sees it. Photos and scanned PDFs are read as pictures, so use made-up payslips on Gemini's free tier.
- The AI (`AI_MODE=gemini` with `GEMINI_API_KEY`, model `GEMINI_MODEL`, default gemini-2.5-flash) only copies figures and quotes as text, with no tools. Zod checks its answer and code turns text into pence, minutes and dates. `AI_MODE=fake` is a predictable reader for tests; with no key, you type the figures in.
- Code checks gross − (tax + NI + pension + other) = net to the penny, and compares hours and gross with your logged shifts for the period (flagged over £1). No period printed: it's worked out from the pay date, pay cycle and arrears.
- The original file is stored AES-256-GCM encrypted (fresh 12-byte IV, auth tag, owner id as extra data) in Postgres and decrypted only for its owner's download. Lose `FILE_ENCRYPTION_KEY` and the files can't be read.
- Nothing counts until you confirm; unconfirmed drafts are deleted after 7 days.

## Pension (server/src/pension)

- Each confirmed payslip adds a PensionContribution: your pension deduction and the employer's amount as printed. It's kept in step when the payslip is edited, unconfirmed or deleted.
- Tax relief is added only for relief at source: the payslip shows 80% of your payment, and the provider claims 20% basic-rate relief, so relief = your payment ÷ 4. Net pay and salary sacrifice get relief through lower tax. Changing a job's method recalculates it.
- Nest has no public API, so you type in the pot value from the app. A reminder shows on Home and the Pension page when the last value is 30+ days old.
- Chart: running total paid in (stacked: you, employer, relief) against the pot value, month by month, on one £ axis.

## Shift mode (client/src/shiftmode)

- Each job has task alarms: a clock time ("10:30") or minutes after the start ("+15"), optionally repeating, with an on/off switch.
- Shift mode: Start (the tap unlocks sound), a wake lock keeps the screen on, a big clock, the next task and a countdown. A running shift survives a reload.
- At each task: a full-screen alert, a loud repeating Web Audio tone and vibration (Android), until you tap Done or Snooze 2 min. Alarms over an hour old (phone was locked) are listed as missed rather than rung.
- A web page can only ring while it's open on screen, so Shift mode warns when the screen lock comes back or the page was in the background. "Add today's tasks to my calendar" downloads an .ics with an alert on each task as a backup.
- End shift saves the real start and end (to the minute) as a shift with source SHIFT_MODE.
- The timing rules are plain functions in schedule.js, tested with `npm run test:logic`; the screens are tested with Playwright's fake clock.

## HMRC sandbox (server/src/hmrc)

- OAuth 2.0 authorization code flow with PKCE against HMRC's sandbox. A random state (checked in constant time, single use, 10 minutes) stops forged callbacks.
- Tokens and your SA UTR are one AES-256-GCM encrypted blob per user, never sent to the browser. Access tokens are refreshed when they're about to expire (HMRC refresh tokens work once, so the new one is saved straight away).
- Scopes: read:individual-employment and read:individual-income only. HMRC gives yearly totals per employer (pay from employment), not payslips, and only after PAYE reconciliation.
- HmrcClient has a sandbox version and a fake (HMRC_MODE=fake, tests only; refused in production). HMRC_MODE defaults to sandbox when HMRC_CLIENT_ID and HMRC_CLIENT_SECRET are set, otherwise off.
- The Tax year check page matches HMRC employers to your jobs by name (you can change it) and flags differences over £1.

### Setting up the sandbox app

1. Register on the [HMRC Developer Hub](https://developer.service.hmrc.gov.uk) and add a **sandbox** application.
2. Subscribe it to **Individual Employment** and **Individual Income**.
3. Add redirect URIs: `http://localhost:5173/api/hmrc/callback` (dev) and `https://<your-render-app>/api/hmrc/callback`.
4. Put the client ID and secret in `.env` (and Render): `HMRC_CLIENT_ID`, `HMRC_CLIENT_SECRET`.
5. Also subscribe the app to **Create Test User** and **Individual PAYE Test Support**, then run `npm run hmrc:sandbox` (optionally `-- --tax-year 2024-25` or `-- --utr <existing test UTR>`). It creates a test individual, adds HMRC's PAYE test data for the tax year, and prints the test user ID, password and UTR.
6. In ShiftSync: Tax year check > Connect HMRC, sign in as the test user, then import that tax year with the UTR.

## Email check at sign-up

New accounts get a 6-digit code by email and can only use the sign-in pages until they type it in. That way only people who own the inbox can sign up.

- Codes are stored as an HMAC (keyed with SESSION_SECRET), last 10 minutes, allow 5 wrong tries and work once. Only the newest code counts.
- "Send a new code": one a minute, five an hour.
- An account that's never checked stops holding its email after a day, so the inbox owner can sign up.
- Accounts made before Stage 12 count as checked.
- Sending uses Brevo's HTTPS API (Render Free blocks SMTP). In development without a key, the email is printed in the server terminal. Tests use EMAIL_MODE=fake.

### Setting up Brevo

1. Make a free account at [brevo.com](https://www.brevo.com) (300 emails a day).
2. Under **Senders, domains & dedicated IPs > Senders**, add the address emails come from (e.g. your Gmail) and click the link Brevo sends to it.
3. Under **SMTP & API > API keys**, create a key.
4. On Render, add `BREVO_API_KEY` (the key) and `EMAIL_FROM` (the sender address), then deploy. Without them, new sign-ups can't be finished.

## Your data

- **Download everything** (More > Your data): a ZIP with `payslips/` (each file exactly as uploaded) plus `jobs.csv`, `pay-rates.csv`, `shifts.csv` (paid hours and gross per shift), `payslips.csv`, `pension.csv`, `pension-pots.csv` and `shift-tasks.csv`. Text that a spreadsheet would run as a formula gets a leading `'`.
- **Delete account** asks for your password. The database deletes everything that belongs to the user in one go: jobs, rates, shifts, payslips with their encrypted files, pension, tasks, the calendar link, and HMRC tokens and figures. It also deletes every login session for the account.

## Changing the encryption key

Payslip files and HMRC tokens are encrypted with `FILE_ENCRYPTION_KEY`. To change it without losing anything:

1. `npm run secrets` gives a new `FILE_ENCRYPTION_KEY`. Save it in your password manager.
2. On Render, set `FILE_ENCRYPTION_KEY_OLD` to the current key and `FILE_ENCRYPTION_KEY` to the new one, then deploy. The app now saves with the new key and still opens files saved with the old one.
3. In a terminal with the same two keys and the production `DATABASE_URL` set, run `npm run rotate-key -- --dry-run` (this changes nothing), then `npm run rotate-key`. It re-encrypts each row, checks the new copy opens, and is safe to run again.
4. When it reports 0 failed, remove `FILE_ENCRYPTION_KEY_OLD` on Render and deploy.

## Tests

- `npm test`: everything (builds the app and starts it on port 3100 against DATABASE_URL, so make sure that's your local database).
- `npm run test:logic`: pay, payslip and pension maths only, in seconds, with no server or database.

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

## Screenshots

With the app running locally (`npm run dev`), run `npm run screenshots` (or `-- --url http://localhost:3000`).
It makes a demo account with made-up shifts, a payslip and a pension, then saves `docs/screenshots/*.png` and a `demo.webm` video.
It only runs against localhost. To turn the video into the README GIF (needs ffmpeg):

```bash
ffmpeg -i docs/screenshots/demo.webm -vf "fps=10,scale=480:-1:flags=lanczos" docs/screenshots/demo.gif
```

## What I'd add next

- **Real HMRC access:** apply for production credentials. That needs a privacy policy, terms and a security write-up ([docs/SECURITY.md](docs/SECURITY.md) is the start).
- **Native app with real alarms:** wrap the app with Capacitor and use local notifications, so tasks ring with the app closed.
- **Read a rota photo:** snap the rota on the staff noticeboard and Gemini adds your shifts.
- **Holiday pay tracker, student loan deductions and Scottish tax bands:** each as a new dated rules file with its own tests.
- **P60 and P45 upload** to check yearly totals.

## Layout

```
client/   React + Vite + Tailwind + React Router + PWA
server/   Express API (src/routes), Prisma schema and migrations (prisma/); serves client/dist in production
tests/    Playwright (logic/, api/, ui/)
scripts/  secrets, HMRC sandbox setup, key change, screenshots
design/   Design spec and screenshots
docs/     LEARNINGS.md, SECURITY.md, screenshots/
```

## Install on your phone

Browsers only install a PWA from HTTPS or from `localhost`, so a plain `http://192.168.x.x` address won't offer "Install".
On Android, plug the phone in by USB, open `chrome://inspect` on the PC, and add a port forward from `3000` to `localhost:3000`.
Then run `npm run build && npm start` and open `localhost:3000` in Chrome on the phone. Use Add to Home screen.
The Render URL is HTTPS, so on the live app Chrome offers "Install app" (Android) and Safari offers Add to Home Screen (iPhone).

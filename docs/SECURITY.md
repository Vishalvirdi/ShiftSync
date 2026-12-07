# Security review (Stage 11)

The security table from the build plan, row by row: what the rule is, the code that does it, and the test that proves it.
Tests are in `tests/`: `logic/` runs without a server, and `api/` and `ui/` run against the real app and database.

| Area | Rule | Code | Tests |
|---|---|---|---|
| Secrets | `.env` is git-ignored. Production secrets live only in Render (and the deploy hook in GitHub secrets). Production won't start without real ones. | [.gitignore](../.gitignore), [server/src/config.js](../server/src/config.js), [scripts/new-secrets.js](../scripts/new-secrets.js) | logic/security: `.env is ignored and never committed`, `no real secrets in any committed file`, `production refuses to start without real secrets` |
| Passwords and sessions | argon2id hashes. Cookie `sid` is httpOnly, `sameSite: lax`, and secure in production. A new session id on login and register. | [routes/auth.js](../server/src/routes/auth.js), [session.js](../server/src/session.js) | api/auth: `session cookie is httpOnly and sameSite=Lax`, `login works, and gives a new session id`, `unknown email and wrong password give the same answer`. api/security: `passwords are stored as argon2 hashes` |
| Brute force | Rate limits: login (5 failures per email per IP per 15 min), register, payslip upload (30/h), HMRC connect (10/h), delete account (5 wrong passwords per 15 min), download everything (10/h). | [middleware/rateLimits.js](../server/src/middleware/rateLimits.js) | api/auth: `the sixth wrong password gets 429`. logic/security: `brute force: rate limits` (upload, HMRC connect, delete, export). api/account: `the 6th wrong password gets 429` |
| Data access | Every query filters by the session's user. Anyone else's thing is a 404. | every route in [server/src/routes](../server/src/routes) | api/security: `every data route needs a login`, `another user can't see, change or delete any of your things (404)`. Plus the 404 tests in jobs, shifts, payslips and tasks |
| Input | Zod checks every request body and query: times as HH:mm, money as whole pence, dates in range. Unknown fields are refused. | [server/src/schemas.js](../server/src/schemas.js), [middleware/validate.js](../server/src/middleware/validate.js) | api/auth `register rejects bad input`, api/jobs `job validation`, `rate rules`, api/shifts `shift validation`, `range rules`, api/tasks, api/pension `scheme settings are checked` |
| Cross-site requests | Change requests must have our Origin and be JSON (except the payslip upload, which is multipart). Cookies are SameSite=Lax. CSP `frame-ancestors 'none'` and X-Frame-Options DENY. | [middleware/security.js](../server/src/middleware/security.js), [app.js](../server/src/app.js) | api/auth: `change requests from another site are blocked`, `change requests must be JSON`. api/security: `change requests from other sites are blocked, including delete account`, `headers` |
| Payslip files | 5 MB max. PDF/JPEG/PNG checked by their first bytes. AES-256-GCM with a fresh random IV, bound to the owner. Decrypted only for the owner's download. | [routes/payslips.js](../server/src/routes/payslips.js), [payslips/fileType.js](../server/src/payslips/fileType.js), [lib/fileCrypto.js](../server/src/lib/fileCrypto.js) | api/payslips: `only real PDFs, JPEGs and PNGs up to 5 MB`, `the stored bytes are not the original bytes`, `download returns the identical file`, `another user gets 404 on download`. logic/payslips: `encryption (AES-256-GCM)` |
| Sensitive numbers | NI number and employer PAYE and Accounts Office references are blanked before saving or sending to Gemini. Errors are logged without request bodies. | [payslips/redact.js](../server/src/payslips/redact.js), [payslips/read.js](../server/src/payslips/read.js) | logic/payslips: `blanking out NI numbers and employer references`, `quotes are blanked too` |
| AI | Payslip text is sent as data with no tools. The answer is checked by Zod. Gross minus deductions must equal net in code. Nothing counts until you confirm. | [ai/gemini.js](../server/src/ai/gemini.js), [ai/payslipShape.js](../server/src/ai/payslipShape.js), [payslips/check.js](../server/src/payslips/check.js) | logic/payslips: `checks`, `a line that cannot be read leaves the figure empty`. api/payslips: `a payslip that doesn't add up is flagged`, `confirm needs the key figures` |
| HMRC tokens | OAuth with PKCE and a single-use state. Tokens are encrypted at rest. Read-only scopes. Disconnect deletes them. | [routes/hmrc.js](../server/src/routes/hmrc.js), [hmrc/tokens.js](../server/src/hmrc/tokens.js) | api/hmrc: `a bad OAuth state value is rejected`, `disconnect removes the tokens`. logic/hmrc |
| Calendar link | Only a SHA-256 hash of the token is stored. Regenerate kills the old link. | [routes/calendar.js](../server/src/routes/calendar.js) | api/history: `the ICS feed has next week's shifts, and an old token gets 404` |
| Your data | Download everything: a ZIP of your payslips (decrypted) plus CSVs, with spreadsheet formulas neutralised. Delete account needs your password, deletes everything including files and HMRC tokens, and ends every session. | [routes/account.js](../server/src/routes/account.js), [account/export.js](../server/src/account/export.js), [lib/csv.js](../server/src/lib/csv.js) | api/account: `download everything`, `delete account: needs your password, then everything is gone`, `deleting one account leaves everyone else's alone`. ui/account. logic/security: `CSV export` |

## Added in Stage 12: email check at sign-up

- A new account can only use me, verify, resend, log out and delete account until it types in the 6-digit code emailed to it. Everything else is 403 VERIFY_EMAIL. Code: [middleware/security.js](../server/src/middleware/security.js) (`requireAuth` vs `requireLogin`), [email/](../server/src/email/).
- Codes are HMAC-SHA256 with the server secret, 10 minutes, 5 wrong tries (counted atomically), single use, newest only. Resend: one a minute, five an hour.
- Production refuses `EMAIL_MODE=fake` or `log`, and Brevo without a sender. The API key never appears in errors or logs.
- Tests: api/verify (locked until checked, hash only, 5 tries, expiry, resend limits, abandoned accounts freed after a day), logic/email, ui/auth.

## Added in Stage 11

- **Headers:** a Content-Security-Policy (scripts only from this site, no plugins, no framing), Permissions-Policy, Cross-Origin-Opener-Policy, and HSTS in production.
- **No caching:** `Cache-Control: no-store` on every API answer, so payslips, exports and pay data never sit in a browser or proxy cache.
- **Key change:** `FILE_ENCRYPTION_KEY_OLD` lets the app open files on the old key while [scripts/rotate-file-key.js](../scripts/rotate-file-key.js) re-encrypts them. See the README. Tested by logic/security `changing the encryption key` and api/security `the key-change script re-encrypts payslips and HMRC tokens`.

## Before real payslips

- Use a paid Gemini tier, where prompts aren't used for training.
- Use a paid Render instance if the app needs to stay awake.
- Keep `FILE_ENCRYPTION_KEY` in a password manager. Without it, stored payslips can't be decrypted.

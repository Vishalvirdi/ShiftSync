// Sending email. EMAIL_MODE:
//   brevo  Brevo's HTTPS API (Render Free blocks SMTP). Needs BREVO_API_KEY and EMAIL_FROM.
//   log    development: the email is printed in the server terminal instead of sent.
//   fake   tests only: kept in memory, read back by tests through /api/test/emails.
//   off    nothing can be sent, so new sign-ups can't be finished.
// Default: brevo when BREVO_API_KEY is set; otherwise log in development and off in production.
const BREVO_URL = 'https://api.brevo.com/v3/smtp/email';

export class EmailError extends Error {}

export function emailMode(env = process.env) {
  if (env.EMAIL_MODE) return env.EMAIL_MODE;
  if (env.BREVO_API_KEY) return 'brevo';
  return env.NODE_ENV === 'production' ? 'off' : 'log';
}

// ---- fake outbox (tests) ----
const outbox = [];
export function fakeOutbox(to) {
  return outbox.filter((m) => m.to === String(to).toLowerCase());
}

export async function sendBrevo({ to, subject, text, html }, env = process.env, fetchImpl = fetch) {
  const res = await fetchImpl(BREVO_URL, {
    method: 'POST',
    headers: { 'api-key': env.BREVO_API_KEY, 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({
      sender: { name: env.EMAIL_FROM_NAME || 'ShiftSync', email: env.EMAIL_FROM },
      to: [{ email: to }],
      subject,
      textContent: text,
      htmlContent: html,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    // Brevo's error text is safe to log (no key, no code): it says what's wrong with the request.
    const detail = await res.text().catch(() => '');
    throw new EmailError(`Brevo refused the email (${res.status}): ${detail.slice(0, 200)}`);
  }
}

export async function sendEmail(message, env = process.env) {
  const mode = emailMode(env);
  const to = String(message.to).toLowerCase();
  if (mode === 'brevo') return sendBrevo({ ...message, to }, env);
  if (mode === 'fake') {
    outbox.push({ ...message, to, at: Date.now() });
    if (outbox.length > 2000) outbox.splice(0, outbox.length - 2000);
    return;
  }
  if (mode === 'log') {
    console.log(`\n[email to ${to}] ${message.subject}\n`);
    return;
  }
  throw new EmailError('Email is not set up on this server');
}

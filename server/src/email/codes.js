// One-time sign-up codes: 6 random digits, stored only as an HMAC bound to the account.
import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';

export const CODE_TTL_MS = 10 * 60 * 1000; // a code lasts 10 minutes
export const MAX_ATTEMPTS = 5; // wrong tries per code
export const RESEND_COOLDOWN_MS = 60 * 1000; // one email a minute
export const MAX_SENDS_PER_HOUR = 5;

export const newCode = () => String(randomInt(0, 1_000_000)).padStart(6, '0');

// Keyed with SESSION_SECRET, so a copy of the database alone can't be used to try all million codes.
function hmacKey(env = process.env) {
  return env.SESSION_SECRET || 'dev-only-secret';
}

export function hashCode(userId, code, env = process.env) {
  return createHmac('sha256', hmacKey(env)).update(`${userId}:${code}`).digest('hex');
}

export function codeMatches(userId, code, storedHash, env = process.env) {
  if (!/^\d{6}$/.test(String(code))) return false;
  const a = Buffer.from(hashCode(userId, String(code), env), 'hex');
  const b = Buffer.from(String(storedHash), 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}

// Can we send another code now? sends: this account's codes from the last hour, newest first.
export function canSend(sends, now = Date.now()) {
  const recent = sends.filter((s) => now - s.createdAt.getTime() < 60 * 60 * 1000);
  if (recent.length >= MAX_SENDS_PER_HOUR) {
    const oldest = recent.at(-1).createdAt.getTime();
    return { ok: false, retryAfterSecs: Math.ceil((oldest + 60 * 60 * 1000 - now) / 1000) };
  }
  if (recent[0] && now - recent[0].createdAt.getTime() < RESEND_COOLDOWN_MS) {
    return { ok: false, retryAfterSecs: Math.ceil((recent[0].createdAt.getTime() + RESEND_COOLDOWN_MS - now) / 1000) };
  }
  return { ok: true, retryAfterSecs: 0 };
}

export function verificationEmail(code) {
  const text = [
    `Your ShiftSync code is ${code}`,
    '',
    'Type it in to finish making your account. It works for 10 minutes.',
    "If you didn't sign up for ShiftSync, ignore this email: nothing happens without the code.",
  ].join('\n');
  const html = `<!doctype html><html><body style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;color:#0f172a;max-width:480px;margin:0 auto;padding:24px">
<p style="font-size:16px">Your ShiftSync code is</p>
<p style="font-size:32px;font-weight:700;letter-spacing:6px;margin:8px 0 16px">${code}</p>
<p style="font-size:14px;color:#475569">Type it in to finish making your account. It works for 10 minutes.</p>
<p style="font-size:14px;color:#475569">If you didn't sign up for ShiftSync, ignore this email: nothing happens without the code.</p>
</body></html>`;
  return { subject: `${code} is your ShiftSync code`, text, html };
}

// Stage 12: sign-up codes and the email sender, without a server or database.
import { test, expect } from '@playwright/test';
import { newCode, hashCode, codeMatches, canSend, verificationEmail, MAX_SENDS_PER_HOUR } from '../../server/src/email/codes.js';
import { emailMode, sendBrevo, sendEmail, fakeOutbox, EmailError } from '../../server/src/email/mailer.js';
import { checkConfig } from '../../server/src/config.js';

const env = { SESSION_SECRET: 'x'.repeat(40) };

test.describe('codes', () => {
  test('six digits, leading zeros kept, and spread out', () => {
    const codes = Array.from({ length: 2000 }, newCode);
    expect(codes.every((c) => /^\d{6}$/.test(c))).toBe(true);
    expect(new Set(codes).size).toBeGreaterThan(1990);
    expect(new Set(codes.map((c) => c[0])).size).toBe(10); // every first digit, 0 included
  });

  test('stored as an HMAC bound to the account and the server secret', () => {
    const h = hashCode('user1', '042137', env);
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(h).not.toContain('042137');
    expect(hashCode('user2', '042137', env)).not.toBe(h);
    expect(hashCode('user1', '042137', { SESSION_SECRET: 'y'.repeat(40) })).not.toBe(h);
  });

  test('matching', () => {
    const h = hashCode('user1', '042137', env);
    expect(codeMatches('user1', '042137', h, env)).toBe(true);
    expect(codeMatches('user1', '042138', h, env)).toBe(false);
    expect(codeMatches('user2', '042137', h, env)).toBe(false);
    for (const bad of ['42137', '0421370', ' 042137', 'abcdef', null]) expect(codeMatches('user1', bad, h, env)).toBe(false);
    expect(codeMatches('user1', '042137', 'not-hex', env)).toBe(false);
  });

  test('resend: one a minute, five an hour', () => {
    const now = Date.parse('2026-12-07T12:00:00Z');
    const ago = (secs) => ({ createdAt: new Date(now - secs * 1000) });
    expect(canSend([], now)).toEqual({ ok: true, retryAfterSecs: 0 });
    expect(canSend([ago(20)], now)).toEqual({ ok: false, retryAfterSecs: 40 });
    expect(canSend([ago(61)], now).ok).toBe(true);
    const five = [ago(70), ago(140), ago(600), ago(1200), ago(3000)];
    expect(five).toHaveLength(MAX_SENDS_PER_HOUR);
    expect(canSend(five, now)).toEqual({ ok: false, retryAfterSecs: 600 }); // when the 3000 s one is an hour old
    expect(canSend([...five.slice(0, 4), ago(3700)], now).ok).toBe(true); // older than an hour doesn't count
  });

  test('the email says what the code is for and how long it lasts', () => {
    const m = verificationEmail('042137');
    expect(m.subject).toBe('042137 is your ShiftSync code');
    expect(m.text).toContain('042137');
    expect(m.text).toContain('10 minutes');
    expect(m.html).toContain('042137');
  });
});

test.describe('sending', () => {
  test('mode: Brevo when there is a key, otherwise log in development and off in production', () => {
    expect(emailMode({})).toBe('log');
    expect(emailMode({ NODE_ENV: 'production' })).toBe('off');
    expect(emailMode({ BREVO_API_KEY: 'k', NODE_ENV: 'production' })).toBe('brevo');
    expect(emailMode({ EMAIL_MODE: 'fake' })).toBe('fake');
  });

  test("Brevo: the right request to Brevo's API", async () => {
    let call;
    const fetchImpl = async (url, init) => {
      call = { url, init };
      return new Response('{"messageId":"<x@brevo>"}', { status: 201 });
    };
    await sendBrevo({ to: 'sam@example.com', subject: 'S', text: 'T', html: '<p>H</p>' }, { BREVO_API_KEY: 'key-123', EMAIL_FROM: 'hi@shiftsync.example' }, fetchImpl);
    expect(call.url).toBe('https://api.brevo.com/v3/smtp/email');
    expect(call.init.method).toBe('POST');
    expect(call.init.headers['api-key']).toBe('key-123');
    expect(JSON.parse(call.init.body)).toEqual({
      sender: { name: 'ShiftSync', email: 'hi@shiftsync.example' },
      to: [{ email: 'sam@example.com' }],
      subject: 'S',
      textContent: 'T',
      htmlContent: '<p>H</p>',
    });
  });

  test('Brevo refusing is an EmailError that never contains the key', async () => {
    const fetchImpl = async () => new Response('{"code":"unauthorized","message":"Key not found"}', { status: 401 });
    const err = await sendBrevo({ to: 'a@b.c', subject: 'S', text: 'T', html: 'H' }, { BREVO_API_KEY: 'secret-key-abc', EMAIL_FROM: 'x@y.z' }, fetchImpl).catch((e) => e);
    expect(err).toBeInstanceOf(EmailError);
    expect(err.message).toContain('401');
    expect(err.message).not.toContain('secret-key-abc');
  });

  test('fake mode keeps emails for tests; off mode refuses', async () => {
    await sendEmail({ to: 'Fake@Example.com', subject: 'Hello', text: 't', html: 'h' }, { EMAIL_MODE: 'fake' });
    expect(fakeOutbox('fake@example.com').at(-1)).toMatchObject({ to: 'fake@example.com', subject: 'Hello' });
    await expect(sendEmail({ to: 'a@b.c', subject: 'S', text: 't', html: 'h' }, { EMAIL_MODE: 'off' })).rejects.toBeInstanceOf(EmailError);
  });

  test('production refuses test email modes and half-set-up Brevo', () => {
    const good = {
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://x',
      SESSION_SECRET: 'x'.repeat(40),
      FILE_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString('base64'),
    };
    expect(() => checkConfig(good)).not.toThrow(); // email off: allowed, with a warning
    expect(() => checkConfig({ ...good, BREVO_API_KEY: 'k', EMAIL_FROM: 'a@b.c' })).not.toThrow();
    expect(() => checkConfig({ ...good, EMAIL_MODE: 'fake' })).toThrow(/EMAIL_MODE=fake/);
    expect(() => checkConfig({ ...good, EMAIL_MODE: 'log' })).toThrow(/EMAIL_MODE=log/);
    expect(() => checkConfig({ ...good, BREVO_API_KEY: 'k' })).toThrow(/EMAIL_FROM/);
    expect(() => checkConfig({ ...good, EMAIL_MODE: 'brevo' })).toThrow(/BREVO_API_KEY/);
  });
});

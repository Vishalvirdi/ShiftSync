// Security review, the parts that need no server or database:
// secrets, rate limits, CSV export safety and the encryption key change.
import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import express from 'express';
import { csvCell, toCsv, pounds, hours } from '../../server/src/lib/csv.js';
import { encryptFile, decryptFile, parseKey } from '../../server/src/lib/fileCrypto.js';
import { reencrypt } from '../../server/src/lib/rotateKey.js';
import { checkConfig } from '../../server/src/config.js';
import { uploadLimiter, hmrcConnectLimiter, deleteAccountLimiter, exportLimiter } from '../../server/src/middleware/rateLimits.js';

test.describe('secrets', () => {
  const tracked = execFileSync('git', ['ls-files'], { encoding: 'utf8' }).split('\n').filter(Boolean);

  test('.env is ignored and never committed', () => {
    expect(readFileSync('.gitignore', 'utf8')).toMatch(/^\.env$/m);
    expect(tracked.filter((f) => /(^|\/)\.env(\..*)?$/.test(f))).toEqual(['.env.example']);
  });

  test('no real secrets in any committed file', () => {
    const patterns = {
      // localhost and "db" (the docker-compose service) are the local dev database.
      'a hosted database URL with a password': /postgres(ql)?:\/\/[^\s:@/]+:[^\s@/]+@(?!(localhost|db)[:/])[^\s/]+/,
      'a Google API key': /AIza[0-9A-Za-z_-]{35}/,
      'a Render deploy hook': /api\.render\.com\/deploy\/srv-[a-z0-9]+\?key=/,
      'a private key': /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
    };
    const hits = [];
    for (const file of tracked) {
      if (/\.(png|jpe?g|ico|gif|webp|docx|pdf|zip)$/i.test(file)) continue;
      let text;
      try {
        text = readFileSync(file, 'utf8');
      } catch {
        continue; // deleted in the working tree
      }
      for (const [what, re] of Object.entries(patterns)) if (re.test(text)) hits.push(`${file}: ${what}`);
    }
    expect(hits).toEqual([]);
  });

  test('production refuses to start without real secrets', () => {
    const good = {
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://x',
      SESSION_SECRET: 'x'.repeat(40),
      FILE_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
    };
    expect(() => checkConfig(good)).not.toThrow();
    expect(() => checkConfig({ ...good, SESSION_SECRET: 'change-me' })).toThrow(/SESSION_SECRET/);
    expect(() => checkConfig({ ...good, FILE_ENCRYPTION_KEY: '' })).toThrow(/FILE_ENCRYPTION_KEY/);
    expect(() => checkConfig({ ...good, FILE_ENCRYPTION_KEY_OLD: 'short' })).toThrow(/FILE_ENCRYPTION_KEY_OLD/);
    expect(() => checkConfig({ ...good, FILE_ENCRYPTION_KEY_OLD: good.FILE_ENCRYPTION_KEY })).toThrow(/same/);
    expect(() => checkConfig({ ...good, HMRC_MODE: 'fake' })).toThrow(/HMRC_MODE=fake/);
    expect(() => checkConfig({ ...good, COOKIE_SECURE: 'false', RENDER: 'true' })).toThrow(/COOKIE_SECURE/);
  });
});

test.describe('brute force: rate limits', () => {
  // Each limiter on a tiny app, hit until it says 429.
  async function hitsUntilBlocked(limiter, status = 200, max = 60) {
    const app = express();
    app.use((req, _res, next) => {
      req.session = { userId: 'user-1' };
      next();
    });
    app.post('/', limiter, (_req, res) => res.status(status).end());
    const server = app.listen(0);
    const url = `http://127.0.0.1:${server.address().port}/`;
    try {
      for (let i = 1; i <= max; i += 1) {
        if ((await fetch(url, { method: 'POST' })).status === 429) return i;
      }
      return null;
    } finally {
      server.close();
    }
  }

  test('payslip upload: the 31st in an hour gets 429', async () => {
    expect(await hitsUntilBlocked(uploadLimiter)).toBe(31);
  });
  test('HMRC connect: the 11th in an hour gets 429', async () => {
    expect(await hitsUntilBlocked(hmrcConnectLimiter)).toBe(11);
  });
  test('delete account: the 6th wrong password gets 429', async () => {
    expect(await hitsUntilBlocked(deleteAccountLimiter, 400)).toBe(6);
  });
  test('download everything: the 11th in an hour gets 429', async () => {
    expect(await hitsUntilBlocked(exportLimiter)).toBe(11);
  });
});

test.describe('CSV export', () => {
  test('commas, quotes and new lines are quoted', () => {
    expect(csvCell('Café Rosa, Leeds')).toBe('"Café Rosa, Leeds"');
    expect(csvCell('He said "hi"')).toBe('"He said ""hi"""');
    expect(csvCell('line 1\nline 2')).toBe('"line 1\nline 2"');
    expect(csvCell(null)).toBe('');
    expect(csvCell(0)).toBe('0');
  });
  test('text that a spreadsheet would run as a formula is made safe', () => {
    expect(csvCell('=HYPERLINK("http://evil.example","click")')).toBe(`"'=HYPERLINK(""http://evil.example"",""click"")"`);
    expect(csvCell('+44 7700 900000')).toBe("'+44 7700 900000");
    expect(csvCell('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(csvCell('-cmd')).toBe("'-cmd");
    // Real numbers stay numbers.
    expect(csvCell('-5.00')).toBe('-5.00');
    expect(csvCell(-500)).toBe('-500');
  });
  test('money and hours', () => {
    expect([pounds(38130), pounds(5), pounds(-500), pounds(0), pounds(null)]).toEqual(['381.30', '0.05', '-5.00', '0.00', null]);
    expect([hours(450), hours(1800), hours(null)]).toEqual(['7.50', '30.00', null]);
  });
  test('rows end with CRLF, header first', () => {
    const csv = toCsv([{ header: 'Date', value: (r) => r.d }, { header: 'Gross (£)', value: (r) => pounds(r.p) }], [{ d: '2026-11-13', p: 38130 }]);
    expect(csv).toBe('Date,Gross (£)\r\n2026-11-13,381.30\r\n');
  });
});

test.describe('changing the encryption key', () => {
  const oldKey = randomBytes(32);
  const newKey = randomBytes(32);
  const file = Buffer.from('%PDF-1.7 pretend payslip');

  test('a file moves from the old key to the new one', () => {
    const before = encryptFile(file, 'user1', oldKey);
    const after = reencrypt(before, 'user1', oldKey, newKey);
    expect(Buffer.compare(decryptFile(after, 'user1', newKey), file)).toBe(0);
    expect(() => decryptFile(after, 'user1', oldKey)).toThrow();
    expect(Buffer.compare(after.iv, before.iv)).not.toBe(0);
  });
  test('running it twice is safe: already on the new key means nothing to do', () => {
    expect(reencrypt(encryptFile(file, 'user1', newKey), 'user1', oldKey, newKey)).toBeNull();
  });
  test('a file neither key opens (or the wrong owner) is an error, never overwritten', () => {
    expect(() => reencrypt(encryptFile(file, 'user1', randomBytes(32)), 'user1', oldKey, newKey)).toThrow();
    expect(() => reencrypt(encryptFile(file, 'user1', oldKey), 'user2', oldKey, newKey)).toThrow();
  });
  test('during the change the app opens files on either key', () => {
    const saved = { now: process.env.FILE_ENCRYPTION_KEY, old: process.env.FILE_ENCRYPTION_KEY_OLD };
    process.env.FILE_ENCRYPTION_KEY = newKey.toString('base64');
    process.env.FILE_ENCRYPTION_KEY_OLD = oldKey.toString('base64');
    try {
      expect(Buffer.compare(decryptFile(encryptFile(file, 'u', oldKey), 'u'), file)).toBe(0);
      expect(Buffer.compare(decryptFile(encryptFile(file, 'u', newKey), 'u'), file)).toBe(0);
      // New files are saved with the new key.
      expect(Buffer.compare(decryptFile(encryptFile(file, 'u'), 'u', newKey), file)).toBe(0);
      delete process.env.FILE_ENCRYPTION_KEY_OLD;
      expect(() => decryptFile(encryptFile(file, 'u', oldKey), 'u')).toThrow();
    } finally {
      for (const [k, v] of [['FILE_ENCRYPTION_KEY', saved.now], ['FILE_ENCRYPTION_KEY_OLD', saved.old]]) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  });
  test('keys must be exactly 32 bytes', () => {
    expect(parseKey(newKey.toString('base64'))).toHaveLength(32);
    expect(() => parseKey(randomBytes(16).toString('base64'))).toThrow(/32/);
    expect(() => parseKey(undefined, 'FILE_ENCRYPTION_KEY')).toThrow(/FILE_ENCRYPTION_KEY/);
  });
});

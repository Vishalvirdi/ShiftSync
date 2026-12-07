import { test, expect } from '@playwright/test';
import { SandboxHmrcClient, poundsToPence, hmrcTaxYear, hmrcMode, HmrcError, SCOPES } from '../../server/src/hmrc/HmrcClient.js';
import { matchJob, normaliseEmployer } from '../../server/src/hmrc/match.js';

test('HMRC money and tax years', () => {
  expect(poundsToPence(22500)).toBe(2250000);
  expect(poundsToPence(8650.5)).toBe(865050);
  expect(poundsToPence(762.6)).toBe(76260);
  expect(poundsToPence(0.1 + 0.2)).toBe(30);
  expect(poundsToPence(null)).toBeNull();
  expect(hmrcTaxYear(2025)).toBe('2025-26');
  expect(hmrcTaxYear(2099)).toBe('2099-00');
});

test('mode: fake for tests, sandbox when the app is set up, else off', () => {
  expect(hmrcMode({ HMRC_MODE: 'fake' })).toBe('fake');
  expect(hmrcMode({ HMRC_CLIENT_ID: 'a', HMRC_CLIENT_SECRET: 'b' })).toBe('sandbox');
  expect(hmrcMode({})).toBe('off');
});

test('matching HMRC employer names to your jobs', () => {
  const jobs = [{ id: 'rosa', employer: 'Café Rosa' }, { id: 'fresh', employer: 'FreshMart' }, { id: 'k', employer: 'Kingsway Cinema' }];
  expect(normaliseEmployer('Cafe Rosa Ltd.')).toBe('cafe rosa');
  expect(matchJob('Cafe Rosa Ltd', jobs)).toBe('rosa');
  expect(matchJob('FRESHMART STORES PLC', jobs)).toBe('fresh');
  expect(matchJob('Kingsway Cinema Group Limited', jobs)).toBe('k');
  expect(matchJob('Company XYZ', jobs)).toBeNull();
  expect(matchJob('Rosa', jobs)).toBeNull(); // too loose
  expect(matchJob('Cafe Rosa', [...jobs, { id: 'rosa2', employer: 'Cafe Rosa' }])).toBeNull(); // two fit: let the user pick
});

test.describe('sandbox client: the requests it sends HMRC', () => {
  const env = { HMRC_CLIENT_ID: 'client-123', HMRC_CLIENT_SECRET: 'secret-456' };
  const fakeFetch = (respond) => {
    const calls = [];
    const fn = async (url, init = {}) => {
      calls.push({ url, init });
      const { status = 200, body = {} } = respond(url, init);
      return { ok: status < 300, status, json: async () => body };
    };
    fn.calls = calls;
    return fn;
  };

  test('sign-in link: code flow, both scopes, state and PKCE', () => {
    const url = new URL(new SandboxHmrcClient(env).authorizeUrl({ state: 'st', redirectUri: 'https://app/cb', codeChallenge: 'ch' }));
    expect(url.origin + url.pathname).toBe('https://test-www.tax.service.gov.uk/oauth/authorize');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      response_type: 'code', client_id: 'client-123', scope: SCOPES.join(' '), state: 'st', redirect_uri: 'https://app/cb',
      code_challenge: 'ch', code_challenge_method: 'S256',
    });
    expect(url.searchParams.toString()).not.toContain('secret');
  });

  test('code exchange posts a form with the verifier and reads the tokens', async () => {
    const f = fakeFetch(() => ({ body: { access_token: 'A', refresh_token: 'R', expires_in: 14400, scope: 's' } }));
    const t = await new SandboxHmrcClient(env, f).exchangeCode({ code: 'c', redirectUri: 'https://app/cb', codeVerifier: 'v' });
    expect(f.calls[0].url).toBe('https://test-api.service.hmrc.gov.uk/oauth/token');
    expect(Object.fromEntries(f.calls[0].init.body)).toEqual({
      client_id: 'client-123', client_secret: 'secret-456', grant_type: 'authorization_code', code: 'c', redirect_uri: 'https://app/cb', code_verifier: 'v',
    });
    expect(t).toMatchObject({ accessToken: 'A', refreshToken: 'R', scope: 's' });
    expect(t.expiresAt).toBeGreaterThan(Date.now() + 14_000_000);
  });

  test('employment and income calls: paths, headers, pence', async () => {
    const f = fakeFetch((url) =>
      url.includes('individual-income')
        ? { body: { employments: [{ employerPayeReference: '123/AB456', payFromEmployment: 22500 }], pensionsAnnuitiesAndOtherStateBenefits: {} } }
        : { body: { employments: [{ employerPayeReference: '123/AB456', employerName: 'Company XYZ', offPayrollWorkFlag: true }] } },
    );
    const c = new SandboxHmrcClient(env, f);
    expect(await c.employments('tok', '2234567890', '2025-26')).toEqual([{ employerPayeReference: '123/AB456', employerName: 'Company XYZ' }]);
    expect(await c.income('tok', '2234567890', '2025-26')).toEqual([{ employerPayeReference: '123/AB456', payPence: 2250000 }]);
    expect(f.calls.map((x) => x.url)).toEqual([
      'https://test-api.service.hmrc.gov.uk/individual-employment/sa/2234567890/annual-summary/2025-26',
      'https://test-api.service.hmrc.gov.uk/individual-income/sa/2234567890/annual-summary/2025-26',
    ]);
    expect(f.calls[0].init.headers).toEqual({ Accept: 'application/vnd.hmrc.1.2+json', Authorization: 'Bearer tok' });
  });

  test('HMRC errors become plain messages', async () => {
    const c = (status, code) => new SandboxHmrcClient(env, fakeFetch(() => ({ status, body: { code } })));
    await expect(c(404, 'NOT_FOUND').income('t', '2234567890', '2025-26')).rejects.toMatchObject({ status: 404, message: /no figures/ });
    await expect(c(400, 'SA_UTR_INVALID').income('t', '1', '2025-26')).rejects.toMatchObject({ status: 400, message: /UTR/ });
    await expect(c(401, 'INVALID_CREDENTIALS').income('t', '2234567890', '2025-26')).rejects.toBeInstanceOf(HmrcError);
  });
});

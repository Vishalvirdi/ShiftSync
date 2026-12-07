// HmrcClient: everything ShiftSync asks HMRC. Two versions with the same methods:
//  - SandboxHmrcClient talks to HMRC's sandbox (Developer Hub app, OAuth 2.0 + PKCE).
//  - FakeHmrcClient (HMRC_MODE=fake) answers the same way with fixed data, for tests.
// HMRC_MODE: fake | sandbox | off. Default: sandbox when HMRC_CLIENT_ID is set, else off.

export const SCOPES = ['read:individual-employment', 'read:individual-income'];
const SANDBOX = { authorize: 'https://test-www.tax.service.gov.uk/oauth/authorize', api: 'https://test-api.service.hmrc.gov.uk' };
const ACCEPT = 'application/vnd.hmrc.1.2+json';

export class HmrcError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function hmrcMode(env = process.env) {
  if (['fake', 'sandbox', 'off'].includes(env.HMRC_MODE)) return env.HMRC_MODE;
  return env.HMRC_CLIENT_ID && env.HMRC_CLIENT_SECRET ? 'sandbox' : 'off';
}

// HMRC money is pounds as a JSON number (8650.5): turn it into pence via its text, not float maths.
export function poundsToPence(n) {
  if (n == null || !Number.isFinite(Number(n))) return null;
  const [p, d = ''] = Number(n).toFixed(2).split('.');
  return Number(p) * 100 + Math.sign(Number(n) || 1) * Number(d);
}

// "2025-26" for the tax year starting 6 April 2025.
export const hmrcTaxYear = (startYear) => `${startYear}-${String((startYear + 1) % 100).padStart(2, '0')}`;

const tokensFrom = (json) => ({
  accessToken: json.access_token,
  refreshToken: json.refresh_token,
  expiresAt: Date.now() + (Number(json.expires_in) || 14_400) * 1000,
  scope: json.scope ?? SCOPES.join(' '),
});

export class SandboxHmrcClient {
  constructor(env = process.env, fetchImpl = fetch) {
    this.clientId = env.HMRC_CLIENT_ID;
    this.clientSecret = env.HMRC_CLIENT_SECRET;
    this.fetch = fetchImpl;
  }

  authorizeUrl({ state, redirectUri, codeChallenge }) {
    const q = new URLSearchParams({
      response_type: 'code',
      client_id: this.clientId,
      scope: SCOPES.join(' '),
      state,
      redirect_uri: redirectUri,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
    });
    return `${SANDBOX.authorize}?${q}`;
  }

  async #token(body) {
    let res;
    try {
      res = await this.fetch(`${SANDBOX.api}/oauth/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
        body: new URLSearchParams({ client_id: this.clientId, client_secret: this.clientSecret, ...body }),
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new HmrcError(502, 'NETWORK', "Couldn't reach HMRC");
    }
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new HmrcError(res.status === 400 ? 401 : 502, json.error ?? 'TOKEN_ERROR', 'HMRC refused the sign-in. Connect again.');
    return tokensFrom(json);
  }

  exchangeCode({ code, redirectUri, codeVerifier }) {
    return this.#token({ grant_type: 'authorization_code', code, redirect_uri: redirectUri, code_verifier: codeVerifier });
  }

  refresh(refreshToken) {
    return this.#token({ grant_type: 'refresh_token', refresh_token: refreshToken });
  }

  async #get(path, accessToken) {
    let res;
    try {
      res = await this.fetch(`${SANDBOX.api}${path}`, {
        headers: { Accept: ACCEPT, Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new HmrcError(502, 'NETWORK', "Couldn't reach HMRC");
    }
    const json = await res.json().catch(() => ({}));
    if (res.ok) return json;
    const code = json.code ?? `HTTP_${res.status}`;
    if (res.status === 404) throw new HmrcError(404, code, 'HMRC has no figures for that tax year yet (they appear after PAYE reconciliation, June to November).');
    if (code === 'SA_UTR_INVALID') throw new HmrcError(400, code, 'That UTR looks wrong: it is 10 digits.');
    if (res.status === 401) throw new HmrcError(401, code, 'HMRC sign-in expired. Connect again.');
    if (res.status === 429) throw new HmrcError(429, code, 'HMRC is busy. Try again in a moment.');
    throw new HmrcError(502, code, `HMRC returned an error (${code}).`);
  }

  async employments(accessToken, utr, taxYear) {
    const json = await this.#get(`/individual-employment/sa/${utr}/annual-summary/${taxYear}`, accessToken);
    return (json.employments ?? []).map((e) => ({ employerPayeReference: e.employerPayeReference, employerName: e.employerName ?? null }));
  }

  async income(accessToken, utr, taxYear) {
    const json = await this.#get(`/individual-income/sa/${utr}/annual-summary/${taxYear}`, accessToken);
    return (json.employments ?? []).map((e) => ({ employerPayeReference: e.employerPayeReference, payPence: poundsToPence(e.payFromEmployment) }));
  }
}

// Fixed answers, shaped like HMRC's. The "sign-in page" is a route on our own server that
// sends you straight back with a code.
export const FAKE_EMPLOYMENTS = [
  { employerPayeReference: '123/AB456', employerName: 'Cafe Rosa Ltd', payPence: 76260 },
  { employerPayeReference: '456/CD789', employerName: 'FreshMart Stores PLC', payPence: 128500 },
];

export class FakeHmrcClient {
  authorizeUrl({ state, redirectUri, codeChallenge }) {
    const q = new URLSearchParams({ state, redirect_uri: redirectUri, code_challenge: codeChallenge });
    return `${new URL(redirectUri).origin}/api/hmrc/fake-authorize?${q}`;
  }
  async exchangeCode({ code }) {
    if (!/^fake-code-/.test(code)) throw new HmrcError(401, 'invalid_grant', 'HMRC refused the sign-in. Connect again.');
    return { accessToken: `fake-access-${code.slice(10)}`, refreshToken: 'fake-refresh', expiresAt: Date.now() + 14_400_000, scope: SCOPES.join(' ') };
  }
  async refresh() {
    return { accessToken: 'fake-access-refreshed', refreshToken: 'fake-refresh-2', expiresAt: Date.now() + 14_400_000, scope: SCOPES.join(' ') };
  }
  #check(utr) {
    if (!/^\d{10}$/.test(utr)) throw new HmrcError(400, 'SA_UTR_INVALID', 'That UTR looks wrong: it is 10 digits.');
    if (utr === '0000000000') throw new HmrcError(404, 'NOT_FOUND', 'HMRC has no figures for that tax year yet (they appear after PAYE reconciliation, June to November).');
  }
  async employments(_token, utr) {
    this.#check(utr);
    return FAKE_EMPLOYMENTS.map(({ employerPayeReference, employerName }) => ({ employerPayeReference, employerName }));
  }
  async income(_token, utr) {
    this.#check(utr);
    return FAKE_EMPLOYMENTS.map(({ employerPayeReference, payPence }) => ({ employerPayeReference, payPence }));
  }
}

export function hmrcClient(env = process.env) {
  const mode = hmrcMode(env);
  if (mode === 'fake') return new FakeHmrcClient();
  if (mode === 'sandbox') return new SandboxHmrcClient(env);
  return null;
}

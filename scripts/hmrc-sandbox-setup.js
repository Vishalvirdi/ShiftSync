// Sets up HMRC sandbox data for trying "Tax year check":
//   1. gets an application token with your sandbox app's client ID and secret (from .env),
//   2. creates a test individual (unless you pass --utr for one you already have),
//   3. adds PAYE test data (employments and income) for a tax year.
//
//   npm run hmrc:sandbox                       -> new test user, last complete tax year
//   npm run hmrc:sandbox -- --tax-year 2024-25
//   npm run hmrc:sandbox -- --utr 1234567890   -> add data for an existing test user
//
// Your app must be subscribed to: Create Test User, Individual PAYE Test Support,
// Individual Employment and Individual Income. Sandbox only: test users are made up.
// The client secret is never printed. The test user's sign-in details are printed: they're fake by design.

const API = 'https://test-api.service.hmrc.gov.uk';
const { HMRC_CLIENT_ID: clientId, HMRC_CLIENT_SECRET: clientSecret } = process.env;

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
}

function lastCompleteTaxYear(today = new Date()) {
  const y = today.getUTCFullYear();
  const afterApril5 = today >= new Date(Date.UTC(y, 3, 6));
  const start = (afterApril5 ? y : y - 1) - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

async function call(path, { method = 'GET', headers = {}, body } = {}) {
  const res = await fetch(`${API}${path}`, { method, headers, body, signal: AbortSignal.timeout(20_000) });
  const text = await res.text();
  let json;
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { raw: text.slice(0, 200) };
  }
  if (!res.ok) {
    const why = json.code || json.error || `HTTP ${res.status}`;
    const hint =
      res.status === 403 || why === 'RESOURCE_FORBIDDEN'
        ? ' (is the app subscribed to this API on the Developer Hub?)'
        : res.status === 401
          ? ' (check HMRC_CLIENT_ID and HMRC_CLIENT_SECRET are your sandbox app keys)'
          : '';
    throw new Error(`${method} ${path} failed: ${why}${json.message ? ` - ${json.message}` : ''}${hint}`);
  }
  return json;
}

async function main() {
  if (!clientId || !clientSecret) {
    throw new Error('Set HMRC_CLIENT_ID and HMRC_CLIENT_SECRET in .env (your Developer Hub sandbox app).');
  }
  const taxYear = arg('tax-year') ?? lastCompleteTaxYear();
  if (!/^\d{4}-\d{2}$/.test(taxYear)) throw new Error('Use a tax year like 2025-26');
  let utr = arg('utr');
  if (utr && !/^\d{10}$/.test(utr)) throw new Error('A UTR is 10 digits');

  // 1. Application-restricted token (client credentials).
  const token = await call('/oauth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: clientId, client_secret: clientSecret }),
  });
  const auth = { Authorization: `Bearer ${token.access_token}` };
  console.log('✔ Got an application token');

  // 2. A test individual registered for Self Assessment (the APIs need an SA UTR).
  let user = null;
  if (!utr) {
    user = await call('/create-test-user/individuals', {
      method: 'POST',
      headers: { ...auth, Accept: 'application/vnd.hmrc.1.0+json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ serviceNames: ['national-insurance', 'self-assessment'] }),
    });
    utr = user.saUtr;
    if (!utr) throw new Error('HMRC created the user without an SA UTR. Try again.');
    console.log('✔ Created a test individual');
  }

  // 3. PAYE test data for that UTR and tax year.
  const payeHeaders = { ...auth, Accept: 'application/vnd.hmrc.1.0+json', 'Content-Type': 'application/json' };
  const body = JSON.stringify({ scenario: 'HAPPY_PATH_1' });
  const employments = await call(`/individual-paye-test-support/sa/${utr}/employments/annual-summary/${taxYear}`, { method: 'POST', headers: payeHeaders, body });
  const income = await call(`/individual-paye-test-support/sa/${utr}/income/annual-summary/${taxYear}`, { method: 'POST', headers: payeHeaders, body });
  console.log(`✔ Added employment and income test data for ${taxYear}`);

  const pay = new Map((income.employments ?? []).map((e) => [e.employerPayeReference, e.payFromEmployment]));
  console.log('\nHMRC test data:');
  for (const e of employments.employments ?? []) {
    const p = pay.get(e.employerPayeReference);
    console.log(`  ${e.employerName} (${e.employerPayeReference}): pay from employment ${p == null ? 'n/a' : `£${Number(p).toFixed(2)}`}`);
  }

  console.log('\nIn ShiftSync: More > Tax year check > Connect HMRC, then sign in with:');
  if (user) {
    console.log(`  User ID:   ${user.userId}`);
    console.log(`  Password:  ${user.password}`);
  } else {
    console.log('  your existing test user\'s ID and password');
  }
  console.log(`Then import tax year ${taxYear.replace('-', '/')} with UTR ${utr}.`);
  console.log('Tip: add a job named like one of the employers above, so it matches automatically.');
}

main().catch((err) => {
  console.error(`✖ ${err.message}`);
  process.exit(1);
});

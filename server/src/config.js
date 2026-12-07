// Fail fast on startup if production is missing a secret, instead of failing later
// (e.g. on the first payslip upload in Stage 7).

export function checkConfig(env = process.env) {
  const problems = [];
  if (!env.DATABASE_URL) problems.push('DATABASE_URL is not set');

  if (env.NODE_ENV === 'production') {
    const secret = env.SESSION_SECRET || '';
    if (secret.length < 32 || secret === 'change-me') {
      problems.push('SESSION_SECRET must be at least 32 random characters');
    }

    const key = env.FILE_ENCRYPTION_KEY || '';
    if (Buffer.from(key, 'base64').length !== 32) {
      problems.push('FILE_ENCRYPTION_KEY must be 32 random bytes, base64 encoded');
    }
    const old = env.FILE_ENCRYPTION_KEY_OLD;
    if (old && Buffer.from(old, 'base64').length !== 32) {
      problems.push('FILE_ENCRYPTION_KEY_OLD must be 32 bytes, base64 encoded (or not set)');
    }
    if (old && old === key) problems.push('FILE_ENCRYPTION_KEY_OLD is the same as FILE_ENCRYPTION_KEY');

    if (env.HMRC_MODE === 'fake') problems.push('HMRC_MODE=fake is for tests only, never production');
    if (env.HMRC_MODE === 'sandbox' && !(env.HMRC_CLIENT_ID && env.HMRC_CLIENT_SECRET)) {
      problems.push('HMRC_MODE=sandbox needs HMRC_CLIENT_ID and HMRC_CLIENT_SECRET');
    }

    if (['fake', 'log'].includes(env.EMAIL_MODE)) problems.push(`EMAIL_MODE=${env.EMAIL_MODE} is for tests and development only`);
    if ((env.EMAIL_MODE === 'brevo' || (!env.EMAIL_MODE && env.BREVO_API_KEY)) && !(env.BREVO_API_KEY && env.EMAIL_FROM)) {
      problems.push('Brevo email needs BREVO_API_KEY and EMAIL_FROM');
    }

    if (env.COOKIE_SECURE === 'false' && env.RENDER) {
      problems.push('COOKIE_SECURE=false must never be set on Render');
    }
  }

  if (problems.length) {
    throw new Error(`Configuration problems:\n - ${problems.join('\n - ')}`);
  }
}

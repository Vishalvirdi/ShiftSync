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

    if (env.COOKIE_SECURE === 'false' && env.RENDER) {
      problems.push('COOKIE_SECURE=false must never be set on Render');
    }
  }

  if (problems.length) {
    throw new Error(`Configuration problems:\n - ${problems.join('\n - ')}`);
  }
}

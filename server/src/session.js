import session from 'express-session';
import connectPgSimple from 'connect-pg-simple';
import pg from 'pg';

const PgStore = connectPgSimple(session);
const isProd = process.env.NODE_ENV === 'production';
// HTTPS-only cookies in production. COOKIE_SECURE=false is only for the local Docker app over plain http.
const secureCookie = process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === 'true' : isProd;

export function sessionMiddleware() {
  const secret = process.env.SESSION_SECRET;
  if (isProd && (!secret || secret === 'change-me' || secret.length < 32)) {
    throw new Error('SESSION_SECRET must be set to a long random value in production.');
  }

  return session({
    name: 'sid',
    secret: secret || 'dev-only-secret',
    store: new PgStore({
      pool: new pg.Pool({ connectionString: process.env.DATABASE_URL }),
      tableName: 'session', // created by the Prisma migration
      pruneSessionInterval: 60 * 15,
    }),
    resave: false,
    saveUninitialized: false,
    rolling: true,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: secureCookie,
      maxAge: 30 * 24 * 60 * 60 * 1000,
    },
  });
}

// New session id on login/register so an old (possibly planted) id can't be reused.
// emailVerified is cached in the session (requireAuth reads it on every request).
export function startSession(req, userId, emailVerified) {
  return new Promise((resolve, reject) => {
    req.session.regenerate((err) => {
      if (err) return reject(err);
      req.session.userId = userId;
      req.session.emailVerified = emailVerified;
      req.session.save((err2) => (err2 ? reject(err2) : resolve()));
    });
  });
}

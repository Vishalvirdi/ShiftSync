import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

// AES-256-GCM. Every file gets a fresh random 12-byte IV; the 16-byte auth tag proves it
// wasn't changed. The owner's id is bound in as extra data, so a file can't be moved to
// another account and still decrypt.
const ALGO = 'aes-256-gcm';
export const KEY_VERSION = 1;

let devWarned = false;
export function fileKey(env = process.env) {
  const key = Buffer.from(env.FILE_ENCRYPTION_KEY || '', 'base64');
  if (key.length === 32) return key;
  if (env.NODE_ENV === 'production') throw new Error('FILE_ENCRYPTION_KEY must be 32 random bytes, base64 encoded');
  if (!devWarned) {
    devWarned = true;
    console.warn('FILE_ENCRYPTION_KEY not set: using a fixed development key (never in production).');
  }
  return createHash('sha256').update('shiftsync-development-key-not-secret').digest();
}

// During a key change: the key being replaced. Files are re-encrypted by
// scripts/rotate-file-key.js; until then they still open with this one.
export function oldFileKey(env = process.env) {
  if (!env.FILE_ENCRYPTION_KEY_OLD) return null;
  const key = Buffer.from(env.FILE_ENCRYPTION_KEY_OLD, 'base64');
  if (key.length !== 32) throw new Error('FILE_ENCRYPTION_KEY_OLD must be 32 bytes, base64 encoded');
  return key;
}

// Parse a base64 key given on the command line or in the environment.
export function parseKey(base64, name = 'key') {
  const key = Buffer.from(String(base64 || ''), 'base64');
  if (key.length !== 32) throw new Error(`${name} must be 32 random bytes, base64 encoded`);
  return key;
}

export function encryptFile(plain, ownerId, key = fileKey()) {
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGO, key, iv);
  cipher.setAAD(Buffer.from(ownerId));
  const data = Buffer.concat([cipher.update(plain), cipher.final()]);
  return { data, iv, tag: cipher.getAuthTag() };
}

// With no key given: the current key, then (during a key change) the old one.
export function decryptFile(enc, ownerId, key) {
  if (key) return decryptWith(enc, ownerId, key);
  const old = oldFileKey();
  try {
    return decryptWith(enc, ownerId, fileKey());
  } catch (err) {
    if (!old) throw err;
    return decryptWith(enc, ownerId, old);
  }
}

function decryptWith({ data, iv, tag }, ownerId, key) {
  const decipher = createDecipheriv(ALGO, key, Buffer.from(iv));
  decipher.setAAD(Buffer.from(ownerId));
  decipher.setAuthTag(Buffer.from(tag));
  return Buffer.concat([decipher.update(Buffer.from(data)), decipher.final()]);
}

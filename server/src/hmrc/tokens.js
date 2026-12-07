import { prisma } from '../db.js';
import { encryptFile, decryptFile, KEY_VERSION } from '../lib/fileCrypto.js';
import { HmrcError } from './HmrcClient.js';

// Tokens and the SA UTR live in one encrypted JSON blob per user. Never logged, never sent to the browser.
export async function loadSecret(userId) {
  const row = await prisma.hmrcConnection.findUnique({ where: { userId } });
  if (!row) return null;
  const json = decryptFile({ data: row.secretData, iv: row.secretIv, tag: row.secretTag }, userId);
  return { row, secret: JSON.parse(json.toString('utf8')) };
}

export async function saveSecret(userId, secret) {
  const enc = encryptFile(Buffer.from(JSON.stringify(secret)), userId);
  const data = { secretData: enc.data, secretIv: enc.iv, secretTag: enc.tag, keyVersion: KEY_VERSION, scope: secret.scope ?? '' };
  await prisma.hmrcConnection.upsert({ where: { userId }, create: { userId, ...data }, update: data });
}

// A current access token, refreshing it first when it's about to expire.
// HMRC refresh tokens work once: the new one is saved straight away.
export async function accessToken(userId, client) {
  const loaded = await loadSecret(userId);
  if (!loaded) throw new HmrcError(400, 'NOT_CONNECTED', 'Connect HMRC first.');
  let { secret } = loaded;
  if (secret.expiresAt - Date.now() < 60_000) {
    const fresh = await client.refresh(secret.refreshToken);
    secret = { ...secret, ...fresh };
    await saveSecret(userId, secret);
  }
  return { token: secret.accessToken, secret };
}

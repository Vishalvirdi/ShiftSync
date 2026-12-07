// Re-encrypt every encrypted thing (payslip files, HMRC tokens) from an old key to a new one.
// Safe to run again after a crash: a row that already opens with the new key is skipped.
import { encryptFile, decryptFile } from './fileCrypto.js';

// One encrypted value. Returns null if it's already on the new key; throws if neither key opens it.
export function reencrypt(enc, ownerId, oldKey, newKey) {
  try {
    decryptFile(enc, ownerId, newKey);
    return null;
  } catch {
    /* not on the new key yet */
  }
  const plain = decryptFile(enc, ownerId, oldKey);
  const fresh = encryptFile(plain, ownerId, newKey);
  // Prove the new copy opens and matches before anything is written.
  if (!decryptFile(fresh, ownerId, newKey).equals(plain)) throw new Error('Re-encrypted copy does not match');
  return fresh;
}

const TABLES = [
  {
    name: 'payslips',
    model: 'payslip',
    fields: { data: 'fileData', iv: 'fileIv', tag: 'fileTag' },
  },
  {
    name: 'HMRC connections',
    model: 'hmrcConnection',
    fields: { data: 'secretData', iv: 'secretIv', tag: 'secretTag' },
  },
];

// prisma: a PrismaClient. userId: only that account's rows (tests). dryRun: check every row, write nothing.
export async function rotateFileKey({ prisma, oldKey, newKey, userId, dryRun = false, log = () => {} }) {
  if (oldKey.equals(newKey)) throw new Error('The old and new keys are the same');
  const report = {};
  for (const t of TABLES) {
    const r = { rotated: 0, alreadyNew: 0, failed: [] };
    const { data, iv, tag } = t.fields;
    let cursor;
    // In batches of 20, by id, so a big table never sits in memory at once.
    for (;;) {
      const rows = await prisma[t.model].findMany({
        where: userId ? { userId } : {},
        select: { id: true, userId: true, keyVersion: true, [data]: true, [iv]: true, [tag]: true },
        orderBy: { id: 'asc' },
        take: 20,
        ...(cursor && { cursor: { id: cursor }, skip: 1 }),
      });
      if (!rows.length) break;
      for (const row of rows) {
        let fresh;
        try {
          fresh = reencrypt({ data: row[data], iv: row[iv], tag: row[tag] }, row.userId, oldKey, newKey);
        } catch {
          r.failed.push(row.id);
          continue;
        }
        if (!fresh) {
          r.alreadyNew += 1;
          continue;
        }
        if (!dryRun) {
          // Only if nobody changed it since we read it.
          const { count } = await prisma[t.model].updateMany({
            where: { id: row.id, keyVersion: row.keyVersion, [tag]: row[tag] },
            data: { [data]: fresh.data, [iv]: fresh.iv, [tag]: fresh.tag, keyVersion: row.keyVersion + 1 },
          });
          if (count !== 1) {
            r.failed.push(row.id);
            continue;
          }
        }
        r.rotated += 1;
      }
      cursor = rows.at(-1).id;
      log(`${t.name}: ${r.rotated} re-encrypted, ${r.alreadyNew} already on the new key, ${r.failed.length} failed`);
    }
    report[t.name] = r;
  }
  return report;
}

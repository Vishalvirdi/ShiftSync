// Change FILE_ENCRYPTION_KEY without losing any payslip or HMRC token.
//
//   1. npm run secrets                        -> a new FILE_ENCRYPTION_KEY (save it in your password manager)
//   2. On Render: FILE_ENCRYPTION_KEY_OLD = the current key, FILE_ENCRYPTION_KEY = the new one. Deploy.
//      The app now saves with the new key and still opens files saved with the old one.
//   3. With the same three values in your shell (DATABASE_URL for the database to change):
//        npm run rotate-key -- --dry-run      checks every row, changes nothing
//        npm run rotate-key                   re-encrypts
//   4. When it reports 0 failed: remove FILE_ENCRYPTION_KEY_OLD on Render and deploy.
//
// It never prints a key. Running it again is safe: rows already on the new key are skipped.
import { parseKey } from '../server/src/lib/fileCrypto.js';
import { rotateFileKey } from '../server/src/lib/rotateKey.js';

const dryRun = process.argv.includes('--dry-run');

function fail(message) {
  console.error(`\n${message}\n`);
  process.exit(1);
}

let oldKey;
let newKey;
try {
  oldKey = parseKey(process.env.FILE_ENCRYPTION_KEY_OLD, 'FILE_ENCRYPTION_KEY_OLD');
  newKey = parseKey(process.env.FILE_ENCRYPTION_KEY, 'FILE_ENCRYPTION_KEY');
} catch (err) {
  fail(`${err.message}.\nSet FILE_ENCRYPTION_KEY_OLD (the key in use now) and FILE_ENCRYPTION_KEY (the new one).`);
}
if (oldKey.equals(newKey)) fail('FILE_ENCRYPTION_KEY_OLD and FILE_ENCRYPTION_KEY are the same key.');
if (!process.env.DATABASE_URL) fail('Set DATABASE_URL to the database whose files you want to re-encrypt.');

const { prisma } = await import('../server/src/db.js');
const host = new URL(process.env.DATABASE_URL).host;
console.log(`${dryRun ? 'Checking (dry run, nothing is changed)' : 'Re-encrypting'} on ${host} ...`);

try {
  const report = await rotateFileKey({ prisma, oldKey, newKey, dryRun, log: (line) => console.log(`  ${line}`) });
  let failed = 0;
  console.log('');
  for (const [name, r] of Object.entries(report)) {
    failed += r.failed.length;
    console.log(`${name}: ${r.rotated} ${dryRun ? 'would be re-encrypted' : 're-encrypted'}, ${r.alreadyNew} already on the new key, ${r.failed.length} failed`);
    if (r.failed.length) console.log(`  failed ids: ${r.failed.join(', ')}`);
  }
  if (failed) {
    console.log('\nSome rows open with neither key. Keep FILE_ENCRYPTION_KEY_OLD set until you find out why.');
    process.exitCode = 1;
  } else {
    console.log(dryRun ? '\nAll rows can be re-encrypted. Run again without --dry-run.' : '\nDone. You can now remove FILE_ENCRYPTION_KEY_OLD on Render.');
  }
} finally {
  await prisma.$disconnect();
}

// Prints fresh production secrets for Render. Run: node scripts/new-secrets.js
// Copy FILE_ENCRYPTION_KEY into your password manager too: lose it and payslips can't be decrypted.
import { randomBytes } from 'node:crypto';

console.log(`SESSION_SECRET=${randomBytes(48).toString('base64url')}`);
console.log(`FILE_ENCRYPTION_KEY=${randomBytes(32).toString('base64')}`);

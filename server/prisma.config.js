import fs from 'node:fs';
import { defineConfig } from 'prisma/config';

// Local dev reads ../.env; Docker, CI and Render set real environment variables instead.
const envFile = new URL('../.env', import.meta.url);
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  // Not needed for `prisma generate`, so it may be unset during a Docker build.
  datasource: { url: process.env.DATABASE_URL ?? '' },
});

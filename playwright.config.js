import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.TEST_PORT) || 3100;
const baseURL = `http://localhost:${PORT}`;

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  // argon2 hashing is slow on purpose; give UI checks room on a busy PC or CI runner.
  expect: { timeout: 10_000 },
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  // Browsers send Origin on POST; API tests must too, or the CSRF check rejects them.
  use: { baseURL, trace: 'on-first-retry', extraHTTPHeaders: { Origin: baseURL } },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['Pixel 7'] }, testDir: './tests/ui' },
  ],
  // Tests run against the real production build served by Express.
  webServer: {
    command: 'npm run build && npm run db:deploy -w server && npm start',
    url: `${baseURL}/api/health`,
    env: { PORT: String(PORT), NODE_ENV: 'test', REGISTER_LIMIT: '10000', HMRC_MODE: 'fake', HMRC_CONNECT_LIMIT: '10000', EMAIL_MODE: 'fake' },
    reuseExistingServer: !process.env.CI,
    timeout: 240_000,
  },
});

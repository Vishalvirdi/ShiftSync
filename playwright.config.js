import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.TEST_PORT) || 3100;
const baseURL = `http://localhost:${PORT}`;

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL, trace: 'on-first-retry' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['Pixel 7'] }, testDir: './tests/ui' },
  ],
  // Tests run against the real production build served by Express.
  webServer: {
    command: 'npm run build && npm start',
    url: `${baseURL}/api/health`,
    env: { PORT: String(PORT), NODE_ENV: 'test' },
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});

import { defineConfig } from '@playwright/test';

// Pure logic tests only (pay maths, payslip parsing, pension): no web server, no database.
// npm run test:logic
export default defineConfig({ testDir: './tests/logic', reporter: 'list' });

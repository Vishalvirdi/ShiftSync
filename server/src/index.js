import { checkConfig } from './config.js';

checkConfig();
const { createApp } = await import('./app.js');
const { startBankHolidayRefresh } = await import('./pay/index.js');

// Keep GOV.UK bank holidays fresh in production; dev and tests use the bundled list.
if (process.env.NODE_ENV === 'production') startBankHolidayRefresh();

const { emailMode } = await import('./email/mailer.js');
if (emailMode() === 'off') {
  console.warn('Email is off (no BREVO_API_KEY): new accounts can be made but not verified, so they cannot be used yet.');
}

const port = Number(process.env.PORT) || 3000;
const host = process.env.HOST || '0.0.0.0'; // 0.0.0.0 so your phone (and Render) can reach it

createApp().listen(port, host, () => {
  console.log(`ShiftSync server on http://localhost:${port} (${process.env.NODE_ENV || 'development'})`);
});

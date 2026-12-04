import { checkConfig } from './config.js';

checkConfig();
const { createApp } = await import('./app.js');

const port = Number(process.env.PORT) || 3000;
const host = process.env.HOST || '0.0.0.0'; // 0.0.0.0 so your phone (and Render) can reach it

createApp().listen(port, host, () => {
  console.log(`ShiftSync server on http://localhost:${port} (${process.env.NODE_ENV || 'development'})`);
});

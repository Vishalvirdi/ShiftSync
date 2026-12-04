import { createApp } from './app.js';

const port = Number(process.env.PORT) || 3000;
const host = process.env.HOST || '0.0.0.0'; // 0.0.0.0 so your phone can reach it on the LAN

createApp().listen(port, host, () => {
  console.log(`ShiftSync server on http://localhost:${port}`);
});

import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.ico', 'logo.svg', 'apple-touch-icon-180x180.png'],
      manifest: {
        name: 'ShiftSync',
        short_name: 'ShiftSync',
        description: 'Log your shifts, check your pay and payslips.',
        theme_color: '#4338CA',
        background_color: '#F8FAFC',
        display: 'standalone',
        start_url: '/',
        scope: '/',
        icons: [
          { src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          { src: 'maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Never serve API responses from the service worker cache.
        navigateFallbackDenylist: [/^\/api\//, /^\/ics\//],
      },
    }),
  ],
  server: {
    host: true, // reachable from your phone on the LAN
    // xfwd passes the address you opened (X-Forwarded-Host/Proto) so the server's
    // same-origin check sees localhost:5173 (or your LAN IP), not the proxy target.
    proxy: {
      '/api': { target: 'http://localhost:3000', xfwd: true },
      '/ics': { target: 'http://localhost:3000', xfwd: true },
    },
  },
});

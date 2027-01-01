/// <reference types="vitest" />
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';

// The backend serves the built app at /app/ (same origin as /api, so no CORS and a single HTTPS URL for Telegram).
// In development the Vite server proxies /api to the backend; Telegram itself needs an HTTPS tunnel (see docs/MINIAPP_LOCAL_DEV.md).
//
// Android APK (Capacitor): `vite build --mode android` (debug) or `--mode android-release` (HTTPS API required). The web build and the
// Telegram Mini App are unchanged. The API origin is a build-time value (DS_API_BASE_URL); localhost on a phone is the phone itself.
const dropTelegramSdk = (): Plugin => ({
  name: 'ds-drop-telegram-sdk',
  transformIndexHtml: html => html.replace(/\s*<!--[^>]*Telegram Mini App SDK[^>]*-->\s*<script src="https:\/\/telegram\.org\/js\/telegram-web-app\.js"><\/script>/, ''),
});

/** DS Admin for Windows: the page inside the exe may load nothing but itself and the satellite pictures. */
const desktopCsp = (): Plugin => ({
  name: 'ds-desktop-csp',
  apply: 'build',
  transformIndexHtml: () => [{ tag: 'meta', injectTo: 'head-prepend', attrs: { 'http-equiv': 'Content-Security-Policy',
    content: "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://server.arcgisonline.com; connect-src 'self' https://server.arcgisonline.com; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'none'" } }],
});

export default defineConfig(({ mode, command }) => {
  const android = mode === 'android' || mode === 'android-release';
  const release = mode === 'android-release';
  // Only the two map pages of the DS Admin app, bundled into its APK (scripts/build-release-apks.ps1) so its maps open without a download.
  const adminMap = mode === 'admin-map';
  const courierMap = mode === 'courier-map';
  // The screens of DS Admin for Windows (apps/admin-windows), copied into the exe's folder; the exe adds public/map itself.
  const adminDesktop = mode === 'admin-desktop';
  const mapOnly = adminMap || courierMap || (adminDesktop && command === 'build');
  const apiBase = (process.env.DS_API_BASE_URL ?? '').trim().replace(/\/+$/, '');
  if (android) {
    if (!/^https?:\/\/[^\s/]+/.test(apiBase)) throw new Error('DS_API_BASE_URL must be set to the backend origin, e.g. https://api.example.com (http://10.0.2.2:4000 is allowed for debug builds only)');
    if (release && !apiBase.startsWith('https://')) throw new Error('Release builds require an https:// DS_API_BASE_URL');
  }
  return {
    base: './',
    // The map files themselves are already in the admin/courier APK (their assets include public/).
    ...(mapOnly ? { publicDir: false as const } : {}),
    plugins: [react(), ...(android ? [dropTelegramSdk()] : []), ...(adminDesktop ? [desktopCsp()] : [])],
    define: {
      __DS_TARGET__: JSON.stringify(android ? 'android' : 'web'),
      __DS_RELEASE__: JSON.stringify(release),
      __DS_API_BASE__: JSON.stringify(android ? apiBase : ''),
    },
    server: { host: true, port: 5173, proxy: { '/api': { target: process.env.VITE_BACKEND_URL ?? 'http://127.0.0.1:4000', changeOrigin: false } } },
    build: {
      target: 'es2020', sourcemap: false, chunkSizeWarningLimit: 600,
      // The web build also carries the DS Admin zone editor (DS Kuryer K1), opened by the admin app at /app/zone-editor.html. The APK does not.
      ...(android ? { outDir: 'dist-android', emptyOutDir: true } : adminMap ? {
        outDir: '../admin-android/app/build/ds-map-web/mapweb', emptyOutDir: true,
        rollupOptions: { input: { zoneEditor: fileURLToPath(new URL('./zone-editor.html', import.meta.url)), courierMap: fileURLToPath(new URL('./courier-map.html', import.meta.url)) } as Record<string, string> },
      } : courierMap ? {
        outDir: '../courier-android/app/build/ds-map-web/mapweb', emptyOutDir: true,
        rollupOptions: { input: { courierRoute: fileURLToPath(new URL('./courier-route.html', import.meta.url)) } as Record<string, string> },
      } : adminDesktop ? {
        outDir: '../admin-windows/web-dist', emptyOutDir: true,
        rollupOptions: { input: { app: fileURLToPath(new URL('./admin-desktop.html', import.meta.url)) } as Record<string, string> },
      } : {
        rollupOptions: { input: { main: fileURLToPath(new URL('./index.html', import.meta.url)), web: fileURLToPath(new URL('./web.html', import.meta.url)),
          zoneEditor: fileURLToPath(new URL('./zone-editor.html', import.meta.url)),
          courierMap: fileURLToPath(new URL('./courier-map.html', import.meta.url)) } },
      }),
    },
    test: { environment: 'node', include: ['tests/**/*.test.{ts,tsx}'] },
  };
});

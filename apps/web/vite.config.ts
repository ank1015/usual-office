import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    // The app works offline: the service worker keeps every file it is built of, the engine's
    // .wasm too, and serves them when there is no network.
    VitePWA({
      registerType: 'autoUpdate',
      workbox: {
        globPatterns: ['**/*.{js,css,html,wasm,svg,woff,woff2,webmanifest}'],
        maximumFileSizeToCacheInBytes: 10 * 1024 * 1024,
        navigateFallback: 'index.html',
        // The server's API (apps/server) is never the app, and never kept: what it answers is
        // always asked of the server. Only the files above are cached; nothing at run time.
        navigateFallbackDenylist: [/^\/api(\/|$)/],
      },
      manifest: {
        name: 'Usual Office',
        short_name: 'Usual Office',
        description: 'An office suite that works in your browser, offline.',
        start_url: '.',
        display: 'standalone',
        background_color: '#ffffff',
        theme_color: '#1f6f43',
        icons: [{ src: 'icon.svg', sizes: 'any', type: 'image/svg+xml' }],
      },
    }),
  ],
  // The engine's files are in packages/core, outside this folder.
  server: { fs: { allow: ['../..'] } },
  build: { target: 'es2024' },
});

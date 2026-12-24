import { readFileSync } from 'node:fs';
import preact from '@preact/preset-vite';
import { VitePWA } from 'vite-plugin-pwa';
import { defineConfig } from 'vitest/config';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
  version: string;
};

// Served from https://serotonin.ai/weights/ (copied into the mlohbihler.github.io repo by deploy.sh).
export default defineConfig({
  base: '/weights/',
  plugins: [
    preact(),
    VitePWA({
      // Ask before switching to a new version (an update banner), never mid-workout.
      registerType: 'prompt',
      injectRegister: false,
      // serotonin.ai sits behind Cloudflare, which caches .js files at the edge for 4
      // hours. It doesn't cache .mjs, so naming the worker sw.mjs lets a deploy reach
      // installed apps straight away. (Only the MIME type matters to browsers.)
      filename: 'sw.mjs',
      manifest: {
        id: '/weights/',
        name: 'Weights',
        short_name: 'Weights',
        description: 'Offline log for weight training and cardio workouts.',
        start_url: '/weights/',
        scope: '/weights/',
        display: 'standalone',
        orientation: 'portrait',
        theme_color: '#1f6feb',
        background_color: '#f6f7f9',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          {
            src: 'icons/maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        // Everything the app needs is precached; its only other requests are
        // backups to the user's Space, which the worker leaves alone.
        globPatterns: ['**/*.{html,js,css,svg,png,webmanifest}'],
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __BUILT_AT__: JSON.stringify(new Date().toISOString()),
  },
  build: {
    target: 'es2022',
  },
  test: {
    include: ['tests/{unit,ui}/**/*.test.{ts,tsx}'],
    setupFiles: ['tests/setup.ts'],
  },
});

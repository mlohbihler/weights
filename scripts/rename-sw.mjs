// Workbox always writes the service worker as dist/sw.js, while the app registers
// sw.mjs (see the filename note in vite.config.ts). Rename it after the build.
import { existsSync, renameSync } from 'node:fs';

const from = new URL('../dist/sw.js', import.meta.url);
const to = new URL('../dist/sw.mjs', import.meta.url);
if (!existsSync(from)) {
  console.error('rename-sw: dist/sw.js not found');
  process.exit(1);
}
renameSync(from, to);
console.log('rename-sw: dist/sw.js -> dist/sw.mjs');

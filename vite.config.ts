import { readFileSync } from 'node:fs';
import preact from '@preact/preset-vite';
import { defineConfig } from 'vitest/config';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
  version: string;
};

// Served from https://serotonin.ai/weights/ (copied into the mlohbihler.github.io repo by deploy.sh).
export default defineConfig({
  base: '/weights/',
  plugins: [preact()],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __BUILT_AT__: JSON.stringify(new Date().toISOString()),
  },
  build: {
    target: 'es2022',
  },
  test: {
    include: ['tests/unit/**/*.test.{ts,tsx}'],
  },
});

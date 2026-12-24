import { defineConfig } from 'vitest/config';

// GitHub Pages serves this project from https://<owner>.github.io/open-bonk/.
export default defineConfig({
  base: '/open-bonk/',
  build: { target: 'es2023', chunkSizeWarningLimit: 900, license: { fileName: 'third-party-licenses.md' } },
  test: { include: ['tests/sim/**/*.test.ts', 'tests/unit/**/*.test.ts'], testTimeout: 60_000 },
});

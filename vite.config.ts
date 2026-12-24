import { execSync } from 'node:child_process';
import { defineConfig } from 'vitest/config';

/** The commit a build came from, for reports. */
function commit(): string {
  try {
    return execSync('git describe --always --dirty --exclude "*"', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return 'unknown';
  }
}

// GitHub Pages serves this project from https://<owner>.github.io/open-bonk/.
export default defineConfig({
  base: '/open-bonk/',
  define: { __COMMIT__: JSON.stringify(commit()) },
  build: { target: 'es2023', chunkSizeWarningLimit: 900, license: { fileName: 'third-party-licenses.md' } },
  test: { include: ['tests/sim/**/*.test.ts', 'tests/unit/**/*.test.ts'], testTimeout: 60_000 },
});

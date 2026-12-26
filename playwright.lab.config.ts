import { defineConfig } from '@playwright/test';
import game from './playwright.config.ts';

// The same browser setup as the game, against the built Debug Lab.
const url = 'http://127.0.0.1:4174/';
export default defineConfig({
  ...game,
  testDir: 'tests/lab',
  // Vitest runs the *.test.ts files next to them.
  testMatch: '**/*.spec.ts',
  use: { ...game.use, baseURL: url },
  webServer: { command: 'npx vite preview --config vite.lab.config.ts', url, reuseExistingServer: false },
});

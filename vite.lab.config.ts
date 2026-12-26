import { defineConfig } from 'vite';
import { buildName } from './lab/build-name.ts';

// The Debug Lab is a separate entry with its own output. Nothing deploys it.
const local = { host: '127.0.0.1', port: 4174, strictPort: true };
export default defineConfig({
  root: 'lab',
  base: './',
  define: { __BUILD__: JSON.stringify(buildName()) },
  server: { ...local, fs: { allow: ['..'] } },
  preview: local,
  build: { target: 'es2023', outDir: '../dist-lab', emptyOutDir: true, chunkSizeWarningLimit: 900 },
});

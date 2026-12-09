import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const rootDir = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: [
      { find: /^@ffmpeg\/ffmpeg$/, replacement: resolve(rootDir, 'src/ffmpeg-motion.js') },
      {
        find: /^@ffmpeg\/ffmpeg-original$/,
        replacement: resolve(rootDir, 'node_modules/@ffmpeg/ffmpeg/dist/esm/index.js'),
      },
    ],
  },
  base: '/La-pauta-v-deo-shot-/',
});

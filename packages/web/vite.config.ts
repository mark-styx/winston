import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { swPrecachePlugin } from './src/sw-precache-plugin';

export default defineConfig({
  plugins: [react(), swPrecachePlugin(__dirname)],
  build: {
    outDir: 'dist',
  },
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': 'http://localhost:3000',
      '/ws': {
        target: 'ws://localhost:3000',
        ws: true,
      },
    },
  },
});

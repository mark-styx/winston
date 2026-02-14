import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync, writeFileSync } from 'fs';
import { resolve } from 'path';
import { createHash } from 'crypto';

/**
 * Vite plugin that injects a precache manifest into sw.js at build time.
 * Reads public/sw.js, replaces __PRECACHE_MANIFEST__ and __CACHE_VERSION__
 * placeholders, and writes the result to dist/sw.js (overwriting the copy
 * Vite makes from public/).
 */
function swPrecachePlugin(): Plugin {
  return {
    name: 'sw-precache',
    apply: 'build',
    enforce: 'post',
    writeBundle(options, bundle) {
      const outDir = options.dir ?? resolve(__dirname, 'dist');

      // Collect hashed asset URLs from the bundle
      const precacheUrls: string[] = ['/', '/index.html'];
      for (const [fileName] of Object.entries(bundle)) {
        // Include JS and CSS assets (these have content hashes in filenames)
        if (fileName.startsWith('assets/') && /\.(js|css)$/.test(fileName)) {
          precacheUrls.push(`/${fileName}`);
        }
      }

      // Also include static assets that the app shell needs
      const staticAssets = [
        '/manifest.json',
        '/icon.svg',
        '/icon-192.png',
        '/icon-512.png',
        '/apple-touch-icon.png',
      ];
      for (const asset of staticAssets) {
        precacheUrls.push(asset);
      }

      // Derive a cache version from the hashed asset filenames
      const hash = createHash('md5')
        .update(precacheUrls.sort().join('\n'))
        .digest('hex')
        .slice(0, 8);
      const cacheVersion = `winston-${hash}`;

      // Read the sw.js template from public/
      const swTemplate = readFileSync(
        resolve(__dirname, 'public/sw.js'),
        'utf-8',
      );

      // Prepend global variable declarations so the typeof checks in sw.js
      // find real values instead of falling through to the dev defaults.
      const injected = [
        `const __SW_PRECACHE_MANIFEST__ = ${JSON.stringify(precacheUrls)};`,
        `const __SW_CACHE_VERSION__ = ${JSON.stringify(cacheVersion)};`,
        '',
      ].join('\n');

      // Overwrite the sw.js that Vite copied from public/
      writeFileSync(resolve(outDir, 'sw.js'), injected + swTemplate, 'utf-8');
    },
  };
}

export default defineConfig({
  plugins: [react(), swPrecachePlugin()],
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

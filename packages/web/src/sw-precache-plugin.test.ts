import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { swPrecachePlugin } from './sw-precache-plugin';
import type { OutputBundle, NormalizedOutputOptions } from 'rollup';

describe('swPrecachePlugin', () => {
  let tempDir: string;
  let outDir: string;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'sw-precache-test-'));
    outDir = join(tempDir, 'dist');
    mkdirSync(outDir, { recursive: true });
    mkdirSync(join(tempDir, 'public'), { recursive: true });

    // Write a minimal sw.js template
    writeFileSync(
      join(tempDir, 'public/sw.js'),
      '// service worker template\nconst PRECACHE_URLS = typeof __SW_PRECACHE_MANIFEST__ !== "undefined" ? __SW_PRECACHE_MANIFEST__ : [];',
    );
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  function callPlugin(bundle: OutputBundle, dir?: string) {
    const plugin = swPrecachePlugin(tempDir);
    const hook = plugin.writeBundle as (options: NormalizedOutputOptions, bundle: OutputBundle) => void;
    hook({ dir: dir ?? outDir } as NormalizedOutputOptions, bundle);
  }

  it('has the correct plugin metadata', () => {
    const plugin = swPrecachePlugin(tempDir);
    expect(plugin.name).toBe('sw-precache');
    expect(plugin.apply).toBe('build');
    expect(plugin.enforce).toBe('post');
  });

  it('writes sw.js to the output directory', () => {
    callPlugin({} as OutputBundle);
    const content = readFileSync(join(outDir, 'sw.js'), 'utf-8');
    expect(content).toContain('__SW_PRECACHE_MANIFEST__');
    expect(content).toContain('__SW_CACHE_VERSION__');
  });

  it('includes / and /index.html in precache manifest', () => {
    callPlugin({} as OutputBundle);
    const content = readFileSync(join(outDir, 'sw.js'), 'utf-8');
    // Extract the manifest from the first line
    const match = content.match(/const __SW_PRECACHE_MANIFEST__ = (\[.*?\]);/);
    expect(match).toBeTruthy();
    const manifest = JSON.parse(match![1]!);
    expect(manifest).toContain('/');
    expect(manifest).toContain('/index.html');
  });

  it('includes hashed JS and CSS assets from the bundle', () => {
    const bundle = {
      'assets/index-abc123.js': { type: 'chunk' },
      'assets/vendor-def456.js': { type: 'chunk' },
      'assets/style-ghi789.css': { type: 'asset' },
    } as unknown as OutputBundle;

    callPlugin(bundle);
    const content = readFileSync(join(outDir, 'sw.js'), 'utf-8');
    const match = content.match(/const __SW_PRECACHE_MANIFEST__ = (\[.*?\]);/);
    const manifest = JSON.parse(match![1]!);
    expect(manifest).toContain('/assets/index-abc123.js');
    expect(manifest).toContain('/assets/vendor-def456.js');
    expect(manifest).toContain('/assets/style-ghi789.css');
  });

  it('excludes non-JS/CSS assets from the bundle', () => {
    const bundle = {
      'assets/index-abc123.js': { type: 'chunk' },
      'assets/logo-xyz.png': { type: 'asset' },
      'assets/font-abc.woff2': { type: 'asset' },
    } as unknown as OutputBundle;

    callPlugin(bundle);
    const content = readFileSync(join(outDir, 'sw.js'), 'utf-8');
    const match = content.match(/const __SW_PRECACHE_MANIFEST__ = (\[.*?\]);/);
    const manifest = JSON.parse(match![1]!);
    expect(manifest).toContain('/assets/index-abc123.js');
    expect(manifest).not.toContain('/assets/logo-xyz.png');
    expect(manifest).not.toContain('/assets/font-abc.woff2');
  });

  it('includes static assets (manifest.json, icons)', () => {
    callPlugin({} as OutputBundle);
    const content = readFileSync(join(outDir, 'sw.js'), 'utf-8');
    const match = content.match(/const __SW_PRECACHE_MANIFEST__ = (\[.*?\]);/);
    const manifest = JSON.parse(match![1]!);
    expect(manifest).toContain('/manifest.json');
    expect(manifest).toContain('/icon.svg');
    expect(manifest).toContain('/icon-192.png');
    expect(manifest).toContain('/icon-512.png');
    expect(manifest).toContain('/apple-touch-icon.png');
  });

  it('generates cache version as winston-{hash}', () => {
    callPlugin({} as OutputBundle);
    const content = readFileSync(join(outDir, 'sw.js'), 'utf-8');
    const match = content.match(/const __SW_CACHE_VERSION__ = "([^"]+)";/);
    expect(match).toBeTruthy();
    expect(match![1]).toMatch(/^winston-[a-f0-9]{8}$/);
  });

  it('generates different cache version when assets change', () => {
    // Build with one set of assets
    const bundle1 = {
      'assets/index-aaa.js': { type: 'chunk' },
    } as unknown as OutputBundle;
    callPlugin(bundle1);
    const content1 = readFileSync(join(outDir, 'sw.js'), 'utf-8');
    const version1 = content1.match(/const __SW_CACHE_VERSION__ = "([^"]+)";/)![1];

    // Build with different assets
    const bundle2 = {
      'assets/index-bbb.js': { type: 'chunk' },
    } as unknown as OutputBundle;
    callPlugin(bundle2);
    const content2 = readFileSync(join(outDir, 'sw.js'), 'utf-8');
    const version2 = content2.match(/const __SW_CACHE_VERSION__ = "([^"]+)";/)![1];

    expect(version1).not.toBe(version2);
  });

  it('prepends variables before the sw.js template content', () => {
    callPlugin({} as OutputBundle);
    const content = readFileSync(join(outDir, 'sw.js'), 'utf-8');
    const lines = content.split('\n');
    // First two lines should be the injected const declarations
    expect(lines[0]).toMatch(/^const __SW_PRECACHE_MANIFEST__ = /);
    expect(lines[1]).toMatch(/^const __SW_CACHE_VERSION__ = /);
    // Template content should follow
    expect(content).toContain('// service worker template');
  });

  it('falls back to rootDir/dist when options.dir is undefined', () => {
    const bundle = {
      'assets/app-xyz.js': { type: 'chunk' },
    } as unknown as OutputBundle;

    const plugin = swPrecachePlugin(tempDir);
    const hook = plugin.writeBundle as (options: NormalizedOutputOptions, bundle: OutputBundle) => void;
    // Pass undefined dir to exercise the fallback path
    hook({ dir: undefined } as NormalizedOutputOptions, bundle);

    // Should write to tempDir/dist (the default outDir)
    const content = readFileSync(join(tempDir, 'dist', 'sw.js'), 'utf-8');
    expect(content).toContain('__SW_PRECACHE_MANIFEST__');
    expect(content).toContain('/assets/app-xyz.js');
  });

  it('excludes bundle entries not under assets/', () => {
    const bundle = {
      'assets/index-abc.js': { type: 'chunk' },
      'index.html': { type: 'asset' },
      'robots.txt': { type: 'asset' },
    } as unknown as OutputBundle;

    callPlugin(bundle);
    const content = readFileSync(join(outDir, 'sw.js'), 'utf-8');
    const match = content.match(/const __SW_PRECACHE_MANIFEST__ = (\[.*?\]);/);
    const manifest = JSON.parse(match![1]!);
    expect(manifest).toContain('/assets/index-abc.js');
    // Non-assets/ entries should not be added (/ and /index.html come from the hardcoded list)
    expect(manifest).not.toContain('/robots.txt');
  });
});

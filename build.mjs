// Bundles main, preload and renderer with esbuild.
import { build } from 'esbuild';
import { cpSync, mkdirSync, rmSync } from 'node:fs';

const prod = process.env.NODE_ENV === 'production' || process.argv.includes('--prod');
rmSync('dist', { recursive: true, force: true });
mkdirSync('dist/renderer', { recursive: true });

const common = { bundle: true, sourcemap: !prod, minify: prod, logLevel: 'info' };

await Promise.all([
  build({ ...common, entryPoints: ['src/main/main.ts'], outfile: 'dist/main/main.js', platform: 'node', format: 'cjs', target: 'node20', external: ['electron'] }),
  build({ ...common, entryPoints: ['src/main/preload.ts'], outfile: 'dist/preload/preload.js', platform: 'node', format: 'cjs', target: 'node20', external: ['electron'] }),
  build({ ...common, entryPoints: { app: 'src/renderer/main.tsx' }, outdir: 'dist/renderer', platform: 'browser', format: 'iife', target: 'chrome120', jsx: 'automatic',
    define: { 'process.env.NODE_ENV': JSON.stringify(prod ? 'production' : 'development') } }),
]);
cpSync('src/renderer/index.html', 'dist/renderer/index.html');
cpSync('assets/logo.svg', 'dist/renderer/logo.svg');

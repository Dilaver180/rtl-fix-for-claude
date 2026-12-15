// Build the extension: node extension/build.mjs → extension/dist/ (manifest.json + content.js).
// In Chrome: chrome://extensions → Developer mode → Load unpacked → the extension/dist folder.
import { build } from 'vite';
import { copyFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, 'dist');
await build({
  configFile: false,
  logLevel: 'warn',
  build: {
    outDir, emptyOutDir: true, minify: false,
    lib: { entry: join(here, 'main.mjs'), formats: ['iife'], name: 'RtlFixExtension', fileName: () => 'content.js' },
  },
});
copyFileSync(join(here, 'manifest.json'), join(outDir, 'manifest.json'));
console.log('Built: ' + outDir);

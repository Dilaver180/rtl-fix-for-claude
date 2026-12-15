// Builds the userscript: node userscript/build.mjs -> dist-userscript/claude-rtl-fix.user.js
import { build } from 'vite';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, '..', 'dist-userscript');
await build({
  configFile: false,
  logLevel: 'warn',
  build: {
    outDir, emptyOutDir: true, minify: false,
    lib: { entry: join(here, 'main.mjs'), formats: ['iife'], name: 'ClaudeRtlFixDemo', fileName: () => 'claude-rtl-fix.user.js' },
  },
});
const header = `// ==UserScript==
// @name         Claude RTL fix — demo
// @namespace    rtl-fix-for-claude
// @version      0.3
// @description  Demo of the RTL fix (paragraph direction + isolated opposite-direction runs) on claude.ai. Changes only direction markup of finished messages; sends nothing.
// @match        https://claude.ai/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==
`;
const file = join(outDir, 'claude-rtl-fix.user.js');
writeFileSync(file, header + readFileSync(file, 'utf8'));
console.log('Built: ' + file);

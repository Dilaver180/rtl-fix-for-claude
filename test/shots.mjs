// Before/after screenshots at several widths and with two UI languages (Russian and Arabic).
// Needs the showcase server running: node node_modules/vite/bin/vite.js --port 5173
// Run from the project root: node test/shots.mjs
// Screenshots go to screenshots/ in the repository root (or SHOTS_DIR), with the check summary alongside in summary.json.
// Only invented cases and the mini chat appear in the screenshots: private real texts never do.
import { chromium } from 'playwright-core';
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const out = process.env.SHOTS_DIR || join(here, '..', 'screenshots');
const BASE = process.env.BENCH_URL || 'http://127.0.0.1:5173';
// Chromium already downloaded by Playwright (the headless-shell build: full chrome.exe may fail to launch
// with 'access denied'); if absent, whichever playwright-core finds.
const exe = join(process.env.LOCALAPPDATA || '', 'ms-playwright', 'chromium_headless_shell-1234', 'chrome-headless-shell-win64', 'chrome-headless-shell.exe');

const UIS = ['ru', 'ar'];
const CHAT_WIDTHS = [360, 520, 720];
const BENCH_WIDTHS = [1100, 640];
const CASES = ['screenshot', 'ru-pairs', 'en-paren', 'phrase', 'ru-starts-ar', 'ar-starts-en', 'ar-starts-file',
  'ar-inline-code', 'he-en', 'fa-zwnj', 'ar-numbers', 'basmala', 'code-block', 'fsi-start'];
const INVISIBLE = /[\u200E\u200F\u202A-\u202E\u2066-\u2069\u061C]/g;

mkdirSync(out, { recursive: true });
try { await fetch(BASE); } catch { console.error(`Showcase server is not responding: ${BASE}`); process.exit(1); }

const browser = await chromium.launch(existsSync(exe) ? { executablePath: exe } : {});
const report = { 'when': new Date().toISOString(), 'mini_chat': [], 'showcase': [] };
let problems = 0;

async function open(url, width) {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  return { page, errors };
}

// Mini chat: 'as now' on the left (claude.ai emulation), 'with the fix' on the right. Plus a right-to-left page
// (?page=rtl, Arabic interface): a recreation on the bench, since claude.ai has no such interface.
const CHAT_RUNS = [...UIS.flatMap(ui => CHAT_WIDTHS.map(w => ({ ui, w, rtl: false }))), ...CHAT_WIDTHS.map(w => ({ ui: 'ar', w, rtl: true }))];
for (const { ui, w, rtl } of CHAT_RUNS) {
  const { page, errors } = await open(`${BASE}/chat.html?ui=${ui}&w=${w}${rtl ? '&page=rtl' : ''}`, Math.max(2 * w + 140, 820));
  const m = await page.evaluate((inv) => {
    const fix = document.querySelector('.side[data-mode="fix"]');
    const sel = getSelection();
    let invisible = 0;
    for (const msg of fix.querySelectorAll('.msg')) { sel.selectAllChildren(msg); invisible += (sel.toString().match(new RegExp(inv, 'g')) || []).length; }
    sel.removeAllRanges();
    const overflow = [...fix.querySelectorAll('.msg p, .msg li, .msg td, .msg th')].filter(e => e.scrollWidth - e.clientWidth > 6).length;
    return { 'inserts_as_blocks': fix.querySelectorAll('bdi.bidi-block').length, 'invisible_in_copy': invisible, 'overflowing': overflow };
  }, INVISIBLE.source);
  const file = `mini-chat-${ui}${rtl ? '-rtl-page' : ''}-${w}.png`;
  await page.screenshot({ path: join(out, file), fullPage: true });
  const row = { 'file': file, ...m, 'console_errors': errors };
  if (m['invisible_in_copy'] || m['overflowing'] || errors.length) problems++;
  report['mini_chat'].push(row);
  console.log(`${file}: blocks ${m['inserts_as_blocks']}, invisible in copy ${m['invisible_in_copy']}, overflowing ${m['overflowing']}, errors ${errors.length}`);
  await page.close();
}

// Showcase: invented cases, 'first letter' (as in claude.ai) against the fix.
for (const ui of UIS) for (const w of BENCH_WIDTHS) {
  const { page, errors } = await open(`${BASE}/?only=${CASES.join(',')}&cols=auto,fix&ui=${ui}`, w);
  const stats = await page.evaluate(() => window.__bench);
  const file = `bench-${ui}-${w}.png`;
  await page.screenshot({ path: join(out, file), fullPage: true });
  const row = { 'file': file, 'cases': stats.total, 'fix_correct': `${stats.fixOk}/${stats.withExpect}`, 'first_letter_differs': stats.diff.auto, 'console_errors': errors };
  if (stats.fixOk !== stats.withExpect || errors.length) problems++;
  report['showcase'].push(row);
  console.log(`${file}: fix ${stats.fixOk}/${stats.withExpect}, «first letter» differs in ${stats.diff.auto}, errors ${errors.length}`);
  await page.close();
}

await browser.close();
writeFileSync(join(out, 'summary.json'), JSON.stringify(report, null, 1));
console.log(problems ? `\nProblems: ${problems} (see summary.json)` : '\nNo problems.');
process.exitCode = problems ? 1 : 0;

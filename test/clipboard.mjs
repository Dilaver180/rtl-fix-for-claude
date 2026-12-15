// Copying in a real browser: Ctrl+C and Ctrl+V as a person does them, and what ends up on the clipboard (12.12).
// "With the fix" is compared with "as now" (the same message without our wrappers): the plain-text clipboard must match
// character for character — whole messages, and pieces that start and end inside inserts and next to them. The formatted
// flavour (text/html) must have no invisible direction marks; what it carries along (bdi, dir, class, inline styles) is printed.
// Then pasting: into a plain field, an editable block and a ProseMirror composer — the same text as without the fix.
// Needs the bench server running (as for shots.mjs): npm run dev, port 5173.
// Run from the project root: node test/clipboard.mjs
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const BASE = process.env.BENCH_URL || 'http://127.0.0.1:5173';
const exe = join(process.env.LOCALAPPDATA || '', 'ms-playwright', 'chromium_headless_shell-1234', 'chrome-headless-shell-win64', 'chrome-headless-shell.exe');
const INVISIBLE = /[\u200E\u200F\u202A-\u202E\u2066-\u2069\u061C]/g;
const RANGES_PER_MSG = 12;

try { await fetch(BASE); } catch { console.error(`The bench server does not answer: ${BASE}`); process.exit(1); }
const browser = await chromium.launch(existsSync(exe) ? { executablePath: exe } : {});
const context = await browser.newContext({ viewport: { width: 1400, height: 900 } });
await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE });
let fails = 0, checks = 0, edgeOnly = 0;
// A piece that starts or ends on an invisible break between blocks (the end of a list, the start of a table): Chrome puts a
// line break at that edge of the copy or not, depending on what is inside the neighbouring block. The text itself is the
// same, so it is counted separately and not as a failure.
const trimBreaks = s => s.replace(/^[\r\n]+|[\r\n]+$/g, '');
const check = (name, ok, more = '') => { checks++; if (!ok) { fails++; console.log(`✗ ${name}${more}`); } };
const show = s => JSON.stringify(s.length > 160 ? s.slice(0, 160) + '…' : s);

// Select a piece of element el (selector, index) by text offsets [a, b) or all of it; press Ctrl+C; read the clipboard.
async function copy(page, sel, idx, a = null, b = null) {
  await page.evaluate(() => navigator.clipboard.writeText('\u0000'));
  await page.evaluate(([sel, idx, a, b]) => {
    const el = document.querySelectorAll(sel)[idx];
    const s = getSelection();
    s.removeAllRanges();
    if (a === null) { s.selectAllChildren(el); return; }
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const at = (off) => { let n, o = 0; while ((n = w.nextNode())) { if (o + n.length >= off) return [n, off - o]; o += n.length; } return null; };
    const r = document.createRange();
    const s0 = at(a); w.currentNode = el; const e0 = at(b);
    r.setStart(...s0); r.setEnd(...e0);
    s.addRange(r);
  }, [sel, idx, a, b]);
  await page.keyboard.press('Control+C');
  return page.evaluate(async () => {
    const out = { text: '', html: '' };
    for (const item of await navigator.clipboard.read()) {
      if (item.types.includes('text/plain')) out.text = await (await item.getType('text/plain')).text();
      if (item.types.includes('text/html')) out.html = await (await item.getType('text/html')).text();
    }
    return out;
  });
}

// Text offsets where our inserts start and end: pieces end there and one character to either side.
const edges = (page, sel, idx) => page.evaluate(([sel, idx]) => {
  const el = document.querySelectorAll(sel)[idx];
  const res = [];
  for (const b of el.querySelectorAll('bdi[data-bidi]')) {
    const r = document.createRange();
    r.setStart(el, 0); r.setEndBefore(b);
    const s = r.toString().length;
    res.push(s, s + b.textContent.length);
  }
  return res;
}, [sel, idx]);

function rangesFor(len, marks, seed) {
  let x = seed;
  const rnd = () => (x = (x * 1103515245 + 12345) % 2147483648) / 2147483648;
  const pts = new Set([0, len]);
  for (const m of marks) for (const d of [-1, 0, 1]) if (m + d >= 0 && m + d <= len) pts.add(m + d);
  const p = [...pts].sort((u, v) => u - v);
  const out = [];
  for (let i = 0; i < RANGES_PER_MSG && p.length > 1; i++) {
    const a = p[Math.floor(rnd() * p.length)], b = p[Math.floor(rnd() * p.length)];
    if (a !== b) out.push([Math.min(a, b), Math.max(a, b)]);
  }
  return out;
}

const feats = { bdi: 0, inlineBlock: 0, dirAttr: 0 };
function htmlFeatures(h) {
  feats.bdi += (h.match(/<bdi/g) || []).length;
  feats.inlineBlock += (h.match(/inline-block/g) || []).length;
  feats.dirAttr += (h.match(/\sdir="/g) || []).length;
}

// 1. Mini chat: every message whole and in pieces, right (fixed) against left (as now).
for (const [ui, rtl] of [['ru', false], ['ar', false], ['ar', true]]) {
  const page = await context.newPage();
  await page.goto(`${BASE}/chat.html?ui=${ui}${rtl ? '&page=rtl' : ''}`, { waitUntil: 'networkidle' });
  const NOW = '.side[data-mode="now"] .chat .msg', FIX = '.side[data-mode="fix"] .chat .msg';
  const n = await page.evaluate(([a, b]) => [document.querySelectorAll(a).length, document.querySelectorAll(b).length], [NOW, FIX]);
  check(`mini chat ${ui}${rtl ? ' (RTL page)' : ''}: same number of messages`, n[0] === n[1] && n[0] > 0);
  let parts = 0;
  for (let i = 0; i < n[1]; i++) {
    const tag = `mini chat ${ui}${rtl ? ' RTL' : ''}, message ${i + 1}`;
    const now = await copy(page, NOW, i), fix = await copy(page, FIX, i);
    check(`${tag}: copying worked`, now.text !== '\u0000' && fix.text !== '\u0000' && fix.text.length > 0);
    check(`${tag}: the whole copy is the same as without the fix`, fix.text === now.text, `\n  before: ${show(now.text)}\n  after:  ${show(fix.text)}`);
    check(`${tag}: no invisible characters in the clipboard HTML`, (fix.html.match(INVISIBLE) || []).length === (now.html.match(INVISIBLE) || []).length);
    htmlFeatures(fix.html);
    const len = await page.evaluate(([s, i]) => document.querySelectorAll(s)[i].textContent.length, [FIX, i]);
    const lenNow = await page.evaluate(([s, i]) => document.querySelectorAll(s)[i].textContent.length, [NOW, i]);
    if (len !== lenNow) { check(`${tag}: same text`, false); continue; }
    for (const [a, b] of rangesFor(len, await edges(page, FIX, i), 7 + i)) {
      const pn = await copy(page, NOW, i, a, b), pf = await copy(page, FIX, i, a, b);
      parts++;
      if (pf.text !== pn.text && trimBreaks(pf.text) === trimBreaks(pn.text)) { edgeOnly++; continue; }
      check(`${tag}: piece [${a}, ${b}) is the same`, pf.text === pn.text, `\n  before: ${show(pn.text)}\n  after:  ${show(pf.text)}`);
    }
  }
  console.log(`mini chat ${ui}${rtl ? ' (RTL page)' : ''}: messages ${n[1]}, pieces ${parts}`);

  // 2. Pasting the whole conversation: into a plain field, an editable block and a ProseMirror composer.
  if (!rtl) {
    await page.evaluate(() => {
      document.body.insertAdjacentHTML('beforeend', '<textarea id="t-now"></textarea><textarea id="t-fix"></textarea><div id="e-now" contenteditable></div><div id="e-fix" contenteditable></div>');
    });
    const pasteInto = async (target, from) => {
      await page.evaluate(([from]) => { const s = getSelection(); s.removeAllRanges(); s.selectAllChildren(document.querySelector(from).closest('.chat')); }, [from]);
      await page.keyboard.press('Control+C');
      await page.focus(target);
      await page.keyboard.press('Control+V');
    };
    await pasteInto('#t-now', NOW); await pasteInto('#t-fix', FIX);
    const t = await page.evaluate(() => [document.getElementById('t-now').value, document.getElementById('t-fix').value]);
    check(`paste into a plain field (${ui}): same text`, t[0] === t[1] && t[1].length > 0, `\n  before: ${show(t[0])}\n  after:  ${show(t[1])}`);
    await pasteInto('#e-now', NOW); await pasteInto('#e-fix', FIX);
    const e = await page.evaluate(() => {
      const f = document.getElementById('e-fix');
      return [document.getElementById('e-now').innerText, f.innerText, f.querySelectorAll('bdi').length, f.innerHTML.match(/inline-block/g)?.length || 0];
    });
    check(`paste into an editable block (${ui}): same text`, e[0] === e[1], `\n  before: ${show(e[0])}\n  after:  ${show(e[1])}`);
    console.log(`  in the editable block after pasting: bdi ${e[2]}, inline-block ${e[3]}`);
    // ProseMirror composer: select all, paste; the document has the same text as after pasting the "as now" copy.
    const pmPaste = async (from) => {
      await page.evaluate(([from]) => { const s = getSelection(); s.removeAllRanges(); s.selectAllChildren(document.querySelector(from).closest('.chat')); }, [from]);
      await page.keyboard.press('Control+C');
      await page.focus('.composer .pm .ProseMirror');
      await page.keyboard.press('Control+A');
      await page.keyboard.press('Control+V');
      return page.evaluate(() => window.__pm.state.doc.textBetween(0, window.__pm.state.doc.content.size, '\n'));
    };
    const pmNow = await pmPaste(NOW), pmFix = await pmPaste(FIX);
    check(`paste into the ProseMirror composer (${ui}): same text`, pmNow === pmFix && pmFix.length > 0, `\n  before: ${show(pmNow)}\n  after:  ${show(pmFix)}`);
    check(`ProseMirror composer (${ui}): no invisible characters in the document`, !(pmFix.match(INVISIBLE) || []).length);
    // Copying from the composer itself: the clipboard holds the document text, no decorations.
    await page.focus('.composer .pm .ProseMirror');
    await page.keyboard.press('Control+A');
    await page.keyboard.press('Control+C');
    const fromPm = await page.evaluate(async () => (await navigator.clipboard.readText()));
    const docText = await page.evaluate(() => window.__pm.state.doc.textBetween(0, window.__pm.state.doc.content.size, '\n\n'));
    check(`copy from the ProseMirror composer (${ui}): the document text`, fromPm.replace(/\n+/g, '\n') === docText.replace(/\n+/g, '\n'), `\n  document:  ${show(docText)}\n  clipboard: ${show(fromPm)}`);
  }
  await page.close();
}

// 3. Bench: every "fix" cell against "first letter" (as on claude.ai), whole.
for (const ui of ['ru', 'ar']) {
  const page = await context.newPage();
  await page.goto(`${BASE}/?cols=auto,fix&ui=${ui}`, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.__bench);
  const AUTO = '.cell[data-col="auto"] > :first-child', FIX = '.cell[data-col="fix"] > :first-child';
  const n = await page.evaluate(([a, b]) => [document.querySelectorAll(a).length, document.querySelectorAll(b).length], [AUTO, FIX]);
  check(`bench ${ui}: same number of cells`, n[0] === n[1] && n[0] > 0);
  let bad = 0;
  for (let i = 0; i < n[1]; i++) {
    const a = await copy(page, AUTO, i), f = await copy(page, FIX, i);
    if (f.text !== a.text) bad++;
    check(`bench ${ui}, cell ${i + 1}: copying worked`, f.text !== '\u0000' && a.text !== '\u0000');
    check(`bench ${ui}, cell ${i + 1}: same copy`, f.text === a.text, `\n  before: ${show(a.text)}\n  after:  ${show(f.text)}`);
    check(`bench ${ui}, cell ${i + 1}: as many invisible characters in the clipboard HTML`, (f.html.match(INVISIBLE) || []).length === (a.html.match(INVISIBLE) || []).length);
    htmlFeatures(f.html);
  }
  console.log(`bench ${ui}: cells ${n[1]}, differences ${bad}`);
  await page.close();
}

await browser.close();
console.log(`The "with the fix" clipboard HTML carries: bdi ${feats.bdi}, inline-block mentions ${feats.inlineBlock}, dir attributes ${feats.dirAttr}`);
console.log(`Pieces that differ only by a line break at an edge: ${edgeOnly}`);
console.log(fails ? `\nFailures: ${fails} of ${checks}` : `\nAll passed (${checks} checks).`);
process.exitCode = fails ? 1 : 0;

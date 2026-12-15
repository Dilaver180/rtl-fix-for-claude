// Showcase: every case in four columns, plus the on-screen word order measured from the browser's real layout.
import { paragraphDir, firstStrongDir, segment, toHtml, reader, withControls } from './rtl-fix.mjs';
import { GROUPS } from './cases.mjs';
import bidiFactory from 'bidi-js';
import './rtl-fix.css';
import './style.css';

const bidi = bidiFactory();

const ALL_COLS = [
  { key: 'ltr', title: 'Whole paragraph LTR', sub: 'old Desktop: LTR container' },
  { key: 'auto', title: 'First letter', sub: 'as now (claude.ai): dir from the first letter' },
  { key: 'plain', title: 'CSS plaintext', sub: 'unicode-bidi: plaintext, no JS' },
  { key: 'fix', title: 'With the fix', sub: 'majority + isolated inserts' },
  { key: 'gold', title: 'Gold', sub: 'annotated by an agent, under review' },
  // Question for the reader: the same isolated runs, with the line direction set by hand.
  { key: 'as-rtl', title: 'Option A: right to left', sub: 'inserts isolated, line RTL' },
  { key: 'as-ltr', title: 'Option B: left to right', sub: 'inserts isolated, line LTR' },
  { key: 'as-rtl-blk', title: 'Option C: right to left', sub: 'an insert never breaks, it wraps as a whole' },
  { key: 'as-rtl-line', title: 'Option D: right to left', sub: 'a long insert always gets its own line' },
  { key: 'fix-line', title: 'Fix + D', sub: 'a long insert always gets its own line' },
  { key: 'fix-blk', title: 'Fix + C', sub: 'an insert never breaks, it wraps as a whole' },
];
const DEFAULT_COLS = ['ltr', 'auto', 'plain', 'fix'];
// URL filters: ?only=id1,id2 (or ?only=uncertain for cases the gold set marks as debatable); ?cols=auto,fix,gold picks the columns.
const params = new URLSearchParams(location.search);
const ONLY_RAW = params.get('only');
const ONLY_UNCERTAIN = ONLY_RAW === 'uncertain';
const ONLY = ONLY_RAW && !ONLY_UNCERTAIN ? new Set(ONLY_RAW.split(',')) : null;
const wantCols = params.get('cols') ? params.get('cols').split(',') : DEFAULT_COLS;
const COLS = ALL_COLS.filter(c => wantCols.includes(c.key));
// Question mode (?cols=as-rtl,as-ltr): only two variants, no gold set and no labels, so nothing hints at the answer.
const ASK = COLS.some(c => c.key.startsWith('as-') || c.key.startsWith('fix-'));
if (!ASK && !COLS.some(c => c.key === 'fix')) COLS.push(ALL_COLS[3]);   // the 'fix' column is needed to compare word order
const forcedDir = col => (col.startsWith('as-rtl') ? 'rtl' : col === 'as-ltr' ? 'ltr' : null);
// 'Fix' keeps each isolate whole when lines wrap (the default); variants A and B don't.
const LONG_MODE = { 'as-rtl': null, 'as-ltr': null, 'as-rtl-blk': 'block', 'as-rtl-line': 'line', 'fix-line': 'line', 'fix-blk': 'block' };

// Reader (UI language): ?ui=ru|en|ar|he. Decides the debatable paragraphs in the 'fix' column.
const UI = params.get('ui') || 'ru';
const RD = reader(UI);
const fixDir = text => paragraphDir(text, RD.dir, null);

// Gold set: labeled for a Russian reader; for any other reader, the *-<ui>.json corrections are applied on top.
const goldFiles = { ...import.meta.glob('../test/gold-*.json', { eager: true, import: 'default' }), ...import.meta.glob('../../private/gold-harness*.json', { eager: true, import: 'default' }) };
const isOverlay = p => /-(ar|he|en|fa|ur)\.json$/.test(p);
const goldList = [
  ...Object.entries(goldFiles).filter(([p]) => !isOverlay(p)).flatMap(([, v]) => v),
  ...(UI === 'ru' ? [] : Object.entries(goldFiles).filter(([p]) => p.endsWith(`-${UI}.json`)).flatMap(([, v]) => v)),
];
const GOLD = new Map(goldList.filter(g => g && g.id && Array.isArray(g.units)).map(g => [g.id, g]));
const shown = c => (ONLY ? ONLY.has(c.id) : ONLY_UNCERTAIN ? GOLD.get(c.id)?.uncertain : true);

function goldSegments(text, g) {
  const segs = [];
  let at = 0;
  for (const u of g.units) {
    const i = text.indexOf(u.text, at);
    if (i < 0) return null;
    if (i > at) segs.push({ text: text.slice(at, i), isolate: null });
    segs.push({ text: u.text, isolate: u.dir });
    at = i + u.text.length;
  }
  if (at < text.length) segs.push({ text: text.slice(at), isolate: null });
  return segs;
}
document.documentElement.style.setProperty('--cols', COLS.length);

const RTL_CHAR = /[\p{scx=Arabic}\p{scx=Hebrew}\p{scx=Syriac}\p{scx=Thaana}\p{scx=Nko}]/u;
const HEBREW = /\p{scx=Hebrew}/u;
const TOKEN = /[\p{L}\p{M}\p{N}_]+|[^\s\p{Cf}]/gu;
const CONTROLS = { '\u2066': 'LRI', '\u2067': 'RLI', '\u2068': 'FSI', '\u2069': 'PDI', '\u200E': 'LRM', '\u200F': 'RLM', '\u061C': 'ALM', '\u200C': 'ZWNJ', '\u200D': 'ZWJ' };
const CONTROL_RE = /[\u200E\u200F\u202A-\u202E\u2066-\u2069\u061C]/g;

const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Labels for right-to-left words: A1, A2... (Arabic script), H1... (Hebrew). Shared across the whole case.
function makeLabels(text) {
  const map = new Map();
  for (const m of text.matchAll(TOKEN)) {
    const t = m[0];
    if (RTL_CHAR.test(t) && /\p{L}/u.test(t) && !map.has(t)) map.set(t, (HEBREW.test(t) ? 'H' : 'A') + (map.size + 1));
  }
  return map;
}
const label = (t, labels) => labels.get(t) ?? t;

// Logical order as a string: right-to-left words are replaced by labels, invisible characters are named.
function logical(text, labels) {
  let out = '';
  let last = 0;
  for (const m of text.matchAll(TOKEN)) {
    out += text.slice(last, m.index).replace(/[\u200E\u200F\u2066-\u2069\u061C\u200C\u200D]/g, c => `⟨${CONTROLS[c]}⟩`);
    out += label(m[0], labels);
    last = m.index + m[0].length;
  }
  out += text.slice(last).replace(/[\u200E\u200F\u2066-\u2069\u061C\u200C\u200D]/g, c => `⟨${CONTROLS[c]}⟩`);
  return out.replace(/\n/g, ' ⏎ ');
}

// Paragraph direction by rule P2 of UAX #9 (what unicode-bidi: plaintext does): the first strong letter outside isolates.
function p2Dir(text) {
  let depth = 0;
  for (const ch of text) {
    if (ch === '\u2066' || ch === '\u2067' || ch === '\u2068') { depth++; continue; }
    if (ch === '\u2069') { if (depth) depth--; continue; }
    if (depth) continue;
    if (!/\p{L}/u.test(ch)) continue;
    return RTL_CHAR.test(ch) ? 'rtl' : 'ltr';
  }
  return 'ltr';
}

function cellHtml(col, c) {
  const t = esc(c.text);
  if (c.kind === 'code') {
    if (col === 'ltr' || col === 'fix') return `<pre dir="ltr"><code>${t}</code></pre>`;
    if (col === 'auto') return `<pre dir="auto"><code>${t}</code></pre>`;
    return `<pre class="plain"><code>${t}</code></pre>`;
  }
  if (col === 'gold') {
    const g = GOLD.get(c.id);
    const segs = g && goldSegments(c.text, g);
    return segs ? toHtml(segs, g.dir) : '<p class="na">no gold annotation</p>';
  }
  if (col === 'ltr') return `<p dir="ltr">${t}</p>`;
  if (col === 'auto') return `<p dir="auto">${t}</p>`;
  if (col === 'plain') return `<p class="plain">${t}</p>`;
  const d = forcedDir(col) ?? fixDir(c.text);
  return toHtml(segment(c.text, d), d, col in LONG_MODE ? { long: LONG_MODE[col] } : {});
}

// Which brackets and quotes the browser draws mirrored (they sit on an odd Unicode Bidi level): offset -> glyph.
// Without this, "[A1]" with outer brackets and "[A1]" with brackets inside an RTL isolate look the same,
// but compare as different by character code.
function mirroredGlyphs(col, c) {
  if (c.kind === 'code') return new Map();
  let segs, dir;
  if (col.startsWith('fix') || forcedDir(col)) { dir = forcedDir(col) ?? fixDir(c.text); segs = segment(c.text, dir); }
  else if (col === 'gold') {
    const g = GOLD.get(c.id);
    segs = g && goldSegments(c.text, g);
    dir = g?.dir;
    if (!segs) return new Map();
  } else {
    segs = [{ text: c.text, isolate: null }];
    dir = col === 'ltr' ? 'ltr' : col === 'auto' ? firstStrongDir(c.text) : p2Dir(c.text);
  }
  const { str, map } = withControls(segs);
  const levels = bidi.getEmbeddingLevels(str, dir);
  const out = new Map();
  for (const [k, ch] of bidi.getMirroredCharactersMap(str, levels.levels)) if (map[k] >= 0) out.set(map[k], ch);
  return out;
}

function resolvedDir(col, el, c) {
  if (c.kind === 'code') return col === 'auto' ? getComputedStyle(el).direction : col === 'plain' ? 'per line' : 'ltr';
  if (col === 'plain') return p2Dir(c.text);
  return getComputedStyle(el).direction;
}

// On-screen word order: lines top to bottom, left to right within a line. Returns the tokens in that order.
function visualOrder(el) {
  const nodes = [];
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let pos = 0;
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    nodes.push({ n, s: pos, e: pos + n.data.length });
    pos += n.data.length;
  }
  const at = (off, isEnd) => {
    for (const x of nodes) if (off < x.e || (isEnd && off === x.e)) return [x.n, off - x.s];
    const last = nodes[nodes.length - 1];
    return [last.n, last.n.data.length];
  };
  const text = nodes.map(x => x.n.data).join('');
  const toks = [];
  let i = 0;
  for (const m of text.matchAll(TOKEN)) {
    const r = document.createRange();
    r.setStart(...at(m.index, false));
    r.setEnd(...at(m.index + m[0].length, true));
    const rect = [...r.getClientRects()].find(q => q.width > 0);
    if (rect) toks.push({ i, s: m.index, t: m[0], x: rect.left, top: rect.top, bottom: rect.bottom });
    i++;
  }
  // Same line if the word boxes overlap vertically by more than half of the smaller one
  // (Arabic and Cyrillic fonts differ in height, so their midlines do not coincide).
  toks.sort((a, b) => a.top - b.top);
  const lines = [];
  for (const t of toks) {
    const line = lines.find(l => Math.min(l.bottom, t.bottom) - Math.max(l.top, t.top) > 0.5 * Math.min(l.bottom - l.top, t.bottom - t.top));
    if (line) { line.items.push(t); line.top = Math.min(line.top, t.top); line.bottom = Math.max(line.bottom, t.bottom); }
    else lines.push({ top: t.top, bottom: t.bottom, items: [t] });
  }
  lines.sort((a, b) => a.top - b.top);
  return lines.flatMap(l => l.items.sort((a, b) => a.x - b.x));
}

// Compare what the eye sees: words by text, single marks by the glyph actually drawn.
const same = (a, b) => a.length === b.length && a.every((t, k) => t.key === b[k].key);

function badge(ok, text) {
  const cls = ok === null ? 'na' : ok ? 'ok' : 'fail';
  return `<span class="badge ${cls}">${text}</span>`;
}

function renderCase(c, stats) {
  const labels = makeLabels(c.text);
  const legend = [...labels].map(([w, l]) => `${l}=<bdi>${esc(w)}</bdi>`).join('  ');
  const d = c.kind === 'code' ? 'ltr' : fixDir(c.text);
  const ok = c.expect == null ? null : d === c.expect;
  const g = GOLD.get(c.id);
  const expectBadge = (c.expect == null ? badge(null, 'no expected direction') : badge(ok, ok ? `fix: ${d} ✓` : `fix: ${d}, expected ${c.expect}`)) +
    (g ? ` ${badge(null, g.uncertain ? 'gold: disputed' : 'gold: annotated')}` : '') +
    (g?.why ? ` <span class="why">gold: ${esc(g.why)}</span>` : '');

  const title = document.createElement('div');
  title.className = 'case-title';
  title.id = c.id;
  title.innerHTML = ASK ? `<a class="case-id" href="?only=${encodeURIComponent(c.id)}&cols=${COLS.map(x => x.key).join(',')}">${esc(c.id)}</a>` : `<a class="case-id" href="?only=${encodeURIComponent(c.id)}&cols=${COLS.map(x => x.key).join(',')}">${esc(c.id)}</a> <b>${esc(c.title)}</b>${expectBadge}
    <span class="logical">logical order: <bdi dir="ltr">${esc(logical(c.text, labels))}</bdi>${legend ? '   ·   ' + legend : ''}</span>`;

  const row = document.createElement('div');
  row.className = 'row';
  row.dataset.case = c.id;
  for (const col of COLS) {
    const cell = document.createElement('div');
    cell.className = 'cell';
    cell.dataset.col = col.key;
    cell.innerHTML = cellHtml(col.key, c) + '<div class="meta"></div>';
    row.append(cell);
  }
  app.append(title, row);

  const orders = {};
  for (const cell of row.children) {
    const col = cell.dataset.col;
    const glyphs = mirroredGlyphs(col, c);
    orders[col] = visualOrder(cell.firstElementChild).map(t => ({ ...t, key: t.t.length === 1 ? (glyphs.get(t.s) ?? t.t) : t.t }));
  }
  for (const cell of row.children) {
    const col = cell.dataset.col;
    const seq = orders[col].map(t => label(t.key, labels)).join(' ');
    const eq = orders.fix ? same(orders[col], orders.fix) : null;
    if (col in stats.diff && !eq) stats.diff[col]++;
    if (col === 'gold' && !eq) stats.goldDiff++;
    cell.dataset.sameAsFix = String(eq);
    cell.querySelector('.meta').innerHTML = ASK ? '' :
      `<span class="dir">${resolvedDir(col, cell.firstElementChild, c)}</span> · ` +
      (col === 'fix' || eq === null ? '' : eq ? '<span class="same">= fix</span> · ' : '<span class="diff">≠ fix</span> · ') +
      esc(seq);
  }
  stats.total++;
  if (ok !== null) { stats.withExpect++; if (ok) stats.fixOk++; }
}

function renderGroup(g, stats) {
  if (!g.cases.some(shown)) return;
  const h = document.createElement('div');
  h.className = 'group';
  h.innerHTML = `<h2>${esc(g.title)}</h2>${g.hint ? `<p>${esc(g.hint)}</p>` : ''}`;
  app.append(h);
  for (const c of g.cases) if (shown(c)) renderCase(c, stats);
}

// Optional private real texts (the private folder; not included in the public repository).
const privateFiles = import.meta.glob('../../private/harness-samples*.json', { eager: true, import: 'default' });
// Invented Hebrew, Persian, Urdu and Arabic cases (expected rendering: test/gold-scripts.json).
import scriptsSamples from '../test/scripts-samples.json';
function scriptsGroup() {
  return {
    title: `Hebrew, Persian, Urdu, Arabic (${scriptsSamples.length})`,
    hint: 'Invented cases; gold annotations: test/gold-scripts.json.',
    cases: scriptsSamples.map(x => ({ id: x.id, title: `${x.category} · ${x.note}`, text: x.text, expect: null })),
  };
}

function harnessGroup() {
  const items = Object.values(privateFiles).flat().filter(x => x && typeof x.text === 'string');
  if (!items.length) return null;
  return {
    title: `Private real texts (${items.length})`,
    hint: 'No expected direction: check direction and order by eye.',
    cases: items.map((x, k) => ({ id: x.id ?? `h${k}`, title: `${x.category ?? ''} · ${x.source ?? ''}${x.note ? ' · ' + x.note : ''}`, text: x.text, expect: null })),
  };
}

function ownGroup() {
  const lines = own.value.split(/\n+/).map(s => s.trim()).filter(Boolean);
  if (!lines.length) return null;
  return { title: 'Your text', cases: lines.map((text, k) => ({ id: `own${k}`, title: `Paragraph ${k + 1}`, text, expect: null })) };
}

const app = document.getElementById('app');
const own = document.getElementById('own');
document.getElementById('cols-head').innerHTML = COLS.map(c => `<div>${c.title}<small>${c.sub}</small></div>`).join('');

function render() {
  app.textContent = '';
  const stats = { total: 0, withExpect: 0, fixOk: 0, goldDiff: 0, diff: { ltr: 0, auto: 0, plain: 0 } };
  const groups = [ownGroup(), ...GROUPS, scriptsGroup(), harnessGroup()].filter(Boolean);
  for (const g of groups) renderGroup(g, stats);
  document.getElementById('summary').innerHTML = ASK ?
    `Lines: <b>${stats.total}</b>. Each is shown two ways. Arabic inserts are isolated in both: only the direction of the whole line differs.` :
    `Reader: <b>${UI}</b>. Cases: <b>${stats.total}</b>. The fix chose the expected paragraph direction in <b>${stats.fixOk}</b> of <b>${stats.withExpect}</b>. ` +
    `Word order differs from the fix: «Whole paragraph LTR» — <b>${stats.diff.ltr}</b>, «First letter» — <b>${stats.diff.auto}</b>, «CSS plaintext» — <b>${stats.diff.plain}</b>.` +
    (COLS.some(c => c.key === 'gold') ? ` The fix differs from the gold on screen: <b>${stats.goldDiff}</b>.` : '');
  window.__bench = stats;
}

// Reader switch: the same page with a different ?ui=, other parameters kept.
{
  const links = ['ru', 'en', 'ar', 'he'].map(u => {
    const p = new URLSearchParams(location.search);
    p.set('ui', u);
    return u === UI ? `<b>${u}</b>` : `<a href="?${p}">${u}</a>`;
  }).join(' · ');
  document.querySelector('.tools').insertAdjacentHTML('beforeend', `<span>Reader (UI language): ${links}</span>`);
}

own.value = localStorage.getItem('bench-own') ?? '';
let timer;
own.addEventListener('input', () => {
  localStorage.setItem('bench-own', own.value);
  clearTimeout(timer);
  timer = setTimeout(render, 300);
});

// Clipboard check: copy every 'fix' cell the way a person would and look for invisible characters.
document.getElementById('clip').addEventListener('click', () => {
  const sel = getSelection();
  let fixed = '', source = '';
  for (const cell of app.querySelectorAll('.cell[data-col="fix"]')) {
    sel.selectAllChildren(cell.firstElementChild);
    fixed += sel.toString() + '\n';
  }
  for (const g of GROUPS) for (const c of g.cases) source += c.text + '\n';
  sel.removeAllRanges();
  const n = (fixed.match(CONTROL_RE) || []).length;
  const n0 = (source.match(CONTROL_RE) || []).length;
  document.getElementById('clip-out').innerHTML =
    `Invisible characters in the copied text: <b>${n}</b> (the source texts have ${n0}: the «Workaround with control characters» cases; the fix adds none of its own if the numbers match).`;
  window.__clip = { fixed: n, source: n0 };
});

render();

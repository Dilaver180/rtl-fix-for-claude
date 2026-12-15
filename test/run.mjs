// Automated test: every case is laid out with the full Unicode Bidi algorithm (UAX #9, bidi-js) in five ways (see METHODS)
// and compared with the gold set: paragraph direction and the list of isolated runs, labeled separately (gold-*.json).
// Run from the project root: node test/run.mjs [--list] [--only id1,id2] [--set harness-2] [--ui ar] [--readers]
//   --ui ar     - reader with an Arabic UI (gold set: the base plus gold-*-ar.json corrections for debatable paragraphs)
//   --readers   - which paragraphs change direction if the reader is Arabic or Hebrew rather than Russian
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { paragraphDir, firstStrongDir, segment, reader, withControls } from '../src/rtl-fix.mjs';
import { GROUPS } from '../src/cases.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
// The folder above this copy only inside the bench project (bench/ and open/ side by side): in a standalone repository the
// test does not read other files from the folder above the clone (second review round, 12.12).
const inProject = existsSync(join(root, 'bench', 'test', 'run.mjs')) && existsSync(join(root, 'open', 'test', 'run.mjs'));
const require = createRequire(import.meta.url);
const bidi = require('bidi-js')();

const args = process.argv.slice(2);
const LIST = args.includes('--list');
const UI = args.includes('--ui') ? args[args.indexOf('--ui') + 1] : 'ru';
const RD = reader(UI);
const ONLY = (args[args.indexOf('--only') + 1] && args.includes('--only')) ? new Set(args[args.indexOf('--only') + 1].split(',')) : null;

const LRI = '\u2066', RLI = '\u2067', PDI = '\u2069';
const TOKEN = /[\p{L}\p{M}\p{N}_]+|[^\s\p{Cf}]/gu;
const RTL_CHAR = /[\p{scx=Arabic}\p{scx=Hebrew}\p{scx=Syriac}\p{scx=Thaana}\p{scx=Nko}]/u;

const readJson = p => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : []);

// String with isolates inserted, plus a map: index in the new string -> index in the original (-1: an inserted character).
const fromSegments = withControls;   // nested isolates too

// Gold isolates -> segments. Each one is looked up after the end of the previous one.
function goldSegments(text, gold) {
  const segs = [];
  let at = 0;
  for (const u of gold.units) {
    u.text = u.text.replace(/\n/g, ' ');   // the paragraph is flattened to one line as well
    const i = text.indexOf(u.text, at);
    if (i < 0) throw new Error(`insert not found: ${JSON.stringify(u.text)}`);
    if (i > at) segs.push({ text: text.slice(at, i), isolate: null });
    segs.push({ text: u.text, isolate: u.dir });
    at = i + u.text.length;
  }
  if (at < text.length) segs.push({ text: text.slice(at), isolate: null });
  return segs;
}

// On-screen order: the sequence of 'word or mark as drawn', left to right.
function visual(text, segs, dir) {
  const { str, map } = fromSegments(segs);
  const levels = bidi.getEmbeddingLevels(str, dir);
  const order = [...Array(str.length).keys()];
  for (const [s, e] of bidi.getReorderSegments(str, levels)) {
    const part = order.slice(s, e + 1).reverse();
    order.splice(s, part.length, ...part);
  }
  // We need the levels array itself, not the result object: otherwise the map is empty and brackets are not mirrored in RTL.
  const mirror = bidi.getMirroredCharactersMap(str, levels.levels);
  const tok = new Array(text.length);
  let id = 0;
  for (const m of text.matchAll(TOKEN)) { for (let k = 0; k < m[0].length; k++) tok[m.index + k] = { id, t: m[0] }; id++; }
  const out = [];
  let prev = -1;
  for (const vi of order) {
    const oi = map[vi];
    if (oi < 0 || !tok[oi]) continue;
    const t = tok[oi];
    if (t.id === prev) continue;
    prev = t.id;
    out.push(t.t.length === 1 && mirror.has(vi) ? mirror.get(vi) : t.t);
  }
  return out;
}

// Direction by rule P2 (unicode-bidi: plaintext): the first strong letter outside isolates.
function p2Dir(text) {
  let depth = 0;
  for (const ch of text) {
    if (ch === '\u2066' || ch === '\u2067' || ch === '\u2068') { depth++; continue; }
    if (ch === '\u2069') { if (depth) depth--; continue; }
    if (depth) continue;
    if (ch === '\u200E') return 'ltr';
    if (ch === '\u200F' || ch === '\u061C') return 'rtl';
    if (/\p{L}/u.test(ch)) return RTL_CHAR.test(ch) ? 'rtl' : 'ltr';
  }
  return 'ltr';
}

// Labels instead of right-to-left words, so the output reads in a terminal.
function labeler() {
  const m = new Map();
  return t => (RTL_CHAR.test(t) && /\p{L}/u.test(t) ? (m.has(t) ? m.get(t) : (m.set(t, (/\p{scx=Hebrew}/u.test(t) ? 'H' : 'A') + (m.size + 1)), m.get(t))) : t);
}

// Samples: invented cases plus any private/harness-samples*.json (private real texts, if present); harness is the set the fix was tuned on, harness-3 is the held-out control set.
const privDir = process.env.RTL_PRIVATE || (inProject ? join(root, 'private') : '');
const privFiles = privDir && existsSync(privDir) ? readdirSync(privDir) : [];
const cases = [
  ...GROUPS.flatMap(g => g.cases).filter(c => c.kind !== 'code').map(c => ({ ...c, set: 'cases' })),
  ...readJson(join(here, 'scripts-samples.json')).map(c => ({ ...c, set: 'scripts' })),
  ...readJson(join(here, 'twins-samples.json')).map(c => ({ ...c, set: 'twins' })),
  ...privFiles.filter(f => /^harness-samples(-\d+)?\.json$/.test(f)).sort().flatMap(f =>
    readJson(join(privDir, f)).map(c => ({ ...c, set: f.replace('harness-samples', 'harness').replace('.json', '') }))),
];
const extraGold = args.includes('--gold') ? readJson(args[args.indexOf('--gold') + 1]) : [];
// The gold set is labeled for a Russian reader. For another reader, gold-*-<ui>.json corrections are applied on top
// (only the debatable paragraphs, where the direction depends on who is reading).
const uiGoldRe = new RegExp('^gold-harness(-\\d+)?-' + UI + '\\.json$');
// A reader overlay replaces the whole entry, but the base gold's not_chat mark is kept. not_chat marks a line that never
// appears on a chat screen (a raw table row «| … |», internal markup): its numbers are shown separately, not hidden.
const gold = new Map();
for (const g of [
  ...readJson(join(here, 'gold-cases.json')),
  ...readJson(join(here, 'gold-scripts.json')),
  ...readJson(join(here, 'gold-twins.json')),
  ...privFiles.filter(f => /^gold-harness(-\d+)?\.json$/.test(f)).flatMap(f => readJson(join(privDir, f))),
  ...(UI === 'ru' ? [] : [...readJson(join(here, 'gold-cases-' + UI + '.json')), ...readJson(join(here, 'gold-scripts-' + UI + '.json')), ...privFiles.filter(f => uiGoldRe.test(f)).flatMap(f => readJson(join(privDir, f)))]),
  ...extraGold,
]) gold.set(g.id, { not_chat: gold.get(g.id)?.not_chat, ...g });
// --ctx: list the misses of the "fix + neighbours" method (as in a chat) instead of the single-paragraph one.
const FAILK = args.includes('--ctx') ? 'ctx' : 'fix';
const SET = args.includes('--set') ? args[args.indexOf('--set') + 1] : null;

// 'Neighbors' context: the direction of adjacent lines in the same file (±8 lines, excluding the sample itself),
// like neighboring blocks in a chat. Only real texts with source and line fields have it.
// Folder with the source files of the private texts (for neighboring lines): the RTL_HARNESS variable or private/harness-path.txt.
const HARNESS = process.env.RTL_HARNESS || (privDir && existsSync(join(privDir, 'harness-path.txt')) ? readFileSync(join(privDir, 'harness-path.txt'), 'utf8').trim() : '');
const fileCache = new Map();
function neighborDir(c) {
  if (!HARNESS || !c.source || !c.line) return null;
  const p = HARNESS + c.source;
  if (!fileCache.has(p)) fileCache.set(p, existsSync(p) ? readFileSync(p, 'utf8').split('\n') : null);
  const lines = fileCache.get(p);
  if (!lines) return null;
  const span = c.text.split('\n').length;
  const around = [...lines.slice(Math.max(0, c.line - 9), c.line - 1), ...lines.slice(c.line - 1 + span, c.line - 1 + span + 8)].join('\n');
  return /\p{L}/u.test(around) ? paragraphDir(around, RD.dir, null) : null;
}

const METHODS = {
  ltr: text => ({ dir: 'ltr', segs: [{ text, isolate: null }] }),
  auto: text => ({ dir: firstStrongDir(text), segs: [{ text, isolate: null }] }),
  plain: text => ({ dir: p2Dir(text), segs: [{ text, isolate: null }] }),
  fix: text => { const d = paragraphDir(text, RD.dir, null); return { dir: d, segs: segment(text, d) }; },
  ctx: (text, c) => { const d = paragraphDir(text, RD, neighborDir(c)); return { dir: d, segs: segment(text, d) }; },
};

// --readers mode: which paragraphs change direction depending on the reader ('fix' only, no gold set).
if (args.includes('--readers')) {
  const others = ['ar', 'he'];
  const rows = [];
  for (const c of cases) {
    if (SET && c.set !== SET) continue;
    const text = c.text.replace(/\n/g, ' ');
    const ru = paragraphDir(text, 'ltr', null);
    const alt = Object.fromEntries(others.map(u => [u, paragraphDir(text, reader(u).dir, null)]));
    if (others.some(u => alt[u] !== ru)) rows.push({ c, ru, alt });
  }
  console.log(`Paragraphs whose direction depends on the reader: ${rows.length} of ${cases.filter(c => !SET || c.set === SET).length}`);
  for (const { c, ru, alt } of rows) {
    const L = labeler();
    const short = [...c.text.replace(/\n/g, ' ').matchAll(TOKEN)].map(m => L(m[0])).join(' ').slice(0, 110);
    console.log(`- ${c.id}: ru=${ru} ar=${alt.ar} he=${alt.he} · ${short}`);
  }
  process.exit(0);
}

// A gold entry may carry alts: renderings a reader accepts just as well. Then a set gets three order figures:
// strict (the gold only), with equivalent variants (the gold or an alt), and without disputed lines (with variants).
const newScore = () => { const s = { total: 0, uncertain: 0, notChat: 0, firm: 0, alts: 0 }; for (const k of Object.keys(METHODS)) s[k] = { dir: 0, order: 0, eq: 0, firm: 0 }; return s; };
const score = newScore(), inChat = newScore(), offChat = newScore();
const bySet = new Map();
const fails = [];

for (const c of cases) {
  if (ONLY && !ONLY.has(c.id)) continue;
  if (SET && c.set !== SET) continue;
  const g = gold.get(c.id);
  if (!g) continue;
  const text = c.text.replace(/\n/g, ' ');
  let want, wants;
  try { want = visual(text, goldSegments(text, g), g.dir); wants = [want, ...(g.alts || []).map(a => visual(text, goldSegments(text, a), a.dir))]; } catch (e) { console.log(`! ${c.id}: gold annotation did not apply — ${e.message}`); continue; }
  if (!bySet.has(c.set)) bySet.set(c.set, newScore());
  const scopes = [score, bySet.get(c.set), g.not_chat ? offChat : inChat];
  for (const s of scopes) { s.total++; if (g.uncertain) s.uncertain++; else s.firm++; if (g.not_chat) s.notChat++; if (g.alts) s.alts++; }
  const res = {};
  for (const [k, fn] of Object.entries(METHODS)) {
    const r = fn(text, c);
    const got = visual(text, r.segs, r.dir);
    const okDir = r.dir === g.dir, okOrder = got.join('\u0001') === want.join('\u0001');
    const okEq = wants.some(w => got.join('\u0001') === w.join('\u0001'));
    for (const s of scopes) { if (okDir) s[k].dir++; if (okOrder) s[k].order++; if (okEq) s[k].eq++; if (okEq && !g.uncertain) s[k].firm++; }
    res[k] = { okDir, okOrder, dir: r.dir, got };
  }
  if (!res[FAILK].okDir || !res[FAILK].okOrder) fails.push({ c, g, want, res });
}

const NAMES = [["ltr", "paragraph LTR"], ["auto", "first letter"], ["plain", "CSS plaintext"], ["fix", "with the fix"], ["ctx", "fix + neighbours"]];
const SET_NAMES = { scripts: 'Hebrew, Persian, Urdu, Arabic (invented, 12.12)', twins: 'twins: native marks vs Latin ones (invented, 12.12; honest measurement)', cases: 'invented cases', harness: 'Harness, used for tuning', 'harness-2': 'Harness-2, second set (tuned on it 12.12; honest figure 36/40)', 'harness-3': 'Harness-3, third set (honest: 38/40 and 37/40 before fixes based on it, 12.12)', 'harness-4': 'Harness-4, fourth set (honest: 38/40 and 31/40 before fixes based on it, 12.12)', 'harness-5': 'Harness-5, fifth set (honest measurement 13.12, in chat strict 36/38 and 33/38, with equivalent variants 37/38 and 34/38)' };
function table(s, title) {
  console.log(`\n${title}: ${s.total} cases with gold annotations (disputed: ${s.uncertain}${s.notChat && s.notChat < s.total ? `, not chat: ${s.notChat}` : ''})`);
  console.log('  Method           direction     on-screen order');
  for (const [k, name] of NAMES) console.log(`  ${name.padEnd(17)}${`${s[k].dir}/${s.total}`.padEnd(14)}${s[k].order}/${s.total}`);
  if (s.alts) for (const [k, name] of NAMES.filter(n => n[0] === 'fix' || n[0] === 'ctx')) console.log(`  ${name}, order: strict ${s[k].order}/${s.total} · with equivalent variants ${s[k].eq}/${s.total} · without disputed (with variants) ${s[k].firm}/${s.firm}`);
}
// Three totals: what a person sees in a chat; lines that never appear in a chat; everything together.
if (offChat.total) {
  table(inChat, 'In chat');
  table(offChat, 'Not chat (raw table rows «| … |» and internal markup: a chat screen never shows such lines)');
}
table(score, offChat.total ? 'All together' : 'Total');
if (bySet.size > 1) for (const [set, s] of bySet) table(s, SET_NAMES[set] ?? set);
// Exit code: failure if the fix got a public set wrong (invented cases, scripts, twins) outside the disputed ones — npm test
// must turn red when something breaks. The private samples are a measurement, not a check.
const PUBLIC_SETS = new Set(['cases', 'scripts', 'twins']);
const brokenPublic = fails.filter(f => PUBLIC_SETS.has(f.c.set) && !f.g.uncertain);
if (!cases.some(c => /^harness/.test(c.set))) console.log('\n' + 'Private samples (private/harness-samples*.json) not found: only the public sets are measured.');
if (fails.length) {
  console.log(`\n${FAILK === 'ctx' ? 'Fix + neighbours' : 'Fix'} was wrong in ${fails.length}:`);
  for (const f of fails) {
    const L = labeler();
    console.log(`- ${f.c.id}${f.g.uncertain ? ' (disputed)' : ''}${f.g.not_chat ? ' (not chat)' : ''}: direction ${f.res[FAILK].dir}${f.res[FAILK].okDir ? '' : `, expected ${f.g.dir}`}${f.res[FAILK].okOrder ? '' : ', wrong order'}`);
    if (LIST) {
      console.log(`    gold: ${f.want.map(L).join(' ')}`);
      console.log(`    got:  ${f.res[FAILK].got.map(L).join(' ')}`);
      console.log(`    why the gold is so: ${f.g.why}`);
    }
  }
}
if (brokenPublic.length) { console.log(`\nPublic sets: errors outside the disputed cases — ${brokenPublic.length}.`); process.exitCode = 1; }

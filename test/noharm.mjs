// "Do no harm": the rehype-bidi plugin over a large markdown corpus.
// 1. Remove our wrappers (bdi data-bidi, span.bidi-tail) and the dir attributes and the markup is identical to the
//    output without the plugin: every character, link, code span and attribute is in place.
// 2. A document with no RTL characters: in every block the characters appear on screen in the order they were written
//    (for any interface language; computed with the Unicode algorithm via bidi-js); with a left-to-right interface
//    nothing at all is added except dir="ltr".
// 3. A second pass changes nothing (the extension re-processes the page after a re-render).
// Corpus: READMEs from node_modules (English), the .md files next to this copy and one level up, every test set, the
// mini chat. Run from the project folder: node test/noharm.mjs [--verbose]
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkRehype from 'remark-rehype';
import rehypeBidi from '../src/rehype-bidi.mjs';
import { MESSAGES } from '../src/chat-content.mjs';
import { GROUPS } from '../src/cases.mjs';
import { createRequire } from 'node:module';
const bidi = createRequire(import.meta.url)('bidi-js')();

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
// The folder above this copy only inside the bench project (bench/ and open/ side by side): in a standalone repository the
// test does not read other files from the folder above the clone (second review round, 12.12).
const inProject = existsSync(join(root, 'bench', 'test', 'run.mjs')) && existsSync(join(root, 'open', 'test', 'run.mjs'));
const VERBOSE = process.argv.includes('--verbose');
const RTL = /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/u;
const readJson = p => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : []);

// Corpus
const docs = [];
function walk(dir, depth) {
  if (depth > 4) return;
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    let st; try { st = statSync(p); } catch { continue; }
    if (st.isDirectory()) { if (!/^(test|tests|\.bin)$/.test(name)) walk(p, depth + 1); }
    else if (/^readme\.md$/i.test(name)) docs.push({ name: relative(root, p), md: readFileSync(p, 'utf8') });
  }
}
walk(join(here, '..', 'node_modules'), 0);
// .md files in this copy's root (the READMEs) and one level up.
for (const dir of [join(here, '..'), ...(inProject ? [root] : [])]) for (const f of readdirSync(dir)) if (f.endsWith('.md') && statSync(join(dir, f)).isFile()) docs.push({ name: relative(root, join(dir, f)) || f, md: readFileSync(join(dir, f), 'utf8') });
for (const m of MESSAGES) docs.push({ name: 'mini-chat/' + m.role, md: m.text });
for (const f of existsSync(join(here, '..', 'demo')) ? readdirSync(join(here, '..', 'demo')).filter(f => f.endsWith('.txt')) : []) docs.push({ name: 'demo/' + f, md: readFileSync(join(here, '..', 'demo', f), 'utf8') });
const lines = [
  ...GROUPS.flatMap(g => g.cases).map(c => c.text),
  ...readJson(join(here, 'scripts-samples.json')).map(c => c.text),
  ...readJson(join(here, 'twins-samples.json')).map(c => c.text),
  ...(existsSync(join(root, 'private')) ? readdirSync(join(root, 'private')).filter(f => /^harness-samples(-\d+)?\.json$/.test(f)).flatMap(f => readJson(join(root, 'private', f)).map(c => c.text)) : []),
];
// Test sets: each case as its own paragraph, and all of them as one message (neighbours affect each other).
lines.forEach((t, i) => docs.push({ name: 'case ' + i, md: t }));
docs.push({ name: 'all cases as one message', md: lines.join('\n\n') });

const toHast = md => unified().use(remarkParse).use(remarkGfm).use(remarkRehype).runSync(unified().use(remarkParse).use(remarkGfm).parse(md));
const isOurs = n => n.type === 'element' && ((n.tagName === 'bdi' && n.properties?.dataBidi === 'iso') || (n.tagName === 'span' && (n.properties?.className || []).includes('bidi-tail')));

// Normal form: our wrappers unwrapped, dir removed, adjacent text merged, positions dropped.
function norm(node) {
  if (node.type === 'text') return [{ t: 'text', v: node.value }];
  if (node.type === 'element') {
    const kids = mergeText(node.children.flatMap(norm));
    if (isOurs(node)) return kids;
    const { dir, ...props } = node.properties || {};
    return [{ t: node.tagName, p: props, c: kids }];
  }
  if (node.type === 'root') return [{ t: 'root', c: mergeText(node.children.flatMap(norm)) }];
  return [{ t: node.type, v: node.value }];
}
// Merge adjacent text; also merge adjacent halves of one formatting element (the plugin cuts bold text or a link at an
// insert boundary: same tag, same properties, no id on the second): on screen it is the same element.
const HALVES = new Set(['a', 'strong', 'em', 'b', 'i', 'u', 's', 'del', 'ins', 'mark', 'small', 'span']);
function mergeText(list) {
  const out = [];
  for (const n of list) {
    const last = out[out.length - 1];
    if (n.t === 'text' && last && last.t === 'text') last.v += n.v;
    else if (last && HALVES.has(n.t) && n.t === last.t && !('id' in n.p) && JSON.stringify((({ id, ...p }) => p)(last.p)) === JSON.stringify(n.p)) last.c = mergeText([...last.c, ...n.c]);
    else out.push({ ...n });
  }
  return out;
}
const strip = n => JSON.stringify(n, (k, v) => (k === 'position' ? undefined : v));
function added(node, acc = { ours: 0, rtlDir: 0 }) {
  if (node.type === 'element') { if (isOurs(node)) acc.ours++; if (node.properties?.dir === 'rtl') acc.rtlDir++; }
  for (const c of node.children || []) added(c, acc);
  return acc;
}
// On-screen order inside a block: elements with dir (bdi, code) are isolates; the paragraph direction is the block's dir.
const BLOCK = new Set(['p', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'td', 'th', 'dt', 'dd', 'figcaption']);
const NESTED = new Set(['p', 'ul', 'ol', 'pre', 'table', 'blockquote', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'dl']);
function inline(node) {
  if (node.type === 'text') return node.value;
  if (node.type !== 'element' || NESTED.has(node.tagName)) return '';
  const inner = node.children.map(inline).join('');
  const d = node.properties?.dir;
  return d ? (d === 'rtl' ? '\u2067' : '\u2066') + inner + '\u2069' : inner;
}
function orderBroken(node, dir = 'ltr', acc = []) {
  if (node.type !== 'element' && node.type !== 'root') return acc;
  const d = node.properties?.dir || dir;
  if (node.type === 'element' && BLOCK.has(node.tagName)) {
    const str = node.children.map(inline).join('');
    if (/\S/.test(str)) {
      const levels = bidi.getEmbeddingLevels(str, d);
      const order = [...Array(str.length).keys()];
      for (const [a, b] of bidi.getReorderSegments(str, levels)) order.splice(a, b - a + 1, ...order.slice(a, b + 1).reverse());
      const seen = order.filter(i => !/[\s\u2066-\u2069]/.test(str[i]));
      if (seen.some((v, k) => k && v < seen[k - 1])) acc.push(str.replace(/[\u2066-\u2069]/g, '').slice(0, 60));
    }
  }
  for (const c of node.children || []) orderBroken(c, d, acc);
  return acc;
}
function firstDiff(a, b) { for (let i = 0; i < Math.max(a.length, b.length); i++) if (a[i] !== b[i]) return `…${a.slice(Math.max(0, i - 60), i + 60)}…\n      after: …${b.slice(Math.max(0, i - 60), i + 60)}…`; return ''; }

const fails = { text: [], noMix: [], twice: [] };
let runs = 0, noMixDocs = 0;
for (const d of docs) {
  // "No RTL" means no character of class R, AL or AN (Arabic ؟ ؛ and Arabic digits steer the text too), not just no letters.
  const hasRtl = RTL.test(d.md) || [...d.md].some(c => /^(R|AL|AN)$/.test(bidi.getBidiCharTypeName(c)));
  if (!hasRtl) noMixDocs++;
  for (const ui of ['en', 'ru', 'ar']) {
    runs++;
    const bare = toHast(d.md);
    const fixed = structuredClone(bare);
    rehypeBidi({ ui })(fixed);
    const a = strip(norm(bare)), b = strip(norm(fixed));
    if (a !== b) fails.text.push(`${d.name} [${ui}]: ${firstDiff(a, b)}`);
    if (!hasRtl) {
      const broken = orderBroken(fixed);
      if (broken.length) fails.noMix.push(`${d.name} [${ui}]: characters out of order: «${broken[0]}»`);
      const x = added(fixed);
      if (ui !== 'ar' && (x.ours || x.rtlDir)) fails.noMix.push(`${d.name} [${ui}]: wrappers ${x.ours}, dir=rtl ${x.rtlDir}`);
    }
    const again = structuredClone(fixed);
    rehypeBidi({ ui })(again);
    const f1 = strip(fixed), f2 = strip(again);
    if (f1 !== f2) fails.twice.push(`${d.name} [${ui}]: ${firstDiff(f1, f2)}`);
  }
}

const show = (title, list) => {
  console.log(`${list.length ? '✗' : '✓'} ${title}${list.length ? `: ${list.length}` : ''}`);
  for (const f of list.slice(0, VERBOSE ? 50 : 5)) console.log('    ' + f);
};
console.log(`Documents: ${docs.length} (without RTL letters: ${noMixDocs}), runs (× 3 UI languages): ${runs}`);
show('text, links, code and attributes are the same as without the plugin', fails.text);
show('document without RTL letters: characters in the order written; with a left-to-right UI nothing is added', fails.noMix);
show('a second pass changes nothing', fails.twice);
const total = fails.text.length + fails.noMix.length + fails.twice.length;
console.log(total ? `\nFailures: ${total}` : '\nAll passed.');
process.exitCode = total ? 1 : 0;

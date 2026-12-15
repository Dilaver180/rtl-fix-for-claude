// rehype-bidi — a unified/rehype plugin that sets text direction in rendered markdown.
// It works on the HAST tree at render time instead of patching the DOM after React.
//
// What it does:
//  - Each block (paragraph, list item, heading, table cell) gets its own dir from its frame (paragraphDir).
//  - A list gets the majority dir of its items; each item keeps its own dir (so its marker is on its own side).
//  - A table gets the majority dir of its header cells; cells keep their own dir.
//  - A blockquote gets its dir from all of its text taken together; the blocks inside keep their own.
//  - Opposite-direction runs go into <bdi dir>, with no invisible characters added to the text.
//  - Each top-level isolate stays whole when lines wrap (class="bidi-block"); punctuation right after it goes into <span class="bidi-tail"> (CSS: rtl-fix.css).
//  - Inline code gets dir="ltr"; code blocks are always dir="ltr".
//  - While a reply is streaming, a block's direction is locked once settled (the lock option).
import { paragraphDir, segment, reader, isolateRanges, rtlRunsIn, readerLine, clearDir } from './rtl-fix.mjs';

const BLOCKS = new Set(['p', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'td', 'th', 'dt', 'dd', 'figcaption', 'summary']);
const NESTED_BLOCKS = new Set(['p', 'ul', 'ol', 'pre', 'table', 'blockquote', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'dl']);
// Inline elements that never vote and are never split: their text counts as a single neutral character.
// button, select, textarea: one neutral object, as the browser treats them (a footnote button inside a phrase does not cut it).
const OPAQUE = new Set(['code', 'kbd', 'samp', 'math', 'svg', 'img', 'input', 'bdi', 'bdo', 'button', 'select', 'textarea']);
// Inline formatting that can be cut into two halves with the same properties: an insert that starts or ends inside
// such an element would otherwise be split into two <bdi>s, and they would show in reverse order ("**A3 React** Native"
// → "Native React"). No q (its CSS quotes would double) and no elements with their own dir.
const SPLITTABLE = new Set(['a', 'strong', 'em', 'b', 'i', 'u', 's', 'del', 'ins', 'mark', 'small', 'span']);
const OBJ = '￼';   // OBJECT REPLACEMENT CHARACTER: bidi class ON (neutral), which is how an isolate looks to its neighbours

const isEl = n => n && n.type === 'element';
const tag = n => (isEl(n) ? n.tagName : '');
const ours = n => isEl(n) && n.properties && n.properties.dataBidi === 'iso';
// An indivisible inline element: code, an image, a KaTeX formula (its visible spans are not paragraph text).
const opaque = n => isEl(n) && !ours(n) && (OPAQUE.has(n.tagName) || ((n.properties && n.properties.className) || []).some(k => k === 'katex' || k === 'katex-display'));

// Unwrap our own wrappers from a previous pass (bdi data-bidi, span.bidi-tail) and merge adjacent text: a second pass
// re-marks the text instead of nesting wrappers inside wrappers (the extension re-processes the page after re-renders).
function unwrapOurs(node) {
  if (!node.children) return;
  const out = [];
  for (const ch of node.children) {
    unwrapOurs(ch);
    const wrapper = ours(ch) || (tag(ch) === 'span' && (ch.properties.className || []).includes('bidi-tail'));
    for (const k of wrapper ? ch.children : [ch]) {
      const last = out[out.length - 1];
      if (k.type === 'text' && last && last.type === 'text') out[out.length - 1] = { ...last, value: last.value + k.value };
      else out.push(k);
    }
  }
  node.children = out;
}

/**
 * @param {object} [options]
 * @param {string} [options.ui='en'] UI language (ru, en, ar, fa, ur, he), i.e. the reader. Its direction settles
 *   ambiguous blocks such as glossary lines (where two languages sit side by side, the reader's order wins)
 * @param {'ltr'|'rtl'} [options.fallback] default direction; if not set, the UI language's direction
 * @param {Map<string,'ltr'|'rtl'>} [options.lock] remembers block directions across re-renders while streaming
 * @param {number} [options.lockAfter=24] how many letters a block needs before its direction is locked
 * @param {boolean} [options.blocks=true] keep each isolate whole when lines wrap (needs rtl-fix.css)
 */
export default function rehypeBidi(options = {}) {
  const rd = reader(options.ui ?? 'en');
  // fallback changes only the default direction; the reader's script (the dictionary-line rule) stays.
  // other: a reader of the other direction, without a script — to tell whether the reader's rule decided a block.
  const base = options.fallback ?? rd.dir;
  const dirOf = (text, ctx, other) => paragraphDir(text, other ? { dir: base === 'rtl' ? 'ltr' : 'rtl' } : options.fallback ? { ...rd, dir: options.fallback } : rd, ctx);
  const lock = options.lock ?? null;
  const lockAfter = options.lockAfter ?? 24;
  const blocks = options.blocks ?? true;

  return (tree) => {
    LEN = new WeakMap();   // lengths afresh for every pass
    unwrapOurs(tree);
    const all = inlineText(tree, true);
    const rootDir = dirOf(all, null);
    container(tree, rootDir, '');
  };

  // A block container: the root, a div, a blockquote, or an li with nested blocks.
  function container(node, ctx, path) {
    let prev = ctx;
    (node.children || []).forEach((ch, i) => {
      if (!isEl(ch)) return;
      const p = `${path}/${i}`;
      const t = ch.tagName;
      if (t === 'pre') { setDir(ch, 'ltr'); for (const c of ch.children || []) if (tag(c) === 'code') isolateInCode(c); return; }
      if (t === 'code') { setDir(ch, 'ltr'); isolateInCode(ch); return; }
      if (t === 'hr') { prev = null; return; }   // a rule starts a new section: the block above is no longer a hint
      // A heading opens a section, so its hint is the block below it (that block's own direction), not the one above.
      if (/^h[1-6]$/.test(t)) { const nx = nextBlockDir(node.children, i); prev = block(ch, nx ?? prev, p); return; }
      // A block whose direction the reader decided (a dictionary line or a list of them) is no hint for its neighbours: for an
      // Arabic reader the list «A1 — «people»» runs right to left, and the English item «First fix «A1» → «A2» (p. 338).»
      // after it went the same way, its arrow pointing backwards (seen on the mini chat).
      // Only when the reader's rule changed the direction, i.e. a reader of the other direction would get another one: an Arabic
      // list «React: A1 A2 A3» is Arabic by its own letters and stays a hint.
      const own = (n, d) => { const x0 = inlineText(n, false), x = /\p{L}/u.test(x0) ? x0 : inlineText(n, true); return readerLine(x) && dirOf(x, prev, true) !== d; };
      // Only a block with a clear direction of its own is a hint for the next one (clearDir): a doubtful block keeps the hint it got.
      if (BLOCKS.has(t)) { const d = block(ch, prev, p); if (!own(ch, d) && sure(ch, d)) prev = d; return; }
      if (t === 'ul' || t === 'ol') {
        const d = list(ch, prev, p), items = (ch.children || []).filter(li => tag(li) === 'li');
        if (!items.length || !items.every(li => own(li, (li.properties || {}).dir))) prev = d;
        return;
      }
      if (t === 'table') { prev = table(ch, prev, p); return; }
      if (t === 'blockquote') { prev = quote(ch, prev, p); return; }
      container(ch, prev, p);
    });
    return prev;
  }

  // A block's direction is passed on as a hint only when the block is clear about it by itself; with no hint so far it starts one.
  function sure(el, d) {
    const x0 = inlineText(el, false), x = /\p{L}/u.test(x0) ? x0 : inlineText(el, true);
    return clearDir(x, options.fallback ? { ...rd, dir: options.fallback } : rd) && dirOf(x, null) === d;
  }

  // For a heading: the own direction of the next block with text, ignoring hints from neighbours.
  function nextBlockDir(kids, i) {
    for (let j = i + 1; j < kids.length; j++) {
      const k = kids[j];
      if (!isEl(k) || k.tagName === 'hr' || /^h[1-6]$/.test(k.tagName)) return null;
      const text = inlineText(k, true);
      if (/\p{L}/u.test(text)) return dirOf(text, null);
    }
    return null;
  }

  // A text block: direction from its frame, opposite-direction runs wrapped in <bdi>.
  function block(el, ctx, path) {
    const text = inlineText(el, false);
    // Loose list item: all its text is in a nested <p>, so the item's direction comes from there.
    const own = /\p{L}/u.test(text) ? text : inlineText(el, true);
    let dir = dirOf(own, ctx);   // context: the neighbouring block or the whole message
    markCode(el);
    if (lock) {
      const letters = (text.match(/\p{L}/gu) || []).length;
      if (lock.has(path)) dir = lock.get(path);
      else if (letters >= lockAfter) lock.set(path, dir);
    }
    setDir(el, dir);
    // Isolates, nested ones included (a Russian phrase with its own Arabic word inside an Arabic line).
    const iso = isolateRanges(segment(text, dir)).filter(r => !/^￼+$/.test(text.slice(r.s, r.e)));
    // An insert with a line break inside (<br>, a newline in a user message) gets no inline-block: such a box sits on its last line,
    // and the frame's words would move there.
    // An insert across the edge of an element that cannot be cut (a chip with role or tabindex, its own dir, q, sup) is left as it
    // is, as on claude.ai today: its two halves in separate <bdi>s showed in reversed order.
    for (const r of iso.reverse()) if (!crossesUncut(el, 0, r)) wrap(el, 0, blocks && r.top && !text.slice(r.s, r.e).includes('\n') ? { ...r, cls: 'bidi-block' } : r);
    if (blocks) tailPunct(el);
    // Nested blocks (li > p, li > ul) get their own direction, with this block as context.
    (el.children || []).forEach((ch, i) => {
      if (!isEl(ch) || !NESTED_BLOCKS.has(ch.tagName)) return;
      container({ children: [ch] }, dir, `${path}/${i}`);
    });
    return dir;
  }

  function list(el, ctx, path) {
    const dirs = [];
    (el.children || []).forEach((li, i) => { if (tag(li) === 'li') dirs.push(block(li, ctx, `${path}/${i}`)); });
    const dir = majority(dirs, ctx);
    setDir(el, dir);
    return dir;
  }

  function table(el, ctx, path) {
    const head = [], all = [];
    const walk = (n, p, inHead) => (n.children || []).forEach((ch, i) => {
      if (!isEl(ch)) return;
      const q = `${p}/${i}`;
      if (ch.tagName === 'th' || ch.tagName === 'td') {
        const d = block(ch, ctx, q);
        all.push(d);
        if (inHead || ch.tagName === 'th') head.push(d);
      } else walk(ch, q, inHead || ch.tagName === 'thead');
    });
    walk(el, path, false);
    const dir = majority(head.length ? head : all, ctx);
    setDir(el, dir);
    return dir;
  }

  function quote(el, ctx, path) {
    const text = inlineText(el, true);
    const dir = dirOf(text, ctx);
    setDir(el, dir);
    container(el, dir, path);
    return dir;
  }
}

// Inline code, keys and sample output inside a block are always LTR isolates.
function markCode(el) {
  for (const ch of el.children || []) {
    if (!isEl(ch) || NESTED_BLOCKS.has(ch.tagName)) continue;
    if (ch.tagName === 'code' || ch.tagName === 'kbd' || ch.tagName === 'samp') { setDir(ch, 'ltr'); isolateInCode(ch); }
    else markCode(ch);
  }
}

// Code stays LTR, but Arabic and Hebrew pieces in it (string literals, comments) are isolated;
// otherwise `replace("الناش", "الناس")` shows the two strings swapped. Done per line, so code lines never merge.
function isolateInCode(code) {
  const text = codeText(code);
  const ranges = [];
  let lineStart = 0, labels = 0;
  const ctlTotal = (text.match(/[\u202A-\u202E\u2066-\u2069]/gu) || []).length;
  for (const line of text.split('\n')) {
    let pos = lineStart;
    // Only the RTL runs: quotes, «\n» and brackets stay with the code. The whole-quote rule turned «"A1\n"» into «n\» here
    // and, with an escaped quote, swallowed the code between two strings (found in a security review).
    // An explicit embedding, override or isolate character in code goes into its own isolate with a visible label (bdi.bidi-ctrl,
    // rtl-fix.css): it cannot reorder the code around it, so the code shows as written, as GitHub and VS Code do.
    // The character itself stays in the text and in a copy.
    // At most 200 labels per code element: each costs a pass over it, and thousands stalled the page.
    // Past the 200th, one label «+N» in place of the 201st: the limit shows instead of staying silent.
    for (const m of line.matchAll(/[\u202A-\u202E\u2066-\u2069]/gu)) {
      const k = labels++, cp = m[0].codePointAt(0).toString(16).toUpperCase();
      if (k < 200) ranges.push({ s: pos + m.index, e: pos + m.index + 1, dir: 'ltr', cls: 'bidi-ctrl', cp });
      else if (k === 200) ranges.push({ s: pos + m.index, e: pos + m.index + 1, dir: 'ltr', cls: 'bidi-ctrl', cp: `${cp} +${ctlTotal - 200}` });
    }
    for (const s of rtlRunsIn(line)) {
      if (s.isolate === 'rtl') ranges.push(...isolateRanges([s], pos));
      pos += s.text.length;
    }
    lineStart += line.length + 1;
  }
  for (const r of ranges.sort((a, b) => b.s - a.s)) wrap(code, 0, r);
}

// Code text: syntax highlighting adds nested spans, which are transparent here, as in len().
function codeText(n) {
  let out = '';
  for (const ch of n.children || []) out += ch.type === 'text' ? ch.value : isEl(ch) ? codeText(ch) : '';
  return out;
}

function setDir(el, dir) {
  el.properties = el.properties || {};
  el.properties.dir = dir;
}

function majority(dirs, ctx) {
  const r = dirs.filter(d => d === 'rtl').length, l = dirs.length - r;
  return r > l ? 'rtl' : l > r ? 'ltr' : ctx;
}

// A block's text as one string: inline code and other opaque elements become a single OBJ, and nested blocks
// are skipped (deep=true includes them, to judge a whole blockquote or message).
function inlineText(node, deep) {
  let out = '';
  const walk = (n) => {
    for (const ch of n.children || []) {
      if (ch.type === 'text') out += ch.value;
      else if (isEl(ch)) {
        if (ch.tagName === 'br') out += '\n';
        else if (ch.tagName === 'pre') { if (deep) out += '\n'; }
        else if (!deep && NESTED_BLOCKS.has(ch.tagName)) continue;   // before opaque, as in len0: a div.katex-display is a block
        else if (opaque(ch)) out += OBJ;
        else { walk(ch); if (deep && NESTED_BLOCKS.has(ch.tagName)) out += '\n'; }
      }
    }
  };
  walk(node);
  return out;
}

// Node length in inlineText(…, false) coordinates.
// An element's length is cached: the markup never changes text, and without the cache every insert recounted the whole block
// (thousands of inserts in one paragraph took seconds).
let LEN = new WeakMap();
function len(n) {
  if (n.type === 'text') return n.value.length;
  if (!isEl(n)) return 0;
  const k = LEN.get(n);
  if (k !== undefined) return k;
  const v = len0(n);
  LEN.set(n, v);
  return v;
}
function len0(n) {
  if (n.tagName === 'br') return 1;
  if (NESTED_BLOCKS.has(n.tagName)) return 0;
  if (opaque(n)) return 1;
  return (n.children || []).reduce((a, c) => a + len(c), 0);
}

// Punctuation right after a block isolate («;», «.», «,») shares a no-wrap wrapper with it, so it never wraps
// onto a new line alone. Display order is unaffected: a <span> without dir is transparent to the Unicode bidi algorithm.
function tailPunct(parent) {
  const kids = parent.children || [];
  for (let i = 0; i < kids.length; i++) {
    const ch = kids[i];
    if (isEl(ch) && !ours(ch) && !opaque(ch) && !NESTED_BLOCKS.has(ch.tagName)) { tailPunct(ch); continue; }
    if (!(ours(ch) && (ch.properties.className || []).includes('bidi-block'))) continue;
    // Also closing brackets and quotes and Arabic marks after it, and an opening bracket or quote right
    // before it (a quote “ ” stays with an LTR frame and would otherwise stay behind on the previous line).
    const prev = kids[i - 1], next = kids[i + 1];
    const lead = prev && prev.type === 'text' ? prev.value.match(/[“„«‹(\[‘]+$/u) : null;
    const tail = next && next.type === 'text' ? next.value.match(/^[.,;:!?…)\]»”’؟،؛۔]+/u) : null;
    if (!lead && !tail) continue;
    const span = { type: 'element', tagName: 'span', properties: { className: ['bidi-tail'] }, children: [...(lead ? [{ type: 'text', value: lead[0] }] : []), ch, ...(tail ? [{ type: 'text', value: tail[0] }] : [])] };
    const before = lead ? prev.value.slice(0, -lead[0].length) : '', after = tail ? next.value.slice(tail[0].length) : '';
    const start = lead ? i - 1 : i;
    const repl = [...(before ? [{ type: 'text', value: before }] : []), span, ...(after ? [{ type: 'text', value: after }] : [])];
    kids.splice(start, 1 + (lead ? 1 : 0) + (tail ? 1 : 0), ...repl);
    i = start + repl.indexOf(span);
  }
}

// Cut an inline element at point at (0 < at < len): two halves with the same properties (id stays on the first only).
// null if it cannot be cut (not formatting, has its own dir, an uncuttable element inside).
function splitEl(el, at) {
  // An element with role or tabindex (a button-like chip) is not cut: there would be two of them, and a click in the page copy would go to the wrong button.
  const pr = el.properties || {};
  if (!SPLITTABLE.has(el.tagName) || pr.dir || pr.role || pr.tabIndex !== undefined) return null;
  const left = [], right = [];
  let off = 0;
  for (const ch of el.children || []) {
    const L = len(ch);
    if (off + L <= at) left.push(ch);
    else if (off >= at) right.push(ch);
    else if (ch.type === 'text') left.push({ ...ch, value: ch.value.slice(0, at - off) }), right.push({ ...ch, value: ch.value.slice(at - off) });
    else {
      const halves = isEl(ch) ? splitEl(ch, at - off) : null;
      if (!halves) return null;
      left.push(halves[0]); right.push(halves[1]);
    }
    off += L;
  }
  const { id, name, dataTestid, ...rest } = el.properties || {};
  return [{ ...el, properties: { ...(el.properties || {}) }, children: left }, { ...el, properties: rest, children: right }];
}

// Does the range cross the edge of an element that cannot be cut (splitEl gives null)?
function crossesUncut(parent, base, r) {
  let off = base;
  for (const ch of parent.children || []) {
    const s = off, e = off + len(ch);
    off = e;
    if (!isEl(ch) || opaque(ch) || e <= r.s || s >= r.e || (s >= r.s && e <= r.e)) continue;
    if (s <= r.s && r.e <= e) return crossesUncut(ch, s, r);   // the range lies inside this element
    if (!splitEl(ch, (s < r.s ? r.s : r.e) - s)) return true;
  }
  return false;
}

// Wrap the range [r.s, r.e) in <bdi dir>. Text nodes are split at the range boundaries; inline elements that lie
// fully inside the range move into the <bdi> whole; a formatting element the range crosses is cut at the range
// boundary (splitEl), so the insert stays one <bdi>; for other crossed elements the parts inside and outside get
// separate <bdi>s.
function wrap(parent, base, r) {
  const kids = parent.children || [];
  // 1. Split text nodes at the range boundaries.
  let off = base;
  for (let i = 0; i < kids.length; i++) {
    const ch = kids[i];
    const L = len(ch);
    if (ch.type === 'text') {
      const cuts = [r.s, r.e].filter(x => x > off && x < off + L).map(x => x - off);
      if (cuts.length) {
        const pieces = [];
        let last = 0;
        for (const c of cuts) { pieces.push(ch.value.slice(last, c)); last = c; }
        pieces.push(ch.value.slice(last));
        const nodes = pieces.filter(Boolean).map(v => ({ type: 'text', value: v }));
        kids.splice(i, 1, ...nodes);
        i += nodes.length - 1;
      }
    }
    off += L;   // the original node's length equals the sum of its pieces
  }
  // 2. Group consecutive children that lie fully inside the range; recurse into partly covered elements.
  off = base;
  const out = [];
  let run = [];
  const flush = () => {
    if (!run.length) return;
    const allBlank = run.every(n => n.type === 'text' && !/\S/.test(n.value));
    if (allBlank) out.push(...run);
    else out.push({ type: 'element', tagName: 'bdi', properties: { dir: r.dir, dataBidi: 'iso', ...(r.cls ? { className: [r.cls] } : {}), ...(r.cp ? { dataCp: r.cp } : {}) }, children: run });
    run = [];
  };
  for (const ch0 of kids) {
    const L0 = len(ch0), s0 = off, e0 = off + L0;
    off = e0;
    if (L0 === 0 && isEl(ch0) && NESTED_BLOCKS.has(ch0.tagName)) { flush(); out.push(ch0); continue; }
    for (const [ch, s, e] of cutAt(ch0, s0, e0, r)) {
      // An empty element strictly inside the range (an anchor, <wbr>) stays in the insert instead of cutting it in two.
      if (s >= r.s && e <= r.e && (e > s || (s > r.s && s < r.e))) { run.push(ch); continue; }
      flush();
      if (isEl(ch) && e > r.s && s < r.e && !opaque(ch)) wrap(ch, s, r);
      out.push(ch);
    }
  }
  flush();
  parent.children = out;
}

// An element [s, e) that the range crosses partly, cut into pieces at the range boundaries: [[node, start, end], …].
// If it cannot be cut, the element as one piece.
function cutAt(el, s, e, r) {
  const whole = [[el, s, e]];
  // An insert wholly inside the element: do not cut, the <bdi> goes inside it (one link stays one).
  if (!isEl(el) || (s >= r.s && e <= r.e) || (s <= r.s && r.e <= e) || e <= r.s || s >= r.e) return whole;
  const pieces = [];
  let rest = el, from = s;
  for (const x of [r.s, r.e]) {
    if (x <= from || x >= e) continue;
    const halves = splitEl(rest, x - from);
    if (!halves) return whole;
    pieces.push([halves[0], from, x]);
    rest = halves[1]; from = x;
  }
  pieces.push([rest, from, e]);
  return pieces;
}

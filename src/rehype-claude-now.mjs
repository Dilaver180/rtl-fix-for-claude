// Emulates how claude.ai sets text direction today (observed on claude.ai, Dec 2026):
// - <p>, <blockquote>, headings: explicit dir from the first strong letter (isolates are not skipped, LRM/RLM count);
// - <ul>/<ol>: one dir for the whole list, taken from the first item; the items have none of their own;
// - inline code: dir="ltr"; table cells have no dir of their own;
// - code block: sits in a wrapper with a fixed dir="ltr" (even when the code starts with an Arabic word); the highlighter's
//   string tokens are isolated (unicode-bidi: isolate), so pairs inside string literals do not swap places;
// - table: wrapped in div.md-table-scroll whose dir follows the table's first letter (Russian: ltr, Arabic: rtl).
//   Observed in a live chat with the English UI.
import { firstStrongDir } from './rtl-fix.mjs';
import { toString } from 'hast-util-to-string';

const BY_FIRST_LETTER = new Set(['p', 'blockquote', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6']);

export default function rehypeClaudeNow() {
  return (tree) => walk(tree, null);
}

function walk(node, parentTag) {
  for (const ch of node.children || []) {
    if (ch.type !== 'element') continue;
    ch.properties = ch.properties || {};
    const t = ch.tagName;
    if (BY_FIRST_LETTER.has(t)) ch.properties.dir = firstStrongDir(toString(ch));
    else if (t === 'ul' || t === 'ol') {
      const li = (ch.children || []).find(x => x.type === 'element' && x.tagName === 'li');
      ch.properties.dir = firstStrongDir(li ? toString(li) : '');
    } else if (t === 'code' && parentTag !== 'pre') ch.properties.dir = 'ltr';
    else if (t === 'pre') { ch.properties.dir = 'ltr'; isolateStrings(ch); }
    else if (t === 'table') ch.properties.dir = firstStrongDir(toString(ch));
    walk(ch, t);
  }
}

// claude.ai's code highlighter isolates string literals; emulate that for "..." and '...'.
function isolateStrings(node) {
  for (const ch of node.children || []) {
    if (ch.type === 'element') { isolateStrings(ch); continue; }
    if (ch.type !== 'text') continue;
  }
  node.children = (node.children || []).flatMap(ch => {
    if (ch.type !== 'text') return [ch];
    const out = [];
    let last = 0;
    for (const m of ch.value.matchAll(/"[^"\n]*"|'[^'\n]*'/g)) {
      if (m.index > last) out.push({ type: 'text', value: ch.value.slice(last, m.index) });
      out.push({ type: 'element', tagName: 'span', properties: { style: 'unicode-bidi: isolate' }, children: [{ type: 'text', value: m[0] }] });
      last = m.index + m[0].length;
    }
    if (last < ch.value.length) out.push({ type: 'text', value: ch.value.slice(last) });
    return out;
  });
}

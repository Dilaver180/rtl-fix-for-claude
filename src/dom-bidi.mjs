// dom-bidi — the same fix as rehype-bidi, applied to an already rendered page (used by the claude.ai demo userscript).
// The real fix is rehype-bidi inside the markdown renderer; here we take a reply's finished DOM from outside, turn it
// into a HAST tree that keeps references to the DOM nodes, run the same plugin and write the changes back:
//  - Existing elements only get their dir attribute changed.
//  - New elements are the isolate <bdi>s and <span class="bidi-tail">; text nodes the plugin didn't touch stay
//    the same nodes (React's references to them stay valid), and split ones are replaced with new nodes.
// Run it on finished replies only: while a reply is streaming, React is still appending nodes.
import rehypeBidi from './rehype-bidi.mjs';

const SKIP_INSIDE = new Set(['svg', 'img', 'input', 'math', 'button', 'textarea', 'select', 'script', 'style']);

function fromDom(n) {
  if (n.nodeType === 3) return { type: 'text', value: n.nodeValue, _dom: n };
  if (n.nodeType !== 1) return { type: 'comment', value: '', _dom: n };
  const tagName = n.tagName.toLowerCase();
  const properties = {};
  if (n.hasAttribute('dir')) properties.dir = n.getAttribute('dir');
  if (n.dataset && n.dataset.bidi) properties.dataBidi = n.dataset.bidi;
  if (n.classList && n.classList.length) properties.className = [...n.classList];
  // role and tabindex, so the plugin does not cut interactive elements (never written back to the DOM).
  if (n.hasAttribute('role')) properties.role = n.getAttribute('role');
  if (n.hasAttribute('tabindex')) properties.tabIndex = n.getAttribute('tabindex');
  const h = { type: 'element', tagName, properties, children: [], _dom: n };
  if (!SKIP_INSIDE.has(tagName)) h.children = [...n.childNodes].map(fromDom);
  else h._keep = true;
  return h;
}

// The plugin may cut a formatting element into two halves (an insert that starts inside bold text or a link): both
// refer to one DOM node; the first takes it, the second a shallow copy (same href and class, no id).
function toDom(h, used) {
  if (h.type === 'text') return h._dom && h._dom.nodeValue === h.value && !used.has(h._dom) && used.add(h._dom) ? h._dom : document.createTextNode(h.value);
  if (h.type !== 'element') return h._dom;
  let el = h._dom ?? document.createElement(h.tagName);
  if (h._dom && used.has(h._dom)) { el = h._dom.cloneNode(false); for (const a of ['id', 'name', 'data-testid']) el.removeAttribute(a); }
  else if (h._dom) used.add(h._dom);
  const p = h.properties || {};
  if (p.dir && el.getAttribute('dir') !== p.dir) el.setAttribute('dir', p.dir);
  if (!h._dom) {
    if (p.dataBidi) el.dataset.bidi = p.dataBidi;
    if (p.dataCp) el.dataset.cp = p.dataCp;
    if (p.className && p.className.length) el.className = p.className.join(' ');
  }
  if (!h._keep) sync(el, h, used);
  return el;
}

function sync(dom, h, used) {
  const kids = (h.children || []).map(k => toDom(k, used));
  const cur = dom.childNodes;
  if (cur.length === kids.length && kids.every((k, i) => cur[i] === k)) return;
  dom.replaceChildren(...kids);
}

/** Fix text direction inside an element (a reply body or a user message). Takes the same options as rehype-bidi. */
export function fixElement(root, options = {}) {
  const tree = { type: 'root', children: [...root.childNodes].map(fromDom) };
  rehypeBidi(options)(tree);
  sync(root, tree, new Set());
}

// A page rendered by React (claude.ai): its nodes must not be touched. A split text node or an element moved into a <bdi>
// breaks the next re-render: React writes the new text into a node that is no longer on screen (the old text stays visible,
// so what is shown differs from the real content), or crashes on removeChild (React 18 model test). Hence a copy: the
// original stays untouched and hidden, the fixed copy is shown, and any change to the original rebuilds the copy before the
// next frame. Safety catch: the copy's text must match the original character for character, otherwise the original is shown as is.
export const SRC_ATTR = 'data-rtl-src', COPY_ATTR = 'data-rtl-copy';
// Buttons inside a reply ("copy code" and the like) have no React handlers in the copy: a click is passed on to the same
// button in the original. Links work in the copy on their own (they have an href).
const FORWARD = 'button, [role="button"], summary, input, select, textarea';
const mirrors = new Map();   // original → { copy, observer }; copy = null means the original is shown

function showOriginal(src) {
  const st = mirrors.get(src);
  if (st && st.copy) { st.copy.remove(); st.copy = null; }
  src.removeAttribute(SRC_ATTR);
}

export function mirrorElement(src, options = {}) {
  // Once per element and per page: a second instance (userscript and extension together) sees the mark in the DOM and makes no
  // second copy; nothing is done inside a copy or inside another original (a nested .standard-markdown).
  if (mirrors.has(src) || src.hasAttribute(SRC_ATTR) || src.hasAttribute(COPY_ATTR) || src.closest(`[${COPY_ATTR}]`) || (src.parentElement && src.parentElement.closest(`[${SRC_ATTR}]`))) return;
  const st = { copy: null, observer: null };
  mirrors.set(src, st);
  const build = () => {
    try {
      const copy = src.cloneNode(true);
      copy.removeAttribute(SRC_ATTR);
      copy.setAttribute(COPY_ATTR, '');
      // The copy must not pass for the original in the site's own code: no id, no data-testid.
      for (const el of [copy, ...copy.querySelectorAll('[id], [data-testid]')]) { el.removeAttribute('id'); el.removeAttribute('data-testid'); }
      // Copy buttons carry the index of the original's button before the markup: a click goes by that mark, not by order in the copy.
      copy.querySelectorAll(FORWARD).forEach((el, i) => el.setAttribute('data-rtl-fwd', String(i)));
      fixElement(copy, options);
      if (copy.textContent !== src.textContent) return showOriginal(src);   // safety catch
      copy.addEventListener('click', (e) => {
        const t = e.target.closest && e.target.closest(FORWARD);
        if (!t || !copy.contains(t)) return;
        const k = t.getAttribute('data-rtl-fwd');
        const o = k === null ? null : src.querySelectorAll(FORWARD)[Number(k)];
        if (!o) return;
        e.preventDefault();
        e.stopPropagation();
        o.click();
      }, true);
      if (st.copy) st.copy.replaceWith(copy); else src.after(copy);
      st.copy = copy;
      if (!src.hasAttribute(SRC_ATTR)) src.setAttribute(SRC_ATTR, '');
    } catch {
      showOriginal(src);   // a failed rebuild shows the original as is, not a stale copy over a hidden original
    }
  };
  build();
  // Any change to the original, any attribute included (role, open on details, aria-*), rebuilds the copy: otherwise a click in
  // the copy could reach the wrong button and details in the copy never opened. Our own mark is not a change.
  st.observer = new MutationObserver((records) => {
    if (records.every(r => r.type === 'attributes' && r.target === src && r.attributeName === SRC_ATTR)) return;
    build();
  });
  st.observer.observe(src, { subtree: true, childList: true, characterData: true, attributes: true });
}

/** Drop the copies whose originals left the page; move a copy after its original if React moved the original. */
export function dropOrphanMirrors() {
  for (const [src, st] of mirrors) {
    if (!src.isConnected) { if (st.copy) st.copy.remove(); st.observer && st.observer.disconnect(); src.removeAttribute(SRC_ATTR); mirrors.delete(src); }
    else if (st.copy && src.nextSibling !== st.copy) src.after(st.copy);
  }
}

// page-fix: the fix for an already rendered chat page, shared by the Tampermonkey userscript and the browser extension.
// It sends nothing and never touches nodes that React renders: replies and user messages are shown as a fixed copy
// (dom-bidi, mirrorElement); composer lines only get their dir attribute changed.
// On by default; toggle with the button at the bottom right (state kept in localStorage; the page reloads).
import { mirrorElement, dropOrphanMirrors, SRC_ATTR } from './dom-bidi.mjs';
import { paragraphDir, reader } from './rtl-fix.mjs';
import css from './rtl-fix.css?raw';

// Where each site keeps finished replies, user messages and the composer (claude.ai: observed Dec 2026).
// Reply body: .standard-markdown in the chat; [data-cds="Prose"] on the Code page (claude.ai/code), where the transcript row
// tells what is finished: a long reply is split into parts, and the parts have no data-is-streaming (observed Dec 2026).
// A new site is one entry. watch lists the attributes whose change marks a reply as finished.
export const SITES = {
  'claude.ai': {
    replies: '[data-testid="assistant-message"][data-is-streaming="false"] .standard-markdown, ' +
      '[data-perf-row-streaming="false"] [data-testid="assistant-message"] [data-cds="Prose"]',
    user: '[data-testid="user-message"]',
    composer: '.ProseMirror',
    watch: ['data-is-streaming', 'data-perf-row-streaming'],
  },
};

const KEY = 'rtl-fix-demo';

// Start on the current page; the site is looked up by host name (subdomains included).
export function startPageFix(host = location.hostname) {
  const site = SITES[host] ?? SITES[Object.keys(SITES).find(h => host.endsWith('.' + h))];
  if (!site) return;
  const on = localStorage.getItem(KEY) !== '0';
  // The reader is the site's UI language; override with localStorage['rtl-fix-ui'] = 'ar'.
  const ui = localStorage.getItem('rtl-fix-ui') || (document.documentElement.lang || 'en').slice(0, 2);
  const rd = reader(ui);

  const button = () => {
    const b = document.createElement('button');
    b.textContent = on ? 'RTL fix: ON' : 'RTL fix: OFF';
    b.title = 'RTL fix: turn on or off (the page reloads)';
    b.style.cssText = 'position:fixed;right:12px;bottom:12px;z-index:2147483647;font:12px/1.2 system-ui,sans-serif;' +
      `padding:6px 10px;border-radius:8px;border:1px solid #999;background:${on ? '#1f7a3a' : '#666'};color:#fff;cursor:pointer;opacity:.85`;
    b.onclick = () => { localStorage.setItem(KEY, on ? '0' : '1'); location.reload(); };
    document.body.append(b);
  };

  // Composer: on every keystroke claude.ai's editor sets each line's dir from its first letter; put ours back. Only the
  // attribute changes, never the text. Pairs inside a line cannot be fixed this way: pm-bidi does it from inside the editor.
  const composer = (pm) => {
    if (pm.dataset.rtlFix) return;
    pm.dataset.rtlFix = '1';
    // Counted per line by its number, not per node: a stock ProseMirror recreates the <p> on a foreign dir, and a per-node counter
    // reset every time, an endless loop; a large paste writes once to each of many lines and must not stop
    // the fix. More than 20 writes to one line a second: back off until the next input; after three back-offs
    // the editor wins until reload, instead of a lost fight on every keystroke.
    let t0 = 0, hits = [], paused = false, strikes = 0;
    const obs = new MutationObserver(() => apply());
    const watch = () => obs.observe(pm, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['dir'] });
    const apply = () => {
      const ctx = paragraphDir(pm.textContent, rd.dir);
      const ps = pm.querySelectorAll('p');
      for (let i = 0; i < ps.length; i++) {
        const p = ps[i];
        if (!/\p{L}/u.test(p.textContent)) continue;
        const d = paragraphDir(p.textContent, rd, ctx);
        if (p.getAttribute('dir') === d) continue;
        const now = performance.now();
        if (now - t0 > 1000) { t0 = now; hits = []; }
        if ((hits[i] = (hits[i] || 0) + 1) > 20) { paused = true; strikes++; obs.disconnect(); return; }
        p.setAttribute('dir', d);
      }
    };
    for (const ev of ['input', 'compositionend', 'paste']) pm.addEventListener(ev, () => { if (paused && strikes < 3) { paused = false; hits = []; watch(); apply(); } });
    watch();
    apply();
  };

  const run = () => {
    // Replies (the markdown body of a finished message) and user messages: shown as a fixed copy.
    for (const el of document.querySelectorAll(site.replies + ', ' + site.user)) mirrorElement(el, { ui });
    const pm = site.composer && document.querySelector(site.composer);
    if (pm) composer(pm);
  };

  if (document.body) button(); else addEventListener('DOMContentLoaded', button);
  if (!on) return;
  const style = document.createElement('style');
  style.textContent = css + `\n[${SRC_ATTR}] { display: none !important; }`;
  document.head.append(style);
  // A finished reply or message appeared (or a reply finished): fix it right away. The observer fires before the frame is
  // painted, so unfixed text never flashes. Other changes: at most once per 300 ms, and at least that often while they last.
  const wanted = [site.replies, site.user].filter(Boolean).join(', ');
  const relevant = (ms) => ms.some(m => m.type === 'attributes' ||
    [...m.addedNodes].some(n => n.nodeType === 1 && (n.matches(wanted) || n.querySelector(wanted))));
  let last = 0, timer = 0;
  new MutationObserver((ms) => {
    dropOrphanMirrors();   // the original left the page: drop its copy at once
    const now = performance.now();
    if (relevant(ms) || now - last > 300) { last = now; run(); }
    else if (!timer) timer = setTimeout(() => { timer = 0; last = performance.now(); run(); }, 300);
  })
    .observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: site.watch });
  run();
}

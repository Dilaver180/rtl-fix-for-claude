// Mini chat: one conversation shown two ways, as claude.ai does it today and with the rehype-bidi plugin.
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkRehype from 'remark-rehype';
import rehypeStringify from 'rehype-stringify';
import rehypeBidi from './rehype-bidi.mjs';
import rehypeClaudeNow from './rehype-claude-now.mjs';
import { firstStrongDir, paragraphDir, segment, toHtml, reader } from './rtl-fix.mjs';
import { MESSAGES } from './chat-content.mjs';
import { EditorState } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { schema } from 'prosemirror-schema-basic';
import { keymap } from 'prosemirror-keymap';
import { baseKeymap } from 'prosemirror-commands';
import { history, undo, redo } from 'prosemirror-history';
import { bidiPlugin } from './pm-bidi.mjs';
import 'prosemirror-view/style/prosemirror.css';
import './rtl-fix.css';
import './chat.css';

const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// Reader (UI language): ?ui=ru|en|ar|he. With ar and he the chat columns are mirrored, as that user would see them.
const params = new URLSearchParams(location.search);
const UI = params.get('ui') || 'ru';
const RD = reader(UI);
// Right-to-left page (?page=rtl): the whole interface is mirrored, as for a user whose interface language is Arabic or
// Hebrew. This is a recreation on the bench, not a real interface: claude.ai offers neither Arabic nor Hebrew.
const PAGE_RTL = params.get('page') === 'rtl';
if (PAGE_RTL) { document.documentElement.dir = 'rtl'; document.documentElement.lang = UI; }

const CONTROL_RE = /[\u200E\u200F\u202A-\u202E\u2066-\u2069\u061C]/g;

function md(text, mode, lock) {
  const p = unified().use(remarkParse).use(remarkGfm).use(remarkRehype);
  if (mode === 'fix') p.use(rehypeBidi, { lock, ui: UI }); else p.use(rehypeClaudeNow);
  return p.use(rehypeStringify).processSync(text).toString();
}

// User message: each line is a separate paragraph (as in claude.ai).
function userHtml(text, mode) {
  const lines = text.split('\n');
  if (mode === 'now') return lines.map(l => `<p dir="${firstStrongDir(l)}">${esc(l)}</p>`).join('');
  const msgDir = paragraphDir(text, RD.dir, null);
  return lines.map(l => { const d = paragraphDir(l, RD, msgDir); return toHtml(segment(l, d), d); }).join('');
}

function messageHtml(m, mode, lock) {
  return `<div class="msg ${m.role}">${m.role === 'user' ? userHtml(m.text, mode) : md(m.text, mode, lock)}</div>`;
}

const sides = [...document.querySelectorAll('.side')];
for (const side of sides) { side.dir = RD.dir; side.lang = UI; }
function renderAll(msgs, locks = {}) {
  for (const side of sides) {
    const mode = side.dataset.mode;
    // The lock map belongs to the message being typed only: its keys are paths inside one message.
    side.querySelector('.chat').innerHTML = msgs.map((m, i) => messageHtml(m, mode, i === msgs.length - 1 ? locks[mode] : undefined)).join('');
  }
}

renderAll(MESSAGES);

// Composer: the same mixed text on both sides; you can type your own.
const sample = 'Example: «الناش» instead of «الناس», «صبت» instead of «صبب».\nالناس — the correct form, and React هو مكتبة.';
for (const t of document.querySelectorAll('.composer textarea')) { t.value = sample; t.dir = RD.dir; }

// Composer 'with the fix': ProseMirror (claude.ai's editor is built on TipTap) plus the pm-bidi plugin.
// Direction and isolation are decorations: the document is not changed, so a React re-render does not reset them.
const pmDoc = schema.node('doc', null, sample.split('\n').map(l => schema.node('paragraph', null, l ? [schema.text(l)] : [])));
window.__pm = new EditorView(document.querySelector('.composer .pm'), {
  state: EditorState.create({ doc: pmDoc, plugins: [history(), keymap({ 'Mod-z': undo, 'Mod-y': redo }), keymap(baseKeymap), bidiPlugin({ ui: UI })] }),
});

// Chat column width: lets you check line wrapping at different widths.
for (const b of document.querySelectorAll('[data-w]')) {
  b.addEventListener('click', () => {
    document.documentElement.style.setProperty('--chat-w', b.dataset.w ? `${b.dataset.w}px` : '100%');
    for (const x of document.querySelectorAll('[data-w]')) x.classList.toggle('on', x === b);
  });
}
const w = params.get('w');

// Reader switch: the same page with a different ?ui=.
document.querySelector('.tools').insertAdjacentHTML('beforeend', '<span>Reader: ' + ['ru', 'en', 'ar', 'he'].map(u => { const p = new URLSearchParams(location.search); p.set('ui', u); return u === UI ? `<b>${u}</b>` : `<a href="?${p}">${u}</a>`; }).join(' · ') + '</span>');
document.querySelector('.tools').insertAdjacentHTML('beforeend', '<span>Page: ' + [['', 'left to right'], ['rtl', 'right to left']].map(([v, name]) => { const p = new URLSearchParams(location.search); if (v) p.set('page', v); else p.delete('page'); return (PAGE_RTL ? v === 'rtl' : !v) ? `<b>${name}</b>` : `<a href="?${p}">${name}</a>`; }).join(' · ') + '</span>');
if (w) document.documentElement.style.setProperty('--chat-w', `${w}px`);

// Typing a reply in chunks (streaming): count how many times blocks flip direction on the fly.
const BLOCK_SEL = 'p, li, ul, ol, h1, h2, h3, th, td, blockquote, table';
document.getElementById('stream').addEventListener('click', async () => {
  const last = MESSAGES[MESSAGES.length - 1].role === 'assistant' ? MESSAGES.length - 1 : -1;
  if (last < 0) return;
  const full = MESSAGES[last].text;
  const locks = { fix: new Map() };
  const flips = { now: 0, fix: 0 };
  const prev = { now: [], fix: [] };
  for (let i = 1; i <= full.length; i += 3) {
    renderAll([...MESSAGES.slice(0, last), { role: 'assistant', text: full.slice(0, i) }], locks);
    for (const side of sides) {
      const mode = side.dataset.mode;
      const msg = side.querySelectorAll('.msg.assistant');
      const dirs = [...msg[msg.length - 1].querySelectorAll(BLOCK_SEL)].map(e => e.getAttribute('dir'));
      dirs.forEach((d, k) => { if (prev[mode][k] && d && prev[mode][k] !== d) flips[mode]++; });
      prev[mode] = dirs;
    }
    await new Promise(r => setTimeout(r, 15));
  }
  renderAll(MESSAGES);   // the reply is finished: its direction is decided on the whole text, without the lock
  document.getElementById('out').textContent = `Block direction flips while typing: as now — ${flips.now}, with the fix — ${flips.fix}.`;
  window.__flips = flips;
});

// Clipboard: copy the whole conversation on the right and look for invisible characters.
document.getElementById('clip').addEventListener('click', () => {
  const sel = getSelection();
  sel.selectAllChildren(document.querySelector('.side[data-mode="fix"] .chat'));
  const s = sel.toString();
  sel.removeAllRanges();
  const n = (s.match(CONTROL_RE) || []).length;
  document.getElementById('out').textContent = `Invisible characters in the copied «with the fix» conversation: ${n}.`;
  window.__clip = n;
});

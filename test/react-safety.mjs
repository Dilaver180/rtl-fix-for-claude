// The extension and React. claude.ai renders replies with React; if the fix splits React's text nodes or moves its elements,
// the next re-render crashes (removeChild) or leaves the old text on screen, so what is shown differs from the real content.
// Here React 18 in jsdom renders paragraphs, the extension (mirrorElement) fixes them, and React re-renders with other text.
// Requirements: React does not crash, the screen shows the new text, the fix holds, buttons in the copy work, and the copy
// goes away together with the original. Run from the project folder: node test/react-safety.mjs
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><body></body></html>');
Object.assign(globalThis, { window: dom.window, document: dom.window.document, Node: dom.window.Node, HTMLElement: dom.window.HTMLElement, MutationObserver: dom.window.MutationObserver, IS_REACT_ACT_ENVIRONMENT: false });
const React = (await import('react')).default;
const { flushSync } = await import('react-dom');
const { createRoot } = await import('react-dom/client');
const { mirrorElement, dropOrphanMirrors, COPY_ATTR, SRC_ATTR } = await import('../src/dom-bidi.mjs');

const h = React.createElement;
const reactErrors = [];
console.error = (...a) => { reactErrors.push(String(a[0]).slice(0, 140)); };
const tick = () => new Promise(r => setTimeout(r, 0));
let fails = 0;
const check = (name, ok, more = '') => { if (!ok) fails++; console.log(`${ok ? '✓' : '✗'} ${name}${more}`); };

async function scenario(name, v1, v2, view) {
  reactErrors.length = 0;
  const wrap = document.createElement('div'); document.body.appendChild(wrap);
  const host = document.createElement('div'); wrap.appendChild(host);
  const root = createRoot(host);
  try {
    flushSync(() => root.render(view(v1)));
    mirrorElement(host, { ui: 'ru' });
    await tick();
    flushSync(() => root.render(view(v2)));
    await tick();
    const copy = wrap.querySelector(`[${COPY_ATTR}]`);
    const clean = document.createElement('div'); const r2 = createRoot(clean); flushSync(() => r2.render(view(v2)));
    const okText = !!copy && copy.textContent === clean.textContent;
    const fixed = !!copy && (copy.querySelectorAll('bdi').length > 0 || !/[؀-ۿ]/.test(clean.textContent) || /^[^\p{L}]*[؀-ۿ]/u.test(clean.textContent));
    check(name, okText && fixed && host.hasAttribute(SRC_ATTR) && !reactErrors.length,
      `${okText ? '' : ' — wrong text on screen'}${fixed ? '' : ' — the fix was lost'}${reactErrors.length ? ' — React error: ' + reactErrors[0] : ''}`);
  } catch (e) { check(name, false, ` — CRASH: ${String(e.message || e).slice(0, 120)}`); }
}

await scenario('different text in the same paragraph', 'В книге «الناش» вместо «الناس», см. ниже.', 'В книге «صبت» вместо «صبب», см. выше.', t => h('p', null, t));
await scenario('bold Arabic word removed (used to crash in removeChild)', true, false, b => h('p', null, 'Слово ', b ? h('b', null, 'كلمة طيبة') : null, ' и ещё «الناس».'));
await scenario('bold word replaced', 'كلمة طيبة', 'شجرة طيبة', w => h('p', null, 'Слово ', h('b', null, w), ' и ещё текст.'));
await scenario('list item removed', ['الناس — «люди»', 'صبب — «лить»', 'قحافة — имя'], ['الناس — «люди»', 'قحافة — имя'], items => h('ul', null, items.map(i => h('li', { key: i }, i))));
await scenario('re-render with no changes', 'В книге «الناش» вместо «الناس».', 'В книге «الناش» вместо «الناس».', t => h('p', null, t));
await scenario('paragraph of several pieces changes (used to leave the old text on screen)', ['Пары: ', '«الناش»', ' вместо ', '«الناس»'], ['Пары: ', '«صبت»', ' вместо ', '«صبب»'], parts => h('p', null, ...parts));

// A button inside a reply: a click on the copy reaches the React handler in the original.
{
  let clicks = 0;
  const wrap = document.createElement('div'); document.body.appendChild(wrap);
  const host = document.createElement('div'); wrap.appendChild(host);
  flushSync(() => createRoot(host).render(h('div', null, h('p', null, 'Код «الناس»:'), h('pre', null, h('code', null, 'x = "الناس"'), h('button', { onClick: () => clicks++ }, 'Copy')))));
  mirrorElement(host, { ui: 'ru' });
  await tick();
  wrap.querySelector(`[${COPY_ATTR}] button`).dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true }));
  check('a button in the copy calls the original handler', clicks === 1, ` (${clicks})`);
  check('the copy has no id or data-testid (site code will not mistake it for the original)', !wrap.querySelector(`[${COPY_ATTR}][id], [${COPY_ATTR}] [id], [${COPY_ATTR}][data-testid], [${COPY_ATTR}] [data-testid]`));
}
// The original left the page: so does the copy.
{
  const wrap = document.createElement('div'); document.body.appendChild(wrap);
  const host = document.createElement('div'); host.innerHTML = '<p>В книге «الناش».</p>'; wrap.appendChild(host);
  mirrorElement(host, { ui: 'ru' });
  host.remove(); dropOrphanMirrors();
  check('original removed — copy removed', !wrap.querySelector(`[${COPY_ATTR}]`));
}
// Safety catch: a copy whose text would not match the original is not shown (the original stays visible as is).
{
  const wrap = document.createElement('div'); document.body.appendChild(wrap);
  const host = document.createElement('div'); host.innerHTML = '<p>Текст «الناس».</p>'; wrap.appendChild(host);
  mirrorElement(host, { ui: 'ru' });
  check('the copy text matches the original character for character', wrap.querySelector(`[${COPY_ATTR}]`)?.textContent === host.textContent);
}

// A second instance (userscript and extension together): the mark in the DOM means no second copy.
{
  const wrap = document.createElement('div'); document.body.appendChild(wrap);
  const host = document.createElement('div'); host.innerHTML = '<p>Текст «الناس».</p>'; wrap.appendChild(host);
  mirrorElement(host, { ui: 'ru' });
  const second = await import('../src/dom-bidi.mjs?second');
  second.mirrorElement(host, { ui: 'ru' });
  check('a second instance makes no second copy', wrap.querySelectorAll(`[${COPY_ATTR}]`).length === 1);
}
// details opens in the copy: a click on summary goes to the original, and its open attribute rebuilds the copy.
{
  const wrap = document.createElement('div'); document.body.appendChild(wrap);
  const host = document.createElement('div'); host.innerHTML = '<details><summary>Подробнее «الناس»</summary><p>Текст</p></details>'; wrap.appendChild(host);
  mirrorElement(host, { ui: 'ru' });
  wrap.querySelector(`[${COPY_ATTR}] summary`).dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true }));
  host.querySelector('details').open = true;   // jsdom does not open details on a summary click — do what a browser would
  await tick();
  check('details in the copy opens when the original does', !!wrap.querySelector(`[${COPY_ATTR}] details[open]`));
}
// Any attribute of the original (role) rebuilds the copy, so a click cannot reach the wrong button.
{
  const wrap = document.createElement('div'); document.body.appendChild(wrap);
  const host = document.createElement('div'); host.innerHTML = '<p>Текст «الناس» <span class="x">тут</span></p>'; wrap.appendChild(host);
  mirrorElement(host, { ui: 'ru' });
  host.querySelector('.x').setAttribute('role', 'button');
  await tick();
  check('a role change on the original rebuilds the copy', !!wrap.querySelector(`[${COPY_ATTR}] [role="button"]`));
}
// React moved the original: the copy follows it.
{
  const wrap = document.createElement('div'); document.body.appendChild(wrap);
  const a = document.createElement('div'); a.innerHTML = '<p>Первый «الناس».</p>';
  const b = document.createElement('div'); b.innerHTML = '<p>Второй «صبب».</p>';
  wrap.append(a, b);
  mirrorElement(a, { ui: 'ru' }); mirrorElement(b, { ui: 'ru' });
  wrap.insertBefore(b, a);   // a keyed reorder
  dropOrphanMirrors();
  check('the copy follows a moved original', b.nextSibling?.hasAttribute(COPY_ATTR) && a.nextSibling?.hasAttribute(COPY_ATTR));
}

console.log(fails ? `\nFailures: ${fails}` : '\nAll passed.');
process.exitCode = fails ? 1 : 0;
setTimeout(() => process.exit(process.exitCode), 50);

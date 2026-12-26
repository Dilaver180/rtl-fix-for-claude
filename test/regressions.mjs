// Findings of the multi-model review (12.12), each pinned down: if an error comes back, this test fails.
// On-screen order via bidi-js (isolate elements as LRI/RLI…PDI). Run from the project folder: node test/regressions.mjs
import { createRequire } from 'node:module';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkRehype from 'remark-rehype';
import rehypeStringify from 'rehype-stringify';
import rehypeBidi from '../src/rehype-bidi.mjs';
import { segment, paragraphDir, withControls, rtlRunsIn, reader } from '../src/rtl-fix.mjs';

const bidi = createRequire(import.meta.url)('bidi-js')();
let fails = 0;
const check = (name, ok, more = '') => { if (!ok) fails++; console.log(`${ok ? '✓' : '✗'} ${name}${ok ? '' : more}`); };

// The line as shown, left to right (without control characters).
function screen(text, dir) {
  const { str } = withControls(segment(text, dir));
  const levels = bidi.getEmbeddingLevels(str, dir);
  const order = [...Array(str.length).keys()];
  for (const [a, b] of bidi.getReorderSegments(str, levels)) order.splice(a, b - a + 1, ...order.slice(a, b + 1).reverse());
  return order.map(i => str[i]).join('').replace(/[\u2066-\u2069]/g, '');
}
const timed = (fn) => { const t = performance.now(); const r = fn(); return { r, ms: performance.now() - t }; };

// 1. Hangs: the line is processed quickly and nothing is lost.
for (const [t, d, name] of [
  ['`a` слово ا (ب c) и `b`', 'ltr', 'code and a bracket with a nested insert (shared lastIndex)'],
  ['هذا نص عربي 𝑥) y ثم', 'rtl', 'a letter outside the BMP before an opposite-direction bracket'],
  ['𞤀𞤁) 𞤂', 'ltr', 'Adlam letters before an opposite-direction bracket'],
  ['('.repeat(3000) + 'ا b' + ')'.repeat(3000), 'ltr', '3000 nested brackets'],
]) {
  const { r, ms } = timed(() => segment(t, d));
  check(`no hang: ${name}`, ms < 500 && r.map(x => x.text).join('') === t, ` (${ms.toFixed(0)} ms)`);
}
const md = timed(() => unified().use(remarkParse).use(remarkGfm).use(remarkRehype).use(rehypeBidi, { ui: 'en' }).use(rehypeStringify).processSync('Docs: https://a.example — the word ا (ب in plural) — and https://b.example').toString());
check('no hang: two links and an Arabic word in brackets, through the plugin', md.ms < 500);

// 2. A Latin piece in an Arabic line reads on screen exactly as written.
for (const latin of ['AT&T', 'Settings → Privacy → Clear Data', 'cd src && npm test || exit 1', 'C:\\Users\\name\\Documents', '5G', '1920x1080', 'v1.2.3 → v1.3.0', 'hello\u200Bworld']) {
  const out = screen(`انتقل إلى ${latin} الآن.`, 'rtl');
  check(`intact in an Arabic line: ${latin.replace('\u200B', '<ZWSP>')}`, out.includes(latin), ` — on screen: ${out}`);
}
check('an English paragraph with a leading RLM keeps its parts in order', screen('\u200FYes, no; maybe', 'rtl').includes('Yes, no; maybe'));

// 3. Formulas, prices, links.
check('two prices «$5 … $10» are not a formula', !segment('السعر $5 للكتاب و$10 للقلم.', 'rtl').some(x => x.isolate && x.text.includes('$5') && x.text.includes('$10')));
check('formula «$x^2$» is one insert', segment('الصيغة $x^2$ مهمة', 'rtl').some(x => x.isolate === 'ltr' && x.text === '$x^2$'));
check('a link does not take the Arabic «؟»', segment('زر https://example.com/a؟ ثم', 'rtl').some(x => x.isolate === 'ltr' && x.text === 'https://example.com/a'));

// 4. An Arabic phrase in a Russian line.
check('an ellipsis does not split an Arabic phrase', segment('передаёт قال… إن тут', 'ltr').some(x => x.isolate === 'rtl' && x.text === 'قال… إن'));
check('a number right after an Arabic letter stays with it («ص374»)', segment('ссылка ابن القيم، ص374: тут', 'ltr').some(x => x.isolate === 'rtl' && x.text.endsWith('ص374')));
check('an invisible separator does not split an Arabic phrase', segment('слово قال\u200Bإن тут', 'ltr').some(x => x.isolate === 'rtl' && x.text === 'قال\u200Bإن'));
const code = segment('Проверено: `ب→ت`, тут', 'ltr').find(x => x.inner);
check('code in backticks: Arabic letters are separate inserts, the arrow belongs to the code', !!code && code.inner.filter(x => x.isolate === 'rtl').length === 2);

// 5. Code in a reply: only the Arabic runs are isolated.
check('in code, «\\n» stays with the code', rtlRunsIn('x = "نص\\n" + "آخر";').filter(x => x.isolate).map(x => x.text).join('|') === 'نص|آخر');

// 6. Explicit embeddings and overrides: the text is left alone.
check('a line with RLO is not isolated', segment('abc \u202Eمثال def', 'ltr').every(x => !x.isolate));

// 7. Paragraph direction.
check('a short all-Arabic block in a Russian answer is RTL', paragraphDir('نعم، صحيح.', 'ltr', 'ltr') === 'rtl');
check('a short all-Russian block in an Arabic answer is LTR', paragraphDir('Да.', 'rtl', 'rtl') === 'ltr');
check('an Arabic question with long Latin names is RTL', paragraphDir('ما الفرق بين TypeScript وJavaScript؟', 'ltr') === 'rtl');
check('«ARGUMENT: Arabic: Russian» is not a dictionary line (LTR for an Arabic reader)', paragraphDir('ДОВОД: الحق والباطل: в русском устойчивая пара', reader('ar')) === 'ltr');
check('synonyms separated by «;» do not break a dictionary line (LTR for a Russian reader)', paragraphDir('وجب (5) / لزم (34) — следует; необходимо; нужно', reader('ru')) === 'ltr');
check('UI language in any form (ar-SA)', reader('ar-SA').dir === 'rtl');

// 8. A line with no letters: the task-list checkbox stays outside the run.
const task = segment('\uFFFC 2026-12-12', 'rtl');
check('a task-list checkbox stays out of the insert', task[0].isolate === null && task.some(x => x.isolate === 'ltr' && x.text === '2026-12-12'));

// 9. An insert that starts or ends inside bold text or a link is one <bdi> (the element is cut in two); order as written.
const toHtml = (m, ui = 'en') => unified().use(remarkParse).use(remarkGfm).use(remarkRehype).use(rehypeBidi, { ui }).use(rehypeStringify).processSync(m).toString();
for (const [m, insert, name] of [
  ['نستخدم مكتبة **الواجهة React** Native في تطبيقنا هذا اليوم.', 'React Native', 'bold text in an Arabic line'],
  ['نستخدم مكتبة [الواجهة React](https://ex.com) Native في تطبيقنا هذا اليوم.', 'React Native', 'a link in an Arabic line'],
  ['Выражение **Слово السلام** عليكم значит мир.', 'السلام عليكم', 'bold text in a Russian line'],
]) {
  const h = toHtml(m);
  const bdis = [...h.matchAll(/<bdi[^>]*>(.*?)<\/bdi>/g)].map(x => x[1].replace(/<[^>]+>/g, ''));
  check(`an insert across an element boundary is one bdi: ${name}`, bdis.length === 1 && bdis[0] === insert, ` — ${h}`);
}
{
  const { JSDOM } = await import('jsdom');
  const { window } = new JSDOM('<div><p>نستخدم <a href="https://ex.com" id="k" class="lnk">الواجهة React</a> Native اليوم.</p></div>');
  globalThis.document = window.document;
  const { fixElement } = await import('../src/dom-bidi.mjs');
  const p = window.document.querySelector('p');
  const before = p.textContent;
  fixElement(p.parentElement, { ui: 'en' });
  const links = [...p.querySelectorAll('a')];
  check('DOM: both halves of the link keep href and class, only the first keeps the id, text unchanged',
    links.length === 2 && links.every(a => a.getAttribute('href') === 'https://ex.com' && a.className === 'lnk') && links[0].id === 'k' && !links[1].id && p.textContent === before
      && p.querySelector('bdi').textContent === 'React Native', ` — ${p.innerHTML}`);
  delete globalThis.document;
}

// 10. Probe replay (12.12).
check('a link ending in paired brackets is whole («…/a_(b)»)', segment('زر https://example.org/a_(b)، ثم', 'rtl').some(x => x.isolate === 'ltr' && x.text === 'https://example.org/a_(b)'));
check('an unpaired «)» after a link belongs to the frame', segment('(انظر https://x.com/a) هنا', 'rtl').some(x => x.isolate === 'ltr' && x.text === 'https://x.com/a'));
check('a ZWJ before a letter is inside the insert («final ZWJ+ه»)', segment('Формы: конечная \u200Dه.', 'ltr').some(x => x.isolate === 'rtl' && x.text === '\u200Dه'));
check('a line with author isolates (FSI…PDI) is left as it is', segment('\u2068كتاب book\u2069 и \u2068book كتاب\u2069', 'ltr').every(x => !x.isolate));
check('the rial sign stays with its number («۱۰۰ ﷼»)', segment('Цена ۱۰۰ \uFDFC за книгу.', 'ltr').some(x => x.isolate === 'rtl' && x.text === '۱۰۰ \uFDFC'));
check('single Latin letters do not vote: «اضغط Ctrl+C ثم Ctrl+V.» is RTL', paragraphDir('اضغط Ctrl+C ثم Ctrl+V.', 'ltr') === 'rtl');
check('a block of one variable «x = 5» in an Arabic answer is LTR', paragraphDir('x = 5', 'rtl', 'rtl') === 'ltr');

// 11. Second multi-model review round (12.12).
const isoTexts = (t, d) => segment(t, d).filter(x => x.isolate).map(x => x.text);
check("an inch sign does not pull a Latin insert up to the gershayim of a Hebrew word",
  isoTexts('מחיר Samsung 32" Odyssey ב-1,200 ש"ח.', 'rtl').join('|') === 'Samsung 32" Odyssey');
check("a Hebrew abbreviation with an ASCII gershayim is one insert (צה\"ל)",
  isoTexts('Армия обороны Израиля (צה"ל) создана в 1948 году.', 'ltr').some(t => t.includes('צה"ל')));
check("a Hebrew word with an ASCII geresh is one insert (ג'ירפה)",
  isoTexts("The word ג'ירפה means giraffe.", 'ltr').includes("ג'ירפה"));
for (const [t, want] of [['مساحة الشقة 85 m² فقط.', 'm²'], ['صيغة CO₂ هنا', 'CO₂'], ['היום 25°C בחוץ', '25°C'], ['المعادلة x² + y² = r² هنا', 'x² + y² = r²']]) {
  check("an index or degree sign stays with its Latin run: " + want, isoTexts(t, 'rtl').includes(want), ` — ${JSON.stringify(isoTexts(t, 'rtl'))}`);
}
for (const t of ["I'm a كتاب.", "It's a كتاب.", "I'd say كتاب."]) {
  check("an English phrase with single letters is LTR: " + t, paragraphDir(t, reader('en')) === 'ltr' && paragraphDir(t, reader('en'), 'ltr') === 'ltr');
}
check("an Arabic question with a three-word name is RTL", paragraphDir('كيف أثبت Visual Studio Code؟', reader('en')) === 'rtl');
check("a Persian question with a name in the middle is RTL", paragraphDir('چطور Visual Studio Code را نصب کنم؟', reader('en')) === 'rtl');
check("an insert inside a link does not cut it: one link",
  (toHtml('نستخدم [مكتبة React الآن](https://react.dev) هنا.').match(/<a /g) || []).length === 1);
check("an insert inside bold text does not cut it",
  (toHtml('Это **важное слово كتاب в тексте** дальше.', 'ru').match(/<strong>/g) || []).length === 1);
for (const [t, want] of [['y = f(سعر) - خصم', 'سعر|خصم'], ['max(سعر) / (خصم)', 'سعر|خصم'], ['f(سعر)(خصم)', 'سعر|خصم'], ['# مرحبا (عالم) هنا', 'مرحبا (عالم) هنا'], ['# تعليق (مهم)', 'تعليق (مهم)']]) {
  check("code: brackets do not join foreign runs: " + t, rtlRunsIn(t).filter(x => x.isolate).map(x => x.text).join('|') === want);
}
for (const [name, fn] of [
  ["100,000 digits in an Arabic line", () => segment('عربي ' + '1'.repeat(100000), 'rtl')],
  ["100,000 ZWNJ in a Russian line", () => segment('abc ' + '\u200C'.repeat(100000) + ' def', 'ltr')],
  ["100,000 ZWNJ in code", () => rtlRunsIn('x' + '\u200C'.repeat(100000))],
  ["4,000 unclosed brackets", () => segment('a(b كتاب '.repeat(4000), 'rtl')],
]) { const { ms } = timed(fn); check("no quadratic time: " + name, ms < 1500, ` (${ms.toFixed(0)} ${"ms"})`); }
check("a link with Arabic words joined by «_» has no nested inserts",
  segment('See https://ar.wikipedia.org/wiki/مكة_المكرمة now.', 'ltr').every(x => !x.inner));
check("a link with nested brackets is whole", isoTexts('زر https://en.wikipedia.org/wiki/A_(B_(C)) هنا', 'rtl').includes('https://en.wikipedia.org/wiki/A_(B_(C))'));
check("a link with «)» in the middle is whole", isoTexts('زر https://example.com/a)b هنا', 'rtl').includes('https://example.com/a)b'));
for (const [t, want] of [['Фраза قال 3.5 كتاب тут.', 'قال 3.5 كتاب'], ['Фраза قال 👋 كتاب тут.', 'قال 👋 كتاب'], ['Фраза قال 1,500 كتاب тут.', 'قال 1,500 كتاب']]) {
  check("a separated number or an emoji does not split an Arabic phrase: " + want, isoTexts(t, 'ltr').includes(want));
}
check("a Hebrew prefix with a number is one group (ב-2024)", isoTexts('Year 2024 is ב-2024 in Hebrew.', 'ltr').includes('ב-2024'));
check("an insert with a line break gets no inline-block", !/bidi-block[^>]*>[^<]*<br/.test(toHtml('Use كتاب  \nقلم here please.')));
check("«$HOME/$USER» is not a formula", !isoTexts('زر $HOME/$USER هنا', 'rtl').includes('$HOME/$'));
{
  const tree = { type: 'root', children: [{ type: 'element', tagName: 'p', properties: {}, children: [
    { type: 'text', value: 'هذا نص ' },
    { type: 'element', tagName: 'span', properties: { className: ['katex'] }, children: [{ type: 'text', value: 'x^2 is' }] },
    { type: 'text', value: ' more text هنا' }] }] };
  rehypeBidi({ ui: 'en' })(tree);
  const spans = JSON.stringify(tree).match(/"katex"/g) || [];
  check("a KaTeX formula is not cut or split", spans.length === 1 && JSON.stringify(tree).includes('"value":"x^2 is"'));
}
{
  const { JSDOM } = await import('jsdom');
  const { window } = new JSDOM('<div id="h"><div class="m"><p>Фреймворк <span role="button" class="chip">كتاب React</span> Native хорош.</p><button id="b1">Copy</button> <button id="b2">Retry</button></div></div>');
  Object.assign(globalThis, { document: window.document, MutationObserver: window.MutationObserver });
  const { mirrorElement } = await import('../src/dom-bidi.mjs');
  const src = window.document.querySelector('.m');
  const hits = [];
  for (const b of src.querySelectorAll('button')) b.addEventListener('click', () => hits.push(b.id));
  mirrorElement(src, { ui: 'ru' });
  const copy = window.document.querySelector('[data-rtl-copy]');
  copy.querySelectorAll('button')[0].click();
  check("copy: a role=button chip is not cut, a click on Copy presses Copy",
    copy.querySelectorAll('[role="button"]').length === 1 && hits.join(',') === 'b1', ` — ${hits.join(',')}`);
  delete globalThis.document; delete globalThis.MutationObserver;
}

{
  const h = toHtml('The text has three pairs.\n\n- الناس — «people»\n- صبب — «to pour»\n\n1. First fix «الناش» → «الناس» (p. 338).\n2. Then «صبت» → «صبب» (p. 105).', 'ar');
  check("a reader-decided dictionary list is no hint for its neighbours: the English item after it is LTR",
    /<ol dir="ltr">\s*<li dir="ltr">First fix/.test(h), ` — ${h.slice(h.indexOf('<ol'), h.indexOf('<ol') + 60)}`);
}

// Third review round (13.12).
for (const t of ['مرحبا, how are you?', 'كتاب means book.', 'שלום, how are you?', 'مرحبا, I miss you!'])
  check("an English phrase after an RTL word is LTR: " + t, paragraphDir(t, reader('en')) === 'ltr' && /^<p dir="ltr">/.test(toHtml(t)));
for (const [t, ui] of [['ما هو Visual Studio Code؟', 'ar'], ['ما هي Google Cloud Platform؟', 'ar'], ['מה זה Visual Studio Code?', 'he']])
  check("a lone RTL question with a name is RTL in the plugin: " + t, /^<p dir="rtl">/.test(toHtml(t, ui)));
for (const [t, want] of [['Встреча נפגשנו ב-12:30 завтра.', 'נפגשנו ב-12:30'], ['The price is ב-1,200 today.', 'ב-1,200'], ['Рост ב-3.5 процента.', 'ב-3.5'],
  ['Слово ה־3 значит «третий».', 'ה־3'], ['Цена: السعر ﷼ 5 в рублях.', 'السعر ﷼ 5'], ["Слово: פרופ' כהן сказал.", "פרופ' כהן"],
  ['слово צה"ל ארה"ב слово', 'צה"ל ארה"ב'], ['The IDF ("צה"ל") was founded.', '"צה"ל"']])
  check("one RTL group: " + want, isoTexts(t, 'ltr').includes(want), ` — ${JSON.stringify(isoTexts(t, 'ltr'))}`);
check("a closing quote after a Hebrew word is not a geresh", isoTexts("the word 'שלום' means peace", 'ltr').join('|') === 'שלום');
check("an arrow emoji does not join an Arabic phrase", isoTexts('Схема: كتاب ➡️ قلم, и всё.', 'ltr').join('|') === 'كتاب|قلم');
check("a formula followed by an Arabic letter is a formula", paragraphDir('كتاب $x$و$y$ قلم.', reader('en'), 'ltr') === 'rtl');
for (const [t, want] of [['y = سعر-1', 'سعر'], ['x = سعر[خصم-1]', 'سعر|خصم'], ['# مرحبا (عالم) (هنا x)', 'مرحبا (عالم)|هنا'],
  ['f(مرحبا (عالم)) / هنا', 'مرحبا (عالم)|هنا'], ['# مرحبا (عالم', 'مرحبا (عالم'], ['# قال 3.5 كتاب', 'قال 3.5 كتاب']]) {
  const got = rtlRunsIn(t).filter(x => x.isolate).map(x => x.text).join('|');
  check("code: " + t, got === want, ` — ${got}`);
}
for (const [name, fn] of [["«ع )» ×13,000 in code", () => rtlRunsIn('ع )'.repeat(13000))], ["«ع (» ×13,000 in code", () => rtlRunsIn('ع ('.repeat(13000))]]) {
  const { ms } = timed(fn); check("no quadratic time: " + name, ms < 1500, ` (${ms.toFixed(0)} ms)`);
}
{
  const h = toHtml('Here is the answer in Arabic as you asked:\n\n- React — مكتبة لبناء واجهات المستخدم الحديثة\n- Vue — إطار عمل تدريجي سهل التعلم\n\nSvelte لا يستخدم Virtual DOM');
  check("an Arabic list «Name — description» is still a hint for its neighbours", /<p dir="rtl">(?:<bdi[^>]*>)?Svelte/.test(h), ` — ${h.slice(h.lastIndexOf('<p'))}`);
}
{
  const el = (tagName, props, ...children) => ({ type: 'element', tagName, properties: props, children });
  const txt = value => ({ type: 'text', value });
  const html = tree => unified().use(rehypeStringify).stringify(tree);
  const t1 = { type: 'root', children: [el('ul', {}, el('li', {}, txt('Formula here '), el('div', { className: ['katex-display'] }, el('span', { className: ['katex'] }, txt('x = 2'))), txt(' and the word كتاب قلم means book, see more english.')))] };
  rehypeBidi({ ui: 'en' })(t1);
  check("a div.katex-display does not shift insert edges", /<bdi[^>]*>كتاب قلم<\/bdi>/.test(html(t1)), ` — ${html(t1)}`);
  const t2 = { type: 'root', children: [el('p', {}, txt('Sources: '), el('span', { role: 'button' }, txt('ref كتاب')), txt(' قلم text and more english.'))] };
  rehypeBidi({ ui: 'en' })(t2);
  check("an insert across the edge of an uncuttable chip is left as it is", !html(t2).includes('<bdi'), ` — ${html(t2)}`);
}
// Final review (13.12).
for (const [t, want] of [['SELECT سعر, كمية - خصم AS صافي FROM t;', 'سعر|كمية|خصم|صافي'], ['cd ~/مستندات/تقارير/src', 'مستندات|تقارير'], ['x = سعر / خصم', 'سعر|خصم'], ['[٢ / البقرة / ١٤٣]', '٢ / البقرة / ١٤٣']]) {
  const got = rtlRunsIn(t).filter(x => x.isolate).map(x => x.text).join('|');
  check("code: operands and path parts in written order: " + t, got === want, ` — ${got}`);
}
{
  const ctl = String.fromCodePoint(0x202E), pdf = String.fromCodePoint(0x202C);
  const h = toHtml('```bash\necho "ab' + ctl + 'cd' + pdf + ' ef"\n```');
  check("code: a bidi control character gets its own labelled isolate", (h.match(/<bdi [^>]*class="bidi-ctrl"[^>]*data-cp="202E"/g) || []).length === 1 && h.includes('data-cp="202C"'), ` — ${h}`);
  check("code: the text with the control characters is unchanged", h.replace(/<[^>]+>/g, '').includes('ab' + ctl + 'cd' + pdf + ' ef'));
}
for (const [t, ui, want] of [['ما الفرق بين Visual Studio Code و JetBrains IntelliJ IDEA؟', 'en', 'rtl'], ['عندي خطأ TypeError: Cannot read properties of undefined في ملف App.jsx، ما الحل؟', 'en', 'rtl'],
  ['مرحبا, I wanted to ask you about the meaning of كتاب', 'en', 'ltr']])
  check(`a lone block with long Latin is ${want}: ${t}`, toHtml(t, ui).startsWith(`<p dir="${want}">`), ` — ${toHtml(t, ui).slice(0, 20)}`);
check("«؟» stays with the Arabic question", isoTexts('Ответ: كيف حالك؟ — спросил он.', 'ltr').includes('كيف حالك؟'));
check("a verse in ornate parentheses is one insert", isoTexts("Qur'an: ﴿إن مع العسر يسرا﴾ — with hardship comes ease.", 'ltr').includes('﴿إن مع العسر يسرا﴾'));
check("a Russian sentence quoting a verse stays LTR", paragraphDir('В суре сказано ﴿إن مع العسر يسرا﴾ — это утешение.', reader('ru')) === 'ltr');
check("a price with ﷼ in a letterless line is not turned LTR", !segment('75.50 ﷼', 'rtl').some(x => x.isolate));
check("curly quotes around an RTL quote stay with the frame", isoTexts('The sign said “مرحبا بك” today.', 'ltr').join('|') === 'مرحبا بك');
check("straight quotes stay with a Hebrew quoted term", isoTexts('Слово המילה "שלום" פירושה тут.', 'ltr').includes('המילה "שלום" פירושה'), ` — ${isoTexts('Слово המילה "שלום" פירושה тут.', 'ltr').join('|')}`);
check("…and wrap together with the insert", /<span class="bidi-tail">“<bdi[^>]*>مرحبا بك<\/bdi>”<\/span>/.test(toHtml('The sign said “مرحبا بك” today.')), ` — ${toHtml('The sign said “مرحبا بك” today.')}`);
{
  const el = (tagName, props, ...children) => ({ type: 'element', tagName, properties: props, children });
  const txt = value => ({ type: 'text', value });
  for (const [name, mid] of [['an empty anchor', el('a', { id: 'x' })], ['a footnote button', el('button', {}, txt('1'))]]) {
    const t = { type: 'root', children: [el('p', {}, txt('The phrase كتاب'), mid, txt(' جديد مفيد is here and more english words.'))] };
    rehypeBidi({ ui: 'en' })(t);
    const h = unified().use(rehypeStringify).stringify(t);
    check(name + " inside an insert does not cut it", (h.match(/<bdi/g) || []).length === 1, ` — ${h}`);
  }
}
// Narrow check of the fixes (13.12).
for (const [t, want] of [['# خطوة 1 - تحميل الملف', 'خطوة 1 - تحميل الملف'], ['mv تقرير-مالي.txt تقرير-سنوي.txt', 'تقرير-مالي|تقرير-سنوي'],
  ['# الملخص السنوي 2024-12-13 تم التحديث', 'الملخص السنوي 2024-12-13 تم التحديث'], ['# المقدمة / الفصل الأول', 'المقدمة / الفصل الأول'], ['x = سعر - خصم', 'سعر|خصم']]) {
  const got = rtlRunsIn(t).filter(x => x.isolate).map(x => x.text).join('|');
  check("code: comment prose, hyphenated names and dates stay whole, single operands split: " + t, got === want, ` — ${got}`);
}
{
  const t = 'The hadith قال رسول الله “إنما الأعمال بالنيات” رواه البخاري is famous.';
  check("an RTL phrase with a quote in “ ” inside is one insert", isoTexts(t, 'ltr').join('|') === 'قال رسول الله “إنما الأعمال بالنيات” رواه البخاري', ` — ${isoTexts(t, 'ltr').join('|')}`);
}
// A right-to-left question with a long English error message inside is RTL, as on claude.ai today.
// (An English sentence with Arabic words at both ends comes out RTL too, as today; it is listed under limitations.)
for (const t of ['ماذا تعني رسالة fatal: not a git repository or any of the parent directories في الطرفية؟',
  'ما معنى once upon a time there was a king في القصة؟', 'پیام connection refused by the remote host on port 5432 یعنی چه؟',
  'מה זה error: cannot find module express when running the server בטרמינל?'])
  check("an RTL question with long Latin text inside is RTL: " + t, toHtml(t).startsWith('<p dir="rtl">') && toHtml('نص عربي قصير هنا.\n\n' + t).includes('<p dir="rtl">' + t.slice(0, 5)), ` — ${toHtml(t).slice(0, 20)}`);
// A formula in code: two-word operands stay apart like single ones; prose joins after a comment marker.
for (const [t, want] of [['السرعة = المسافة المقطوعة / الزمن المستغرق', 'السرعة|المسافة المقطوعة|الزمن المستغرق'],
  ['الربح الصافي = الإيرادات الكلية - التكاليف الكلية', 'الربح الصافي|الإيرادات الكلية|التكاليف الكلية'],
  ['// الحساب: الدخل الشهري - المصاريف', 'الحساب|الدخل الشهري - المصاريف'], ['-- السعر بعد الخصم - الضريبة', 'السعر بعد الخصم - الضريبة']]) {
  const got = rtlRunsIn(t).filter(x => x.isolate).map(x => x.text).join('|');
  check("code: a formula with two-word operands and comment prose: " + t, got === want, ` — ${got}`);
}
// Two quotes joined by an Arabic word are one phrase: «إن» و «أن».
for (const t of ['Частицы «إن» و «أن» требуют винительного падежа.', 'Answer "نعم" أو "لا" depending on the question.'])
  check("a phrase «A1» A2 «A3» is one insert: " + t, isoTexts(t, 'ltr').length === 1, ` — ${isoTexts(t, 'ltr').join('|')}`);
check("quoted words joined by an English or Russian word stay apart",
  isoTexts('The particles «إن» and «أن» take the accusative.', 'ltr').length === 2);
check("«؟» after a space stays with the question", isoTexts('He asked كيف حالك ؟ and left.', 'ltr').includes('كيف حالك ؟'));
for (const [t, want] of [['100 ﷼ → 80 ﷼', '﷼ 80 → ﷼ 100'], ['2024-01-15 → 2024-02-20 (30 ﷼)', '2024-01-15 → 2024-02-20 (30 ﷼)']])   // RTL reading: 100 ﷼ → 80 ﷼
  check("a letterless line with ﷼ and an arrow keeps its order on screen: " + t, screen(t, 'rtl') === want, ` — ${screen(t, 'rtl')}`);
// Live claude.ai check (13.12): an Arabic question with Latin names between Russian lines stays RTL; a glossary list does not.
for (const ui of ['ru', 'en', 'ar']) {
  const h = toHtml('Ответ: كيف حالك؟ — спросил он.\n\nما الفرق بين Visual Studio Code و JetBrains IntelliJ IDEA؟\n\nДальше по-русски.', ui);
  check("an Arabic question with names between Russian lines is RTL (" + ui + ")", /<p dir="rtl">ما الفرق/.test(h), ` — ${h.slice(0, 120)}`);
}
for (const ui of ['ru', 'en'])
  check("a glossary item «A1 — Book» in an English answer stays LTR (" + ui + ")", /<li dir="ltr"><bdi[^>]*>كتاب/.test(toHtml('An English answer.\n\n- كتاب — Book\n- قلم — Pen', ui)));
// File names and identifiers do not vote (NAMES), and only a block clear about its own direction passes a hint on (clearDir).
// Before: a Hebrew sentence with three file names went LTR and took the numbered list below it along; an Arabic or Hebrew
// sentence with two file names in an English answer went LTR.
const dirs = (m, ui, tags = 'p|li') => [...toHtml(m, ui).matchAll(new RegExp(`<(?:${tags}) dir="(rtl|ltr)"`, 'g'))].map(x => x[1]).join(' ');
for (const ui of ['en', 'ru', 'ar', 'he']) {
  const he = dirs('Docker הוא כלי לניהול קונטיינרים.\n\nהקבצים index.html, style.css ו-app.js נמצאים בתיקייה src.\n\n'
    + '1. התקינו את Node.js בגרסה 20\n2. הריצו `npm install`\n3. Restart the server אם צריך', ui);
  check("a Hebrew answer with file names: the paragraph and the list below it are RTL (" + ui + ")", he === 'rtl rtl rtl rtl rtl', ` — ${he}`);
  for (const t of ['הקובץ index.html הוא הדף הראשי, ו-app.js מטפל בלוגיקה.', 'شغّل server.js ثم افتح index.html في المتصفح.']) {
    const got = dirs(`Translation:\n\n${t}\n\nDone.`, ui);
    check("an RTL sentence with file names in an English answer is RTL (" + ui + "): " + t, got === 'ltr rtl ltr', ` — ${got}`);
  }
  // The paragraph with an unquoted command is decided by a weak majority: it must not turn the list after it.
  const list = dirs('Docker הוא כלי לניהול קונטיינרים.\n\nהריצו npm run build ואז npm start.\n\n'
    + '1. התקינו את Node.js בגרסה 20\n2. Restart the server אם צריך\n3. בדקו את הלוגים', ui, 'li');
  check("a doubtful paragraph passes no hint: the Hebrew list after it stays RTL (" + ui + ")", list === 'rtl rtl rtl', ` — ${list}`);
  // And names do not turn left-to-right lines.
  const en = dirs('The files index.html and app.js contain the word مرحبا.\n\n1. Open the file\n2. Save it', ui);
  check("file names in an English line with an RTL word keep the answer LTR (" + ui + ")", en === 'ltr ltr ltr', ` — ${en}`);
  const ru = dirs('Используйте useState и useEffect; слово كتاب храните в i18n/ar.json.', ui);
  check("identifiers in a Russian line with an RTL word keep it LTR (" + ui + ")", ru === 'ltr', ` — ${ru}`);
}
{
  const ctl = String.fromCodePoint(0x202E);
  const { r: h, ms } = timed(() => toHtml('```\n' + ('a' + ctl).repeat(5000) + '\n```'));
  check("code: 5,000 control characters — fast, 200 labels and one «+4800», the text unchanged",
    ms < 1500 && (h.match(/class="bidi-ctrl"/g) || []).length === 201 && h.includes('data-cp="202E +4800"') && h.replace(/<[^>]+>/g, '').split(ctl).length === 5001, ` (${ms.toFixed(0)} ms)`);
}
{
  // The composer fix of the page script, in jsdom: imports made absolute, the CSS left out.
  const { JSDOM } = await import('jsdom');
  const { readFileSync } = await import('node:fs');
  const { window: w } = new JSDOM('<!doctype html><html><head></head><body><div class="ProseMirror" contenteditable="true"></div></body></html>', { url: 'https://claude.ai/', pretendToBeVisual: true });
  const keys = ['window', 'document', 'MutationObserver', 'localStorage', 'location'];
  const saved = keys.map(k => Object.getOwnPropertyDescriptor(globalThis, k));
  for (const k of keys) Object.defineProperty(globalThis, k, { value: k === 'window' ? w : w[k], configurable: true, writable: true });
  const src = readFileSync(new URL('../src/page-fix.mjs', import.meta.url), 'utf8')
    .replace(/from '\.\/([\w-]+\.mjs)'/g, (_, f) => `from '${new URL('../src/' + f, import.meta.url).href}'`).replace(/^import css from .*$/m, "const css = '';");
  const { startPageFix } = await import('data:text/javascript,' + encodeURIComponent(src));
  const tick = (ms = 0) => new Promise(r => setTimeout(r, ms));
  const pm = w.document.querySelector('.ProseMirror');
  startPageFix('claude.ai'); await tick();
  const para = (t, dir) => { const p = w.document.createElement('p'); p.textContent = t; p.setAttribute('dir', dir); return p; };
  pm.dispatchEvent(new w.Event('paste', { bubbles: true }));
  pm.replaceChildren(...Array.from({ length: 30 }, (_, i) => para(`React مكتبة لبناء واجهات المستخدم الحديثة جدا ${i}`, 'ltr')));
  await tick(5);
  check("composer: a paste of 30 lines is fixed whole", [...pm.querySelectorAll('p')].every(p => p.getAttribute('dir') === 'rtl'));
  // A stock editor puts its own dir back on every change: the fix backs off and, after three back-offs, stops for good.
  let writes = 0;
  pm.replaceChildren(para('React مكتبة لبناء واجهات المستخدم الحديثة جدا', 'ltr'));
  new w.MutationObserver(ms => { for (const m of ms) if (m.target.isConnected && m.target.getAttribute('dir') === 'rtl') { writes++; m.target.replaceWith(para(m.target.textContent, 'ltr')); } })
    .observe(pm, { subtree: true, attributes: true, attributeFilter: ['dir'] });
  for (let k = 0; k < 10; k++) { pm.dispatchEvent(new w.Event('input', { bubbles: true })); await tick(5); }
  check("composer: a fight with the editor stays bounded", writes > 0 && writes <= 80, ` — ${writes}`);
  // Code page: the parts of a long reply have no data-is-streaming; the transcript row tells what is finished.
  const row = (s) => `<div data-perf-row-streaming="${s}"><div data-testid="assistant-message"><div data-cds="Prose"><p dir="ltr">React مكتبة لبناء واجهات المستخدم</p></div></div></div>`;
  const talk = w.document.createElement('div');
  talk.innerHTML = row(false) + row(true);
  w.document.body.append(talk);
  await tick(400);
  const isFixed = k => !!talk.children[k].querySelector('[data-rtl-copy] p[dir="rtl"]');
  check("Code page: a part of a long reply is fixed, one still streaming is not yet", isFixed(0) && !isFixed(1));
  talk.children[1].setAttribute('data-perf-row-streaming', 'false');
  await tick(400);
  check("Code page: the part is fixed once it has finished streaming", isFixed(1));
  w.close(); await tick(400);   // the page script's own 300 ms timer runs while the globals are still here
  keys.forEach((k, i) => saved[i] ? Object.defineProperty(globalThis, k, saved[i]) : delete globalThis[k]);
}

console.log(fails ? `\nFailures: ${fails}` : '\nAll passed.');
process.exitCode = fails ? 1 : 0;

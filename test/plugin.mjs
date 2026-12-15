// Checks the rehype-bidi plugin on the mini-chat conversation: block directions, isolation of opposite-direction runs,
// and no invisible characters in the text. Run from the project root: node test/plugin.mjs
import { readFileSync } from 'node:fs';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkRehype from 'remark-rehype';
import rehypeStringify from 'rehype-stringify';
import rehypeBidi from '../src/rehype-bidi.mjs';
import { MESSAGES } from '../src/chat-content.mjs';

const render = md => unified().use(remarkParse).use(remarkGfm).use(remarkRehype).use(rehypeBidi, { ui: 'ru' }).use(rehypeStringify).processSync(md).toString();
const render2 = md => unified().use(remarkParse).use(remarkGfm).use(remarkRehype).use(rehypeBidi, { ui: 'ru', blocks: false }).use(rehypeStringify).processSync(md).toString();
const answers = MESSAGES.filter(m => m.role === 'assistant');
const [ru, , ar, he] = answers.map(m => render(m.text));
const blocks = (html, tag) => [...html.matchAll(new RegExp(`<${tag} dir="(\\w+)"`, 'g'))].map(m => m[1]);

let fails = 0;
const check = (name, ok) => { console.log(`${ok ? '✓' : '✗'} ${name}`); if (!ok) fails++; };

check('English answer: all paragraphs LTR except the Arabic quote', blocks(ru, 'p').filter(d => d === 'rtl').length === 1);
check('English answer: glossary list LTR, every item LTR', blocks(ru, 'ul')[0] === 'ltr' && blocks(ru, 'li').every(d => d === 'ltr'));
check('English answer: pairs isolated — «الناش» in <bdi dir="rtl"> together with its quotes', /<bdi dir="rtl" data-bidi="iso" class="bidi-block">«الناش»<\/bdi>/.test(ru));
check('English answer: years in Arabic digits isolated', /<bdi dir="rtl" data-bidi="iso"[^>]*>«?١٩٣٩»?<\/bdi>/.test(ru));
check('English answer: Arabic blockquote RTL', /<blockquote dir="rtl">/.test(ru));
check('English answer: code block LTR, Arabic strings in it isolated', /<pre dir="ltr">/.test(ru) && /<bdi dir="rtl" data-bidi="iso">"?الناش"?<\/bdi>/.test(ru));
check('Arabic answer: heading, paragraphs and list RTL', blocks(ar, 'h2')[0] === 'rtl' && blocks(ar, 'ol')[0] === 'rtl' && blocks(ar, 'li').every(d => d === 'rtl'));
check('Arabic answer: table RTL', blocks(ar, 'table')[0] === 'rtl');
check('Arabic answer: React isolated as LTR', /<bdi dir="ltr" data-bidi="iso"[^>]*>React<\/bdi>/.test(ar));
check('Arabic answer: inline code dir="ltr"', ar.includes('<code dir="ltr">fetch()</code>'));
check('Arabic answer: English blockquote LTR', /<blockquote dir="ltr">/.test(ar));
check('Hebrew: paragraph and list RTL', blocks(he, 'p')[0] === 'rtl' && blocks(he, 'ul')[0] === 'rtl');
check('an insert is one block; the mark after it is wrapped with it: «الناس», → <span class="bidi-tail">', /<span class="bidi-tail"><bdi dir="rtl" data-bidi="iso" class="bidi-block">«الناس»<\/bdi>,<\/span>/.test(ru));
check('inside a code block, inserts are not blocks (code wraps its own way)', !/<pre[^>]*>[\s\S]*bidi-block[\s\S]*<\/pre>/.test(ru));
check('without the blocks option — markup without classes', !render2(MESSAGES.find(m => m.role === 'assistant').text).includes('bidi-block'));
// Everything in one message, as in the demo on claude.ai: sections in different languages separated by '---'.
const demo = render(readFileSync(new URL('../demo/ru.txt', import.meta.url), 'utf8').split('\n').slice(2).join('\n'));
const dd = [...demo.matchAll(/<(h[1-6]|p|ul|ol|li|table|blockquote) dir="(\w+)"/g)].map(m => m[1] + ':' + m[2]);
const heb = [...demo.matchAll(/<(p|ul|li) dir="(\w+)">[^<]*[\u05D0-\u05EA]/g)].map(m => m[2]);
check('one message in three languages: Hebrew paragraphs and list RTL', heb.length >= 3 && heb.every(d => d === 'rtl'));
check('one message in three languages: Arabic heading after the rule RTL', /<h2 dir="rtl">مقارنة/.test(demo));
check('one message in three languages: Russian glossary LTR', /<ul dir="ltr">\s*<li dir="ltr"><bdi dir="rtl"[^>]*>الناس/.test(demo));
check('no invisible direction characters in the markup', ![ru, ar, he].some(h => /[\u200E\u200F\u202A-\u202E\u2066-\u2069\u061C]/.test(h)));
// Do no harm (12.12): in text that does not mix scripts the plugin changes nothing but the dir attribute. Before this, a
// bare link in English text became a whole-insert block and wrapped differently.
const NO_MIX = {
  en: '# Notes\n\nThis **update** fixes bugs in `parse()` and adds a [link](https://example.com/a?b=1).\n\n1. First (with brackets) and "quotes"\n2. Second: 5-7, 2026-12-12, 50%\n\n> A quote — with a dash.\n\n| Name | Value |\n|---|---|\n| alpha | 1 |\n\n```js\nconst x = "hi";\n```\n\nFootnote[^1] 🙂 &amp;.\n\n[^1]: The note.\n\n---\n\nURL https://claude.ai/chat/abc and https://example.com/some/really/long/path?query=1&x=2.',
  ru: '## Заметка\n\nПривет, «мир» — *тест* (со скобками), код `foo()`, год 2026, ссылка https://example.com/путь.\n\n- пункт: React, Vue',
  ar: '## ملاحظات\n\nهذا **تحديث** يصلح ثلاثة أخطاء، (بين قوسين) و«اقتباس». السنة ١٤٤٧، والنطاق ٥–٧.\n\n- البند الثاني؟',
  he: '## הערות\n\nזהו **עדכון** שמתקן שגיאות (בסוגריים) ו"ציטוט". השנה 2026, טווח 5–7.\n\n- פריט שני?',
};
const bare = md => unified().use(remarkParse).use(remarkGfm).use(remarkRehype).use(rehypeStringify).processSync(md).toString();
const withUi = (md, ui) => unified().use(remarkParse).use(remarkGfm).use(remarkRehype).use(rehypeBidi, { ui }).use(rehypeStringify).processSync(md).toString();
check('unmixed text (en, ru, ar, he; UI en, ru, ar) — same markup, only dir changes', ['en', 'ru', 'ar'].every(ui => Object.values(NO_MIX).every(md => withUi(md, ui).replace(/ dir="(ltr|rtl)"/g, '') === bare(md))));

console.log(fails ? `\nFailures: ${fails}` : '\nAll passed.');
process.exitCode = fails ? 1 : 0;

// Property tests: rules every paragraph must obey, checked over the whole corpus instead of one gold example at a time.
// They catch a rule that fixes one case but breaks a class of cases.
//  P1 Monotonic context: a context can only pull a block towards itself. If a block alone is clearly X (one script outweighs
//     the other 3 to 1, names and code left out: clearDir), a neighbour of direction X keeps it X. A weak decision may follow its neighbours.
//  P2 Names do not vote: replacing a file name or identifier with a shorter or longer one never changes the direction.
//  P3 Adding a name does not change the direction: one more file name in a sentence is not one more word of a language.
// Run: node test/properties.mjs [--verbose]
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { paragraphDir, reader, NAMES, clearDir } from '../src/rtl-fix.mjs';
import { GROUPS } from '../src/cases.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const VERBOSE = process.argv.includes('--verbose');
const json = f => JSON.parse(readFileSync(join(here, f), 'utf8'));

// Corpus: every paragraph of every public set, chat messages split into blocks (code fences and table rows left out).
const paras = new Set();
const addMd = md => {
  let fence = false;
  for (const block of md.split(/\n\s*\n/)) {
    for (const line of block.split('\n')) {
      if (/^\s*(```|~~~)/.test(line)) { fence = !fence; continue; }
      if (fence || /^\s*\|/.test(line) || !/\p{L}/u.test(line)) continue;
      paras.add(line.replace(/^\s*(?:[-*+]|\d+[.)]|#{1,6}|>)\s+/, '').trim());
    }
  }
};
for (const g of GROUPS) for (const c of g.cases) if (c.kind !== 'code') paras.add(c.text.replace(/\n/g, ' '));
for (const f of ['scripts-samples.json', 'twins-samples.json']) for (const c of json(f)) paras.add(c.text.replace(/\n/g, ' '));
for (const m of json('chat-samples.json')) addMd(m.md);
// Plus sentences that mix right-to-left words with file names and identifiers, the class these properties are about.
for (const t of [
  'הקבצים index.html, style.css ו-app.js נמצאים בתיקייה src.',
  'עדכנו את package.json ואת tsconfig.json לפני ההרצה.',
  'ثبّت الحزم express و cors و dotenv.',
  'عدّل الملفات package.json و tsconfig.json و vite.config.ts ثم أعد التشغيل.',
  'استخدم useState و useEffect و useMemo في المكوّن.',
  'فایل‌های main.py و utils.py و config.yaml را بررسی کنید.',
  'Open index.html and app.js, then check the src folder.',
  'The files main.py and utils.py are in the repo.',
]) paras.add(t);
const corpus = [...paras].filter(t => /\p{L}/u.test(t) && /[\p{scx=Arabic}\p{scx=Hebrew}]/u.test(t));

// A name, as the code defines it (NAMES in src/rtl-fix.mjs): file names, paths, snake_case, dotfiles, camelCase.
const NAME = new RegExp(NAMES.source, 'gu');

let checks = 0;
const fails = { P1: [], P2: [], P3: [] };
for (const ui of ['en', 'ar']) {
  const rd = reader(ui);
  for (const t of corpus) {
    const alone = paragraphDir(t, rd, null);
    // P1
    for (const ctx of ['ltr', 'rtl']) {
      checks++;
      const sure = clearDir(t, rd);
      if (alone === ctx && sure && paragraphDir(t, rd, ctx) !== ctx) fails.P1.push(`[${ui}] alone=${alone}, in ${ctx} context → ${paragraphDir(t, rd, ctx)} · ${t}`);
    }
    // P2: every name → a short name and → a long name, alone and in both contexts.
    if (NAME.test(t)) {
      NAME.lastIndex = 0;
      for (const sub of ['a.b', 'very_long_module_name.config.ts']) {
        const t2 = t.replace(NAME, sub);
        for (const ctx of [null, 'ltr', 'rtl']) {
          checks++;
          const a = paragraphDir(t, rd, ctx), b = paragraphDir(t2, rd, ctx);
          if (a !== b) fails.P2.push(`[${ui}] ctx=${ctx}: ${a} → ${b} after names → «${sub}» · ${t}`);
        }
      }
    }
    NAME.lastIndex = 0;
    // P3: one more name after the first word.
    const t3 = t.replace(/^(\S+)/, '$1 config.yaml');
    for (const ctx of [null, 'ltr', 'rtl']) {
      checks++;
      const a = paragraphDir(t, rd, ctx), b = paragraphDir(t3, rd, ctx);
      if (a !== b) fails.P3.push(`[${ui}] ctx=${ctx}: ${a} → ${b} after adding «config.yaml» · ${t}`);
    }
  }
}

const total = fails.P1.length + fails.P2.length + fails.P3.length;
console.log(`Paragraphs with right-to-left letters: ${corpus.length}; checks: ${checks}`);
for (const [k, v] of Object.entries(fails)) {
  console.log(`${k}: ${v.length} failures`);
  for (const f of v.slice(0, VERBOSE ? Infinity : 8)) console.log('  - ' + f);
  if (!VERBOSE && v.length > 8) console.log(`  … ${v.length - 8} more (--verbose)`);
}
console.log(total ? `\n${total} property failures.` : '\nAll passed.');
process.exit(total ? 1 : 0);

// rtl-fix.mjs — DOM-free reference logic: paragraph direction and isolation of embedded runs.
// The idea: (1) a paragraph's direction follows its frame, i.e. the dominant script outside code,
// formulas, links, quotes, brackets and explicit isolates; (2) every run in the opposite direction
// is isolated, so neighbouring words and punctuation can't reorder around it.
//
// Edge cases found on real chat text:
//  - A leading LRM/RLM/ALM is an explicit author choice; text inside FSI/LRI/RLI…PDI doesn't vote.
//  - Square brackets don't vote, same as quotes; with a weak majority (under 1.5x) the frame's first letter decides.
//  - A quote written entirely in the opposite-direction script is a single isolate,
//    punctuation inside included («راجعه: محمد…»).
//  - In an Arabic frame, an LTR run extends across punctuation up to the next LTR letter
//    (Arabic script has its own ، ؛ ؟, so a Latin , ; ? between LTR words belongs to those words)
//    and takes along closing quotes and brackets opened inside it.

const RTL_CLASS = String.raw`\p{scx=Arabic}\p{scx=Hebrew}\p{scx=Syriac}\p{scx=Thaana}\p{scx=Nko}\p{scx=Samaritan}\p{scx=Mandaic}\p{scx=Adlam}\p{scx=Hanifi_Rohingya}`;
const R = `[${RTL_CLASS}]`;
const RL = `(?:(?=\\p{L})${R})`;               // a letter of an RTL script
const LL = `(?:(?!${R})\\p{L})`;               // any other letter
// What can join an RTL run: spaces and newlines, ZWNJ, ZWJ, hyphen, maqaf, digits, slash.
// A slash between Arabic words separates alternatives within one Arabic phrase («الفكرة المحمدية / القرآنية»).
// Arabic ، ؛ ؟ are already in R (Script_Extensions = Arabic), so they join too.
// A newline inside a paragraph renders as a space, so it doesn't split the phrase.
// + an ellipsis inside an Arabic phrase («A1 A2… A3» is one phrase) and invisible separators (ZWSP, WJ, BOM,
// soft hyphen, RLM, ALM), which do not break the phrase.
const JOIN_R = String.raw`[ \t\n\u00A0\u200C\u200D\-\u05BE0-9/()\uFD3E\uFD3F\u2026\u00AD\u200B\u2060\uFEFF\u200F\u061C]`;   // + parentheses inside an Arabic phrase: «A1 (١٤٧٥) A2», «A2 (A1)»
// What can join an LTR run: spaces and word-internal marks (file names, URLs, version numbers).
// Also an opening bracket or quote followed by a letter. In a Hebrew line such as
// «מקלדת — keyboard (fem., pl. מקלדות)» the bracket then opens inside the LTR run, so extendToMatching
// keeps it whole up to its closer; without this the run breaks at every comma (Hebrew uses Latin punctuation).
// Latin words in an RTL line are joined by anything except RTL letters and bidi controls: spaces, digits, punctuation,
// symbols and invisible separators (ZWSP, soft hyphen, WJ, BOM). The Unicode algorithm itself does this — a neutral
// between two Latin letters takes their direction; without it «AT&T», «Settings → Privacy», «cd src && npm test» and
// Windows paths were cut into pieces that swapped places.
const JOIN_L = String.raw`[^\p{L}\p{M}${RTL_CLASS}\u200F\u061C\u202A-\u202E\u2066-\u2069]`;   // + transliteration apostrophes: al-Isra’, ‘Abd
// Same for an Arabic frame, plus Latin punctuation, quotes and brackets.
const JOIN_L_AR = JOIN_L;

// Arabic-Indic and Persian digits. Numbers written with them are part of the Arabic text: without isolation,
// «١٩٣٩» → «١٩٢٩» swaps places just like a pair of words; «[سورة: ١٣]» and «١٠/١٦» are each one Arabic reference.
const ARD = String.raw`[\u0660-\u0669\u06F0-\u06F9]`;
const ARD_RE = new RegExp(ARD, 'u');
// Explicit embeddings, overrides and author isolates (LRE…PDF, LRI, RLI, FSI, PDI): such text is left as it is.
const EMBEDDING = /[\u202A-\u202E\u2066-\u2069]/u;
// A count in European digits right before a slash belongs to the frame, not to the Arabic phrase: in a Russian line
// «A1 (37) / A2 (20) — time» is two words, each with its own count. Without this the run swallowed «(37) /» but not
// «(20)», which then landed next to A1 on screen. «A1 (١٤٧٥) A2», «A2 (A1)» and «A1 / A2» still stay one phrase.
// + inside an Arabic phrase in an LTR line: inline code, an image (￼), an emoji and a number with a separator («3.5», «1,500»,
// «10:30»). For the Unicode algorithm these are neutrals or one number, and claude.ai shows such a phrase as one group today;
// without them it was split into two inserts in reversed order.
// Arrows and pointing hands do not join, emoji or not: inside one RTL group «A1 ➡️ A2» showed the arrow pointing back, while a
// plain «→» keeps the author's order.
const ARROWS = String.raw`[\u2190-\u21FF\u2794-\u27BF\u2934\u2935\u2B05-\u2B0D\u25B6\u25C0\u23E9-\u23EF\u{1F446}-\u{1F449}\u{1F519}-\u{1F51D}]`;
const EMOJI_JOIN = String.raw`[\uFFFC\uFE0F\u20E3\u{1F3FB}-\u{1F3FF}]|(?!${ARROWS})\p{Extended_Pictographic}`;
const JOIN_R_EXTRA = `${EMOJI_JOIN}|(?<=[0-9])[.,:](?=[0-9])`;
const JOIN_R_RUN = `(?:(?!\\([0-9]+\\)[ \\u00A0]*\\/)(?:${JOIN_R}|${JOIN_R_EXTRA}))`;
// Arabic ، ؛ ؟ ۔ hold an Arabic phrase together («A1، A2»), but at the end of a run, before Russian or English text,
// they belong to the frame, just like the Latin mark typed in the same place: in «Root — A1؛ from it…» the ؛ would
// otherwise show up in front of the word (twin pairs). A mark right before a closing quote goes into the run
// together with the quotes (takeEnclosing): «كيف حالك؟».
const ARP = String.raw`[\u060C\u061B\u061F\u06D4]`;
// «؟» and the Urdu full stop «۔» end their own sentence, so they stay with the run before them unless a
// letter follows right away: at frame level «؟» showed in front of an Arabic question in an LTR line. The ornate parentheses
// ﴿ ﴾ of a verse are a pair (PAIRS), not part of the run: alone, the closing one went into the run and the two showed side by side.
const R_IN = `(?:(?![\\uFD3E\\uFD3F]|${ARP})${R}|${ARP}(?=${JOIN_R}*(?:${RL}|${ARD}))|[ \\u00A0]*[\\u061F\\u06D4](?![\\p{L}\\p{N}]))`;   // + after a space: «A1 A2 ؟»
// A number right after an Arabic letter belongs to the Arabic run: «ص374», «ج2» (volume, page); otherwise the number was torn
// off and landed next to the start of the phrase. ZWJ and ZWNJ at a word edge too, so the letter keeps its form,
// before the first letter as well («final form ZWJ+ه» in a teaching text). The rial ﷼ and afghani ؋ signs are strong RTL
// symbols (class AL), not letters: without them «۱۰۰ ﷼» in a Russian line showed in left-to-right order.
const CUR = String.raw`[\uFDFC\u060B]`;
const CUR_RE = new RegExp(CUR, 'u'), ARROW_RE = new RegExp(ARROWS, 'u'), CUR_NUM_RE = new RegExp(`${CUR}[^]*[0-9]`, 'u');   // a number after ﷼ inside a left-to-right run turns Arabic and jumps («100 ﷼ → 80 ﷼»): such a line stays RTL
// A chain of ZWJ/ZWNJ starts a run only at its first mark (otherwise the search from every position
// of the chain ran to its end, quadratic time); an ASCII quote or apostrophe between two Hebrew letters is a gershayim or
// geresh inside the word (צה"ל, ג'ון), not a quote; a prefix with a hyphen or maqaf before a number is one group («ב-2024»).
// In prose a number after a prefix keeps its separators and a range («ב-12:30», «ב-1,200», «ב-2024–2025»;
// before, «:30» stayed outside and the number showed torn), after a maqaf too («ה־3»); a geresh ends an abbreviation before
// the next Hebrew word («פרופ' כהן»); a number after a currency sign that follows a word («A1 ﷼ 5»). In code a number joins
// only right after a letter: with «-» there, «y = A1-1» showed as «y = 1-A1».
const NUM_TAIL = String.raw`(?:[.,:][0-9]+)*(?:[-\u2013][0-9]+(?:[.,:][0-9]+)*)?`;
const PROSE_R = `(?<=${RL}|\\u05BE)-?[0-9]+${NUM_TAIL}|(?<=\\p{sc=Hebrew})['’](?=[ \\u00A0]+(?=\\p{L})\\p{sc=Hebrew})|(?<=${RL}[ \\u00A0]?${CUR})[ \\u00A0]?[0-9]+(?:[.,][0-9]+)*`;
const rtlRunSrc = (join, prose) => `(?:(?<![\\u200C\\u200D])[\\u200C\\u200D]+(?=${RL}))?(?:${RL}|${ARD}|${CUR})(?:${R_IN}|\\p{M}|[\\u200C\\u200D]|(?<=\\p{sc=Hebrew})["'’](?=\\p{sc=Hebrew})|${join}+(?=${RL}|${ARD}|${CUR})|${prose ? PROSE_R : `(?<=${RL})[0-9]+`}|[ \\u00A0:/.]+(?=${ARD}))*`;
const RTL_RUN = new RegExp(rtlRunSrc(JOIN_R_RUN, true), 'gu');
// In code, a bracket joins an Arabic run only if its pair is in the same run («# A1 (A2) A3» is one comment phrase); an
// unpaired one ends the run. Otherwise «y = f(A1) - A2» showed as «y = f(A2 - (A1» and «max(A1) / (A2)» as «max(A2) / (A1)»,
// operands swapped. Emoji (not arrows) and a decimal point join a comment phrase («# A1 3.5 A2»);
// a comma or a colon between digits does not: in code they separate arguments and slices.
// In code a hyphen or a slash between RTL names is an operator or a path separator, not part of a phrase:
// «A1 - A2», «A1 / A2», «~/A1/A2/src» showed with the operands swapped (as on claude.ai today). Each name is its own run now.
const JOIN_R_CODE = String.raw`[ \t\n\u00A0\u200C\u200D\u05BE0-9()\u2026\u00AD\u200B\u2060\uFEFF\u200F\u061C]`;
// Next to Arabic-Indic digits a slash or hyphen still joins: «[٢ / A1 / ١٤٣]» in backticks is one reference, not a path.
// A hyphen between RTL letters with no spaces is part of a name («A1-A2.pdf», a branch); a hyphen or slash
// between digits is a date or a range; « - » or « / » next to two RTL words is a comment's prose («# A1 1 - A2 A3»). Only single
// words around an operator and path parts stay apart: «A1 - A2», «~/A1/A2/src».
const W_RTL = `(?:${RL}|\\p{M})+`;
// Prose only after a comment marker on the same line (# // -- /* <!--) or in a line without «=». In a formula «A1 = A2 A3 / A4 A5»
// the right-hand side as one phrase would read the other way round next to «A1 = A2 / A3», where the operands stay apart.
const PROSE_LINE = String.raw`(?:(?<=(?:#|\/\/|--|\/\*|<!--)[^\n]*)|(?<!=[^\n]*)(?![^\n]*=))`;
const RTL_RUN_CODE = new RegExp(rtlRunSrc(`(?:(?!\\([0-9]+\\)[ \\u00A0]*\\/)(?:${JOIN_R_CODE}|${EMOJI_JOIN}|(?<=[0-9])\\.(?=[0-9])|(?<=${ARD}[ \\u00A0]*)[-/]|(?<=${RL})-(?=${RL})|(?<=[0-9])[-/](?=[0-9])|(?=[-/])${PROSE_LINE}(?:(?<=${W_RTL}[ \\u00A0]+${W_RTL}[ \\u00A0]*)[-/]|[-/](?=[ \\u00A0]*${W_RTL}[ \\u00A0]+${RL}))))`, false), 'gu');
// The pieces of a code run between its unpaired brackets (a closer with no opener; an opener with no closer, unless keepOpen),
// in one pass. Closers right after the run that pair openers inside it are taken first («# A1 (A2)» at the end of a line).
// A piece starts at its first RTL character and ends at its last letter, mark, digit, sign or bracket: the step back no longer
// crosses a «)» paired inside the piece («# A1 (A2) (A3»). Before, the rest of the run was searched again after every cut:
// quadratic time on «ع )» repeated.
const RUN_START = new RegExp(`(?:(?<![\\u200C\\u200D])[\\u200C\\u200D]+(?=${RL}))?(?:${RL}|${ARD}|${CUR})`, 'gu');
const KEEP_END = /[\p{L}\p{M}\p{N}\uFDFC\u060B\u200C\u200D()]/u;
function codePieces(s, a, b, keepOpen) {
  const open = [];
  for (let i = a; i < b; i++) { if (s[i] === '(') open.push(i); else if (s[i] === ')' && open.length) open.pop(); }
  let e = b, keep;
  while (open.length && s[e] === ')') { open.pop(); e++; }
  const pieces = [], st = new RegExp(RUN_START.source, 'gu');
  let next = null;
  const startAt = (pos) => { if (!next || next.index < pos) { st.lastIndex = pos; next = st.exec(s) ?? { index: Infinity }; } return next.index; };
  const push = (ps, j) => {
    while (j > ps) {   // back by whole characters: a letter outside the BMP is a surrogate pair
      const k = j - 2 >= ps && /[\uDC00-\uDFFF]/.test(s[j - 1]) && /[\uD800-\uDBFF]/.test(s[j - 2]) ? j - 2 : j - 1;
      if (KEEP_END.test(s.slice(k, j))) break;
      j = k;
    }
    if (j > ps) pieces.push([ps, j]);
  };
  // Brackets are paired from the piece's own start: a closer whose opener lies before it ends the piece («max(A1) / (A2)»).
  // Openers still open at the end of the run end it at the first of them; the parts between them are balanced and are walked
  // once more, so every character is looked at no more than twice.
  const walk = (pos, bound) => {
    for (let ps = startAt(pos); ps < bound; ps = startAt(pos)) {
      const stack = [];
      let i = ps;
      for (; i < bound; i++) {
        if (s[i] === '(') stack.push(i);
        else if (s[i] === ')') { if (stack.length) stack.pop(); else break; }
      }
      if (i < bound) { push(ps, i); pos = i + 1; continue; }
      if (!stack.length || (keep ??= keepOpen(e))) { push(ps, bound); return; }
      push(ps, stack[0]);
      for (let k = 0; k < stack.length; k++) walk(stack[k] + 1, k + 1 < stack.length ? stack[k + 1] : bound);
      return;
    }
  };
  walk(a, e);
  return { e, pieces };
}
// Digits right before a Latin letter belong to the run: «5G», «4K», «100USD», «1920x1080» (otherwise «G5»).
// A number starts a run only at its first digit (otherwise 20,000 digits in an Arabic paragraph took seconds per pass); a degree
// sign between the number and the letter goes with them: «25°C».
const LTR_HEAD = `(?:(?<![0-9]|[0-9][.,:])[0-9]+(?:[.,:][0-9]+)*°?(?=${LL}))?${LL}`;
// Superscript and subscript digits and signs end a Latin run: «m²», «CO₂», «x² + y² = r²» (otherwise the index jumped to the
// other side).
const SUPSUB = String.raw`[\u00B2\u00B3\u00B9\u2070-\u209F]`;
const LTR_RUN = new RegExp(`${LTR_HEAD}(?:${LL}|\\p{M}|[0-9]|${SUPSUB}|${JOIN_L}+(?=${LL}|[0-9]))*(?:\\(\\)|\\[\\])?`, 'gu');
const LTR_RUN_AR = new RegExp(`${LTR_HEAD}(?:${LL}|\\p{M}|[0-9]|${SUPSUB}|${JOIN_L_AR}+(?=${LL}|[0-9]))*(?:\\(\\)|\\[\\])?`, 'gu');

// Code, formulas and URLs are always LTR isolates and never vote on direction.
// A formula as in TeX: no space after the opening «$» or before the closing one, no digit after the closing one, no RTL
// letters inside. Otherwise two prices «$5 … $10» became one "formula" and a price was torn from its item.
// A link does not take trailing punctuation, Arabic ؟ ، ؛ ۔ included. Brackets in a link belong to it when paired
// («…/wiki/Foo_(bar)», as with GFM autolinks); an unpaired closing one belongs to the frame («(see https://x.com/a)»).
// Otherwise «)» was torn from the link and, in an RTL line, showed mirrored at its start.
// An RTL letter may follow a formula («$x$و» in an Arabic line is a formula again); a Latin one may not.
const PROT_SRC = String.raw`\x60[^\x60\n]+\x60|\$(?=[^\s$])[^$\n\p{scx=Arabic}\p{scx=Hebrew}]*[^\s$\p{scx=Arabic}\p{scx=Hebrew}]\$(?![0-9]|${LL})|https?:\/\/(?:\((?:[^\s()]|\([^\s()]*\))*\)|\((?!(?:[^\s()]|\([^\s()]*\))*\))|\)(?=[^\s()<>.,;:!?…»”'"\u061F\u060C\u061B\u06D4])|[^\s()])*(?:\((?:[^\s()]|\([^\s()]*\))*\)|[^\s().,;:!?…»”'"\u061F\u060C\u061B\u06D4])`;
// No letter after a formula («$HOME/$USER» is not one); in a link, one level of nested brackets
// («…/A_(B_(C))») and a «)» in the middle when the address goes on after it («…/a)b»), as GFM autolinks do.
// Names: identifiers that belong to no language, so they never vote on a paragraph's direction (they are still isolated).
// A Latin token with an inner dot, slash or underscore (index.html, src/app, DATABASE_URL, Node.js), a dotfile (.env), or a
// lower-to-upper case change inside (useState, JavaScript, macOS). Before, «index.html» counted as two English words:
// a Hebrew sentence with three file names turned LTR, and «index.js هو الملف الرئيسي.» turned LTR once the name was long enough.
// One definition for every rule below, instead of a special case per kind of name (test/properties.mjs, P2 and P3).
export const NAMES = /(?<![\p{L}\p{N}.])(?:(?=[A-Za-z0-9_./]*[A-Za-z])[A-Za-z0-9]+(?:[._/][A-Za-z0-9]+)+|\.[A-Za-z][A-Za-z0-9]*|[A-Za-z]*[a-z][A-Z][A-Za-z0-9]*)(?![\p{L}\p{N}])/gu;
const PROTECTED_RE_ONE = new RegExp('^(?:' + PROT_SRC + ')$', 'u');   // the whole piece is code, a formula or a link
const PROTECTED = new RegExp(PROT_SRC, 'gu');
// Quotes (paired ones only) don't vote: the frame around them sets the paragraph language.
// A straight quote between two Hebrew letters is a gershayim inside a word, not a quote mark: «צה"ל ארה"ב» is two words, not a
// quote between them (before, the letters of both words showed mixed).
const GERSH = String.raw`(?<=\p{sc=Hebrew})"(?=\p{sc=Hebrew})`, QMARK = String.raw`(?:(?<!\p{sc=Hebrew})"|"(?!\p{sc=Hebrew}))`;
// A verse in ornate parentheses ﴿…﴾ is a quote too: «The surah says ﴿…﴾» stays an English sentence.
const QUOTED = new RegExp(String.raw`«[^«»\n]*»|“[^“”\n]*”|„[^„“\n]*“|${QMARK}(?:[^"\n]|${GERSH})*${QMARK}|‹[^‹›\n]*›|\uFD3F[^\uFD3E\uFD3F\n]*\uFD3E`, 'gu');
// Square brackets don't vote: they hold references and numbers. Parentheses do: they often carry the author's
// own voice («(we have a scan too)»).
const BRACKETED = /\[[^[\]\n]*\]/gu;
// Explicit isolates in the text (FSI/LRI/RLI … PDI): the author has already marked the run.
const ISOLATED = /[\u2066-\u2068][^\u2066-\u2069]*\u2069/gu;
const LEAD_MARK = /^[\s\u2066-\u2069]*([\u200E\u200F\u061C])/u;

const RL_RE = new RegExp(RL, 'u');
const isRtlLetter = ch => RL_RE.test(ch);
const isLetter = ch => /\p{L}/u.test(ch);

function countDir(text) {
  let r = 0, l = 0;
  for (const ch of text) {
    if (!isLetter(ch)) continue;
    if (isRtlLetter(ch)) r++; else l++;
  }
  return { r, l };
}

function firstLetterDir(text) {
  for (const ch of text) if (isLetter(ch)) return isRtlLetter(ch) ? 'rtl' : 'ltr';
  return null;
}

const WEAK = 1.5;        // below this ratio, the frame's first letter decides
// The reader is the UI language. It only decides "glossary lines" (see glossaryLine): two languages side by side
// with no grammar linking them, so the reading order is the reader's. A Russian or English note with Arabic quotes
// (««الناش» instead of «الناس»») stays LTR for every reader: the frame's grammar sets its order
// (gold cases for both readers: test/gold-cases.json, test/gold-cases-ar.json).
// script: the writing system of the reader's language. A dictionary line that contains it follows the reader even
// among neighbours of the other direction (paragraphDir). Latin has none: Latin names and code turn up in any text, so
// «React — مكتبة من Meta» in an Arabic answer is an item of an Arabic list, not a dictionary line for an English reader.
const CYR = /\p{Script=Cyrillic}/u, ARAB = /\p{Script=Arabic}/u, HEBR = /\p{Script=Hebrew}/u;
export const READERS = { ru: { dir: 'ltr', script: CYR }, en: { dir: 'ltr' }, ar: { dir: 'rtl', script: ARAB }, fa: { dir: 'rtl', script: ARAB }, ur: { dir: 'rtl', script: ARAB }, he: { dir: 'rtl', script: HEBR } };
// The language as in a lang attribute or a setting: 'ar-SA', 'AR', 'he_IL' — the primary subtag, any case.
export const reader = (lang) => READERS[String(lang || '').toLowerCase().split(/[-_]/)[0]] ?? READERS.en;
const CTX_FLIP = 3;      // with a known context, a block goes against it only if the other script outweighs it 3 to 1…
const CTX_MIN = 12;      // …and has at least 12 letters: a short or ambiguous block follows its neighbours

// Glossary-line part separators: a dash or hyphen with spaces around it, or a colon or semicolon before a space.
const PART_SEP = /\s[—–-]\s|[:;]\s/u;
/**
 * Glossary line (term — translation): «الإحساس / الشعور — feeling, sensation», «تهذيب الكمال (5) — «Tahdhib al-Kamal»»,
 * «verse (reference) — «translation»». Parts are separated by a dash, colon or semicolon; each part is in a single
 * script, and the scripts differ; the first part is a headword WITHOUT quotes. A quote counts as a whole in
 * its content's script; parentheses don't count. ««الناش» — a typo» is not a glossary line:
 * the quoted Arabic is a citation, and the Russian sentence sets the order.
 */
const Q_RTL = '', Q_LTR = '';   // quote placeholders: not letters, counted separately
const PAREN_MAX = 6;

export function glossaryLine(noCode) {
  // A long parenthetical is already running prose (Russian or Arabic), not a dictionary entry:
  // «A2 (17) — brain (the materialist says «…» — «…»; don't mix them up)» reads as a sentence.
  // A bracket left open to the end of the line is prose too («— emulation (wishing the same good for oneself, without wishing that»).
  for (const m of noCode.matchAll(/\(([^()\n]*)(?:\)|$)/gmu)) if ((m[1].match(/[\p{L}\p{N}]+/gu) || []).length > PAREN_MAX) return false;
  const masked = noCode
    .replace(QUOTED, q => { const { r, l } = countDir(q); return r > l ? ` ${Q_RTL} ` : l > r ? ` ${Q_LTR} ` : ' '; })
    .replace(/\([^()\n]*\)/gu, ' ').replace(BRACKETED, ' ')
    // A root spelled as letters joined by hyphens is a label, not text: «صبب — «to pour», root ص-ب-ب» is still a dictionary
    // line (countWords skips such roots too).
    .replace(/(?<![\p{L}\p{M}])\p{L}(?:-\p{L})+(?![\p{L}\p{M}])/gu, ' ');
  const pieces = masked.split(new RegExp('(' + PART_SEP.source + ')', 'u'));
  const parts = pieces.filter((_, i) => i % 2 === 0).map((p, i) => {
    const { r, l } = countDir(p);
    const words = (p.match(/[\p{L}\p{M}]+/gu) || []).length;   // words outside quotes
    const quotes = p.split(Q_RTL).length + p.split(Q_LTR).length - 2;
    return { r: r + (p.split(Q_RTL).length - 1), l: l + (p.split(Q_LTR).length - 1), own: r + l, words, quotes, sep: i ? pieces[2 * i - 1].trim() : '' };
  }).filter(c => c.r + c.l > 0);
  // The first part is the headword: its own text, no quotes («1. «Musnad», ed. …, footnote: …» is not an entry).
  if (parts.length < 2 || parts[0].own === 0 || parts[0].quotes > 0) return false;
  if (!parts.every(c => c.r === 0 || c.l === 0)) return false;               // each part is in a single script
  // Parts alternate in direction (term — translation — term — translation) and are short, like a dictionary entry.
  // A long note like «ARGUMENT: A1 — «…» is ambiguous; in speech…» has two Latin-script parts in a row.
  // A dictionary line is made of "word — translation" pairs: two parts of one direction in a row are allowed only as short
  // synonyms separated by «;» («should; must; need to» is one part), and after merging the count must be even.
  // «ARGUMENT: A1 A2: a note» and «PDF 32: «A1» → «A2» — a note» are an LTR frame around Arabic, not a dictionary.
  const runs = [];
  for (const c of parts) {
    const d = c.r > 0 ? 'r' : 'l', last = runs[runs.length - 1];
    if (last && last.d === d) { if (c.sep !== ';' || c.words > 2 || !last.short) return false; last.words += c.words; } else runs.push({ d, words: c.words, short: c.words <= 2 });
  }
  if (runs.length % 2) return false;
  return runs.every(c => c.words <= 12);
}

/**
 * Paragraph direction.
 * @param fallback the reader's (UI) direction: decides glossary lines and paragraphs with no letters
 * @param context direction of the neighbouring block or the whole message, when known (markdown rendering).
 *   A short block («الناس — «people»») or one without a clear majority («Svelte لا يستخدم Virtual DOM»)
 *   takes the context direction; it goes against the context only with a clear majority.
 */
const CTX_WORDS = 2, CTX_WORDS_MIN = 4;
// A single Latin letter is a variable, a key or a label («x + y», «Ctrl+C», «option A»), not language: it does not vote
// in the letter count if the block has other letters. Otherwise «اضغط Ctrl+C ثم Ctrl+V.» came out Latin by letters.
// A block of such letters only («x = 5») is counted as it is.
const SINGLE_LATIN = /(?<![\p{L}\p{M}\p{N}])[A-Za-z](?![\p{L}\p{M}\p{N}])/gu;
// Only in a frame that starts with an RTL letter: «I'm a A1.» is an English phrase, its «I», «m», «a» are language.
// …and only without English prose in it: a lower-case Latin word («miss», «you») makes «I» in «A1, I miss you!» language again.
const LATIN_PROSE = /(?<![\p{L}\p{M}\p{N}])(?:(?=\p{Ll})\p{sc=Latin}){2,}(?![\p{L}\p{M}\p{N}])/u;
function countFrame(s) {
  if (firstLetterDir(s) !== 'rtl' || LATIN_PROSE.test(s)) return countDir(s);
  const t = s.replace(SINGLE_LATIN, ' ');
  return countDir(/\p{L}/u.test(t) ? t : s);
}
// Runs of letters of one direction (punctuation and digits between them do not split a run).
const LATIN_ONLY = /^(?:\p{sc=Latin}|\P{L})*$/u;
function dirRuns(s) {
  const runs = [];
  let i = 0;
  for (const ch of s) {
    if (isLetter(ch)) {
      const d = isRtlLetter(ch) ? 'rtl' : 'ltr', last = runs[runs.length - 1];
      if (last && last.d === d) last.e = i + ch.length; else runs.push({ d, s: i, e: i + ch.length });
    }
    i += ch.length;
  }
  return runs.map(r => ({ d: r.d, text: s.slice(r.s, r.e) }));
}
// The frame starts with RTL words, and its Latin is only names, four words at most in total: the frame is RTL. A name is a word
// with a capital, a digit or an inner dot («Visual», «Node.js», «iPhone»); plain lower-case words count only when the frame also
// ends in RTL script (its last letter, or a final ؟ ، ؛ ۔). «A1, how are you?» and «A1 means book.» are English phrases after an
// Arabic word.
const NAME_LIKE = /\p{Lu}|[0-9]|\p{L}\.\p{L}/u;
function rtlWithNames(frame) {
  const runs = dirRuns(frame), lat = runs.filter(x => x.d === 'ltr');
  if (!runs.length || runs[0].d !== 'rtl' || !lat.length || !lat.every(x => LATIN_ONLY.test(x.text))) return false;
  const endsRtl = runs[runs.length - 1].d === 'rtl' || /[\u060C\u061B\u061F\u06D4][^\p{L}\p{N}]*$/u.test(frame);
  const plain = lat.flatMap(x => x.text.split(/\s+/)).filter(t => countWords(t).l && !NAME_LIKE.test(t)).length, names = plain === 0;
  if (lat.reduce((n, x) => n + countWords(x.text).l, 0) <= 4) return endsRtl || names;
  // More Latin: names only («A1 A2 Visual Studio Code A3 JetBrains IntelliJ IDEA؟»), or an RTL sentence
  // around it — it starts and ends in RTL script and has three RTL words or more («A1 A2 TypeError: … A3 A4 A5؟»).
  // An English sentence with Arabic words at both ends (three RTL words or more) comes out RTL as well, as on claude.ai today.
  // A word count cannot tell it apart: an Arabic question with an error message inside («A1 A2 A3 fatal: not a git repository
  // … A4 A5؟») is built the same way, and it must stay RTL.
  const rw = countWords(frame).r;
  return names || (endsRtl && rw >= 3);
}
function countWords(s) {
  let r = 0, l = 0;
  // A word needs at least two letters: root letters like «ص-ب-ب» and the Hebrew conjunction «ו-» don't count.
  for (const w of s.match(/[\p{L}\p{M}]+/gu) || []) { const ls = [...w].filter(isLetter); if (ls.length < 2) continue; if (isRtlLetter(ls[0])) r++; else l++; }
  return { r, l };
}

export function paragraphDir(text, fallback = 'ltr', context = null) {
  // fallback is the reader's direction or the reader itself (reader(…)); a reader may carry its own script.
  const rd = typeof fallback === 'string' ? { dir: fallback } : fallback;
  fallback = rd.dir;
  const lead = text.match(LEAD_MARK);
  // Compared by code point: a bundler prints an escaped bidi mark in a string literal as the raw character.
  if (lead) return lead[1].codePointAt(0) === 0x200E ? 'ltr' : 'rtl';
  const noCode = text.replace(PROTECTED, ' ').replace(ISOLATED, ' ');
  // Names do not vote: every count below works on the text without them. Only a block made of names alone falls back to them.
  const noCodeN = noCode.replace(NAMES, ' ');
  const noRefs = noCodeN.replace(BRACKETED, ' ');
  const frame = noRefs.replace(QUOTED, ' ');
  let { r, l } = countFrame(frame);
  if (r + l === 0) ({ r, l } = countFrame(noRefs));   // the whole paragraph is a quote
  if (r + l === 0) ({ r, l } = countFrame(noCodeN));  // everything is in square brackets
  if (r + l === 0) ({ r, l } = countFrame(noCode));   // nothing but names
  if (r + l === 0) return context ?? fallback;
  // A dictionary line in the reader's language («A1 — a post-Almohad man» for an English reader) keeps the reader's
  // order even among neighbours; before this, glossary lines followed the surrounding blocks
  // and gave 12 misses in the "with neighbours" mode.
  // The dictionary-line rule reads the text without names too («A1 config.yaml — B» is the same line as «A1 — B»).
  const gloss = glossaryLine(/\p{L}/u.test(noCodeN) ? noCodeN : noCode);
  if (context && rd.script?.test(noCode) && gloss) return fallback;
  if (context) {
    // A block written entirely in one script takes its own direction however short it is: «نعم، صحيح.» in a Russian answer is
    // RTL (otherwise the full stop lands on the wrong side), «Yes.» in an Arabic answer is LTR.
    // Quotes count here: «الناس — «people»» is not single-script and follows its neighbours.
    const all = countDir(/\p{L}/u.test(noCodeN) ? noCodeN : noCode);
    if ((context === 'ltr' ? all.l : all.r) === 0 && (context === 'ltr' ? all.r : all.l) > 0) return context === 'ltr' ? 'rtl' : 'ltr';
    // An RTL question with Latin names stays RTL in an RTL context too: a lone block gets its own direction as context, and the
    // 3-to-1 rule below turned «A1 A2 Visual Studio Code؟» back to LTR in the plugin. Among left-to-right
    // neighbours — only an Arabic question (a final ؟): such a question between Russian lines went LTR on live claude.ai, while
    // a glossary item «A1 — Book» in an English list stays LTR.
    if ((context === 'rtl' || /\u{061F}[^\p{L}\p{N}]*$/u.test(frame)) && rtlWithNames(frame)) return 'rtl';
    const against = context === 'ltr' ? r : l, pro = context === 'ltr' ? l : r;
    if (against >= CTX_MIN && against >= CTX_FLIP * pro) return context === 'ltr' ? 'rtl' : 'ltr';
    // Or a clear majority by words: a Hebrew paragraph with «Next.js» and «TypeScript» in a Russian reply has 8 words
    // to 3 (by letters it's 25 to 16, under 3x). «Svelte لا يستخدم Virtual DOM» in an Arabic list is 3 LTR words to 2: it stays.
    const w = countWords(frame), wa = context === 'ltr' ? w.r : w.l, wp = context === 'ltr' ? w.l : w.r;
    if (wa >= CTX_WORDS_MIN && wa >= CTX_WORDS * wp && !gloss) return context === 'ltr' ? 'rtl' : 'ltr';
    return context;
  }
  if (gloss) return fallback;                                          // two languages side by side: reader's order
  // The frame starts with RTL words, and its Latin is only names, four words at most in total: the frame is RTL.
  // «A1 A2 Visual Studio Code؟» and «A1 Visual Studio Code A2 A3؟» came out Latin by letters, though they are Arabic or Persian
  // questions. Cyrillic does not count here: Arabic words followed by a Russian verb and noun have a Russian frame.
  if (rtlWithNames(frame)) return 'rtl';
  const big = Math.max(r, l), small = Math.min(r, l);
  // Letters and words disagree — the first letter of the frame decides: an Arabic question with long Latin names
  // («ما الفرق بين TypeScript وJavaScript؟») is Latin by letters and Arabic by words.
  const w = countWords(frame), byWords = w.r > w.l ? 'rtl' : w.l > w.r ? 'ltr' : null;
  if (small && byWords && byWords !== (r > l ? 'rtl' : 'ltr')) return firstLetterDir(frame) ?? firstLetterDir(noRefs) ?? fallback;
  if (small === 0 || big / small >= WEAK) return r > l ? 'rtl' : 'ltr';
  return firstLetterDir(frame) ?? firstLetterDir(noRefs) ?? fallback;  // weak majority: the frame's first letter decides
}

/** Whether a block's own direction is clear enough to be a hint for its neighbours: decided without context, with one script
 * outweighing the other at least 3 to 1 by letters (names, code, quotes and references left out), or a block in one script only.
 * A block decided by a weak majority, by its first letter or by its neighbours passes no hint on: one doubtful block must not
 * turn the blocks after it (a Hebrew paragraph turned LTR took the numbered list below it along). */
export function clearDir(text, fallback = 'ltr') {
  const rd = typeof fallback === 'string' ? { dir: fallback } : fallback;
  if (text.match(LEAD_MARK)) return true;
  const noCode = text.replace(PROTECTED, ' ').replace(ISOLATED, ' ');
  const frame = noCode.replace(NAMES, ' ').replace(BRACKETED, ' ').replace(QUOTED, ' ');
  const { r, l } = countFrame(frame);
  if (r + l === 0) return false;
  const dir = paragraphDir(text, rd, null);
  if (dir !== (r > l ? 'rtl' : 'ltr')) return false;
  const big = Math.max(r, l), small = Math.min(r, l);
  return small === 0 || big >= CTX_FLIP * small;
}

/** Baseline, as claude.ai and HTML dir="auto" behave today: the first strong letter wins, isolates aren't skipped. */
export function firstStrongDir(text, fallback = 'ltr') {
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    if (cp === 0x200E) return 'ltr';                    // LRM
    if (cp === 0x200F || cp === 0x061C) return 'rtl'; // RLM, ALM
    if (!isLetter(ch)) continue;
    return isRtlLetter(ch) ? 'rtl' : 'ltr';
  }
  return fallback;
}

// Is the frame in Arabic script? Arabic has its own ، ؛ ؟, while Hebrew uses the Latin ones.
function arabicScriptFrame(text) {
  let a = 0, other = 0;
  for (const ch of text) {
    if (!isRtlLetter(ch)) continue;
    if (/\p{scx=Arabic}/u.test(ch)) a++; else other++;
  }
  return a > 0 && a >= other;
}

const PAIRS = { '«': '»', '“': '”', '„': '“', '(': ')', '[': ']', '‹': '›', '\uFD3F': '\uFD3E' };
// Pairs an RTL run takes along: mirrored ones (their glyphs turn with the direction) and the ornate parentheses of a verse.
// “ ” „ are not mirrored: inside an RTL isolate they showed reversed («”A1“»), so in an LTR line they stay with the frame.
const RTL_PAIRS = new Set(['«', '(', '[', '‹', '\uFD3F']);
// An RTL letter right before or after a quote (through spaces): the quote is part of a phrase, not a quote on its own.
const NEAR_RTL_BEFORE = new RegExp(`${RL}\\p{M}*[ \\u00A0]*$`, 'u'), NEAR_RTL_AFTER = new RegExp(`^[ \\u00A0]*${RL}`, 'u');

const CLOSERS = new Set(Object.values(PAIRS));

// A run must not take a closing bracket or quote that was opened outside it («(Theism) [[FN…]]»):
// cut the run before such a closer, back to its last letter or digit.
function cutAtForeignCloser(s, start, end) {
  const stack = [];
  for (let i = start; i < end; i++) {
    const ch = s[i];
    if (PAIRS[ch]) stack.push(ch);
    else if (CLOSERS.has(ch)) {
      if (stack.length && PAIRS[stack[stack.length - 1]] === ch) stack.pop();
      else {
        // Step back by whole characters: a letter outside the BMP (𝑥, 𠀀, Adlam) is a surrogate pair, and neither half alone is a
        // letter; stepping by code units ran straight past it, the run became empty and the loop stopped advancing (a hang).
        let j = i;
        while (j > start) {
          const k = j - 2 >= start && /[\uDC00-\uDFFF]/.test(s[j - 1]) && /[\uD800-\uDBFF]/.test(s[j - 2]) ? j - 2 : j - 1;
          if (/[\p{L}\p{M}\p{N}]/u.test(s.slice(k, j))) break;
          j = k;
        }
        return j;
      }
    }
  }
  return end;
}

// If a quote or bracket opens inside the run, take its closer too (with any punctuation right before it).
function extendToClosers(s, start, end) {
  const stack = [];
  for (const ch of s.slice(start, end)) {
    if (PAIRS[ch]) stack.push(ch);
    else if (stack.length && PAIRS[stack[stack.length - 1]] === ch) stack.pop();
  }
  if (!stack.length) return end;
  let j = end;
  while (j < s.length && /[?!.,;…]/u.test(s[j])) j++;
  let k = j;
  while (stack.length && s[k] === PAIRS[stack[stack.length - 1]]) { stack.pop(); k++; }
  return k > j ? k : end;
}

// A bracket or quote opened inside a run and closed later on the same line holds the phrase together: the run
// extends to the closer. In an Arabic line, «brain (the materialist says «A1» — «…»; don't mix them up)» is one LTR
// run, not three; otherwise the punctuation between the pieces would follow the frame's order. Opposite-direction
// pieces inside become nested isolates. A foreign closer or the end of the line cancels the extension.
const QUOTE_MARK = /(?<!\p{sc=Hebrew})"|"(?!\p{sc=Hebrew})/gu;
const frameLetterIn = (t, dir) => [...t].some(ch => isLetter(ch) && (dir === 'rtl') === isRtlLetter(ch));

function extendToMatching(s, start, end) {
  const stack = [];
  for (let i = start; i < end; i++) {
    const ch = s[i];
    if (stack.length && PAIRS[stack[stack.length - 1]] === ch) stack.pop();
    else if (PAIRS[ch]) stack.push(ch);
  }
  if (!stack.length) return end;
  // No further than 2000 characters: otherwise every insert with an unclosed bracket scanned to the end of the line (quadratic time).
  for (let i = end, stop = Math.min(s.length, end + 2000); i < stop && s[i] !== '\n'; i++) {
    const ch = s[i];
    if (PAIRS[stack[stack.length - 1]] === ch) { stack.pop(); if (!stack.length) return i + 1; }
    else if (PAIRS[ch]) stack.push(ch);
    else if (CLOSERS.has(ch)) return end;
  }
  return end;
}

// A run takes the pair of quotes or brackets around it (and punctuation before the closer). Otherwise the pair
// stays at frame level, and when the run wraps onto another line, a quote sticks to the wrong end of it.
function takeEnclosing(s, a, b, floor, iso) {
  for (;;) {
    let j = b;
    while (j < s.length && /[?!.,;:…،؛؟۔]/u.test(s[j])) j++;
    if (a > floor && PAIRS[s[a - 1]] && s[j] === PAIRS[s[a - 1]] && (iso !== 'rtl' || RTL_PAIRS.has(s[a - 1]))) { a--; b = j + 1; } else return [a, b];
  }
}

// Is the quote entirely in the opposite script (90% of its letters or more)?
function quoteIsOpposite(inner, dir) {
  const { r, l } = countDir(inner);
  const opp = dir === 'ltr' ? r : l, same = dir === 'ltr' ? l : r;
  return opp > 0 && opp >= 9 * same;
}

/**
 * Splits a paragraph into segments: { text, isolate: null | 'ltr' | 'rtl' }.
 * The renderer turns isolate segments into <bdi dir="..."> (recommended)
 * or wraps them in LRI/RLI … PDI.
 */
// Only the RTL runs of a line, without the quote and bracket rules: for code, where quotes, «\n» and brackets belong to the code.
export function rtlRunsIn(s) {
  const re = new RegExp(RTL_RUN_CODE.source, 'gu'), out = [];
  let last = 0, m, pc = -1, pn = -1;
  // An opener with no «)» after it on its line pairs with nothing in the code and stays in the run («# A1 (A2», a comment that
  // goes on below). Positions only grow, so each search starts where the previous one ended.
  const keepOpen = (e) => {
    if (pc !== Infinity && pc < e) { const x = s.indexOf(')', e); pc = x < 0 ? Infinity : x; }
    if (pn !== Infinity && pn < e) { const x = s.indexOf('\n', e); pn = x < 0 ? Infinity : x; }
    return !(pc < pn);
  };
  while ((m = re.exec(s))) {
    const { e, pieces } = codePieces(s, m.index, m.index + m[0].length, keepOpen);
    for (const [a, b] of pieces) {
      if (a > last) out.push({ text: s.slice(last, a), isolate: null });
      out.push({ text: s.slice(a, b), isolate: 'rtl' });
      last = b;
    }
    re.lastIndex = e;
  }
  if (last < s.length) out.push({ text: s.slice(last), isolate: null });
  return out;
}

export function segment(text, dir, depth = 0) {
  const out = [];
  // Explicit embeddings and overrides (LRE, RLE, LRO, RLO, PDF) are left alone: our boundary could split an opener from its
  // PDF, and the override would run to the end of the paragraph (found in a security review). Author isolates (LRI, RLI,
  // FSI … PDI) too: our insert inside an FSI changed its direction (an FSI looks at the first letter outside nested isolates).
  // Such text stays as it is, as on claude.ai today.
  if (EMBEDDING.test(text)) return [{ text, isolate: null }];
  // A line with no letters (times, dates, arrows, formulas) in an RTL block: its symbols keep the author's left-to-right
  // order, while the block itself stays RTL (alignment and list marker match its neighbours). Otherwise «10:30 → 11:45»
  // shows as «11:45 → 10:30» with the arrow pointing back, which changes the meaning. Arabic-Indic digits are left alone:
  // their order is Arabic.
  if (dir === 'rtl' && !/\p{L}/u.test(text) && !ARD_RE.test(text) && (!CUR_RE.test(text) || (ARROW_RE.test(text) && !CUR_NUM_RE.test(text)))) {   // ﷼ ؋ are strong RTL too («75.50 ﷼»)
    const m = text.match(/^([\s\uFFFC]*)([\s\S]*?)([\s\uFFFC]*)$/u);   // a task-list checkbox (￼) stays outside the run
    if (m[2]) return [...(m[1] ? [{ text: m[1], isolate: null }] : []), { text: m[2], isolate: 'ltr' }, ...(m[3] ? [{ text: m[3], isolate: null }] : [])];
  }
  const iso = dir === 'ltr' ? 'rtl' : 'ltr';
  const arFrame = dir === 'rtl' && arabicScriptFrame(text);
  // Own copies of the regexes: segment calls itself for nested runs, and a shared lastIndex was reset — the outer loop
  // started over (an endless loop, or a piece of text repeated).
  const re = new RegExp((dir === 'ltr' ? RTL_RUN : arFrame ? LTR_RUN_AR : LTR_RUN).source, 'gu');

  const pushRuns = (s) => {
    if (!s) return;
    re.lastIndex = 0;
    let last = 0, m;
    while ((m = re.exec(s))) {
      // A quote (not a bracket) right before an LTR run in an RTL line and closed inside the run belongs to the run:
      // «A1 — «to pour», root» is one LTR run, as «to pour, root» is without quotes. Otherwise the run was cut at the
      // closing quote and the comma between the pieces went to the frame («root ,«to pour»» on screen,
      // Arabic UI). Brackets are left out: «(Theism)[[FN…]]» and «(al-Isra’ 17:21) — «…»» stay separate runs.
      const op = s[m.index - 1];
      const st = dir === 'rtl' && m.index > last && /[«“„‹]/u.test(op) && m[0].includes(PAIRS[op]) ? m.index - 1 : m.index;
      // Brackets: a run takes closers opened inside it and leaves foreign ones alone (LTR and Arabic frames).
      let end0 = (arFrame || dir === 'ltr') ? extendToClosers(s, st, cutAtForeignCloser(s, st, m.index + m[0].length)) : m.index + m[0].length;
      // A foreign closer right at the start: no run here, the piece stays in the frame; the loop must advance.
      if (end0 <= m.index) { re.lastIndex = m.index + m[0].length; continue; }
      // A straight quote opened inside a run (`dir="auto`) extends it to the closing quote; otherwise `(dir="auto")` in an
      // Arabic line falls apart, with the quote and the bracket left to the frame.
      // A gershayim between Hebrew letters is not a quote; do not reach the closing quote across frame letters: otherwise an inch
      // sign («32"») pulled the Latin insert up to the gershayim of a Hebrew word («ש"ח») and split the word.
      if ((s.slice(st, end0).match(QUOTE_MARK) || []).length % 2) { const q = s.indexOf('"', end0); if (q >= 0 && !s.slice(end0, q).includes('\n') && !frameLetterIn(s.slice(end0, q), dir)) end0 = q + 1; }
      const far = extendToMatching(s, st, end0);
      const [a, end] = takeEnclosing(s, st, far, last, iso);
      if (a > last) out.push({ text: s.slice(last, a), isolate: null });
      const seg = { text: s.slice(a, end), isolate: iso };
      if (far > end0 && depth < 8) {
        const inner = segment(seg.text, iso, depth + 1);
        if (inner.some(x => x.isolate)) seg.inner = inner;
      }
      out.push(seg);
      last = end;
      re.lastIndex = Math.max(end, m.index + 1);
    }
    if (last < s.length) out.push({ text: s.slice(last), isolate: null });
  };

  // A quote entirely in the other script becomes one isolate, quote marks included.
  // Not needed in an Arabic frame: an LTR run already extends across quotes («Say: «…?»» is one isolate).
  const pushPlain = (s) => {
    if (!s) return;
    if (arFrame) return pushRuns(s);
    const q = new RegExp(QUOTED.source, 'gu');
    let last = 0, m;
    while ((m = q.exec(s))) {
      const inner = m[0].slice(1, -1);
      if (!quoteIsOpposite(inner, dir)) continue;
      pushRuns(s.slice(last, m.index));
      // Typographic quotes “ ” „ around an RTL quote stay with the frame (see RTL_PAIRS): only the quote's text is isolated.
      // A straight «"» looks the same either way and stays with the quote, so a Hebrew phrase with a quoted term remains one.
      // Only a quote standing on its own: next to RTL words (a phrase with a quotation inside) it stays whole.
      const near = NEAR_RTL_BEFORE.test(s.slice(Math.max(0, m.index - 40), m.index)) || NEAR_RTL_AFTER.test(s.slice(m.index + m[0].length, m.index + m[0].length + 40));
      if (iso === 'rtl' && /^[“„]/u.test(m[0]) && !near) out.push({ text: m[0][0], isolate: null }, { text: inner, isolate: iso }, { text: m[0].slice(-1), isolate: null });
      else out.push({ text: m[0], isolate: iso });
      last = m.index + m[0].length;
    }
    pushRuns(s.slice(last));
  };

  const prot = new RegExp(PROTECTED.source, 'gu');
  let last = 0, m;
  while ((m = prot.exec(text))) {
    pushPlain(text.slice(last, m.index));
    // In an LTR line a URL or code span with no RTL letters is left-to-right anyway: isolating it is unnecessary, and as a
    // whole-insert block it would change how a long link wraps in plain English text ("do no harm" check).
    const seg = { text: m[0], isolate: dir === 'rtl' || [...m[0]].some(isRtlLetter) ? 'ltr' : null };
    // Code in backticks in plain text (a user message, the composer): Arabic runs inside are separate runs, otherwise
    // «`A3→A4`» flipped with the arrow pointing back. In a rendered reply, isolateInCode handles code.
    // Not for a link: «…/wiki/A1_A2» shows as one RTL group, as in the address bar.
    if (seg.isolate && m[0][0] === '\x60' && [...m[0]].some(isRtlLetter)) seg.inner = rtlRunsIn(m[0]);
    out.push(seg);
    last = m.index + m[0].length;
  }
  pushPlain(text.slice(last));
  // Merge adjacent plain segments.
  const merged = out.reduce((acc, s) => {
    const prev = acc[acc.length - 1];
    if (prev && !prev.isolate && !s.isolate) prev.text += s.text; else acc.push({ ...s });
    return acc;
  }, []);
  // Two runs separated only by spaces are one run: consecutive words already form a single run across spaces and
  // punctuation, and only a foreign closing bracket or quote splits it. In an RTL line, without this the two halves
  // of «The Phenomenon of the Quran» (in «Vector» it was …) swap places; «(Theism)[[FN…]]» is not merged: there's a bracket between.
  // In an LTR line only a bare word followed by a quoted title merges: «A1 «A2 A3»» (the word "book" plus a title in
  // Arabic quotes) is one Arabic phrase. A bracket after a quoted word is the frame's own note:
  // «an extra «A15» after «A16» (A17)» stays three separate runs.
  // A phrase that ends with a word goes on into the next quote: «A1» A2 «A3» («إن» و «أن») is one phrase; otherwise «A1» A2
  // merged and «A3» stood apart, and the words came out of order.
  const mergeable = (first, next) => dir === 'rtl' || ((!/^[«“„"(\[]/u.test(first.text) || /[\p{L}\p{M}\p{N}]$/u.test(first.text)) && /^[«“„"]/u.test(next.text)) ||
    (/[»”"]$/u.test(first.text) && !/^[«“„"(\[]/u.test(next.text));   // a phrase with a quotation goes on after it
  const res = [];
  for (const sg of merged) {
    const a = res[res.length - 1], b = res[res.length - 2];
    if (sg.isolate === iso && a && !a.isolate && /^[ \u00A0]+$/.test(a.text) && b && b.isolate === iso && mergeable(b, sg) && !PROTECTED_RE_ONE.test(b.text) && !PROTECTED_RE_ONE.test(sg.text)) {
      const parts = x => x.inner ?? [{ text: x.text, isolate: null }];
      const inner = [...parts(b), { text: a.text, isolate: null }, ...parts(sg)];
      res.splice(-2, 2, { text: b.text + a.text + sg.text, isolate: iso, ...(inner.some(x => x.isolate) ? { inner } : {}) });
    } else res.push(sg);
  }
  return res;
}

const LRI = String.fromCodePoint(0x2066), RLI = String.fromCodePoint(0x2067), PDI = String.fromCodePoint(0x2069);

/** Output with control characters (for tests and for environments without HTML). */
export function toControls(segments) {
  return withControls(segments).str;
}

/** String with isolate control characters (nested ones too) and a map: string index → text index (−1 for inserted ones). */
export function withControls(segments) {
  let str = '';
  const map = [];
  const emit = (segs, base) => {
    let pos = base;
    for (const sg of segs) {
      if (sg.isolate) { str += sg.isolate === 'rtl' ? RLI : LRI; map.push(-1); }
      if (sg.inner) emit(sg.inner, pos);
      else for (let k = 0; k < sg.text.length; k++) { str += sg.text[k]; map.push(pos + k); }
      pos += sg.text.length;
      if (sg.isolate) { str += PDI; map.push(-1); }
    }
  };
  emit(segments, 0);
  return { str, map };
}

/** A dictionary line («word — translation»): its direction is the reader's, not the message's. */
export function readerLine(text) {
  return glossaryLine(text.replace(PROTECTED, ' ').replace(ISOLATED, ' '));
}

/** All isolates with their positions, nested ones included: [{ s, e, dir }]; an outer isolate comes before its inner ones. */
export function isolateRanges(segments, base = 0, depth = 0) {
  const out = [];
  let pos = base;
  for (const sg of segments) {
    if (sg.isolate) {
      out.push({ s: pos, e: pos + sg.text.length, dir: sg.isolate, top: depth === 0 });
      if (sg.inner) out.push(...isolateRanges(sg.inner, pos, depth + 1));
    }
    pos += sg.text.length;
  }
  return out;
}

const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** HTML output: copying the text puts no extra characters on the clipboard. */
const segHtml = segs => segs.map(s => s.isolate ? `<bdi dir="${s.isolate}">${s.inner ? segHtml(s.inner) : esc(s.text)}</bdi>` : esc(s.text)).join('');

// Line-wrapping modes, set as a class on <bdi>:
//   block — the default (CSS in rtl-fix.css). An isolate stays in one piece: if it doesn't fit at the end of a line,
//           it moves to the next one whole; if it's longer than a line, it wraps inside itself (CSS inline-block,
//           max-width 100%). A comma after the isolate stays attached to it (checked in Chrome);
//   line  — an isolate of LONG_WORDS words or more always gets its own full-width line (CSS inline-block, width 100%);
//           punctuation right after it (.,;:!?…) goes inside it, so the next line doesn't start with it.
export const LONG_WORDS = 5;
const isLong = s => (s.text.match(/[\p{L}\p{N}]+/gu) || []).length >= LONG_WORDS;

export function toHtml(segments, dir, { long = 'block' } = {}) {
  if (!long) return `<p dir="${dir}">${segHtml(segments)}</p>`;
  const segs = segments.map(s => ({ ...s }));
  const parts = [];
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    if (!(s.isolate && (long === 'block' || isLong(s)))) { parts.push(segHtml([s])); continue; }
    let tail = '';
    const next = segs[i + 1];
    if (next && !next.isolate) {
      tail = (next.text.match(/^[.,;:!?…]+/u) || [''])[0];
      next.text = next.text.slice(tail.length);
    }
    const inner = s.inner ? segHtml(s.inner) : esc(s.text);
    if (long === 'line') parts.push(`<bdi dir="${s.isolate}" class="line">${inner}${esc(tail)}</bdi>`);
    // block: punctuation right after the isolate goes into a no-wrap wrapper at frame level (same order as without it),
    // so it doesn't drop to the next line alone when the isolate takes the full width.
    else parts.push(tail ? `<span class="bidi-tail"><bdi dir="${s.isolate}" class="bidi-block">${inner}</bdi>${esc(tail)}</span>` : `<bdi dir="${s.isolate}" class="bidi-block">${inner}</bdi>`);
  }
  const body = parts.join('');
  return `<p dir="${dir}">${body}</p>`;
}

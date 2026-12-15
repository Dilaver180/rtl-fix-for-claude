// Test cases for the showcase: bugs reproduced on claude.ai, plus Urdu and Hindi.
// expect: the expected paragraph direction (null: debatable case, judge by eye).
// kind: 'p' for a paragraph, 'code' for a code block.
// Some cases contain raw invisible characters: U+2068 FSI, U+2069 PDI, U+200E LRM, U+200C ZWNJ.

export const GROUPS = [
  {
    title: 'Bug 1: pairs inside a paragraph',
    hint: 'Arabic inserts with only punctuation between them merge and swap places.',
    cases: [
      { id: 'screenshot', title: 'The list from the screenshot',
        text: '«النيل» (Нил) вместо «النبل» (стрелы), «الناش» вместо «الناس», «صبت» вместо «صبب», «قحاقة» вместо «قحافة».', expect: 'ltr' },
      { id: 'ru-pairs', title: 'Russian pairs, line starts in Russian',
        text: 'В книге: «الناش» вместо «الناس», «صبت» вместо «صبب».', expect: 'ltr' },
      { id: 'en-pairs', title: 'English line, the first letter (inside quotes) is Arabic',
        text: '"الناش" instead of "الناس", "صبت" instead of "صبب"', expect: 'ltr' },
      { id: 'en-paren', title: 'Arabic word in parentheses',
        text: 'The word (الناس) means "people".', expect: 'ltr' },
      { id: 'phrase', title: 'A phrase of several Arabic words',
        text: 'с. 338: «ابن طلحة» вместо «ابن لأبي طلحة», то есть уже другой человек.', expect: 'ltr' },
    ],
  },
  {
    title: 'Bug 2: direction from the first letter',
    hint: 'A quote at the start of a line, or an English term at the start of an Arabic sentence, flips the whole paragraph.',
    cases: [
      { id: 'ru-starts-ar', title: 'Russian line starts with an Arabic quote',
        text: '«الناس» — правильная форма, а «الناش» — опечатка.', expect: 'ltr' },
      { id: 'ar-starts-en', title: 'Arabic line starts with an English word',
        text: 'React هو مكتبة لبناء واجهات المستخدم.', expect: 'rtl' },
      { id: 'ar-starts-file', title: 'Arabic line starts with a file name',
        text: 'index.js هو الملف الرئيسي.', expect: 'rtl' },
    ],
  },
  {
    title: 'Code, formulas, links',
    hint: 'Code and formulas are always left to right, even inside Arabic text.',
    cases: [
      { id: 'ar-inline-code', title: 'Inline code inside Arabic',
        text: 'استخدم الدالة `fetch()` داخل الملف index.js ثم أعد التشغيل.', expect: 'rtl' },
      { id: 'he-formula', title: 'Formula inside Hebrew',
        text: 'המשוואה $x^2 + y^2 = r^2$ מתארת מעגל.', expect: 'rtl' },
      { id: 'ar-url', title: 'Link inside Arabic',
        text: 'راجع https://example.com/docs للمزيد.', expect: 'rtl' },
      { id: 'code-block', title: 'Code block starts with an Arabic word', kind: 'code',
        text: '«الناش» вместо «الناس»\nconst x = fetch(url);', expect: 'ltr' },
    ],
  },
  {
    title: 'Other scripts, numbers, vowel marks',
    hint: 'Persian with ZWNJ inside a word, Urdu, Hebrew, and Hindi as a control (Hindi is written left to right).',
    cases: [
      { id: 'fa-zwnj', title: 'Persian with ZWNJ and an English word',
        text: 'من می\u200Cخواهم از Python استفاده کنم.', expect: 'rtl' },
      { id: 'ur-en', title: 'Urdu with an English word',
        text: 'میں React کے ساتھ نیا منصوبہ بنا رہا ہوں۔', expect: 'rtl' },
      { id: 'he-en', title: 'Hebrew with English terms (#38005)',
        text: 'אני בונה פרויקט חדש עם Next.js ו-TypeScript.', expect: 'rtl' },
      { id: 'ar-numbers', title: 'Verse number inside Arabic',
        text: 'سورة البقرة 2:255 — آية الكرسي.', expect: 'rtl' },
      { id: 'ar-hindi', title: 'Hindi inside Arabic',
        text: 'كلمة नमस्ते تعني مرحبا بالهندية.', expect: 'rtl' },
      { id: 'basmala', title: 'Phrase with vowel marks inside English',
        text: 'The basmala بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ opens the surah.', expect: 'ltr' },
    ],
  },
  {
    title: 'Workaround with control characters',
    hint: 'Attempts to work around the bugs by typing invisible characters right into the text.',
    cases: [
      { id: 'fsi-start', title: 'Each Arabic word in FSI…PDI, the line starts with an isolate',
        text: '\u2068الناش\u2069 вместо \u2068الناس\u2069', expect: null },
      { id: 'lrm-fsi', title: 'The same, with an LRM at the start',
        text: '\u200E\u2068الناش\u2069 вместо \u2068الناس\u2069', expect: 'ltr' },
    ],
  },
];

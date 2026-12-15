// Conversation for the mini chat. The texts are invented, so they are safe for a public repository:
// no Quran quotations and no facts that would need checking against a source.
export const MESSAGES = [
  {
    role: 'user',
    text: 'Please check my notes on typos:\n«الناش» instead of «الناس», «صبت» instead of «صبب», «قحاقة» instead of «قحافة».\n«الناس» — the correct form?',
  },
  {
    role: 'assistant',
    text: `## Typo review

«الناس» is the correct form, and «الناش» is a typo: there should be no dots over the letter ش.

The text has three pairs: «الناش» instead of «الناس», «صبت» instead of «صبب», «قحاقة» instead of «قحافة».

- الناس — «people»
- صبب — «to pour», root ص-ب-ب
- قحافة — a proper name

1. First fix «الناش» → «الناس» (p. 338).
2. Then «صبت» → «صبب» (p. 105, footnote ٣).

| Typo | Correct | Page |
|---|---|---|
| الناش | الناس | 338 |
| صبت | صبب | 105 |

> الكتاب على الطاولة، والقلم بجانبه.

References like [٢٥٥ / ٢] and years «١٩٣٩» → «١٩٢٩» must not swap places either.

A check in code:

\`\`\`js
const fixed = text.replace("الناش", "الناس");
\`\`\``,
  },
  // Debatable line: left-to-right for a Russian reader, right-to-left for an Arabic one (the fix decides by the UI language).
  { role: 'user', text: 'الكتاب — book' },
  { role: 'assistant', text: 'Yes: «الكتاب» — book, pl. «الكتب».' },
  {
    role: 'user',
    text: 'قارن بين React و Vue من فضلك.',
  },
  {
    role: 'assistant',
    text: `## مقارنة بين React و Vue

React هو مكتبة لبناء واجهات المستخدم، و Vue إطار عمل تدريجي.

1. React — تطوّره شركة Meta
2. Vue — مشروع مفتوح المصدر
3. Svelte لا يستخدم Virtual DOM

| المكتبة | اللغة | سنة الإصدار |
|---|---|---|
| React | JavaScript | 2013 |
| Vue | JavaScript | 2014 |

استخدم الدالة \`fetch()\` داخل الملف \`index.js\` ثم أعد التشغيل.

> Simplicity is prerequisite for reliability. — Edsger Dijkstra`,
  },
  {
    role: 'user',
    text: 'אני בונה פרויקט חדש עם Next.js ו-TypeScript. מה דעתך?',
  },
  {
    role: 'assistant',
    text: `שילוב טוב: Next.js נותן ניתוב מוכן, ו-TypeScript מוסיף בדיקת טיפוסים.

- התחל עם \`npx create-next-app\`
- הוסף ESLint ו-Prettier`,
  },
  // For the "do no harm" and right-to-left page checks: an answer with no RTL at all, and lines with no letters at all.
  { role: 'user', text: 'Can you show a quick release checklist?' },
  {
    role: 'assistant',
    text: `## Release checklist

Run **all tests** before tagging, then update \`CHANGELOG.md\` and read https://example.com/docs/release?step=2 first.

- Bump the version in \`package.json\`
- Build with \`npm run build\`
- Tag the release

| Step | Owner | Status |
|---|---|---|
| Tests | CI | ✓ |
| Tag | Alice | 2026-12-12 |

\`\`\`bash
npm test && npm run build
\`\`\`

> Ship small, ship often.`,
  },
  { role: 'user', text: '2026-12-12' },
  {
    role: 'assistant',
    text: `1. 2026-12-12
2. 10:30 → 11:45
3. ✓ / ✗

| # | % |
|---|---|
| 1 | 25% |
| 2 | 75% |

\`a + b = c\`

👍`,
  },
];

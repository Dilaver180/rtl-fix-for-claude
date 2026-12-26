# Bidi fix for Claude's chat UI

Right-to-left (Arabic, Hebrew, Persian, Urdu) and mixed-direction text in the Claude chat UI: a small fix that sets each block's direction and isolates opposite-direction inserts at markdown render time. No invisible characters are added to the text, so copy and paste stay clean.

## What breaks today (claude.ai, December 2026)

![claude.ai today (left) and with the fix (right): an English answer with Arabic and Hebrew](screenshots/claude-ai/pair-en.png)

1. **Pairs swap places.** Arabic inserts separated only by punctuation merge into one right-to-left run: «A1» instead of «A2», «A3» instead of «A4» is displayed with the Arabic words in the wrong slots. Same for years in Arabic-Indic digits.
2. **Direction comes from the first letter.** Every block gets `dir` from its first strong letter: a Russian or English paragraph that opens with an Arabic quote turns right-to-left; an Arabic paragraph that opens with "React" turns left-to-right. A whole list is judged by its first item.
3. **Long inserts wrap badly.** When a phrase of the other direction wraps, its first word stays at the far end of the line and the rest jumps to the next line.

Before/after on the live site: [`screenshots/claude-ai/`](screenshots/claude-ai/) (the same chat with the debugging extension off and on, side by side: `pair-1…4.png` — a Russian answer with Arabic, 13 December; `pair-en.png`, `pair-ar.png`, `pair-he.png` — the `demo/` messages in English, Arabic and Hebrew, 15 December; `composer-*.png` — the input box as now and with the fix); bench screenshots at several widths: [`screenshots/`](screenshots/).

## The fix

1. **Paragraph direction by majority** of letters outside code, quotes, links and bracketed references. A weak majority, or letters and words that disagree, fall back to the first letter of the author's own text. Single Latin letters (a variable, the C in Ctrl+C) do not vote in a frame that starts with a right-to-left letter and has no lower-case English words. Right-to-left words with only a short Latin name (up to four words, each with a capital, a digit or an inner dot, or any words if the frame also ends in right-to-left script; with more Latin, names only, or a right-to-left sentence around it that starts and ends in right-to-left script and has three right-to-left words or more) keep a right-to-left frame: «A1 A2 Visual Studio Code؟» is right-to-left, «A1, how are you?» stays left-to-right. File names, paths and identifiers (index.html, src/app, DATABASE_URL, .env, useState) belong to no language and do not vote. Short or ambiguous blocks follow their neighbours or the whole message, and only a block clear about its own direction (one script outweighing the other 3 to 1) passes it on to the next one; a heading follows the block below it; `---` starts a new section. Unicode explicitly allows a higher-level protocol to set the paragraph direction this way (UAX #9, rule HL1); the HTML spec itself calls `dir="auto"` a crude heuristic.
2. **Every opposite-direction insert is isolated** in `<bdi dir>`, together with its quotes and brackets. A bracket opened inside a phrase holds the whole phrase; words of the other direction inside it become nested inserts. If an insert starts or ends inside bold text or a link, that element is cut in two at the insert's edge (same tag and attributes; an id stays on the first half), so the insert stays one `<bdi>` in its written order; an insert wholly inside an element goes inside it. An element that cannot be cut (with its own `dir`, a `role` or a `tabindex`, such as a citation chip) stays whole, and an insert across its edge is left as it is, as without the fix. Mirrored pairs (« » ( ) [ ] ‹ ›) and the ornate parentheses ﴿ ﴾ of a verse go into an insert with it; typographic quotes “ ” „ around a standalone right-to-left quote stay with a left-to-right frame, since they are not mirrored and would show reversed; a phrase with such a quote inside it stays one insert, and so do two quoted words joined by an Arabic word («A1» A2 «A3»). An Arabic «؟» or Urdu «۔» stays with the sentence it ends. An empty element or a button inside an insert does not cut it.
3. **An insert is one block for line wrapping** (`bdi.bidi-block { display: inline-block; max-width: 100% }`): it fits on the line, or moves to the next line as a whole, or — if longer than a line — wraps only inside itself. Punctuation, closing brackets and quotes right after it stay on its last line, and an opening bracket or quote right before it on its first; the block leaves room for them at the edge of the line.

Also: list markers follow each item's own direction (an item in the other direction than its list keeps its marker in its own margin, `rtl-fix.css`); tables keep their own direction and alignment; code is always left-to-right, with right-to-left runs isolated per line (a bracket joins such a run only together with its pair, and a hyphen or slash between single names does not join them, so `f(A1) - A2`, `A1 - A2` and `~/A1/A2/src` keep their parts in written order, while a hyphenated name (`A1-A2.txt`), a date and the prose of a comment (`# A1 A2 - A3 A4`) stay one right-to-left phrase (prose only after a comment marker or in a line without `=`: in a formula `A1 = A2 A3 / A4 A5` each operand stays apart); space-separated arguments such as `cp A1 A2` still show as one right-to-left phrase, as today); explicit bidi embedding, override and isolate characters inside code (U+202A–U+202E, U+2066–U+2069) are shown as small labels with their code point, the way code editors flag them (the text itself is not changed); links stay whole, including paired brackets (`…/wiki/Foo_(bar)`); a genuinely ambiguous dictionary line ("word — translation") follows the reader's UI language.

## Results

Real texts (40 paragraphs per set: Russian notes with Arabic, Arabic with Latin, code and numbers) and invented sets. The expected rendering was annotated by a separate model with no access to the algorithm. "Order" means every word, bracket and insert is in its place on screen (checked with the Unicode Bidi Algorithm via `bidi-js`) — a strict measure: one misplaced bracket fails the whole line.

**Honest numbers** — each set measured before the algorithm had seen it, before any fixes based on it. Set 5 is the latest (13 December, after the final review), counted over the 38 of its lines that can appear in a chat; in brackets, with equivalent annotation variants marked in advance:

| Reader (UI language) | Sample | claude.ai today: direction / order | This fix: direction / order | Fix with neighbouring blocks |
|---|---|---|---|---|
| Russian | set 5 | 29 / 27 of 38 | 38 / 36 of 38 (37) | 38 / 36 of 38 (37) |
| Arabic | set 5 | 32 / 29 of 38 | 35 / 33 of 38 (34) | 35 / 33 of 38 (34) |
| Russian | set 4 | 22 / 18 of 40 | 38 / 31 of 40 | 39 / 32 of 40 |
| Arabic | set 4 | 28 / 24 of 40 | 37 / 30 of 40 | 38 / 31 of 40 |
| Russian | set 3 | 25 / 19 of 40 | 38 / 37 of 40 | |
| Arabic | set 3 | 29 / 22 of 40 | 37 / 35 of 40 | |
| Russian | set 2 | 24 / 19 of 40 | 36 / 35 of 40 | |
| Russian / English | Hebrew, Persian, Urdu, Arabic (invented, 36) | 26 / 17 of 36 | 36 / 33 of 36 | |
| Russian / Arabic | twin pairs: the same sentence with native vs Latin punctuation and digits (invented, 48) | 44 / 36 of 48 | 48 / 46 of 48 | |

The "claude.ai today" column is as measured on the day of each run. Three annotations were corrected afterwards (the last on 13 December: typographic quotes around an Urdu phrase belong to the frame), so the current tests give 24 / 19 and 28 / 22 for set 3 and 26 / 19 for the invented Hebrew/Persian/Urdu/Arabic set.

**After the fixes** these measurements led to (so no longer honest for those sets), all 290 chat paragraphs together, for both readers: direction 289, order 281; with neighbouring blocks 290 and 282 (claude.ai today: 188 / 147 for a Russian-UI reader, 209 / 164 for an Arabic-UI reader). Of the 9 order differences, 4 are an equivalent variant (a Russian footnote header shown as one Latin block rather than two pieces, which reads the same), 3 are marked as disputed in the annotations, and 2 are real: Russian words inside quotes do not vote for the direction, and a Latin «;» with no space between Arabic words splits the phrase. Three more lines are counted separately because they never appear on a chat screen (raw markdown table rows, which a chat renders cell by cell, and one line of internal markup).

The real texts are private (translations of third-party books) and are not in this repository; the tests here run on synthetic cases, including the 36-case Hebrew/Persian/Urdu/Arabic set (`test/scripts-samples.json`, annotations in `test/gold-scripts.json`) and the 48 twin pairs (`test/twins-samples.json`, `test/gold-twins.json`).

## Usage

Render-time plugin for unified/rehype (where Claude renders markdown):

```js
import rehypeBidi from './src/rehype-bidi.mjs';
import './src/rtl-fix.css';

unified().use(remarkParse).use(remarkGfm).use(remarkRehype)
  .use(rehypeBidi, { ui: 'en' })   // reader = UI language
  .use(rehypeStringify);
```

Options: `ui` (reader language), `fallback`, `lock` (keeps a block's direction stable while a reply is streaming: one `Map` per message while it is typed; render the finished reply again without `lock`, so its direction is decided on the whole text) with `lockAfter` (letters a block needs before its direction is kept, default 24), `blocks` (whole-insert wrapping, default on).

- Composer (ProseMirror / TipTap): `bidiPlugin({ ui })` from `src/pm-bidi.mjs` — decorations only, the document is not changed.
- Already rendered page: `mirrorElement(element, { ui })` from `src/dom-bidi.mjs` for a page rendered by React (or any framework that owns its DOM): the original is hidden and a fixed copy is shown, rebuilt whenever the original changes. `fixElement(element, { ui })` edits the DOM in place and is only for static pages — on a React page it breaks the next re-render. `startPageFix()` from `src/page-fix.mjs` wires `mirrorElement` to a chat site (used by the userscript and the extension).
- Core: `paragraphDir()` and `segment()` in `src/rtl-fix.mjs`.

## Repository

- `npm run dev` — bench at http://localhost:5173: `index.html` (cases side by side: whole-paragraph LTR, first letter as on claude.ai, CSS `plaintext`, this fix), `chat.html` (a mini chat: "as now" vs "fixed", width and reader switches). `test/chat-samples.json` — 107 realistic chat messages written by a reviewing model (code with Arabic comments, Quran references, language lessons, Hebrew, Persian and Urdu questions): the corpus of the final review.
- `demo/` — test messages to reproduce the bugs on claude.ai: `en.txt` (Arabic and Hebrew in an English answer), `ar.txt` and `he.txt` (Latin names, code and paths in an Arabic or Hebrew answer), `ru.txt` (a Russian answer with Arabic). Paste one into a chat: Claude repeats the markdown verbatim, and its reply shows the bugs — with the extension on, fixed.
- `npm test` runs five checks: `test/run.mjs` — visual order against annotations (`--ui ar` for an Arabic-UI reader; the table shows the fix alone and with neighbouring blocks, `--ctx` lists the misses of the latter; fails if a public set breaks); `test/plugin.mjs` — plugin checks; `test/noharm.mjs` — "do no harm" over a markdown corpus (text, links and code unchanged, nothing added to text without RTL, a second pass changes nothing); `test/react-safety.mjs` — the page fix against React 18 re-renders; `test/regressions.mjs` — the findings of the four multi-model review rounds pinned down, the page script's composer fix included. `node test/shots.mjs` (with the bench running on port 5173 and a Playwright Chromium installed: `npx playwright-core install chromium`) — before/after screenshots at several widths. `node test/clipboard.mjs` (same setup) — copy and paste as a person does them (Ctrl+C, Ctrl+V): the copied text is the same as without the fix, character for character, for whole messages and for pieces that start or end inside inserts; pasting into a plain field, an editable block and a ProseMirror composer gives the same text.
- `extension/dist/` — a ready-built Chrome extension (Manifest V3) with the same page code, to see the fix on the live site in a minute: (1) open chrome://extensions and turn on Developer mode; (2) Load unpacked → choose the `extension/dist` folder; (3) open or reload claude.ai. It works in the chat and on the Code page in the browser (claude.ai/code, including a session on your computer opened there through Remote Control; checked 26 December 2026). On the Code page a reply is fixed once the whole turn has finished; messages of a running turn stay as they are. Claude Desktop does not load Chrome extensions, so its own Code tab is unchanged. The button at the bottom right («RTL fix: ON / OFF») switches between the fix and the site as it is today (the page reloads). Rebuild after changing the code: `node extension/build.mjs`. Supported sites are listed in `SITES` (`src/page-fix.mjs`) and in `extension/manifest.json`; adding a site is one entry with its selectors.
- `dist-userscript/claude-rtl-fix.user.js` — the same fix as a ready-built Tampermonkey script for claude.ai (open the file's raw link with Tampermonkey installed; the same button at the bottom right). Rebuild after changing the code: `node userscript/build.mjs`. It shows finished messages as a fixed copy (the original React nodes stay untouched and hidden), corrects only the direction attribute of composer lines, and sends nothing.

## Notes on the current UI

- claude.ai sets `dir` per block by the first strong letter (isolates are not skipped); a list gets one `dir` from its first item; code blocks are always left-to-right and highlighted string tokens are isolated; tables follow their first letter.
- The composer sets each line's `dir` from its first letter, and pairs inside a line swap as well. Its editor exposes no ProseMirror plugin API, so from outside only the line direction can be corrected (the userscript does that); isolating inserts needs the fix inside the editor, as in `pm-bidi`.
- Chat titles (header, sidebar) use `dir="auto"` with isolation: right for titles that start with an Arabic word, by the same first-letter rule for others.
- The same approach applies to Claude Code in the terminal and in VS Code — except security-sensitive views such as a command approval dialog, which should keep showing the raw logical order with bidi control characters escaped, as it does now.

## Limitations

Tested in Chromium only (Chrome and headless Chromium; Electron, which Claude Desktop uses, has the same engine but was not tested with the fix). Firefox and Safari implement the same standard Unicode Bidi Algorithm, but the whole-insert line wrapping (rule 3) has not been checked there. In the composer, whole-insert wrapping is off by default (an insert near the line end would jump while typing), and nested inserts are not decorated.

A right-to-left interface (Arabic or Hebrew UI, where Latin words are the foreign inserts) was checked only on a recreation: the mini chat with `?page=rtl` mirrors the whole page for an Arabic reader (`screenshots/mini-chat-ar-rtl-page-*.png`). claude.ai offers neither Arabic nor Hebrew as an interface language, so this was not seen on a real RTL interface. The text rules are symmetric and the tests cover the Arabic reader; the page-level part (alignment, list markers, tables, the composer, lines with no letters) is what the recreation adds.

In a left-to-right line, an Arabic phrase with Latin punctuation inside it (a Latin comma between Arabic words) is split at that punctuation: a Latin comma between Arabic words is taken as the frame's own list separator, so a Russian or English list of Arabic words keeps its order. Arabic punctuation (، ؛ ؟ ۔) keeps the phrase whole. In text that contains explicit bidi embeddings or overrides (LRE, RLE, LRO, RLO, PDF) or the author's own isolates (LRI, RLI, FSI, PDI), no inserts are isolated, as without the fix; the block direction is still set by the rules above.

A link or bold text cut at an insert's edge becomes two elements with the same `href`: two tab stops and two links for a screen reader. This happens only when an insert crosses the element's edge. A single block with thousands of inserts takes quadratic time (about 0.6 s for a 1,500-line glossary written as one paragraph); text split into paragraphs is linear.

Left as they are (rare, or shown the same way on claude.ai today): an English sentence that starts and ends with Arabic words, three of them or more («A1 means hello, … and goodbye is A2 A3»), takes a right-to-left frame — a word count cannot tell it from an Arabic question with an English error message inside, which must stay right-to-left; a Hebrew or Arabic sentence with several product names (React, Docker, Python 3.12) inside an English answer can follow its left-to-right neighbours; in a left-to-right line, an Arabic phrase with an editor's insertion in square brackets («A1 [A2] A3») splits; a sign right before a Latin word in an Arabic line («--version», «@user», «#channel») shows on the other side of the word; space-separated arguments in code («cp A1 A2»); a phone number with «+» in an Arabic line shows its groups right to left; a short label followed by an Arabic sentence («Example: …») and a dictionary-like line can take different directions within one list; an explanation in brackets after an Arabic word («A1 (A2 in plural)») goes into the insert; a prefix letter written right before an insert (و, ב) can stay on the previous line when the insert wraps; in code, single words around « - » or « / » in a comment («# A1 - A2») stay in written order, like operands, and a path whose folder name has a space shows as one right-to-left phrase, as today; an Arabic phrase with low-high quotes „…“ inside splits in two; the browser's find-in-page does not match a phrase across an insert's edge.

Copying. The fix adds no characters to the text, so what is copied is exactly what was written — that is the goal. Copied as plain text, mixed-direction text carries no isolation, and each application lays it out by its own rules, just as when copying from claude.ai today: whether words of the other direction keep their places there depends on that application, not on this code. Copied with formatting (HTML), the `<bdi>` elements travel along with their `dir` (and an inline `display: inline-block` style): pasted into an editable block in Chrome or into Google Docs, the text shows correctly (checked by hand on the bench); other applications were not checked.

The browser extension and userscript are a debugging tool for checking the fix on the live site, not a product. They never touch the nodes React renders: the fixed reply is shown as a copy and the original is hidden (see `src/dom-bidi.mjs`, `test/react-safety.mjs`). In the copy only clicks on buttons reach the original; other handlers (links with their own click handling, hover cards, menus that open on pointer down, form controls) do not run there, focus and text selection reset when the copy is rebuilt, and in-page anchors such as footnotes point at the hidden original. In the composer, if the site's editor keeps putting its own line direction back, the script backs off (more than 20 writes to one line a second) and gives up after three such back-offs until the page is reloaded.

## License

MIT — see [LICENSE](LICENSE).

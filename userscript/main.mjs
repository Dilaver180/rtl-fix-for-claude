// Tampermonkey userscript: it only starts the shared page code (src/page-fix.mjs).
import { startPageFix } from '../src/page-fix.mjs';
import { fixElement } from '../src/dom-bidi.mjs';

startPageFix();
window.ClaudeRtlFix = { fixElement };

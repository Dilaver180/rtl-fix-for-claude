// Browser extension: the same shared page code as the Tampermonkey userscript (src/page-fix.mjs).
// The sites it runs on are listed in manifest.json (content_scripts.matches) and in SITES in page-fix.mjs.
import { startPageFix } from '../src/page-fix.mjs';

startPageFix();

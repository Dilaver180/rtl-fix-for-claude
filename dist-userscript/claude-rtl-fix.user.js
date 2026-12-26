// ==UserScript==
// @name         Claude RTL fix — demo
// @namespace    rtl-fix-for-claude
// @version      0.3
// @description  Demo of the RTL fix (paragraph direction + isolated opposite-direction runs) on claude.ai. Changes only direction markup of finished messages; sends nothing.
// @match        https://claude.ai/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==
(function() {
	// src/rtl-fix.mjs
	var RTL_CLASS = String.raw`\p{scx=Arabic}\p{scx=Hebrew}\p{scx=Syriac}\p{scx=Thaana}\p{scx=Nko}\p{scx=Samaritan}\p{scx=Mandaic}\p{scx=Adlam}\p{scx=Hanifi_Rohingya}`;
	var R = `[${RTL_CLASS}]`;
	var RL = `(?:(?=\\p{L})${R})`;
	var LL = `(?:(?!${R})\\p{L})`;
	var JOIN_R = String.raw`[ \t\n\u00A0\u200C\u200D\-\u05BE0-9/()\uFD3E\uFD3F\u2026\u00AD\u200B\u2060\uFEFF\u200F\u061C]`;
	var JOIN_L = String.raw`[^\p{L}\p{M}${RTL_CLASS}\u200F\u061C\u202A-\u202E\u2066-\u2069]`;
	var JOIN_L_AR = JOIN_L;
	var ARD = String.raw`[\u0660-\u0669\u06F0-\u06F9]`;
	var ARD_RE = new RegExp(ARD, "u");
	var EMBEDDING = /[\u202A-\u202E\u2066-\u2069]/u;
	var ARROWS = String.raw`[\u2190-\u21FF\u2794-\u27BF\u2934\u2935\u2B05-\u2B0D\u25B6\u25C0\u23E9-\u23EF\u{1F446}-\u{1F449}\u{1F519}-\u{1F51D}]`;
	var EMOJI_JOIN = String.raw`[\uFFFC\uFE0F\u20E3\u{1F3FB}-\u{1F3FF}]|(?!${ARROWS})\p{Extended_Pictographic}`;
	var JOIN_R_RUN = `(?:(?!\\([0-9]+\\)[ \\u00A0]*\\/)(?:${JOIN_R}|${`${EMOJI_JOIN}|(?<=[0-9])[.,:](?=[0-9])`}))`;
	var ARP = String.raw`[\u060C\u061B\u061F\u06D4]`;
	var R_IN = `(?:(?![\\uFD3E\\uFD3F]|${ARP})${R}|${ARP}(?=${JOIN_R}*(?:${RL}|${ARD}))|[ \\u00A0]*[\\u061F\\u06D4](?![\\p{L}\\p{N}]))`;
	var CUR = String.raw`[\uFDFC\u060B]`;
	var CUR_RE = new RegExp(CUR, "u");
	var ARROW_RE = new RegExp(ARROWS, "u");
	var CUR_NUM_RE = new RegExp(`${CUR}[^]*[0-9]`, "u");
	var PROSE_R = `(?<=${RL}|\\u05BE)-?[0-9]+${String.raw`(?:[.,:][0-9]+)*(?:[-\u2013][0-9]+(?:[.,:][0-9]+)*)?`}|(?<=\\p{sc=Hebrew})['’](?=[ \\u00A0]+(?=\\p{L})\\p{sc=Hebrew})|(?<=${RL}[ \\u00A0]?${CUR})[ \\u00A0]?[0-9]+(?:[.,][0-9]+)*`;
	var rtlRunSrc = (join, prose) => `(?:(?<![\\u200C\\u200D])[\\u200C\\u200D]+(?=${RL}))?(?:${RL}|${ARD}|${CUR})(?:${R_IN}|\\p{M}|[\\u200C\\u200D]|(?<=\\p{sc=Hebrew})["'’](?=\\p{sc=Hebrew})|${join}+(?=${RL}|${ARD}|${CUR})|${prose ? PROSE_R : `(?<=${RL})[0-9]+`}|[ \\u00A0:/.]+(?=${ARD}))*`;
	var RTL_RUN = new RegExp(rtlRunSrc(JOIN_R_RUN, true), "gu");
	var JOIN_R_CODE = String.raw`[ \t\n\u00A0\u200C\u200D\u05BE0-9()\u2026\u00AD\u200B\u2060\uFEFF\u200F\u061C]`;
	var W_RTL = `(?:${RL}|\\p{M})+`;
	var PROSE_LINE = String.raw`(?:(?<=(?:#|\/\/|--|\/\*|<!--)[^\n]*)|(?<!=[^\n]*)(?![^\n]*=))`;
	var RTL_RUN_CODE = new RegExp(rtlRunSrc(`(?:(?!\\([0-9]+\\)[ \\u00A0]*\\/)(?:${JOIN_R_CODE}|${EMOJI_JOIN}|(?<=[0-9])\\.(?=[0-9])|(?<=${ARD}[ \\u00A0]*)[-/]|(?<=${RL})-(?=${RL})|(?<=[0-9])[-/](?=[0-9])|(?=[-/])${PROSE_LINE}(?:(?<=${W_RTL}[ \\u00A0]+${W_RTL}[ \\u00A0]*)[-/]|[-/](?=[ \\u00A0]*${W_RTL}[ \\u00A0]+${RL}))))`, false), "gu");
	var RUN_START = new RegExp(`(?:(?<![\\u200C\\u200D])[\\u200C\\u200D]+(?=${RL}))?(?:${RL}|${ARD}|${CUR})`, "gu");
	var KEEP_END = /[\p{L}\p{M}\p{N}\uFDFC\u060B\u200C\u200D()]/u;
	function codePieces(s, a, b, keepOpen) {
		const open = [];
		for (let i = a; i < b; i++) if (s[i] === "(") open.push(i);
		else if (s[i] === ")" && open.length) open.pop();
		let e = b, keep;
		while (open.length && s[e] === ")") {
			open.pop();
			e++;
		}
		const pieces = [], st = new RegExp(RUN_START.source, "gu");
		let next = null;
		const startAt = (pos) => {
			if (!next || next.index < pos) {
				st.lastIndex = pos;
				next = st.exec(s) ?? { index: 1e400 };
			}
			return next.index;
		};
		const push = (ps, j) => {
			while (j > ps) {
				const k = j - 2 >= ps && /[\uDC00-\uDFFF]/.test(s[j - 1]) && /[\uD800-\uDBFF]/.test(s[j - 2]) ? j - 2 : j - 1;
				if (KEEP_END.test(s.slice(k, j))) break;
				j = k;
			}
			if (j > ps) pieces.push([ps, j]);
		};
		const walk = (pos, bound) => {
			for (let ps = startAt(pos); ps < bound; ps = startAt(pos)) {
				const stack = [];
				let i = ps;
				for (; i < bound; i++) if (s[i] === "(") stack.push(i);
				else if (s[i] === ")") {
					if (stack.length) stack.pop();
					else break;
				}
				if (i < bound) {
					push(ps, i);
					pos = i + 1;
					continue;
				}
				if (!stack.length || (keep ??= keepOpen(e))) {
					push(ps, bound);
					return;
				}
				push(ps, stack[0]);
				for (let k = 0; k < stack.length; k++) walk(stack[k] + 1, k + 1 < stack.length ? stack[k + 1] : bound);
				return;
			}
		};
		walk(a, e);
		return {
			e,
			pieces
		};
	}
	var LTR_HEAD = `(?:(?<![0-9]|[0-9][.,:])[0-9]+(?:[.,:][0-9]+)*°?(?=${LL}))?${LL}`;
	var SUPSUB = String.raw`[\u00B2\u00B3\u00B9\u2070-\u209F]`;
	var LTR_RUN = new RegExp(`${LTR_HEAD}(?:${LL}|\\p{M}|[0-9]|${SUPSUB}|${JOIN_L}+(?=${LL}|[0-9]))*(?:\\(\\)|\\[\\])?`, "gu");
	var LTR_RUN_AR = new RegExp(`${LTR_HEAD}(?:${LL}|\\p{M}|[0-9]|${SUPSUB}|${JOIN_L_AR}+(?=${LL}|[0-9]))*(?:\\(\\)|\\[\\])?`, "gu");
	var PROT_SRC = String.raw`\x60[^\x60\n]+\x60|\$(?=[^\s$])[^$\n\p{scx=Arabic}\p{scx=Hebrew}]*[^\s$\p{scx=Arabic}\p{scx=Hebrew}]\$(?![0-9]|${LL})|https?:\/\/(?:\((?:[^\s()]|\([^\s()]*\))*\)|\((?!(?:[^\s()]|\([^\s()]*\))*\))|\)(?=[^\s()<>.,;:!?…»”'"\u061F\u060C\u061B\u06D4])|[^\s()])*(?:\((?:[^\s()]|\([^\s()]*\))*\)|[^\s().,;:!?…»”'"\u061F\u060C\u061B\u06D4])`;
	var NAMES = /(?<![\p{L}\p{N}.])(?:(?=[A-Za-z0-9_./]*[A-Za-z])[A-Za-z0-9]+(?:[._/][A-Za-z0-9]+)+|\.[A-Za-z][A-Za-z0-9]*|[A-Za-z]*[a-z][A-Z][A-Za-z0-9]*)(?![\p{L}\p{N}])/gu;
	var PROTECTED_RE_ONE = new RegExp("^(?:" + PROT_SRC + ")$", "u");
	var PROTECTED = new RegExp(PROT_SRC, "gu");
	var GERSH = String.raw`(?<=\p{sc=Hebrew})"(?=\p{sc=Hebrew})`;
	var QMARK = String.raw`(?:(?<!\p{sc=Hebrew})"|"(?!\p{sc=Hebrew}))`;
	var QUOTED = new RegExp(String.raw`«[^«»\n]*»|“[^“”\n]*”|„[^„“\n]*“|${QMARK}(?:[^"\n]|${GERSH})*${QMARK}|‹[^‹›\n]*›|\uFD3F[^\uFD3E\uFD3F\n]*\uFD3E`, "gu");
	var BRACKETED = /\[[^[\]\n]*\]/gu;
	var ISOLATED = /[\u2066-\u2068][^\u2066-\u2069]*\u2069/gu;
	var LEAD_MARK = /^[\s\u2066-\u2069]*([\u200E\u200F\u061C])/u;
	var RL_RE = new RegExp(RL, "u");
	var isRtlLetter = (ch) => RL_RE.test(ch);
	var isLetter = (ch) => /\p{L}/u.test(ch);
	function countDir(text) {
		let r = 0, l = 0;
		for (const ch of text) {
			if (!isLetter(ch)) continue;
			if (isRtlLetter(ch)) r++;
			else l++;
		}
		return {
			r,
			l
		};
	}
	function firstLetterDir(text) {
		for (const ch of text) if (isLetter(ch)) return isRtlLetter(ch) ? "rtl" : "ltr";
		return null;
	}
	var WEAK = 1.5;
	var CYR = /\p{Script=Cyrillic}/u;
	var ARAB = /\p{Script=Arabic}/u;
	var READERS = {
		ru: {
			dir: "ltr",
			script: CYR
		},
		en: { dir: "ltr" },
		ar: {
			dir: "rtl",
			script: ARAB
		},
		fa: {
			dir: "rtl",
			script: ARAB
		},
		ur: {
			dir: "rtl",
			script: ARAB
		},
		he: {
			dir: "rtl",
			script: /\p{Script=Hebrew}/u
		}
	};
	var reader = (lang) => READERS[String(lang || "").toLowerCase().split(/[-_]/)[0]] ?? READERS.en;
	var CTX_FLIP = 3;
	var CTX_MIN = 12;
	var PART_SEP = /\s[—–-]\s|[:;]\s/u;
	/**
	* Glossary line (term — translation): «الإحساس / الشعور — feeling, sensation», «تهذيب الكمال (5) — «Tahdhib al-Kamal»»,
	* «verse (reference) — «translation»». Parts are separated by a dash, colon or semicolon; each part is in a single
	* script, and the scripts differ; the first part is a headword WITHOUT quotes. A quote counts as a whole in
	* its content's script; parentheses don't count. ««الناش» — a typo» is not a glossary line:
	* the quoted Arabic is a citation, and the Russian sentence sets the order.
	*/
	var Q_RTL = "";
	var Q_LTR = "";
	var PAREN_MAX = 6;
	function glossaryLine(noCode) {
		for (const m of noCode.matchAll(/\(([^()\n]*)(?:\)|$)/gmu)) if ((m[1].match(/[\p{L}\p{N}]+/gu) || []).length > PAREN_MAX) return false;
		const pieces = noCode.replace(QUOTED, (q) => {
			const { r, l } = countDir(q);
			return r > l ? ` ${Q_RTL} ` : l > r ? ` ${Q_LTR} ` : " ";
		}).replace(/\([^()\n]*\)/gu, " ").replace(BRACKETED, " ").replace(/(?<![\p{L}\p{M}])\p{L}(?:-\p{L})+(?![\p{L}\p{M}])/gu, " ").split(new RegExp("(" + PART_SEP.source + ")", "u"));
		const parts = pieces.filter((_, i) => i % 2 === 0).map((p, i) => {
			const { r, l } = countDir(p);
			const words = (p.match(/[\p{L}\p{M}]+/gu) || []).length;
			const quotes = p.split(Q_RTL).length + p.split(Q_LTR).length - 2;
			return {
				r: r + (p.split(Q_RTL).length - 1),
				l: l + (p.split(Q_LTR).length - 1),
				own: r + l,
				words,
				quotes,
				sep: i ? pieces[2 * i - 1].trim() : ""
			};
		}).filter((c) => c.r + c.l > 0);
		if (parts.length < 2 || parts[0].own === 0 || parts[0].quotes > 0) return false;
		if (!parts.every((c) => c.r === 0 || c.l === 0)) return false;
		const runs = [];
		for (const c of parts) {
			const d = c.r > 0 ? "r" : "l", last = runs[runs.length - 1];
			if (last && last.d === d) {
				if (c.sep !== ";" || c.words > 2 || !last.short) return false;
				last.words += c.words;
			} else runs.push({
				d,
				words: c.words,
				short: c.words <= 2
			});
		}
		if (runs.length % 2) return false;
		return runs.every((c) => c.words <= 12);
	}
	/**
	* Paragraph direction.
	* @param fallback the reader's (UI) direction: decides glossary lines and paragraphs with no letters
	* @param context direction of the neighbouring block or the whole message, when known (markdown rendering).
	*   A short block («الناس — «people»») or one without a clear majority («Svelte لا يستخدم Virtual DOM»)
	*   takes the context direction; it goes against the context only with a clear majority.
	*/
	var CTX_WORDS = 2;
	var CTX_WORDS_MIN = 4;
	var SINGLE_LATIN = /(?<![\p{L}\p{M}\p{N}])[A-Za-z](?![\p{L}\p{M}\p{N}])/gu;
	var LATIN_PROSE = /(?<![\p{L}\p{M}\p{N}])(?:(?=\p{Ll})\p{sc=Latin}){2,}(?![\p{L}\p{M}\p{N}])/u;
	function countFrame(s) {
		if (firstLetterDir(s) !== "rtl" || LATIN_PROSE.test(s)) return countDir(s);
		const t = s.replace(SINGLE_LATIN, " ");
		return countDir(/\p{L}/u.test(t) ? t : s);
	}
	var LATIN_ONLY = /^(?:\p{sc=Latin}|\P{L})*$/u;
	function dirRuns(s) {
		const runs = [];
		let i = 0;
		for (const ch of s) {
			if (isLetter(ch)) {
				const d = isRtlLetter(ch) ? "rtl" : "ltr", last = runs[runs.length - 1];
				if (last && last.d === d) last.e = i + ch.length;
				else runs.push({
					d,
					s: i,
					e: i + ch.length
				});
			}
			i += ch.length;
		}
		return runs.map((r) => ({
			d: r.d,
			text: s.slice(r.s, r.e)
		}));
	}
	var NAME_LIKE = /\p{Lu}|[0-9]|\p{L}\.\p{L}/u;
	function rtlWithNames(frame) {
		const runs = dirRuns(frame), lat = runs.filter((x) => x.d === "ltr");
		if (!runs.length || runs[0].d !== "rtl" || !lat.length || !lat.every((x) => LATIN_ONLY.test(x.text))) return false;
		const endsRtl = runs[runs.length - 1].d === "rtl" || /[\u060C\u061B\u061F\u06D4][^\p{L}\p{N}]*$/u.test(frame);
		const names = lat.flatMap((x) => x.text.split(/\s+/)).filter((t) => countWords(t).l && !NAME_LIKE.test(t)).length === 0;
		if (lat.reduce((n, x) => n + countWords(x.text).l, 0) <= 4) return endsRtl || names;
		const rw = countWords(frame).r;
		return names || endsRtl && rw >= 3;
	}
	function countWords(s) {
		let r = 0, l = 0;
		for (const w of s.match(/[\p{L}\p{M}]+/gu) || []) {
			const ls = [...w].filter(isLetter);
			if (ls.length < 2) continue;
			if (isRtlLetter(ls[0])) r++;
			else l++;
		}
		return {
			r,
			l
		};
	}
	function paragraphDir(text, fallback = "ltr", context = null) {
		const rd = typeof fallback === "string" ? { dir: fallback } : fallback;
		fallback = rd.dir;
		const lead = text.match(LEAD_MARK);
		if (lead) return lead[1].codePointAt(0) === 8206 ? "ltr" : "rtl";
		const noCode = text.replace(PROTECTED, " ").replace(ISOLATED, " ");
		const noCodeN = noCode.replace(NAMES, " ");
		const noRefs = noCodeN.replace(BRACKETED, " ");
		const frame = noRefs.replace(QUOTED, " ");
		let { r, l } = countFrame(frame);
		if (r + l === 0) ({r, l} = countFrame(noRefs));
		if (r + l === 0) ({r, l} = countFrame(noCodeN));
		if (r + l === 0) ({r, l} = countFrame(noCode));
		if (r + l === 0) return context ?? fallback;
		const gloss = glossaryLine(/\p{L}/u.test(noCodeN) ? noCodeN : noCode);
		if (context && rd.script?.test(noCode) && gloss) return fallback;
		if (context) {
			const all = countDir(/\p{L}/u.test(noCodeN) ? noCodeN : noCode);
			if ((context === "ltr" ? all.l : all.r) === 0 && (context === "ltr" ? all.r : all.l) > 0) return context === "ltr" ? "rtl" : "ltr";
			if ((context === "rtl" || /\u{061F}[^\p{L}\p{N}]*$/u.test(frame)) && rtlWithNames(frame)) return "rtl";
			const against = context === "ltr" ? r : l;
			if (against >= CTX_MIN && against >= CTX_FLIP * (context === "ltr" ? l : r)) return context === "ltr" ? "rtl" : "ltr";
			const w = countWords(frame), wa = context === "ltr" ? w.r : w.l, wp = context === "ltr" ? w.l : w.r;
			if (wa >= CTX_WORDS_MIN && wa >= CTX_WORDS * wp && !gloss) return context === "ltr" ? "rtl" : "ltr";
			return context;
		}
		if (gloss) return fallback;
		if (rtlWithNames(frame)) return "rtl";
		const big = Math.max(r, l), small = Math.min(r, l);
		const w = countWords(frame), byWords = w.r > w.l ? "rtl" : w.l > w.r ? "ltr" : null;
		if (small && byWords && byWords !== (r > l ? "rtl" : "ltr")) return firstLetterDir(frame) ?? firstLetterDir(noRefs) ?? fallback;
		if (small === 0 || big / small >= WEAK) return r > l ? "rtl" : "ltr";
		return firstLetterDir(frame) ?? firstLetterDir(noRefs) ?? fallback;
	}
	/** Whether a block's own direction is clear enough to be a hint for its neighbours: decided without context, with one script
	* outweighing the other at least 3 to 1 by letters (names, code, quotes and references left out), or a block in one script only.
	* A block decided by a weak majority, by its first letter or by its neighbours passes no hint on: one doubtful block must not
	* turn the blocks after it (a Hebrew paragraph turned LTR took the numbered list below it along). */
	function clearDir(text, fallback = "ltr") {
		const rd = typeof fallback === "string" ? { dir: fallback } : fallback;
		if (text.match(LEAD_MARK)) return true;
		const { r, l } = countFrame(text.replace(PROTECTED, " ").replace(ISOLATED, " ").replace(NAMES, " ").replace(BRACKETED, " ").replace(QUOTED, " "));
		if (r + l === 0) return false;
		if (paragraphDir(text, rd, null) !== (r > l ? "rtl" : "ltr")) return false;
		const big = Math.max(r, l), small = Math.min(r, l);
		return small === 0 || big >= CTX_FLIP * small;
	}
	function arabicScriptFrame(text) {
		let a = 0, other = 0;
		for (const ch of text) {
			if (!isRtlLetter(ch)) continue;
			if (/\p{scx=Arabic}/u.test(ch)) a++;
			else other++;
		}
		return a > 0 && a >= other;
	}
	var PAIRS = {
		"«": "»",
		"“": "”",
		"„": "“",
		"(": ")",
		"[": "]",
		"‹": "›",
		"﴿": "﴾"
	};
	var RTL_PAIRS = /* @__PURE__ */ new Set([
		"«",
		"(",
		"[",
		"‹",
		"﴿"
	]);
	var NEAR_RTL_BEFORE = new RegExp(`${RL}\\p{M}*[ \\u00A0]*$`, "u");
	var NEAR_RTL_AFTER = new RegExp(`^[ \\u00A0]*${RL}`, "u");
	var CLOSERS = new Set(Object.values(PAIRS));
	function cutAtForeignCloser(s, start, end) {
		const stack = [];
		for (let i = start; i < end; i++) {
			const ch = s[i];
			if (PAIRS[ch]) stack.push(ch);
			else if (CLOSERS.has(ch)) {
				if (stack.length && PAIRS[stack[stack.length - 1]] === ch) stack.pop();
				else {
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
	function extendToClosers(s, start, end) {
		const stack = [];
		for (const ch of s.slice(start, end)) if (PAIRS[ch]) stack.push(ch);
		else if (stack.length && PAIRS[stack[stack.length - 1]] === ch) stack.pop();
		if (!stack.length) return end;
		let j = end;
		while (j < s.length && /[?!.,;…]/u.test(s[j])) j++;
		let k = j;
		while (stack.length && s[k] === PAIRS[stack[stack.length - 1]]) {
			stack.pop();
			k++;
		}
		return k > j ? k : end;
	}
	var QUOTE_MARK = /(?<!\p{sc=Hebrew})"|"(?!\p{sc=Hebrew})/gu;
	var frameLetterIn = (t, dir) => [...t].some((ch) => isLetter(ch) && dir === "rtl" === isRtlLetter(ch));
	function extendToMatching(s, start, end) {
		const stack = [];
		for (let i = start; i < end; i++) {
			const ch = s[i];
			if (stack.length && PAIRS[stack[stack.length - 1]] === ch) stack.pop();
			else if (PAIRS[ch]) stack.push(ch);
		}
		if (!stack.length) return end;
		for (let i = end, stop = Math.min(s.length, end + 2e3); i < stop && s[i] !== "\n"; i++) {
			const ch = s[i];
			if (PAIRS[stack[stack.length - 1]] === ch) {
				stack.pop();
				if (!stack.length) return i + 1;
			} else if (PAIRS[ch]) stack.push(ch);
			else if (CLOSERS.has(ch)) return end;
		}
		return end;
	}
	function takeEnclosing(s, a, b, floor, iso) {
		for (;;) {
			let j = b;
			while (j < s.length && /[?!.,;:…،؛؟۔]/u.test(s[j])) j++;
			if (a > floor && PAIRS[s[a - 1]] && s[j] === PAIRS[s[a - 1]] && (iso !== "rtl" || RTL_PAIRS.has(s[a - 1]))) {
				a--;
				b = j + 1;
			} else return [a, b];
		}
	}
	function quoteIsOpposite(inner, dir) {
		const { r, l } = countDir(inner);
		const opp = dir === "ltr" ? r : l;
		return opp > 0 && opp >= 9 * (dir === "ltr" ? l : r);
	}
	/**
	* Splits a paragraph into segments: { text, isolate: null | 'ltr' | 'rtl' }.
	* The renderer turns isolate segments into <bdi dir="..."> (recommended)
	* or wraps them in LRI/RLI … PDI.
	*/
	function rtlRunsIn(s) {
		const re = new RegExp(RTL_RUN_CODE.source, "gu"), out = [];
		let last = 0, m, pc = -1, pn = -1;
		const keepOpen = (e) => {
			if (pc !== 1e400 && pc < e) {
				const x = s.indexOf(")", e);
				pc = x < 0 ? 1e400 : x;
			}
			if (pn !== 1e400 && pn < e) {
				const x = s.indexOf("\n", e);
				pn = x < 0 ? 1e400 : x;
			}
			return !(pc < pn);
		};
		while (m = re.exec(s)) {
			const { e, pieces } = codePieces(s, m.index, m.index + m[0].length, keepOpen);
			for (const [a, b] of pieces) {
				if (a > last) out.push({
					text: s.slice(last, a),
					isolate: null
				});
				out.push({
					text: s.slice(a, b),
					isolate: "rtl"
				});
				last = b;
			}
			re.lastIndex = e;
		}
		if (last < s.length) out.push({
			text: s.slice(last),
			isolate: null
		});
		return out;
	}
	function segment(text, dir, depth = 0) {
		const out = [];
		if (EMBEDDING.test(text)) return [{
			text,
			isolate: null
		}];
		if (dir === "rtl" && !/\p{L}/u.test(text) && !ARD_RE.test(text) && (!CUR_RE.test(text) || ARROW_RE.test(text) && !CUR_NUM_RE.test(text))) {
			const m = text.match(/^([\s\uFFFC]*)([\s\S]*?)([\s\uFFFC]*)$/u);
			if (m[2]) return [
				...m[1] ? [{
					text: m[1],
					isolate: null
				}] : [],
				{
					text: m[2],
					isolate: "ltr"
				},
				...m[3] ? [{
					text: m[3],
					isolate: null
				}] : []
			];
		}
		const iso = dir === "ltr" ? "rtl" : "ltr";
		const arFrame = dir === "rtl" && arabicScriptFrame(text);
		const re = new RegExp((dir === "ltr" ? RTL_RUN : arFrame ? LTR_RUN_AR : LTR_RUN).source, "gu");
		const pushRuns = (s) => {
			if (!s) return;
			re.lastIndex = 0;
			let last = 0, m;
			while (m = re.exec(s)) {
				const op = s[m.index - 1];
				const st = dir === "rtl" && m.index > last && /[«“„‹]/u.test(op) && m[0].includes(PAIRS[op]) ? m.index - 1 : m.index;
				let end0 = arFrame || dir === "ltr" ? extendToClosers(s, st, cutAtForeignCloser(s, st, m.index + m[0].length)) : m.index + m[0].length;
				if (end0 <= m.index) {
					re.lastIndex = m.index + m[0].length;
					continue;
				}
				if ((s.slice(st, end0).match(QUOTE_MARK) || []).length % 2) {
					const q = s.indexOf("\"", end0);
					if (q >= 0 && !s.slice(end0, q).includes("\n") && !frameLetterIn(s.slice(end0, q), dir)) end0 = q + 1;
				}
				const far = extendToMatching(s, st, end0);
				const [a, end] = takeEnclosing(s, st, far, last, iso);
				if (a > last) out.push({
					text: s.slice(last, a),
					isolate: null
				});
				const seg = {
					text: s.slice(a, end),
					isolate: iso
				};
				if (far > end0 && depth < 8) {
					const inner = segment(seg.text, iso, depth + 1);
					if (inner.some((x) => x.isolate)) seg.inner = inner;
				}
				out.push(seg);
				last = end;
				re.lastIndex = Math.max(end, m.index + 1);
			}
			if (last < s.length) out.push({
				text: s.slice(last),
				isolate: null
			});
		};
		const pushPlain = (s) => {
			if (!s) return;
			if (arFrame) return pushRuns(s);
			const q = new RegExp(QUOTED.source, "gu");
			let last = 0, m;
			while (m = q.exec(s)) {
				const inner = m[0].slice(1, -1);
				if (!quoteIsOpposite(inner, dir)) continue;
				pushRuns(s.slice(last, m.index));
				const near = NEAR_RTL_BEFORE.test(s.slice(Math.max(0, m.index - 40), m.index)) || NEAR_RTL_AFTER.test(s.slice(m.index + m[0].length, m.index + m[0].length + 40));
				if (iso === "rtl" && /^[“„]/u.test(m[0]) && !near) out.push({
					text: m[0][0],
					isolate: null
				}, {
					text: inner,
					isolate: iso
				}, {
					text: m[0].slice(-1),
					isolate: null
				});
				else out.push({
					text: m[0],
					isolate: iso
				});
				last = m.index + m[0].length;
			}
			pushRuns(s.slice(last));
		};
		const prot = new RegExp(PROTECTED.source, "gu");
		let last = 0, m;
		while (m = prot.exec(text)) {
			pushPlain(text.slice(last, m.index));
			const seg = {
				text: m[0],
				isolate: dir === "rtl" || [...m[0]].some(isRtlLetter) ? "ltr" : null
			};
			if (seg.isolate && m[0][0] === "`" && [...m[0]].some(isRtlLetter)) seg.inner = rtlRunsIn(m[0]);
			out.push(seg);
			last = m.index + m[0].length;
		}
		pushPlain(text.slice(last));
		const merged = out.reduce((acc, s) => {
			const prev = acc[acc.length - 1];
			if (prev && !prev.isolate && !s.isolate) prev.text += s.text;
			else acc.push({ ...s });
			return acc;
		}, []);
		const mergeable = (first, next) => dir === "rtl" || (!/^[«“„"(\[]/u.test(first.text) || /[\p{L}\p{M}\p{N}]$/u.test(first.text)) && /^[«“„"]/u.test(next.text) || /[»”"]$/u.test(first.text) && !/^[«“„"(\[]/u.test(next.text);
		const res = [];
		for (const sg of merged) {
			const a = res[res.length - 1], b = res[res.length - 2];
			if (sg.isolate === iso && a && !a.isolate && /^[ \u00A0]+$/.test(a.text) && b && b.isolate === iso && mergeable(b, sg) && !PROTECTED_RE_ONE.test(b.text) && !PROTECTED_RE_ONE.test(sg.text)) {
				const parts = (x) => x.inner ?? [{
					text: x.text,
					isolate: null
				}];
				const inner = [
					...parts(b),
					{
						text: a.text,
						isolate: null
					},
					...parts(sg)
				];
				res.splice(-2, 2, {
					text: b.text + a.text + sg.text,
					isolate: iso,
					...inner.some((x) => x.isolate) ? { inner } : {}
				});
			} else res.push(sg);
		}
		return res;
	}
	/** A dictionary line («word — translation»): its direction is the reader's, not the message's. */
	function readerLine(text) {
		return glossaryLine(text.replace(PROTECTED, " ").replace(ISOLATED, " "));
	}
	/** All isolates with their positions, nested ones included: [{ s, e, dir }]; an outer isolate comes before its inner ones. */
	function isolateRanges(segments, base = 0, depth = 0) {
		const out = [];
		let pos = base;
		for (const sg of segments) {
			if (sg.isolate) {
				out.push({
					s: pos,
					e: pos + sg.text.length,
					dir: sg.isolate,
					top: depth === 0
				});
				if (sg.inner) out.push(...isolateRanges(sg.inner, pos, depth + 1));
			}
			pos += sg.text.length;
		}
		return out;
	}
	// src/rehype-bidi.mjs
	var BLOCKS = /* @__PURE__ */ new Set([
		"p",
		"li",
		"h1",
		"h2",
		"h3",
		"h4",
		"h5",
		"h6",
		"td",
		"th",
		"dt",
		"dd",
		"figcaption",
		"summary"
	]);
	var NESTED_BLOCKS = /* @__PURE__ */ new Set([
		"p",
		"ul",
		"ol",
		"pre",
		"table",
		"blockquote",
		"div",
		"h1",
		"h2",
		"h3",
		"h4",
		"h5",
		"h6",
		"hr",
		"dl"
	]);
	var OPAQUE = /* @__PURE__ */ new Set([
		"code",
		"kbd",
		"samp",
		"math",
		"svg",
		"img",
		"input",
		"bdi",
		"bdo",
		"button",
		"select",
		"textarea"
	]);
	var SPLITTABLE = /* @__PURE__ */ new Set([
		"a",
		"strong",
		"em",
		"b",
		"i",
		"u",
		"s",
		"del",
		"ins",
		"mark",
		"small",
		"span"
	]);
	var OBJ = "￼";
	var isEl = (n) => n && n.type === "element";
	var tag = (n) => isEl(n) ? n.tagName : "";
	var ours = (n) => isEl(n) && n.properties && n.properties.dataBidi === "iso";
	var opaque = (n) => isEl(n) && !ours(n) && (OPAQUE.has(n.tagName) || (n.properties && n.properties.className || []).some((k) => k === "katex" || k === "katex-display"));
	function unwrapOurs(node) {
		if (!node.children) return;
		const out = [];
		for (const ch of node.children) {
			unwrapOurs(ch);
			const wrapper = ours(ch) || tag(ch) === "span" && (ch.properties.className || []).includes("bidi-tail");
			for (const k of wrapper ? ch.children : [ch]) {
				const last = out[out.length - 1];
				if (k.type === "text" && last && last.type === "text") out[out.length - 1] = {
					...last,
					value: last.value + k.value
				};
				else out.push(k);
			}
		}
		node.children = out;
	}
	/**
	* @param {object} [options]
	* @param {string} [options.ui='en'] UI language (ru, en, ar, fa, ur, he), i.e. the reader. Its direction settles
	*   ambiguous blocks such as glossary lines (where two languages sit side by side, the reader's order wins)
	* @param {'ltr'|'rtl'} [options.fallback] default direction; if not set, the UI language's direction
	* @param {Map<string,'ltr'|'rtl'>} [options.lock] remembers block directions across re-renders while streaming
	* @param {number} [options.lockAfter=24] how many letters a block needs before its direction is locked
	* @param {boolean} [options.blocks=true] keep each isolate whole when lines wrap (needs rtl-fix.css)
	*/
	function rehypeBidi(options = {}) {
		const rd = reader(options.ui ?? "en");
		const base = options.fallback ?? rd.dir;
		const dirOf = (text, ctx, other) => paragraphDir(text, other ? { dir: base === "rtl" ? "ltr" : "rtl" } : options.fallback ? {
			...rd,
			dir: options.fallback
		} : rd, ctx);
		const lock = options.lock ?? null;
		const lockAfter = options.lockAfter ?? 24;
		const blocks = options.blocks ?? true;
		return (tree) => {
			LEN = /* @__PURE__ */ new WeakMap();
			unwrapOurs(tree);
			const all = inlineText(tree, true);
			container(tree, dirOf(all, null), "");
		};
		function container(node, ctx, path) {
			let prev = ctx;
			(node.children || []).forEach((ch, i) => {
				if (!isEl(ch)) return;
				const p = `${path}/${i}`;
				const t = ch.tagName;
				if (t === "pre") {
					setDir(ch, "ltr");
					for (const c of ch.children || []) if (tag(c) === "code") isolateInCode(c);
					return;
				}
				if (t === "code") {
					setDir(ch, "ltr");
					isolateInCode(ch);
					return;
				}
				if (t === "hr") {
					prev = null;
					return;
				}
				if (/^h[1-6]$/.test(t)) {
					prev = block(ch, nextBlockDir(node.children, i) ?? prev, p);
					return;
				}
				const own = (n, d) => {
					const x0 = inlineText(n, false), x = /\p{L}/u.test(x0) ? x0 : inlineText(n, true);
					return readerLine(x) && dirOf(x, prev, true) !== d;
				};
				if (BLOCKS.has(t)) {
					const d = block(ch, prev, p);
					if (!own(ch, d) && sure(ch, d)) prev = d;
					return;
				}
				if (t === "ul" || t === "ol") {
					const d = list(ch, prev, p), items = (ch.children || []).filter((li) => tag(li) === "li");
					if (!items.length || !items.every((li) => own(li, (li.properties || {}).dir))) prev = d;
					return;
				}
				if (t === "table") {
					prev = table(ch, prev, p);
					return;
				}
				if (t === "blockquote") {
					prev = quote(ch, prev, p);
					return;
				}
				container(ch, prev, p);
			});
			return prev;
		}
		function sure(el, d) {
			const x0 = inlineText(el, false), x = /\p{L}/u.test(x0) ? x0 : inlineText(el, true);
			return clearDir(x, options.fallback ? {
				...rd,
				dir: options.fallback
			} : rd) && dirOf(x, null) === d;
		}
		function nextBlockDir(kids, i) {
			for (let j = i + 1; j < kids.length; j++) {
				const k = kids[j];
				if (!isEl(k) || k.tagName === "hr" || /^h[1-6]$/.test(k.tagName)) return null;
				const text = inlineText(k, true);
				if (/\p{L}/u.test(text)) return dirOf(text, null);
			}
			return null;
		}
		function block(el, ctx, path) {
			const text = inlineText(el, false);
			const own = /\p{L}/u.test(text) ? text : inlineText(el, true);
			let dir = dirOf(own, ctx);
			markCode(el);
			if (lock) {
				const letters = (text.match(/\p{L}/gu) || []).length;
				if (lock.has(path)) dir = lock.get(path);
				else if (letters >= lockAfter) lock.set(path, dir);
			}
			setDir(el, dir);
			const iso = isolateRanges(segment(text, dir)).filter((r) => !/^￼+$/.test(text.slice(r.s, r.e)));
			for (const r of iso.reverse()) if (!crossesUncut(el, 0, r)) wrap(el, 0, blocks && r.top && !text.slice(r.s, r.e).includes("\n") ? {
				...r,
				cls: "bidi-block"
			} : r);
			if (blocks) tailPunct(el);
			(el.children || []).forEach((ch, i) => {
				if (!isEl(ch) || !NESTED_BLOCKS.has(ch.tagName)) return;
				container({ children: [ch] }, dir, `${path}/${i}`);
			});
			return dir;
		}
		function list(el, ctx, path) {
			const dirs = [];
			(el.children || []).forEach((li, i) => {
				if (tag(li) === "li") dirs.push(block(li, ctx, `${path}/${i}`));
			});
			const dir = majority(dirs, ctx);
			setDir(el, dir);
			return dir;
		}
		function table(el, ctx, path) {
			const head = [], all = [];
			const walk = (n, p, inHead) => (n.children || []).forEach((ch, i) => {
				if (!isEl(ch)) return;
				const q = `${p}/${i}`;
				if (ch.tagName === "th" || ch.tagName === "td") {
					const d = block(ch, ctx, q);
					all.push(d);
					if (inHead || ch.tagName === "th") head.push(d);
				} else walk(ch, q, inHead || ch.tagName === "thead");
			});
			walk(el, path, false);
			const dir = majority(head.length ? head : all, ctx);
			setDir(el, dir);
			return dir;
		}
		function quote(el, ctx, path) {
			const text = inlineText(el, true);
			const dir = dirOf(text, ctx);
			setDir(el, dir);
			container(el, dir, path);
			return dir;
		}
	}
	function markCode(el) {
		for (const ch of el.children || []) {
			if (!isEl(ch) || NESTED_BLOCKS.has(ch.tagName)) continue;
			if (ch.tagName === "code" || ch.tagName === "kbd" || ch.tagName === "samp") {
				setDir(ch, "ltr");
				isolateInCode(ch);
			} else markCode(ch);
		}
	}
	function isolateInCode(code) {
		const text = codeText(code);
		const ranges = [];
		let lineStart = 0, labels = 0;
		const ctlTotal = (text.match(/[\u202A-\u202E\u2066-\u2069]/gu) || []).length;
		for (const line of text.split("\n")) {
			let pos = lineStart;
			for (const m of line.matchAll(/[\u202A-\u202E\u2066-\u2069]/gu)) {
				const k = labels++, cp = m[0].codePointAt(0).toString(16).toUpperCase();
				if (k < 200) ranges.push({
					s: pos + m.index,
					e: pos + m.index + 1,
					dir: "ltr",
					cls: "bidi-ctrl",
					cp
				});
				else if (k === 200) ranges.push({
					s: pos + m.index,
					e: pos + m.index + 1,
					dir: "ltr",
					cls: "bidi-ctrl",
					cp: `${cp} +${ctlTotal - 200}`
				});
			}
			for (const s of rtlRunsIn(line)) {
				if (s.isolate === "rtl") ranges.push(...isolateRanges([s], pos));
				pos += s.text.length;
			}
			lineStart += line.length + 1;
		}
		for (const r of ranges.sort((a, b) => b.s - a.s)) wrap(code, 0, r);
	}
	function codeText(n) {
		let out = "";
		for (const ch of n.children || []) out += ch.type === "text" ? ch.value : isEl(ch) ? codeText(ch) : "";
		return out;
	}
	function setDir(el, dir) {
		el.properties = el.properties || {};
		el.properties.dir = dir;
	}
	function majority(dirs, ctx) {
		const r = dirs.filter((d) => d === "rtl").length, l = dirs.length - r;
		return r > l ? "rtl" : l > r ? "ltr" : ctx;
	}
	function inlineText(node, deep) {
		let out = "";
		const walk = (n) => {
			for (const ch of n.children || []) if (ch.type === "text") out += ch.value;
			else if (isEl(ch)) {
				if (ch.tagName === "br") out += "\n";
				else if (ch.tagName === "pre") {
					if (deep) out += "\n";
				} else if (!deep && NESTED_BLOCKS.has(ch.tagName)) continue;
				else if (opaque(ch)) out += OBJ;
				else {
					walk(ch);
					if (deep && NESTED_BLOCKS.has(ch.tagName)) out += "\n";
				}
			}
		};
		walk(node);
		return out;
	}
	var LEN = /* @__PURE__ */ new WeakMap();
	function len(n) {
		if (n.type === "text") return n.value.length;
		if (!isEl(n)) return 0;
		const k = LEN.get(n);
		if (k !== void 0) return k;
		const v = len0(n);
		LEN.set(n, v);
		return v;
	}
	function len0(n) {
		if (n.tagName === "br") return 1;
		if (NESTED_BLOCKS.has(n.tagName)) return 0;
		if (opaque(n)) return 1;
		return (n.children || []).reduce((a, c) => a + len(c), 0);
	}
	function tailPunct(parent) {
		const kids = parent.children || [];
		for (let i = 0; i < kids.length; i++) {
			const ch = kids[i];
			if (isEl(ch) && !ours(ch) && !opaque(ch) && !NESTED_BLOCKS.has(ch.tagName)) {
				tailPunct(ch);
				continue;
			}
			if (!(ours(ch) && (ch.properties.className || []).includes("bidi-block"))) continue;
			const prev = kids[i - 1], next = kids[i + 1];
			const lead = prev && prev.type === "text" ? prev.value.match(/[“„«‹(\[‘]+$/u) : null;
			const tail = next && next.type === "text" ? next.value.match(/^[.,;:!?…)\]»”’؟،؛۔]+/u) : null;
			if (!lead && !tail) continue;
			const span = {
				type: "element",
				tagName: "span",
				properties: { className: ["bidi-tail"] },
				children: [
					...lead ? [{
						type: "text",
						value: lead[0]
					}] : [],
					ch,
					...tail ? [{
						type: "text",
						value: tail[0]
					}] : []
				]
			};
			const before = lead ? prev.value.slice(0, -lead[0].length) : "", after = tail ? next.value.slice(tail[0].length) : "";
			const start = lead ? i - 1 : i;
			const repl = [
				...before ? [{
					type: "text",
					value: before
				}] : [],
				span,
				...after ? [{
					type: "text",
					value: after
				}] : []
			];
			kids.splice(start, 1 + (lead ? 1 : 0) + (tail ? 1 : 0), ...repl);
			i = start + repl.indexOf(span);
		}
	}
	function splitEl(el, at) {
		const pr = el.properties || {};
		if (!SPLITTABLE.has(el.tagName) || pr.dir || pr.role || pr.tabIndex !== void 0) return null;
		const left = [], right = [];
		let off = 0;
		for (const ch of el.children || []) {
			const L = len(ch);
			if (off + L <= at) left.push(ch);
			else if (off >= at) right.push(ch);
			else if (ch.type === "text") left.push({
				...ch,
				value: ch.value.slice(0, at - off)
			}), right.push({
				...ch,
				value: ch.value.slice(at - off)
			});
			else {
				const halves = isEl(ch) ? splitEl(ch, at - off) : null;
				if (!halves) return null;
				left.push(halves[0]);
				right.push(halves[1]);
			}
			off += L;
		}
		const { id, name, dataTestid, ...rest } = el.properties || {};
		return [{
			...el,
			properties: { ...el.properties || {} },
			children: left
		}, {
			...el,
			properties: rest,
			children: right
		}];
	}
	function crossesUncut(parent, base, r) {
		let off = base;
		for (const ch of parent.children || []) {
			const s = off, e = off + len(ch);
			off = e;
			if (!isEl(ch) || opaque(ch) || e <= r.s || s >= r.e || s >= r.s && e <= r.e) continue;
			if (s <= r.s && r.e <= e) return crossesUncut(ch, s, r);
			if (!splitEl(ch, (s < r.s ? r.s : r.e) - s)) return true;
		}
		return false;
	}
	function wrap(parent, base, r) {
		const kids = parent.children || [];
		let off = base;
		for (let i = 0; i < kids.length; i++) {
			const ch = kids[i];
			const L = len(ch);
			if (ch.type === "text") {
				const cuts = [r.s, r.e].filter((x) => x > off && x < off + L).map((x) => x - off);
				if (cuts.length) {
					const pieces = [];
					let last = 0;
					for (const c of cuts) {
						pieces.push(ch.value.slice(last, c));
						last = c;
					}
					pieces.push(ch.value.slice(last));
					const nodes = pieces.filter(Boolean).map((v) => ({
						type: "text",
						value: v
					}));
					kids.splice(i, 1, ...nodes);
					i += nodes.length - 1;
				}
			}
			off += L;
		}
		off = base;
		const out = [];
		let run = [];
		const flush = () => {
			if (!run.length) return;
			if (run.every((n) => n.type === "text" && !/\S/.test(n.value))) out.push(...run);
			else out.push({
				type: "element",
				tagName: "bdi",
				properties: {
					dir: r.dir,
					dataBidi: "iso",
					...r.cls ? { className: [r.cls] } : {},
					...r.cp ? { dataCp: r.cp } : {}
				},
				children: run
			});
			run = [];
		};
		for (const ch0 of kids) {
			const L0 = len(ch0), s0 = off, e0 = off + L0;
			off = e0;
			if (L0 === 0 && isEl(ch0) && NESTED_BLOCKS.has(ch0.tagName)) {
				flush();
				out.push(ch0);
				continue;
			}
			for (const [ch, s, e] of cutAt(ch0, s0, e0, r)) {
				if (s >= r.s && e <= r.e && (e > s || s > r.s && s < r.e)) {
					run.push(ch);
					continue;
				}
				flush();
				if (isEl(ch) && e > r.s && s < r.e && !opaque(ch)) wrap(ch, s, r);
				out.push(ch);
			}
		}
		flush();
		parent.children = out;
	}
	function cutAt(el, s, e, r) {
		const whole = [[
			el,
			s,
			e
		]];
		if (!isEl(el) || s >= r.s && e <= r.e || s <= r.s && r.e <= e || e <= r.s || s >= r.e) return whole;
		const pieces = [];
		let rest = el, from = s;
		for (const x of [r.s, r.e]) {
			if (x <= from || x >= e) continue;
			const halves = splitEl(rest, x - from);
			if (!halves) return whole;
			pieces.push([
				halves[0],
				from,
				x
			]);
			rest = halves[1];
			from = x;
		}
		pieces.push([
			rest,
			from,
			e
		]);
		return pieces;
	}
	// src/dom-bidi.mjs
	var SKIP_INSIDE = /* @__PURE__ */ new Set([
		"svg",
		"img",
		"input",
		"math",
		"button",
		"textarea",
		"select",
		"script",
		"style"
	]);
	function fromDom(n) {
		if (n.nodeType === 3) return {
			type: "text",
			value: n.nodeValue,
			_dom: n
		};
		if (n.nodeType !== 1) return {
			type: "comment",
			value: "",
			_dom: n
		};
		const tagName = n.tagName.toLowerCase();
		const properties = {};
		if (n.hasAttribute("dir")) properties.dir = n.getAttribute("dir");
		if (n.dataset && n.dataset.bidi) properties.dataBidi = n.dataset.bidi;
		if (n.classList && n.classList.length) properties.className = [...n.classList];
		if (n.hasAttribute("role")) properties.role = n.getAttribute("role");
		if (n.hasAttribute("tabindex")) properties.tabIndex = n.getAttribute("tabindex");
		const h = {
			type: "element",
			tagName,
			properties,
			children: [],
			_dom: n
		};
		if (!SKIP_INSIDE.has(tagName)) h.children = [...n.childNodes].map(fromDom);
		else h._keep = true;
		return h;
	}
	function toDom(h, used) {
		if (h.type === "text") return h._dom && h._dom.nodeValue === h.value && !used.has(h._dom) && used.add(h._dom) ? h._dom : document.createTextNode(h.value);
		if (h.type !== "element") return h._dom;
		let el = h._dom ?? document.createElement(h.tagName);
		if (h._dom && used.has(h._dom)) {
			el = h._dom.cloneNode(false);
			for (const a of [
				"id",
				"name",
				"data-testid"
			]) el.removeAttribute(a);
		} else if (h._dom) used.add(h._dom);
		const p = h.properties || {};
		if (p.dir && el.getAttribute("dir") !== p.dir) el.setAttribute("dir", p.dir);
		if (!h._dom) {
			if (p.dataBidi) el.dataset.bidi = p.dataBidi;
			if (p.dataCp) el.dataset.cp = p.dataCp;
			if (p.className && p.className.length) el.className = p.className.join(" ");
		}
		if (!h._keep) sync(el, h, used);
		return el;
	}
	function sync(dom, h, used) {
		const kids = (h.children || []).map((k) => toDom(k, used));
		const cur = dom.childNodes;
		if (cur.length === kids.length && kids.every((k, i) => cur[i] === k)) return;
		dom.replaceChildren(...kids);
	}
	/** Fix text direction inside an element (a reply body or a user message). Takes the same options as rehype-bidi. */
	function fixElement(root, options = {}) {
		const tree = {
			type: "root",
			children: [...root.childNodes].map(fromDom)
		};
		rehypeBidi(options)(tree);
		sync(root, tree, /* @__PURE__ */ new Set());
	}
	var SRC_ATTR = "data-rtl-src";
	var COPY_ATTR = "data-rtl-copy";
	var FORWARD = "button, [role=\"button\"], summary, input, select, textarea";
	var mirrors = /* @__PURE__ */ new Map();
	function showOriginal(src) {
		const st = mirrors.get(src);
		if (st && st.copy) {
			st.copy.remove();
			st.copy = null;
		}
		src.removeAttribute(SRC_ATTR);
	}
	function mirrorElement(src, options = {}) {
		if (mirrors.has(src) || src.hasAttribute("data-rtl-src") || src.hasAttribute("data-rtl-copy") || src.closest(`[data-rtl-copy]`) || src.parentElement && src.parentElement.closest(`[data-rtl-src]`)) return;
		const st = {
			copy: null,
			observer: null
		};
		mirrors.set(src, st);
		const build = () => {
			try {
				const copy = src.cloneNode(true);
				copy.removeAttribute(SRC_ATTR);
				copy.setAttribute(COPY_ATTR, "");
				for (const el of [copy, ...copy.querySelectorAll("[id], [data-testid]")]) {
					el.removeAttribute("id");
					el.removeAttribute("data-testid");
				}
				copy.querySelectorAll(FORWARD).forEach((el, i) => el.setAttribute("data-rtl-fwd", String(i)));
				fixElement(copy, options);
				if (copy.textContent !== src.textContent) return showOriginal(src);
				copy.addEventListener("click", (e) => {
					const t = e.target.closest && e.target.closest(FORWARD);
					if (!t || !copy.contains(t)) return;
					const k = t.getAttribute("data-rtl-fwd");
					const o = k === null ? null : src.querySelectorAll(FORWARD)[Number(k)];
					if (!o) return;
					e.preventDefault();
					e.stopPropagation();
					o.click();
				}, true);
				if (st.copy) st.copy.replaceWith(copy);
				else src.after(copy);
				st.copy = copy;
				if (!src.hasAttribute("data-rtl-src")) src.setAttribute(SRC_ATTR, "");
			} catch {
				showOriginal(src);
			}
		};
		build();
		st.observer = new MutationObserver((records) => {
			if (records.every((r) => r.type === "attributes" && r.target === src && r.attributeName === "data-rtl-src")) return;
			build();
		});
		st.observer.observe(src, {
			subtree: true,
			childList: true,
			characterData: true,
			attributes: true
		});
	}
	/** Drop the copies whose originals left the page; move a copy after its original if React moved the original. */
	function dropOrphanMirrors() {
		for (const [src, st] of mirrors) if (!src.isConnected) {
			if (st.copy) st.copy.remove();
			st.observer && st.observer.disconnect();
			src.removeAttribute(SRC_ATTR);
			mirrors.delete(src);
		} else if (st.copy && src.nextSibling !== st.copy) src.after(st.copy);
	}
	// src/rtl-fix.css?raw
	var rtl_fix_default = "/* rtl-fix.css — styles for the rehype-bidi and pm-bidi plugins. Load it together with them. */\n\n/* An opposite-direction isolate is a single block:\n   if it fits on the line, it stays there whole; if not, it moves to the next line whole;\n   if it's longer than a line, it wraps only inside itself, and no outside text gets into its lines. */\nbdi.bidi-block { display: inline-block; max-width: 100%; text-decoration: inherit; }\n/* text-decoration: inherit — a link underline or <del> strike-through does not carry over to an inline-block on its own. */\n\n/* Punctuation right after an isolate («;», «.», «,») sticks to its last line instead of wrapping alone;\n   if the isolate is full width, the mark hangs past the edge by its own width. */\n.bidi-tail { white-space: nowrap; }\n.bidi-tail > bdi.bidi-block { white-space: normal; max-width: calc(100% - 1.5em); }   /* room for the marks around it */\n\n/* A table aligns to the start edge of its own direction, not the UI's. */\ntable[dir] { margin-inline: 0 auto; }\n\n/* A bidi control character in code (embedding, override, isolate) sits in its own isolate, so it cannot reorder the code around\n   it, and shows as a label; the character itself stays in the text and in a copy (rehype-bidi, isolateInCode). */\nbdi.bidi-ctrl::before { content: 'U+' attr(data-cp); font: 0.75em/1 ui-monospace, monospace; padding: 0 0.2em; margin: 0 0.1em;\n  border: 1px solid currentColor; border-radius: 3px; opacity: 0.75; }\n\n/* A list item in the other direction than its list: the marker goes into the item's own start margin. With the list's padding\n   it sat on the list's side and stuck out past the edge (final review, 13.12). Only lists that mix directions are touched. */\n:is(ul, ol)[dir=\"ltr\"]:has(> li[dir=\"rtl\"]), :is(ul, ol)[dir=\"rtl\"]:has(> li[dir=\"ltr\"]) { padding-inline-start: 0; }\n:is(ul, ol)[dir=\"ltr\"]:has(> li[dir=\"rtl\"]) > li, :is(ul, ol)[dir=\"rtl\"]:has(> li[dir=\"ltr\"]) > li { margin-inline-start: 1.6em; }\n";
	// src/page-fix.mjs
	var SITES = { "claude.ai": {
		replies: "[data-testid=\"assistant-message\"][data-is-streaming=\"false\"] .standard-markdown, [data-perf-row-streaming=\"false\"] [data-testid=\"assistant-message\"] [data-cds=\"Prose\"]",
		user: "[data-testid=\"user-message\"]",
		composer: ".ProseMirror",
		watch: ["data-is-streaming", "data-perf-row-streaming"]
	} };
	var KEY = "rtl-fix-demo";
	function startPageFix(host = location.hostname) {
		const site = SITES[host] ?? SITES[Object.keys(SITES).find((h) => host.endsWith("." + h))];
		if (!site) return;
		const on = localStorage.getItem(KEY) !== "0";
		const ui = localStorage.getItem("rtl-fix-ui") || (document.documentElement.lang || "en").slice(0, 2);
		const rd = reader(ui);
		const button = () => {
			const b = document.createElement("button");
			b.textContent = on ? "RTL fix: ON" : "RTL fix: OFF";
			b.title = "RTL fix: turn on or off (the page reloads)";
			b.style.cssText = `position:fixed;right:12px;bottom:12px;z-index:2147483647;font:12px/1.2 system-ui,sans-serif;padding:6px 10px;border-radius:8px;border:1px solid #999;background:${on ? "#1f7a3a" : "#666"};color:#fff;cursor:pointer;opacity:.85`;
			b.onclick = () => {
				localStorage.setItem(KEY, on ? "0" : "1");
				location.reload();
			};
			document.body.append(b);
		};
		const composer = (pm) => {
			if (pm.dataset.rtlFix) return;
			pm.dataset.rtlFix = "1";
			let t0 = 0, hits = [], paused = false, strikes = 0;
			const obs = new MutationObserver(() => apply());
			const watch = () => obs.observe(pm, {
				subtree: true,
				childList: true,
				characterData: true,
				attributes: true,
				attributeFilter: ["dir"]
			});
			const apply = () => {
				const ctx = paragraphDir(pm.textContent, rd.dir);
				const ps = pm.querySelectorAll("p");
				for (let i = 0; i < ps.length; i++) {
					const p = ps[i];
					if (!/\p{L}/u.test(p.textContent)) continue;
					const d = paragraphDir(p.textContent, rd, ctx);
					if (p.getAttribute("dir") === d) continue;
					const now = performance.now();
					if (now - t0 > 1e3) {
						t0 = now;
						hits = [];
					}
					if ((hits[i] = (hits[i] || 0) + 1) > 20) {
						paused = true;
						strikes++;
						obs.disconnect();
						return;
					}
					p.setAttribute("dir", d);
				}
			};
			for (const ev of [
				"input",
				"compositionend",
				"paste"
			]) pm.addEventListener(ev, () => {
				if (paused && strikes < 3) {
					paused = false;
					hits = [];
					watch();
					apply();
				}
			});
			watch();
			apply();
		};
		const run = () => {
			for (const el of document.querySelectorAll(site.replies + ", " + site.user)) mirrorElement(el, { ui });
			const pm = site.composer && document.querySelector(site.composer);
			if (pm) composer(pm);
		};
		if (document.body) button();
		else addEventListener("DOMContentLoaded", button);
		if (!on) return;
		const style = document.createElement("style");
		style.textContent = rtl_fix_default + `\n[${SRC_ATTR}] { display: none !important; }`;
		document.head.append(style);
		const wanted = [site.replies, site.user].filter(Boolean).join(", ");
		const relevant = (ms) => ms.some((m) => m.type === "attributes" || [...m.addedNodes].some((n) => n.nodeType === 1 && (n.matches(wanted) || n.querySelector(wanted))));
		let last = 0, timer = 0;
		new MutationObserver((ms) => {
			dropOrphanMirrors();
			const now = performance.now();
			if (relevant(ms) || now - last > 300) {
				last = now;
				run();
			} else if (!timer) timer = setTimeout(() => {
				timer = 0;
				last = performance.now();
				run();
			}, 300);
		}).observe(document.documentElement, {
			subtree: true,
			childList: true,
			attributes: true,
			attributeFilter: site.watch
		});
		run();
	}
	// userscript/main.mjs
	startPageFix();
	window.ClaudeRtlFix = { fixElement };
})();

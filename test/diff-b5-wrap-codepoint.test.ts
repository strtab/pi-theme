/**
 * AUDIT §5 ×3 P1 layout-width diff.ts:197 + ×2 P2 formatting diff.ts:248 —
 * wrapAnsi measured width and advanced by UTF-16 code units. Two consequences:
 *
 *  1) CJK lines neither wrapped nor were they measured right: a line of 40 CJK
 *     chars has .length=40 ≤ codeWidth and was judged "no wrap needed", yet
 *     rendered 80 columns wide, blowing up the diff card (columns doubled).
 *  2) Wrap points split emoji surrogate pairs in half, leaving lone high surrogates.
 *
 * Fix: wrapAnsi now advances by cells (grapheme + zero-width ANSI) and measures
 * with visibleWidth.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { stripTerminalSequences, visibleWidth } from "@earendil-works/pi-tui";
import { renderUnified, type ParsedDiff } from "../extension/tools/diff.js";
import { resolvePalette } from "../extension/palette.js";

const P = resolvePalette("claude-code-dark", () => undefined);

test("CJK add lines wrap by display width; no rendered row exceeds the card width", () => {
	// 80 CJK characters = 160 display columns while .length is only 80. In a
	// 120-column card (codeWidth 113, maxRows 2) they must wrap. Truncation via
	// adaptiveWrapRows=1 below width 120 is by design and out of scope here.
	const cjk = "宽".repeat(80);
	const diff: ParsedDiff = {
		added: 1,
		removed: 0,
		chars: cjk.length,
		lines: [{ type: "add", oldNum: null, newNum: 1, content: cjk }],
	};
	const rows = renderUnified(P, diff, 120);
	for (const r of rows) {
		const w = visibleWidth(stripTerminalSequences(r));
		assert.ok(w <= 120, `rendered rows must not exceed the 120-column card width, got ${w}:\n${stripTerminalSequences(r)}`);
	}
	// And the content really wrapped into multiple rows (not truncated and dropped).
	const bodyRows = rows.filter((r) => stripTerminalSequences(r).includes("宽"));
	assert.ok(bodyRows.length >= 2, `80 CJK chars in a 120-column card should wrap into ≥2 rows, got ${bodyRows.length}`);
});

test("wrap points do not split emoji surrogate pairs (no lone high surrogates)", () => {
	// A string of emoji, each 2 display columns wide. Long enough to trigger wrapping + last-row truncation in a narrow card.
	const emojis = "😀😃😄😁😆😅😂🤣😊😇🙂🙃😉😌😍🥰😘😗😙😚";
	const content = `x = "${emojis}"`;
	const diff: ParsedDiff = {
		added: 1,
		removed: 0,
		chars: content.length,
		lines: [{ type: "add", oldNum: null, newNum: 1, content }],
	};
	const rows = renderUnified(P, diff, 24);
	for (const r of rows) {
		const plain = stripTerminalSequences(r);
		for (const ch of plain) {
			const code = ch.charCodeAt(0);
			// for...of iterates by code point: an intact surrogate pair comes out as a length-2 string;
			// a lone surrogate is length 1 and lands in D800-DFFF.
			assert.ok(
				!(code >= 0xd800 && code <= 0xdfff && ch.length === 1),
				`rendered row contains a split surrogate: U+${code.toString(16)} in ${JSON.stringify(plain)}`,
			);
		}
	}
});
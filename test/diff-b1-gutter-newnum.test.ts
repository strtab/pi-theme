/**
 * AUDIT §5 ×3 P2 dead code — diff.ts:281 maxLineNumber ignored ctx rows' newNum.
 *
 * maxLineNumber used `oldNum ?? newNum`: for ctx rows (which have numbers on
 * both sides) it always took oldNum, but renderUnified renders newNum for ctx
 * rows (diff.ts:710). When net additions push newNum one digit wider than
 * oldNum (additions first, context extending to the end of the file), the
 * gutter is sized by oldNum and too narrow; the ctx row's newNum overflows by
 * one column and the `│` divider shifts one cell right relative to other rows.
 *
 * Assertion: after rendering, every row containing `│` must have its first `│`
 * at the same visible column (gutter alignment).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { stripTerminalSequences } from "@earendil-works/pi-tui";
import { renderUnified, type ParsedDiff } from "../extension/tools/diff.js";
import { resolvePalette } from "../extension/palette.js";

const P = resolvePalette("claude-code-dark", () => undefined);

/** Column of each row's first `│` (after stripping ANSI); -1 for rows without one. */
function dividerCols(lines: string[]): number[] {
	return lines
		.map((l) => stripTerminalSequences(l))
		.map((l) => l.indexOf("│"))
		.filter((c) => c >= 0);
}

test("gutter does not overflow when ctx rows' newNum is one digit wider than oldNum after net additions", () => {
	// Additions first push the new side to 3 digits while the trailing context's oldNum is still 2 digits.
	// Old maxLineNumber = 90 (took oldNum) → numberWidth 2; the ctx rows render newNum=100 and overflow.
	const diff: ParsedDiff = {
		added: 1,
		removed: 0,
		chars: 40,
		lines: [
			{ type: "add", oldNum: null, newNum: 5, content: "added line" },
			{ type: "ctx", oldNum: 88, newNum: 98, content: "context a" },
			{ type: "ctx", oldNum: 89, newNum: 99, content: "context b" },
			{ type: "ctx", oldNum: 90, newNum: 100, content: "context c" },
		],
	};
	const rows = renderUnified(P, diff, 80);
	const cols = dividerCols(rows);
	assert.ok(cols.length >= 3, "several rows should carry the │ divider");
	const first = cols[0]!;
	for (const c of cols) {
		assert.equal(c, first, `all │ must sit in the same column (gutter aligned); actual columns ${JSON.stringify(cols)}`);
	}
});

test("pure context (no net additions) keeps the gutter aligned (regression guard)", () => {
	const diff: ParsedDiff = {
		added: 1,
		removed: 1,
		chars: 20,
		lines: [
			{ type: "ctx", oldNum: 1, newNum: 1, content: "a" },
			{ type: "del", oldNum: 2, newNum: null, content: "old" },
			{ type: "add", oldNum: null, newNum: 2, content: "new" },
			{ type: "ctx", oldNum: 3, newNum: 3, content: "b" },
		],
	};
	const cols = dividerCols(renderUnified(P, diff, 80));
	const first = cols[0]!;
	for (const c of cols) assert.equal(c, first, `columns ${JSON.stringify(cols)}`);
});
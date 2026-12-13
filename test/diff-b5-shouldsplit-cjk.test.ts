/**
 * AUDIT §5 ×2 P3 layout-width — diff.ts:372 shouldUseSplit counted "lines
 * that will wrap" with .length, so CJK diffs were misjudged as narrow and got
 * the split layout.
 *
 * The split layout gives each side only about half the width. If a CJK line's
 * display width already exceeds the split's per-side codeWidth (it will wrap),
 * but its .length (code units = half the display width) does not, it is not
 * counted as a wrapCandidate and shouldUseSplit wrongly judges the whole diff
 * "narrow enough to split" — CJK content then gets crammed into a half-width
 * column and wraps wildly.
 *
 * Assertion: for an all-CJK diff whose every line's display width exceeds the
 * split's per-side codeWidth, shouldUseSplit must return false (fall back to
 * full-width unified), not true.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { shouldUseSplit, type ParsedDiff, SPLIT_MIN_WIDTH } from "../extension/tools/diff.js";

// width=SPLIT_MIN_WIDTH(150) → half≈74, codeWidth≈74-(numberWidth+5)≈67.
// Each line of 40 CJK = 80 display columns > 67 (will wrap), but .length=40 < 67 (old logic skipped it).
function cjkLine(n: number, chars = 40): { type: "add"; oldNum: null; newNum: number; content: string } {
	return { type: "add", oldNum: null, newNum: n, content: "宽".repeat(chars) };
}

test("an all-CJK wide-line diff must not be misjudged as splittable (falls back to unified)", () => {
	const lines = Array.from({ length: 10 }, (_, i) => cjkLine(i + 1));
	const diff: ParsedDiff = { added: 10, removed: 0, chars: 10 * 40, lines };
	// Old logic: every line .length=40 ≤ codeWidth, wrapCandidates=0 → judged splittable (true).
	// After the fix: visibleWidth=80 > codeWidth, all counted as wrapCandidates → returns false.
	assert.equal(shouldUseSplit(diff, SPLIT_MIN_WIDTH), false, "a wide CJK diff should fall back to unified, not pick split");
});

test("narrow ASCII diffs can still split (regression guard)", () => {
	const lines = Array.from({ length: 10 }, (_, i) => ({
		type: "ctx" as const,
		oldNum: i + 1,
		newNum: i + 1,
		content: "short line",
	}));
	const diff: ParsedDiff = { added: 0, removed: 0, chars: 100, lines };
	assert.equal(shouldUseSplit(diff, 200), true, "narrow ASCII lines should still allow split");
});
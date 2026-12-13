/**
 * AUDIT §5 diff.ts R2 batch regressions:
 *  - :349 collapsed hint uses the singular "1 more diff line" when 1 line remains
 *  - :523 \r from CRLF files never enters rendered rows (stripped at the parse entry)
 *  - :733 unified emits in patch-block order within one hunk (del blocks first,
 *         add blocks after); leftover unpaired lines no longer land after
 *         additions, which made line numbers jump backwards
 *  - :904 split's short-side filler rows keep that side's add/del background;
 *         the color block no longer breaks
 *  - :843 split's per-side sep branch and fit() were unreachable dead code
 *         (removed); hunk separators render as a full dim "..." row (matching unified)
 *  - :942 DiffCardComponent rebuilds with the active palette after a theme
 *         switch (invalidate does not rebuild the closure)
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { stripTerminalSequences } from "@earendil-works/pi-tui";
import {
	collapsedDiffHint,
	parseDiff,
	renderSplit,
	renderUnified,
	setDiffPalette,
	DiffCardComponent,
	type ParsedDiff,
} from "../extension/tools/diff.js";
import { resolvePalette } from "../extension/palette.js";

const P = resolvePalette("claude-code-dark", () => undefined);

test(":349 collapsed hint singular/plural", () => {
	assert.match(collapsedDiffHint(1, 0, 120), /1 more diff line\b/);
	assert.doesNotMatch(collapsedDiffHint(1, 0, 120), /1 more diff lines/);
	assert.match(collapsedDiffHint(2, 0, 120), /2 more diff lines/);
	assert.match(collapsedDiffHint(1, 1, 120), /1 more hunk\b/);
	assert.match(collapsedDiffHint(2, 3, 120), /3 more hunks/);
});

test(":523 CRLF content does not carry \\r into rendered rows", () => {
	const oldContent = "alpha\r\nbeta\r\ngamma\r\n";
	const newContent = "alpha\r\nBETA\r\ngamma\r\n";
	const diff = parseDiff(oldContent, newContent);
	for (const line of diff.lines) {
		assert.ok(!line.content.includes("\r"), `parsed line should not contain \\r: ${JSON.stringify(line.content)}`);
	}
	const rows = renderUnified(P, diff, 80);
	for (const r of rows) {
		assert.ok(!r.includes("\r"), `rendered row should not contain \\r: ${JSON.stringify(stripTerminalSequences(r))}`);
	}
});

test(":733 unified emits in block order within one hunk: all dels before adds, line numbers never jump back", () => {
	// 3 deletions, 1 addition: the old logic interleaved del1,add1,del2,del3 → dels after an add.
	const diff: ParsedDiff = {
		added: 1,
		removed: 3,
		chars: 100,
		lines: [
			{ type: "del", oldNum: 10, newNum: null, content: "old ten" },
			{ type: "del", oldNum: 11, newNum: null, content: "old eleven" },
			{ type: "del", oldNum: 12, newNum: null, content: "old twelve" },
			{ type: "add", oldNum: null, newNum: 10, content: "new ten" },
		],
	};
	const rows = renderUnified(P, diff, 80).map((r) => stripTerminalSequences(r));
	const firstAdd = rows.findIndex((r) => /\+\s*│/.test(r) || /\d+\+/.test(r));
	const lastDel = rows.reduce((acc, r, i) => (/\d+-/.test(r) ? i : acc), -1);
	assert.ok(firstAdd > 0 && lastDel > 0, `should have both add and del rows:\n${rows.join("\n")}`);
	assert.ok(lastDel < firstAdd, `all del rows should precede the first add row (lastDel=${lastDel}, firstAdd=${firstAdd}):\n${rows.join("\n")}`);
});

test(":904 split's short-side filler rows keep that side's background (no more BG_DEFAULT break)", () => {
	// Long left, short right: the del line is long enough to wrap (width 160 →
	// split kicks in, wraps to 2 rows inside codeWidth); the add line is short.
	// In the second body row the right side is a filler row and should carry
	// BG_ADD, not the default background.
	const longDel = "x".repeat(200);
	const lines: ParsedDiff["lines"] = [];
	// Pad with enough ctx rows so shouldUseSplit does not reject split on wrap ratio.
	for (let i = 1; i <= 40; i++) lines.push({ type: "ctx", oldNum: i, newNum: i, content: `context line ${i}` });
	lines.push({ type: "del", oldNum: 41, newNum: null, content: longDel });
	lines.push({ type: "add", oldNum: null, newNum: 41, content: "short" });
	const diff: ParsedDiff = { added: 1, removed: 1, chars: 500, lines };
	const rows = renderSplit(P, diff, 160);
	// Filler-row signature: the body area after the last │ (past the right gutter) is pure spaces once stripped.
	// del wraps to 2 rows, add has only 1 → the second body row's right half is the filler.
	const fillerRows = rows.filter((r) => {
		const plain = stripTerminalSequences(r);
		const lastBar = plain.lastIndexOf("│");
		if (lastBar < 0) return false;
		const rightBody = plain.slice(lastBar + 1);
		return rightBody.length >= 10 && rightBody.trim() === "";
	});
	assert.ok(fillerRows.length >= 1, `there should be filler rows with an all-space right half:\n${rows.map((r) => stripTerminalSequences(r)).join("\n")}`);
	for (const r of fillerRows) {
		const rightRaw = r.slice(r.lastIndexOf("│") + 1);
		assert.match(rightRaw, /\x1b\[48;2;/, `filler right half should carry the add/del background (48;2), got: ${JSON.stringify(rightRaw)}`);
	}
});

test(":843 split renders hunk separators as a full dim ... row (sep intercepted in pairs, never through halfBuild)", () => {
	// Two changes far apart → structuredPatch yields two hunks → a sep row.
	const oldLines = Array.from({ length: 60 }, (_, i) => `line ${i + 1}`);
	const newLines = [...oldLines];
	newLines[0] = "LINE 1";
	newLines[59] = "LINE 60";
	const diff = parseDiff(oldLines.join("\n"), newLines.join("\n"));
	assert.ok(diff.lines.some((l) => l.type === "sep"), "should have a sep row");
	const rows = renderSplit(P, diff, 160).map((r) => stripTerminalSequences(r));
	const sepRows = rows.filter((r) => r.trim() === "...");
	assert.ok(sepRows.length >= 1, `sep should render as a full "..." row (consistent with unified):\n${rows.join("\n")}`);
});

test(":942 DiffCardComponent across themes: palette change invalidates the cache and hands the active palette to buildFn", () => {
	const dark = resolvePalette("claude-code-dark", () => undefined);
	const light = resolvePalette("claude-code-light", () => undefined);
	setDiffPalette(dark);
	const seen: unknown[] = [];
	const card = new DiffCardComponent((_w, palette) => {
		seen.push(palette);
		return ["row"];
	});
	card.render(80);
	card.render(80); // same width, same palette → cache hit, no rebuild
	assert.equal(seen.length, 1, "second render under the same palette should hit the cache");
	assert.equal(seen[0], dark, "buildFn should receive the active palette (dark)");
	setDiffPalette(light);
	card.render(80); // palette changed → cache invalidated, rebuilt with the new palette
	assert.equal(seen.length, 2, "should rebuild after the palette changes");
	assert.equal(seen[1], light, "buildFn should receive the new active palette (light)");
	setDiffPalette(dark); // restore, so other tests are unaffected
});
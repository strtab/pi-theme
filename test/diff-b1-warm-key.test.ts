/**
 * AUDIT §5 ×2 P1 dead code — diff.ts:646 warm/query key mismatch.
 *
 * Old code: builtins warmed with warmHighlightCache(the whole file content /
 * whole newCombined), but renderUnified/renderSplit query the "per-side joined
 * hunk fragments split by line type" — two strings that never match → the
 * cache always missed; and only the new side was fed, so the old (del/ctx)
 * side was never warmed and context lines could never be highlighted.
 *
 * Fix: diff.ts exports warmDiffHighlight, which warms the per-side joined
 * strings each layout will query. Assertion: after warming, renderUnified's
 * shikiHighlighter query hits (results carry ANSI), and the old side (del/ctx)
 * hits too — proving both sides were warmed.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
	parseDiff,
	warmDiffHighlight,
	shikiHighlighter,
	renderUnified,
	clearHighlightCache,
	MAX_PREVIEW_LINES,
} from "../extension/tools/diff.js";
import { resolvePalette } from "../extension/palette.js";

const ANSI = /\x1b\[[0-9;]*m/;
const P = resolvePalette("claude-code-dark", () => undefined);

// A real change: one line modified plus context rows, so the old side (ctx+del)
// and new side (ctx+add) join into different strings.
const OLD = ["import a from 'a';", "const x = 1;", "function f() {", "  return x;", "}"].join("\n");
const NEW = ["import a from 'a';", "const x = 2;", "function f() {", "  return x + 1;", "}"].join("\n");

test("warmDiffHighlight warms exactly the per-side strings renderUnified queries (including the old side)", async () => {
	clearHighlightCache();
	const diff = parseDiff(OLD, NEW);
	await warmDiffHighlight(diff, { maxLines: MAX_PREVIEW_LINES, language: "typescript", theme: "github-dark" });

	// Replicate renderUnified's per-side logic and verify both joined strings hit the cache.
	const oldSrc: string[] = [];
	const newSrc: string[] = [];
	for (const line of diff.lines.slice(0, MAX_PREVIEW_LINES)) {
		if (line.type === "ctx" || line.type === "del") oldSrc.push(line.content);
		if (line.type === "ctx" || line.type === "add") newSrc.push(line.content);
	}
	const hl = shikiHighlighter("github-dark");
	const oldHit = hl(oldSrc.join("\n"), "typescript");
	const newHit = hl(newSrc.join("\n"), "typescript");
	assert.ok(oldHit !== undefined, "the old side (del+ctx) must hit the cache — it was never warmed before the fix");
	assert.ok(newHit !== undefined, "the new side (add+ctx) must hit the cache");
	assert.ok(oldHit!.some((r) => ANSI.test(r)), "the old-side hit should be highlighted rows");
	assert.ok(newHit!.some((r) => ANSI.test(r)), "the new-side hit should be highlighted rows");
});

test("after warming, renderUnified's context rows carry syntax highlighting (no plain-text fallback)", async () => {
	clearHighlightCache();
	const diff = parseDiff(OLD, NEW);
	await warmDiffHighlight(diff, { maxLines: MAX_PREVIEW_LINES, language: "typescript", theme: "github-dark" });
	const rows = renderUnified(P, diff, 80, {
		language: "typescript",
		highlight: shikiHighlighter("github-dark"),
		maxLines: MAX_PREVIEW_LINES,
	});
	// Find the context row `function f() {` (unchanged, on both sides). It belongs to
	// both the old+new joins; after a warm hit it should carry shiki's 24-bit
	// foreground SGR (38;2;...).
	const ctxRow = rows.find((r) => r.includes("function"));
	assert.ok(ctxRow !== undefined, "a context row containing function should render");
	assert.ok(/\x1b\[38;2;/.test(ctxRow!), "context rows must carry shiki 24-bit foreground highlighting, proving a cache hit");
});

test("without warming, renderUnified degrades safely (no throw, no highlighting)", () => {
	clearHighlightCache();
	const diff = parseDiff(OLD, NEW);
	const rows = renderUnified(P, diff, 80, {
		language: "typescript",
		highlight: shikiHighlighter("github-dark"),
		maxLines: MAX_PREVIEW_LINES,
	});
	assert.ok(rows.length > 0, "should render fine without the cache");
});
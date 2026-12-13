/**
 * AUDIT §4 / §5 ×2 P1 dead code — diff.ts:444 shiki export name misspelled.
 *
 * @shikijs/cli exports codeToANSI (ANSI in caps), but the code read codeToAnsi,
 * so `typeof codeToAnsi !== "function"` was always true → warmHighlightCache
 * always fell back to `code.split("\n")` plain text; syntax highlighting had
 * never worked, 100% of the time.
 *
 * After the fix: warming once for a supported language should store ANSI-SGR
 * highlighted rows in the cache, not raw plain text.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { warmHighlightCache, shikiHighlighter, clearHighlightCache } from "../extension/tools/diff.js";

const ANSI = /\x1b\[[0-9;]*m/;

test("warmHighlightCache produces ANSI-highlighted output for typescript (no plain-text fallback)", async () => {
	clearHighlightCache();
	const code = "const x = 1;\nfunction f() { return x; }";
	const rows = await warmHighlightCache(code, "typescript", "github-dark");
	assert.equal(rows.length, 2, "row count should match the source line count");
	// Before the fix: codeToAnsi was undefined → returned code.split("\n"), both rows bare text with no SGR.
	// After the fix: codeToANSI works → at least one row carries ANSI escapes.
	assert.ok(rows.some((r) => ANSI.test(r)), "highlighted rows must carry ANSI SGR, otherwise we are still on the plain-text fallback");
});

test("shikiHighlighter hits the highlight cache stored by warm", async () => {
	clearHighlightCache();
	const code = "let y = 2;";
	await warmHighlightCache(code, "typescript", "github-dark");
	const hl = shikiHighlighter("github-dark");
	const out = hl(code, "typescript");
	assert.ok(out !== undefined, "a same-key query after warm must hit");
	assert.ok(out!.some((r) => ANSI.test(r)), "the hit should be highlighted rows");
});

test("unknown languages still degrade safely to plain text (no highlighter crash)", async () => {
	clearHighlightCache();
	const rows = await warmHighlightCache("plain text line", undefined, "github-dark");
	assert.deepEqual(rows, ["plain text line"]);
});
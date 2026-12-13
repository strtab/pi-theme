/**
 * AUDIT §5 ×2 P2 ansi-color — diff.ts:182 wrapAnsi's ansiState missed dim (SGR 2).
 *
 * unified's ctx (context) row body is rendered wrapped in `\x1b[2m` (D_DIM).
 * When such a row wraps, the continuation's style is replayed from
 * ansiState(row); before the fix ansiState only replayed fg/bg/bold/italic,
 * not dim, so the second row after wrapping was no longer dimmed (one shade
 * brighter than the first).
 *
 * Assertion: for a ctx row long enough to wrap into ≥2 rows, every continuation
 * must carry `\x1b[2m`.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { renderUnified, type ParsedDiff } from "../extension/tools/diff.js";
import { resolvePalette } from "../extension/palette.js";

const P = resolvePalette("claude-code-dark", () => undefined);

test("every continuation of a wrapped ctx row keeps dim (SGR 2)", () => {
	// width>=120 → adaptiveWrapRows=2; the ctx row is long enough to trigger wrapping.
	const longCtx = "this is a very long context line that will certainly exceed the code column width and wrap onto a second row for sure";
	const diff: ParsedDiff = {
		added: 1,
		removed: 0,
		chars: longCtx.length + 20,
		lines: [
			{ type: "ctx", oldNum: 1, newNum: 1, content: longCtx },
			{ type: "add", oldNum: null, newNum: 2, content: "added" },
		],
	};
	const rows = renderUnified(P, diff, 120);
	// The ctx main row holds line number 1 + the prefix text; continuations are the continuation gutter (spaces + │) + the ctx tail text.
	const ctxMain = rows.find((r) => r.includes("this is a very long"));
	assert.ok(ctxMain !== undefined, `the ctx main row should render:\n${rows.join("\n")}`);
	assert.ok(ctxMain!.includes("\x1b[2m"), "the ctx main row should carry dim");
	// Continuation: contains the ctx tail text (the part wrapped onto the second row) but not the main row's prefix.
	const ctxCont = rows.find((r) => r.includes("sure") && !r.includes("this is a very long"));
	assert.ok(ctxCont !== undefined, `there should be a ctx continuation, got:\n${rows.join("\n")}`);
	assert.ok(ctxCont!.includes("\x1b[2m"), `the ctx continuation must keep dim (SGR 2), got:\n${JSON.stringify(ctxCont)}`);
});
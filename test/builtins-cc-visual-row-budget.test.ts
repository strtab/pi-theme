/**
 * The result-body preview's row budget must count wrapped visual rows, not logical rows.
 *
 * Field report: `grep -rn ... dist/` hitting a bundle file — pi already truncated at
 * 50KB/2000 lines, leaving 2 logical rows of tens of thousands of chars each. Old code
 * counted logical rows for PREVIEW_LINES=8, so an 8-row budget meant no budget: measured
 * 654 rendered rows and a 27.9MB heap delta at width 100 (pi's own bash renderer emits 5 rows for the same input).
 *
 * CC hit the same pitfall years ago ("64MB binary dumps that cause 382K-row screens",
 * src/utils/terminal.ts:83); the fix has two gates:
 *   1. the budget counts visual rows; long lines are hard-cut by width (terminal.ts:19-60 wrapText);
 *   2. pre-slice to rows*wrapWidth*4 before wrapping; the remainder is estimated by length (terminal.ts:85-99).
 * This file locks in both gates.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { FakeTheme, loadExtension, makeToolCtx } from "./harness.js";
import { plain, renderLines, width } from "./helpers.js";

/** pi bash tool output cap: last 2000 lines / 50KB (core/tools/truncate.js:10-11). */
const PI_MAX_BYTES = 50 * 1024;

test("minified long lines: collapsed row count stays within the visual row budget instead of exploding with output length", async () => {
	const pi = await loadExtension();
	const bash = pi.tools.get("bash")!;
	const theme = new FakeTheme();

// Reproduce the field report: 2 logical rows totaling pi's 50KB cap.
	const text = [`dist/index.js:1:${"x".repeat(PI_MAX_BYTES / 2)}`, `dist/cli.js:1:${"y".repeat(PI_MAX_BYTES / 2)}`].join("\n");

	for (const w of [80, 100, 120]) {
		const { ctx } = makeToolCtx({ args: { command: 'grep -rn "foo" dist/' }, expanded: false });
		const comp = bash.renderResult(
			{ content: [{ type: "text", text }] },
			{ expanded: false, isPartial: false },
			theme,
			ctx,
		);
		const rows = renderLines(comp, w);
// 8-row budget + 1 hint row, with slack for the remaining===1 extra row.
assert.ok(rows.length <= 11, `width ${w}: collapsed render took ${rows.length} rows, should be <= 11 (was 654 before the fix)`);
		for (const line of rows) {
assert.ok(width(line) <= w, `width ${w}: line width ${width(line)} over budget: ${JSON.stringify(line.slice(0, 80))}`);
		}
	}
});

test("50KB single line: pre-truncated before wrapping; render time and row count do not scale with output length", async () => {
	const pi = await loadExtension();
	const bash = pi.tools.get("bash")!;
	const theme = new FakeTheme();

	const short = `dist/a.js:1:${"x".repeat(2_000)}`;
	const huge = `dist/a.js:1:${"x".repeat(PI_MAX_BYTES)}`;

	const rowsFor = (text: string) => {
		const { ctx } = makeToolCtx({ args: { command: "cat dist/a.js" }, expanded: false });
		const comp = bash.renderResult({ content: [{ type: "text", text }] }, { expanded: false, isPartial: false }, theme, ctx);
		return renderLines(comp, 100).length;
	};

// Output scaled 25x; row count must not grow — proving the maxChars pre-truncation works.
assert.equal(rowsFor(short), rowsFor(huge), "the budget should be independent of output length");
});

test("expanded mode has a ceiling too: a single minified row must not expand into hundreds of rows", async () => {
	const pi = await loadExtension();
	const theme = new FakeTheme();
	const blob = "z".repeat(20_000);

	for (const name of ["bash", "read", "grep", "find", "ls"] as const) {
		const tool = pi.tools.get(name)!;
		const args = name === "bash" ? { command: "c" } : name === "read" ? { path: "a.js" } : { pattern: "p", path: "." };
		const { ctx } = makeToolCtx({ args, expanded: true });
		const comp = tool.renderResult(
			{ content: [{ type: "text", text: blob }] },
			{ expanded: true, isPartial: false },
			theme,
			ctx,
		);
		const rows = renderLines(comp, 100);
// MAX_RENDER_LINES=150 is the expanded ceiling; before the fix each tool emitted 212 rows.
assert.ok(rows.length <= 152, `${name} expanded render took ${rows.length} rows, should be <= 152`);
	}
});

test("streaming keeps the tail window (CC ShellProgressMessage.tsx:44 lines.slice(-5))", async () => {
	const pi = await loadExtension();
	const bash = pi.tools.get("bash")!;
	const theme = new FakeTheme();

	const lines = Array.from({ length: 40 }, (_, i) => `progress ${i}`);
	const { ctx } = makeToolCtx({ args: { command: "make" }, isPartial: true });
	const comp = bash.renderResult(
		{ content: [{ type: "text", text: lines.join("\n") }] },
		{ expanded: false, isPartial: true },
		theme,
		ctx,
	);
	const text = plain(comp, 100).join("\n");
// While running, the latest output matters — tail present, head gone.
assert.match(text, /progress 39/, `streaming state should show the latest line:\n${text}`);
assert.doesNotMatch(text, /progress 0\b/, `streaming state should not show the earliest line:\n${text}`);
assert.ok(plain(comp, 100).length <= 7, `streaming should be a 5-row window + status line, got ${plain(comp, 100).length} rows`);
});

test("streaming minified rows are also bound by the visual row budget", async () => {
	const pi = await loadExtension();
	const bash = pi.tools.get("bash")!;
	const theme = new FakeTheme();

	const { ctx } = makeToolCtx({ args: { command: "cat bundle.js" }, isPartial: true });
	const comp = bash.renderResult(
		{ content: [{ type: "text", text: "q".repeat(PI_MAX_BYTES) }] },
		{ expanded: false, isPartial: true },
		theme,
		ctx,
	);
	const rows = renderLines(comp, 100);
assert.ok(rows.length <= 7, `streaming minified render took ${rows.length} rows, should be <= 7`);
	for (const line of rows) {
assert.ok(width(line) <= 100, `line width ${width(line)} over budget`);
	}
});

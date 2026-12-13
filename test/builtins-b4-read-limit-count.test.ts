/**
 * AUDIT §5 ×5 P2 builtins.ts:440 — "Read N lines" with a limit must not count the continuation hint.
 *
 * When pi's read stops early at the user's limit and the file has more content, it appends:
 *   "\n\n[N more lines in file. Use offset=N to continue.]"（read.js:243）
 * and leaves details.truncation unset. Before the fix countLines overcounted by 2 lines
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { FakePi, FakeTheme, loadExtension, makeToolCtx } from "./harness.js";
import { plainText } from "./helpers.js";

test("read with limit + continuation hint: Read N lines does not overcount by 2", async () => {
	const pi = await loadExtension();
	const read = pi.tools.get("read")!;
	const theme = new FakeTheme();
// 3 lines of real content + the continuation hint pi appends.
	const text = "line1\nline2\nline3\n\n[42 more lines in file. Use offset=4 to continue.]";
	const { ctx } = makeToolCtx({ args: { path: "a.txt", limit: 3 } });
	const comp = read.renderResult(
		{ content: [{ type: "text", text }] },
		{ expanded: false, isPartial: false },
		theme,
		ctx,
	);
	const out = plainText(comp);
assert.match(out, /Read 3 lines/, `should be Read 3 lines, got:\n${out}`);
assert.doesNotMatch(out, /Read 5 lines/, "the continuation hint should not count as 2 lines");
});

test("read expanded: preview body contains no continuation hint line", async () => {
	const pi = await loadExtension();
	const read = pi.tools.get("read")!;
	const theme = new FakeTheme();
	const text = "line1\nline2\nline3\n\n[42 more lines in file. Use offset=4 to continue.]";
	const { ctx } = makeToolCtx({ args: { path: "a.txt", limit: 3 }, expanded: true });
	const comp = read.renderResult(
		{ content: [{ type: "text", text }] },
		{ expanded: true, isPartial: false },
		theme,
		ctx,
	);
	const out = plainText(comp);
assert.doesNotMatch(out, /more lines in file/, `preview body should not contain the hint:\n${out}`);
assert.match(out, /Read 3 lines/, "the count is still 3 lines");
});

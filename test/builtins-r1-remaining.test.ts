/**
 * AUDIT R1 batch regressions (remaining builtins.ts items):
 *  - §5:158/:571/:611 — grep/find/ls counts exclude notices footers / context rows
 *  - §5:499 — bash success output containing "exit code: N" is not misread as failure
 *  - §5:315 — preview overflow hint singular/plural (1 more line / 1 earlier line)
 *  - §5:426 — in-progress placeholder copy uses … instead of ASCII dots
 *  - §5:712 — write after /resume (no snapshot) no longer renders as new; degrades to Wrote N lines
 *  - §6 P1 — row-head verbs: edit → Update; write new → Create, overwrite → Update
 *  - §5:817 — edit prefers real line numbers from result.details.patch
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FakeTheme, loadExtension, makeToolCtx } from "./harness.js";
import { plainText } from "./helpers.js";

function textResult(text: string, details?: unknown) {
	return { content: [{ type: "text", text }], details };
}

test("grep: notices footers and context rows do not count toward Found N files (§5:158/:571)", async () => {
	const pi = await loadExtension();
	const grep = pi.tools.get("grep")!;
	const theme = new FakeTheme();
// Match lines for 2 files + a.ts context rows (path-N- format) + the limit footer.
	const text = [
		"src/a.ts:10: const x = 1",
		"src/a.ts-11- const y = 2",
		"src/b.ts:5: const z = 3",
		"",
		"[500 matches limit reached. Use limit=1000 for more, or refine pattern]",
	].join("\n");
	const { ctx } = makeToolCtx({ args: { pattern: "const" } });
	const out = plainText(grep.renderResult(textResult(text), { expanded: false, isPartial: false }, theme, ctx));
assert.match(out, /Found 2 files/, `context rows and footer should not count as files, got:\n${out}`);
});

test("find/ls: notices footers do not count toward entry counts (§5:571/:611)", async () => {
	const pi = await loadExtension();
	const theme = new FakeTheme();
	const findText = "a.ts\nb.ts\n\n[200 results limit reached]";
	const { ctx: fctx } = makeToolCtx({ args: { pattern: "*.ts" } });
	const fOut = plainText(pi.tools.get("find")!.renderResult(textResult(findText), { expanded: false, isPartial: false }, theme, fctx));
assert.match(fOut, /2 files/, `the find footer should not count as a file, got:\n${fOut}`);

	const lsText = "src/\nREADME.md\n\n[100 entries limit reached. Use limit=200 for more]";
	const { ctx: lctx } = makeToolCtx({ args: { path: "." } });
	const lOut = plainText(pi.tools.get("ls")!.renderResult(textResult(lsText), { expanded: false, isPartial: false }, theme, lctx));
assert.match(lOut, /2 entries/, `the ls footer should not count as entries, got:\n${lOut}`);
});

test("bash: success output containing the words exit code is not misread as failure (§5:499)", async () => {
	const pi = await loadExtension();
	const bash = pi.tools.get("bash")!;
	const theme = new FakeTheme();
	const text = "checking...\nexit code: 5\ndone";
	const { ctx } = makeToolCtx({ args: { command: "make check" }, isError: false });
	const out = plainText(bash.renderResult(textResult(text), { expanded: false, isPartial: false }, theme, ctx));
assert.doesNotMatch(out, /Exit 5|Error/, `isError=false should not render the failure state, got:\n${out}`);
assert.match(out, /done/, "should render the normal output");
});

test("bash: on isError the exit code comes from pi's status line (§5:499)", async () => {
	const pi = await loadExtension();
	const bash = pi.tools.get("bash")!;
	const theme = new FakeTheme();
	const text = "boom\nCommand exited with code 2";
	const { ctx } = makeToolCtx({ args: { command: "false" }, isError: true });
	const out = plainText(bash.renderResult(textResult(text), { expanded: false, isPartial: false }, theme, ctx));
assert.match(out, /Exit 2/, `failure state should show Exit 2, got:\n${out}`);
});

test("overflow hint matches CC: exactly 1 left shows it directly instead of spending a row on \"+1 lines\" (CC terminal.ts:44-53)", async () => {
	const pi = await loadExtension();
	const grep = pi.tools.get("grep")!;
	const theme = new FakeTheme();
// The old contract was "first 8 lines + `... (1 more line)`"; now aligned with CC:
// the budget counts visual rows, and with only 1 row left it just shows it (spending a row on a hint is not worth it).
	const lines = Array.from({ length: 9 }, (_, i) => `f.ts:${i + 1}: m${i}`);
	const { ctx } = makeToolCtx({ args: { pattern: "m" }, expanded: true });
	const out = plainText(grep.renderResult(textResult(lines.join("\n")), { expanded: true, isPartial: false }, theme, ctx));
	for (const l of lines) {
assert.match(out, new RegExp(l.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), `with 1 left all should show, missing ${l}:\n${out}`);
	}
assert.doesNotMatch(out, /\+1 lines/, `1 left should not produce a … +1 lines hint:\n${out}`);
});

test("overflow hint copy matches CC: … +N lines (ctrl+o to expand) (CC terminal.ts:103-108)", async () => {
	const pi = await loadExtension();
	const bash = pi.tools.get("bash")!;
	const theme = new FakeTheme();
// Far more rows than the budget (previewLimit=8); truncation is guaranteed.
	const lines = Array.from({ length: 40 }, (_, i) => `line ${i}`);
	const { ctx } = makeToolCtx({ args: { command: "seq 40" }, expanded: false });
	const out = plainText(bash.renderResult(textResult(lines.join("\n")), { expanded: false, isPartial: false }, theme, ctx));
// CC direction: head first (line 0 present, last line absent).
assert.match(out, /line 0/, `should start from the head:\n${out}`);
assert.doesNotMatch(out, /line 39/, `should no longer be a tail window:\n${out}`);
// CC copy: … +N lines, with the ctrl+o hint.
assert.match(out, /… \+\d+ lines/, `should use CC's … +N lines copy:\n${out}`);
assert.match(out, /ctrl\+o to expand/, `should carry the ctrl+o hint:\n${out}`);
assert.doesNotMatch(out, /earlier line/, `the old earlier lines copy should be gone:\n${out}`);
});

test("in-progress placeholder copy uses … (§5:426)", async () => {
	const pi = await loadExtension();
	const theme = new FakeTheme();
	for (const [tool, verb] of [
		["read", "Reading…"],
		["grep", "Searching…"],
		["find", "Finding…"],
		["ls", "Listing…"],
	] as const) {
		const { ctx } = makeToolCtx({ isPartial: true });
		const out = plainText(pi.tools.get(tool)!.renderResult(textResult(""), { expanded: false, isPartial: true }, theme, ctx));
assert.match(out, new RegExp(verb.replace("…", "…")), `${tool} should show ${verb}, got:\n${out}`);
assert.doesNotMatch(out, /\.\.\./, `${tool} should no longer use ASCII dots`);
	}
});

test("write /resume without snapshot: degrades to Wrote N lines, not a new-file render (§5:712)", async () => {
	const pi = await loadExtension();
	const write = pi.tools.get("write")!;
	const theme = new FakeTheme();
// No execute (simulating rendering history after resume) → the snapshot map lacks this toolCallId.
	const { ctx } = makeToolCtx({
		toolCallId: "resumed-1",
		args: { path: "x.ts", content: "a\nb\nc\n" },
	});
	const out = plainText(write.renderResult(textResult("Successfully wrote 6 bytes to x.ts"), { expanded: false, isPartial: false }, theme, ctx));
assert.match(out, /Wrote 3 lines to x\.ts/, `should degrade to the stats line, got:\n${out}`);
assert.doesNotMatch(out, /ctrl\+o to expand/, "no snapshot should not render the new-file preview");
});

test("row-head verbs: edit → Update; write overwrite → Update, new → Create (§6 P1)", async () => {
	const pi = await loadExtension();
	const theme = new FakeTheme();

	const edit = pi.tools.get("edit")!;
	const { ctx: ectx } = makeToolCtx({ args: { path: "a.ts", edits: [] } });
	assert.match(plainText(edit.renderCall({ path: "a.ts", edits: [] }, theme, ectx)), /Update\(a\.ts\)/);

// write pending (execute not run): existsSync probes the pre-write state.
	const dir = mkdtempSync(join(tmpdir(), "cc-r1-write-"));
	try {
		const existing = join(dir, "old.ts");
		writeFileSync(existing, "x");
		const write = pi.tools.get("write")!;
		const { ctx: uctx } = makeToolCtx({ toolCallId: "w-u", cwd: dir, isPartial: true, args: { path: "old.ts", content: "y" } });
assert.match(plainText(write.renderCall({ path: "old.ts", content: "y" }, theme, uctx)), /Update\(old\.ts\)/, "overwriting an existing file should show Update");
		const { ctx: cctx } = makeToolCtx({ toolCallId: "w-c", cwd: dir, isPartial: true, args: { path: "new.ts", content: "y" } });
assert.match(plainText(write.renderCall({ path: "new.ts", content: "y" }, theme, cctx)), /Create\(new\.ts\)/, "writing a new file should show Create");
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("edit prefers real line numbers from details.patch (§5:817)", async () => {
	const pi = await loadExtension();
	const edit = pi.tools.get("edit")!;
	const theme = new FakeTheme();
	const patch = [
		"--- a/a.ts",
		"+++ b/a.ts",
		"@@ -40,3 +40,3 @@",
		" ctx before",
		"-old line",
		"+new line",
		" ctx after",
		"",
	].join("\n");
	const { ctx } = makeToolCtx({
		args: { path: "a.ts", edits: [{ oldText: "old line", newText: "new line" }] },
		lastComponent: undefined,
	});
	const comp = edit.renderResult(
		textResult("Successfully replaced 1 block(s) in a.ts.", { patch, firstChangedLine: 41 }),
		{ expanded: false, isPartial: false },
		theme,
		ctx,
	) as { render: (w: number) => string[] };
	const rows = comp.render(100).join("\n");
// Real line number 41 appears in the gutter; the fake line number 1 must not as a deleted row number.
assert.match(rows, /41/, `the diff should carry real line number 41, got:\n${rows}`);
assert.match(rows, /ctx before/, "should include the real context row");
});

test("bash expanded = full text, not another 8-row window (§5:531)", async () => {
	const pi = await loadExtension();
	const bash = pi.tools.get("bash")!;
	const theme = new FakeTheme();
	const lines = Array.from({ length: 20 }, (_, i) => `out-${i + 1}`);
	const { ctx } = makeToolCtx({ args: { command: "seq 20" }, expanded: true });
	const out = plainText(bash.renderResult(textResult(lines.join("\n")), { expanded: true, isPartial: false }, theme, ctx));
	for (const l of lines) {
assert.match(out, new RegExp(l), `expanded should include every output line ${l}, got:\n${out}`);
	}
assert.doesNotMatch(out, /more line|earlier line/, "expanded should have no truncation hint");
});

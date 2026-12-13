/**
 * Base smoke test: proves FakePi can load the extension, the tool renderers
 * run, and events fire. This is not a regression test for any AUDIT.md entry —
 * it only accepts the test harness itself.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { FakePi, FakeTheme, loadExtension, makeToolCtx, startSession } from "./harness.js";
import { plainText } from "./helpers.js";

test("extension loads: all 7 built-in tools are registered", async () => {
	const pi = await loadExtension();
	for (const name of ["read", "bash", "edit", "write", "grep", "find", "ls"]) {
		assert.ok(pi.tools.has(name), `tool ${name} registered`);
	}
});

test("extension loads: after session_start, footer / header / commands / markdown transformer are in place", async () => {
	const pi = await loadExtension();
	await startSession(pi);
	assert.equal(typeof pi.ui.footerFactory, "function", "setFooter called");
	assert.equal(typeof pi.ui.headerFactory, "function", "setHeader called");
	assert.ok(pi.commands.size >= 1, "at least one command");
});

test("read tool: renderCall + renderResult do not throw and emit CC-style copy", async () => {
	const pi = await loadExtension();
	const read = pi.tools.get("read")!;
	const theme = new FakeTheme();
	const { ctx } = makeToolCtx({ args: { path: "foo/bar.txt" } });
	const call = read.renderCall({ path: "foo/bar.txt" }, theme, ctx);
	assert.match(plainText(call), /bar\.txt/, "call line shows path");

	const result = read.renderResult(
		{ content: [{ type: "text", text: "line1\nline2\nline3" }] },
		{ expanded: false, isPartial: false },
		theme,
		makeToolCtx({ args: { path: "foo/bar.txt" } }).ctx,
	);
	const text = plainText(result);
	assert.match(text, /Read/, "result says Read");
	assert.match(text, /3 lines|3/, "result mentions line count");
});

test("event bus: tool_execution_start/end are consumed by the grouper", async () => {
	const pi = await loadExtension();
	await pi.emit("agent_start");
	await pi.emit("turn_start", { turnIndex: 0, timestamp: Date.now() });
	await pi.emit("tool_execution_start", { toolCallId: "t1", toolName: "read", args: { path: "a.txt" } });
	await pi.emit("tool_execution_end", { toolCallId: "t1", toolName: "read", result: { content: [{ type: "text", text: "x" }] }, isError: false });
	await pi.emit("turn_end", { turnIndex: 0, message: { role: "assistant" }, toolResults: [] });
	// Passing means no throw; grouping behavior is asserted in each entry's own test
	assert.ok(true);
});

test("FakeTheme.fg records token calls", () => {
	const theme = new FakeTheme();
	theme.fg("accent", "x");
	assert.equal(theme.fgCalls.length, 1);
	assert.equal(theme.fgCalls[0].token, "accent");
});
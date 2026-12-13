/**
 * AUDIT §5:754 (P2 ×3) — collapsed group expanded view: the last member closes
 * with └, but its result rows still continued with │, so the tree line kept
 * drawing below the closer. Fix: the last member's result continuation rows
 * use blank padding instead of the vertical bar.
 *
 * Assertion: expand a multi-member group; the last member's result continuation
 * rows do not start with │ (non-last members still use │).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { FakePi, FakeTheme, loadExtension, makeToolCtx } from "./harness.js";
import { plain } from "./helpers.js";

test("the last member's result continuation rows no longer draw │ (the tree closes at └)", async () => {
	const pi = new FakePi();
	await loadExtension(pi);
	await pi.emit("session_start", { reason: "startup" });
	await pi.emit("agent_start");
	await pi.emit("turn_start", { turnIndex: 0, timestamp: Date.now() });
	// Two read-only bash calls form a group; both have multi-line output.
	await pi.emit("tool_execution_start", { toolCallId: "b1", toolName: "bash", args: { command: "cat a" } });
	await pi.emit("tool_execution_start", { toolCallId: "b2", toolName: "bash", args: { command: "cat b" } });
	await pi.emit("tool_execution_end", { toolCallId: "b1", toolName: "bash", result: { content: [{ type: "text", text: "l1\nl2\nl3" }] }, isError: false });
	await pi.emit("tool_execution_end", { toolCallId: "b2", toolName: "bash", result: { content: [{ type: "text", text: "z1\nz2\nz3" }] }, isError: false });

	// The expanded view (expanded=true) is rendered by the leader for the whole group.
	const bash = pi.tools.get("bash")!;
	const theme = new FakeTheme();
	const { ctx } = makeToolCtx({ toolCallId: "b1", args: { command: "cat a" }, expanded: true, isPartial: false });
	const lines = plain(bash.renderCall({ command: "cat a" }, theme, ctx), 100);

	// Find the continuation rows after the └ row (the last member's glance row).
	const closerIdx = lines.findIndex((l) => l.includes("└"));
	assert.ok(closerIdx >= 0, `there should be a └ closer row, got:\n${lines.join("\n")}`);
	const afterCloser = lines.slice(closerIdx + 1);
	// No continuation after └ may start with │ (the tree has closed).
	for (const l of afterCloser) {
		assert.ok(!l.trimStart().startsWith("│"), `no │ should be drawn after the └ closer, offending row: ${JSON.stringify(l)}\nall:\n${lines.join("\n")}`);
	}
	// Reverse guarantee: non-last members' (b1) result continuations still use │ (after ├, before └).
	const openerIdx = lines.findIndex((l) => l.includes("├"));
	assert.ok(openerIdx >= 0 && openerIdx < closerIdx, "there should be a non-last member row starting with ├");
	const between = lines.slice(openerIdx + 1, closerIdx);
	assert.ok(between.some((l) => l.trimStart().startsWith("│")), `non-last members' result continuations should still use │, got:\n${between.join("\n")}`);
});
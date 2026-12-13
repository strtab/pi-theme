/**
 * AUDIT §5:722 (P3 ×3) — glance rows hard-cut bash commands at 72 characters
 * without an ellipsis, making it look like the command itself was truncated.
 * Fix: overlong commands get `…` appended after truncation.
 *
 * Assertion: in the expanded view, the glance row of an overlong bash command
 * ends with `…`; short commands get no `…`.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { FakePi, FakeTheme, loadExtension, makeToolCtx } from "./harness.js";
import { plainText, plain } from "./helpers.js";

test("overlong bash command glance row ends with … (no more looks-like-the-raw-command truncation)", async () => {
	const pi = new FakePi();
	await loadExtension(pi);
	await pi.emit("session_start", { reason: "startup" });
	await pi.emit("agent_start");
	await pi.emit("turn_start", { turnIndex: 0, timestamp: Date.now() });
	const longCmd = "cat " + "a/very/long/path/segment/".repeat(6) + "file.txt";
	await pi.emit("tool_execution_start", { toolCallId: "b1", toolName: "bash", args: { command: longCmd } });
	await pi.emit("tool_execution_start", { toolCallId: "b2", toolName: "bash", args: { command: "cat short" } });
	await pi.emit("tool_execution_end", { toolCallId: "b1", toolName: "bash", result: { content: [{ type: "text", text: "x" }] }, isError: false });
	await pi.emit("tool_execution_end", { toolCallId: "b2", toolName: "bash", result: { content: [{ type: "text", text: "y" }] }, isError: false });

	const bash = pi.tools.get("bash")!;
	const theme = new FakeTheme();
	const { ctx } = makeToolCtx({ toolCallId: "b1", args: { command: longCmd }, expanded: true, isPartial: false });
	const lines = plain(bash.renderCall({ command: longCmd }, theme, ctx), 200);
	// The first member's glance row (with the long command) should end with ….
	const glance = lines.find((l) => /Bash\(/.test(l) && l.includes("cat a/very/long"));
	assert.ok(glance, `there should be a long-command glance row, got:\n${lines.join("\n")}`);
	assert.match(glance!.trimEnd(), /…\)$/, `the long-command glance row should end with …), got: ${JSON.stringify(glance)}`);
	// Short commands get no ….
	const shortGlance = lines.find((l) => l.includes("cat short"));
	assert.ok(shortGlance, "there should be a short-command glance row");
	assert.doesNotMatch(shortGlance!, /…/, `short commands should have no …, got: ${JSON.stringify(shortGlance)}`);
});
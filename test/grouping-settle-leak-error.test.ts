/**
 * AUDIT §5:157 (P3 ×1) — settleLeakedGroups marked every unfinished tool as
 * success, so after an abnormal run death (tool_execution_end lost) leftover
 * members showed green dots.
 *
 * Reality check: Esc interruption goes through pi-agent-core's
 * tool_execution_end{isError:true} ("Operation aborted") and lands as a normal
 * error (red), never leaving pending leftovers. The only members that actually
 * reach settleLeakedGroups are those from an abnormal run death whose tool_end
 * was lost — completion was never observed, so they cannot be treated as
 * confirmed successes. Fix: mark error, not success.
 *
 * Assertion: in one group m1 succeeds normally while m2 never receives
 * tool_execution_end; after agent_end the settle marks m2 as error (red dot),
 * not success (green dot).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { FakePi, FakeTheme, loadExtension, makeToolCtx } from "./harness.js";
import { plainText } from "./helpers.js";

test("leaked pending members are marked error, not success (abnormal death shows no green dot)", async () => {
	const pi = new FakePi();
	await loadExtension(pi);
	await pi.emit("session_start", { reason: "startup" });
	await pi.emit("agent_start");
	await pi.emit("turn_start", { turnIndex: 0, timestamp: Date.now() });
	await pi.emit("tool_execution_start", { toolCallId: "r1", toolName: "read", args: { path: "a.txt" } });
	await pi.emit("tool_execution_start", { toolCallId: "r2", toolName: "read", args: { path: "b.txt" } });
	// r1 finishes successfully; r2's tool_execution_end is lost (simulating run death).
	await pi.emit("tool_execution_end", { toolCallId: "r1", toolName: "read", result: { content: [{ type: "text", text: "x" }] }, isError: false });
	// agent_end triggers settleLeakedGroups (in a microtask).
	await pi.emit("agent_end", { messages: [] });
	await new Promise((r) => setImmediate(r));

	// The expanded view renders the leader's group preview with a glance row per member (with status dots).
	const read = pi.tools.get("read")!;
	const theme = new FakeTheme() as unknown as FakeTheme & { fgCalls: Array<{ token: string; text: string }> };
	const { ctx } = makeToolCtx({ toolCallId: "r1", args: { path: "a.txt" }, expanded: true, isPartial: false });
	const preview = read.renderCall({ path: "a.txt" }, theme, ctx);
	plainText(preview); // trigger the render, filling fgCalls

	// Assertion: the leaked member got an error-token status dot, and was not treated as success.
	const errorDots = theme.fgCalls.filter((c) => c.token === "error" && c.text === "⏺" || (c.token === "error" && c.text === "●"));
	assert.ok(errorDots.length >= 1, `the leaked member should have an error status dot, fgCalls=${JSON.stringify(theme.fgCalls)}`);
	// r1 is one genuine success dot; leaked r2 should be error, not a second success.
	const successDots = theme.fgCalls.filter((c) => c.token === "success" && (c.text === "⏺" || c.text === "●"));
	assert.equal(successDots.length, 1, `only r1 is a genuine success; leaked r2 must not turn green either; successDots=${JSON.stringify(successDots)}`);
});
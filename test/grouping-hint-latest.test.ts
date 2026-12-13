/**
 * AUDIT §5:596 (P2 ×2) — the ⎿ hint row picked the "first pending member"
 * instead of the latest:
 *  1) it got stuck on the first file of a parallel batch;
 *  2) when the leader is ls (no hint), the hint row vanished entirely even if
 *     later grep/read members in the group had hints.
 *
 * Fix: latestHint scans back from the newest member for the first one with a
 * hint (pending preferred), aligning with CC's readPaths.at(-1)/searchArgs.at(-1).
 *
 * Verified through the collapsed summary row's rendering (hintLineFor is not
 * exported, so it goes through renderCall).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { FakePi, FakeTheme, loadExtension, makeToolCtx } from "./harness.js";
import { plainText } from "./helpers.js";

async function bootTwoTools(pi: FakePi, specs: Array<{ id: string; name: string; args: Record<string, unknown> }>): Promise<void> {
	await pi.emit("session_start", { reason: "startup" });
	await pi.emit("agent_start");
	await pi.emit("turn_start", { turnIndex: 0, timestamp: Date.now() });
	for (const s of specs) {
		await pi.emit("tool_execution_start", { toolCallId: s.id, toolName: s.name, args: s.args });
	}
}

/** Render the leader's collapsed summary row (including the ⎿ hint row) as plain text. */
function renderLeader(pi: FakePi, leaderId: string, name: string, args: Record<string, unknown>): string {
	const tool = pi.tools.get(name)!;
	const theme = new FakeTheme();
	const { ctx } = makeToolCtx({ toolCallId: leaderId, args, isPartial: true, executionStarted: true });
	return plainText(tool.renderCall(args, theme, ctx));
}

test("the ⎿ hint of a parallel batch takes the latest member, not stuck on the first file", async () => {
	const pi = new FakePi();
	await loadExtension(pi);
	// Two parallel reads, b.txt joined later → the hint should show b.txt.
	await bootTwoTools(pi, [
		{ id: "r1", name: "read", args: { path: "a.txt" } },
		{ id: "r2", name: "read", args: { path: "b.txt" } },
	]);
	const text = renderLeader(pi, "r1", "read", { path: "a.txt" });
	assert.match(text, /⎿/, `there should be a ⎿ hint row, got: ${text}`);
	assert.match(text, /b\.txt/, `the hint should take the latest member b.txt, got: ${text}`);
});

test("when the leader is ls, the ⎿ hint still shows the pattern of a later grep in the group", async () => {
	const pi = new FakePi();
	await loadExtension(pi);
	// ls as leader (no hint), followed by a grep (with a pattern).
	await bootTwoTools(pi, [
		{ id: "l1", name: "ls", args: { path: "." } },
		{ id: "g1", name: "grep", args: { pattern: "needle" } },
	]);
	const text = renderLeader(pi, "l1", "ls", { path: "." });
	assert.match(text, /⎿/, `an ls leader should also have a ⎿ hint row, got: ${text}`);
	assert.match(text, /needle/, `the hint should show the later grep's pattern instead of an empty row, got: ${text}`);
});
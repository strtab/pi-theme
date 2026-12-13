/**
 * AUDIT §6 (consecutive-tool collapsed summary rows, two P1s):
 *
 *  1. Read-only bash was counted under "ran N bash commands", while CC counts
 *     it as read/search/list. Per CC collapseReadSearch.ts:831-882
 *     (getToolSearchOrReadInfo): read-only bash is classified into
 *     list/search/read; only NON-read-only bash goes into bashCount, and only
 *     under fullscreen. pi has no fullscreen, and non-read-only bash has no
 *     classification anyway (it breaks grouping and never enters a group), so
 *     every bash call that joins a group is read-only and should be bucketed
 *     by classification.kind, with bashCount always 0.
 *
 *  2. pi required ≥2 consecutive read-only calls to collapse; CC collapses a
 *     single call. Per CC collapseReadSearch.ts:770-780 (flushGroup): a
 *     collapsed group is built as soon as messages.length > 0. Threshold moved
 *     from ≥2 to ≥1.
 *
 * Verification: drive events to build groups, then assert on the collapsed
 * summary row's plain text via the leader's renderCall. buildGroup/rebuildGroups
 * are module-internal; events + rendering is the only (and the real) path to
 * observe them.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { FakePi, FakeTheme, loadExtension, makeToolCtx } from "./harness.js";
import { plainText } from "./helpers.js";

/** Start a session + one turn. */
async function beginTurn(pi: FakePi): Promise<void> {
	await pi.emit("session_start", { reason: "startup" });
	await pi.emit("agent_start");
	await pi.emit("turn_start", { turnIndex: 0, timestamp: Date.now() });
}

/** End the agent loop so groups settle (CC v2.1.234: groups stay present tense
 *  until the whole generation ends; this file asserts past-tense classification
 *  copy, so settle first). agent_end's settlement runs in a microtask — wait one tick. */
async function settleRun(pi: FakePi): Promise<void> {
	await pi.emit("agent_end");
	await new Promise((r) => setTimeout(r, 0));
}

/** Get the collapsed summary row's plain text via the group leader (first tool)'s renderCall. */
function summaryOf(pi: FakePi, toolName: string, leaderId: string, args: Record<string, unknown>): string {
	const tool = pi.tools.get(toolName)!;
	const theme = new FakeTheme();
	const { ctx } = makeToolCtx({ toolCallId: leaderId, args, isPartial: false, expanded: false });
	const call = tool.renderCall(args, theme, ctx);
	return plainText(call);
}

test("read-only bash is bucketed as read (no more 'ran N bash commands')", async () => {
	const pi = new FakePi();
	await loadExtension(pi);
	await beginTurn(pi);

	// Two read-only bash calls (cat/head) — classifyToolCall classifies them as read.
	await pi.emit("tool_execution_start", { toolCallId: "b1", toolName: "bash", args: { command: "cat a.txt" } });
	await pi.emit("tool_execution_start", { toolCallId: "b2", toolName: "bash", args: { command: "head b.txt" } });
	await pi.emit("tool_execution_end", { toolCallId: "b1", toolName: "bash", result: { content: [{ type: "text", text: "x" }] }, isError: false });
	await pi.emit("tool_execution_end", { toolCallId: "b2", toolName: "bash", result: { content: [{ type: "text", text: "y" }] }, isError: false });

	await settleRun(pi);
	const text = summaryOf(pi, "bash", "b1", { command: "cat a.txt" });
	assert.match(text, /Read 2 files/i, `read-only bash should be bucketed as read, got: ${text}`);
	assert.doesNotMatch(text, /bash command/i, `no "bash commands" expected, got: ${text}`);
});

test("read-only bash: ls buckets as list, grep as search (disjoint counts)", async () => {
	const pi = new FakePi();
	await loadExtension(pi);
	await beginTurn(pi);

	// ls → list; grep (inside bash) → search. The two form one group.
	await pi.emit("tool_execution_start", { toolCallId: "l1", toolName: "bash", args: { command: "ls src" } });
	await pi.emit("tool_execution_start", { toolCallId: "g1", toolName: "bash", args: { command: "grep -rn foo src" } });
	await pi.emit("tool_execution_end", { toolCallId: "l1", toolName: "bash", result: { content: [{ type: "text", text: "a" }] }, isError: false });
	await pi.emit("tool_execution_end", { toolCallId: "g1", toolName: "bash", result: { content: [{ type: "text", text: "b" }] }, isError: false });

	await settleRun(pi);
	const text = summaryOf(pi, "bash", "l1", { command: "ls src" });
	assert.match(text, /Searched for 1 pattern/i, `bash grep should bucket as search, got: ${text}`);
	assert.match(text, /listed 1 directory/i, `bash ls should bucket as list, got: ${text}`);
	assert.doesNotMatch(text, /bash command/i, `no "bash commands" expected, got: ${text}`);
});

test("threshold ≥1: a single read-only tool also collapses into a summary row", async () => {
	const pi = new FakePi();
	await loadExtension(pi);
	await beginTurn(pi);

	// A single read call. The old logic (≥2) built no group; renderCall fell
	// through to the normal tool row "Read <path>". The new logic (≥1) builds a
	// group and renderCall emits the collapsed summary "Read 1 file (ctrl+o to expand)".
	await pi.emit("tool_execution_start", { toolCallId: "r1", toolName: "read", args: { path: "only.txt" } });
	await pi.emit("tool_execution_end", { toolCallId: "r1", toolName: "read", result: { content: [{ type: "text", text: "hello" }] }, isError: false });

	await settleRun(pi);
	const text = summaryOf(pi, "read", "r1", { path: "only.txt" });
	assert.match(text, /Read 1 file/i, `a single read should collapse to "Read 1 file", got: ${text}`);
	assert.match(text, /ctrl\+o to expand/i, `the collapsed summary row should carry the expand hint, got: ${text}`);
});

test("a single read-only bash also collapses (threshold ≥1 + bash classification together)", async () => {
	const pi = new FakePi();
	await loadExtension(pi);
	await beginTurn(pi);

	await pi.emit("tool_execution_start", { toolCallId: "c1", toolName: "bash", args: { command: "cat solo.txt" } });
	await pi.emit("tool_execution_end", { toolCallId: "c1", toolName: "bash", result: { content: [{ type: "text", text: "z" }] }, isError: false });

	await settleRun(pi);
	const text = summaryOf(pi, "bash", "c1", { command: "cat solo.txt" });
	assert.match(text, /Read 1 file/i, `a single read-only bash should collapse to "Read 1 file", got: ${text}`);
	assert.doesNotMatch(text, /bash command/i, `no "bash commands" expected, got: ${text}`);
});
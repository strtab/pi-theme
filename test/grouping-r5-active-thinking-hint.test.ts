/**
 * CC v2.1.234 behavior (AUDIT §6 P2 + user observation; the local CC source
 * snapshot is outdated):
 *
 *  1. A group stays in present tense until the whole generation ends: after
 *     all tools finish, as long as the agent loop is still running (between
 *     agent_start..agent_end) and no prose follows the group, the latest group
 *     stays active — the summary shows "Reading N files…" rather than "Read N files".
 *  2. agent_end settles → past tense.
 *  3. Assistant prose (text_start) after the group → the group settles
 *     immediately (hasContentAfter).
 *  4. After a thinking block ends (thinking_end), the active group's ⎿ hint
 *     shows the thinking text (non-streaming); once newer tool calls start, the
 *     hint switches back to the tool side.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { FakePi, FakeTheme, loadExtension, makeToolCtx } from "./harness.js";
import { plainText } from "./helpers.js";

async function beginTurn(pi: FakePi): Promise<void> {
	await pi.emit("session_start", { reason: "startup" });
	await pi.emit("agent_start");
	await pi.emit("turn_start", { turnIndex: 0, timestamp: Date.now() });
}

async function readCall(pi: FakePi, id: string): Promise<void> {
	await pi.emit("tool_execution_start", { toolCallId: id, toolName: "read", args: { path: `${id}.txt` } });
	await pi.emit("tool_execution_end", {
		toolCallId: id,
		toolName: "read",
		result: { content: [{ type: "text", text: "x" }] },
		isError: false,
	});
}

function summaryOf(pi: FakePi, leaderId: string): string {
	const tool = pi.tools.get("read")!;
	const theme = new FakeTheme();
	const { ctx } = makeToolCtx({ toolCallId: leaderId, args: { path: `${leaderId}.txt` }, expanded: false });
	return plainText(tool.renderCall({ path: `${leaderId}.txt` }, theme, ctx));
}

test("all tools done but generation not finished: group stays present tense; past tense after agent_end", async () => {
	const pi = await loadExtension();
	await beginTurn(pi);
	await readCall(pi, "r1");
	await readCall(pi, "r2");

	// Agent loop still running (no agent_end): CC keeps the progressive form.
	const active = summaryOf(pi, "r1");
	assert.match(active, /Reading 2 files/i, `should be present-tense Reading mid-generation, got: ${active}`);
	assert.match(active, /…/, `active summary should carry an ellipsis, got: ${active}`);

	// agent_end → settle (settlement happens in a microtask).
	await pi.emit("agent_end");
	await new Promise((r) => setTimeout(r, 0));
	const settled = summaryOf(pi, "r1");
	assert.match(settled, /Read 2 files/i, `should be past-tense Read after settling, got: ${settled}`);
	assert.doesNotMatch(settled, /Reading/i, `should no longer be Reading after settling, got: ${settled}`);
});

test("prose text_start after the group: group settles immediately to past tense (hasContentAfter)", async () => {
	const pi = await loadExtension();
	await beginTurn(pi);
	await readCall(pi, "r1");

	assert.match(summaryOf(pi, "r1"), /Reading/i, "precondition: present tense before prose");
	await pi.emit("message_update", {
		message: { role: "assistant", content: [{ type: "text", text: "" }] },
		assistantMessageEvent: { type: "text_start", contentIndex: 0 },
	});
	const settled = summaryOf(pi, "r1");
	assert.match(settled, /Read 1 file/i, `should be past tense once prose appears, got: ${settled}`);
});

test("after thinking_end the ⎿ hint shows thinking text; a new tool start switches it back", async () => {
	const pi = await loadExtension();
	await beginTurn(pi);
	await readCall(pi, "r1");

	// A thinking block ends (group still active): ⎿ shows the thinking text
	// (whitespace collapsed). In the real stream, thinking_end lands at least a
	// few hundred ms after the previous tool batch's start; timestamp arbitration
	// uses strict greater-than, so keep 2ms apart to avoid a same-millisecond tie.
	await new Promise((r) => setTimeout(r, 2));
	await pi.emit("message_update", {
		message: { role: "assistant", content: [{ type: "thinking", thinking: "x" }] },
		assistantMessageEvent: {
			type: "thinking_end",
			contentIndex: 0,
			content: "First look at the read results,\nthen decide what to grep",
		},
	});
	const withThinking = summaryOf(pi, "r1");
	assert.match(
		withThinking,
		/⎿\s+First look at the read results, then decide what to grep/,
		`⎿ should show the thinking text, got:\n${withThinking}`,
	);

	// A new tool starts (newer timestamp): the hint switches back to the tool side. The 700ms hold requires waiting.
	await new Promise((r) => setTimeout(r, 720));
	await pi.emit("tool_execution_start", { toolCallId: "g1", toolName: "grep", args: { pattern: "foo" } });
	await new Promise((r) => setTimeout(r, 720));
	const withTool = summaryOf(pi, "r1");
	assert.match(withTool, /⎿\s+"foo"/, `after a new tool starts ⎿ should show its pattern, got:\n${withTool}`);
});

test("real pi timing: tool end → next-iteration turn_start → thinking_end, ⎿ still shows thinking text", async () => {
	// pi emits turn_start before every LLM call (AUDIT §3-2); thinking happens in
	// the new iteration between tool batches. The group window is run-level and
	// is not interrupted by turn_start.
	const pi = await loadExtension();
	await beginTurn(pi);
	await readCall(pi, "r1");
	await new Promise((r) => setTimeout(r, 2));

	// The next LLM iteration starts, then a thinking block ends.
	await pi.emit("turn_start", { turnIndex: 1, timestamp: Date.now() });
	await pi.emit("message_update", {
		message: { role: "assistant", content: [{ type: "thinking", thinking: "x" }] },
		assistantMessageEvent: { type: "thinking_end", contentIndex: 0, content: "Now grep for it" },
	});
	const text = summaryOf(pi, "r1");
	assert.match(text, /⎿\s+Now grep for it/, `cross-iteration thinking text should show in the group ⎿, got:\n${text}`);
	assert.match(text, /Reading 1 file/i, `the group should stay present tense, got:\n${text}`);
});

test("thinking completes before the group exists: the text appears in ⎿ with the next group", async () => {
	const pi = await loadExtension();
	await beginTurn(pi);

	// Think first (no group yet), then build the group.
	await pi.emit("message_update", {
		message: { role: "assistant", content: [{ type: "thinking", thinking: "x" }] },
		assistantMessageEvent: { type: "thinking_end", contentIndex: 0, content: "About to read the files" },
	});
	await pi.emit("tool_execution_start", { toolCallId: "r1", toolName: "read", args: { path: "r1.txt" } });

	// The tool's startedAt is newer than the thinking → the tool hint wins (CC: newest event wins).
	const text = summaryOf(pi, "r1");
	assert.match(text, /⎿\s+r1\.txt/, `the newer tool call should win the ⎿, got:\n${text}`);
});
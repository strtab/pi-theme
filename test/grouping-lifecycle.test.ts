/**
 * AUDIT §5:399 (P1 ×6) + §5:493 (P1 ×1) — two group-lifecycle rules:
 *
 * §5:493 a new group does not proactively refresh its leader: when a later
 *   member joins and forms a new group with an already-finished leader (whose
 *   standalone row was already rendered), the new group's invalidator is
 *   undefined and invalidateGroups cannot re-render the leader → the group
 *   shows only the leader's first row and later members vanish.
 *   Fix: registerGroupInvalidator records the latest invalidate per tool, and
 *   invalidateGroups uses the leader's fallback invalidate to repaint it.
 *
 * §5:399 turn_start clearing groups + Ctrl+O global rerender → history groups
 *   explode: after turn_start clears groups, groupOf() returns undefined for
 *   past turns, hidden members each render standalone rows and the leader
 *   loses its summary. Fix: before turn_start, settled groups are archived as
 *   light shells (results stripped) and groupOf also consults archivedGroups,
 *   so history groups stay collapsed. B0's `tools = new Map()` is kept.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { FakePi, FakeTheme, loadExtension, makeToolCtx } from "./harness.js";
import { plainText } from "./helpers.js";

/** Render a tool's renderCall as plain text (as group leader / hidden member / standalone). */
function renderCall(pi: FakePi, name: string, toolCallId: string, args: Record<string, unknown>, expanded = false): { text: string; invalidateCalls: { count: number }; invalidate: () => void } {
	const tool = pi.tools.get(name)!;
	const theme = new FakeTheme();
	const { ctx, invalidateCalls } = makeToolCtx({ toolCallId, args, expanded, isPartial: false });
	const text = plainText(tool.renderCall(args, theme, ctx));
	return { text, invalidateCalls, invalidate: ctx.invalidate };
}

test("§5:493 after a new member joins, the finished leader is pushed to re-render and takes over the group", async () => {
	const pi = new FakePi();
	await loadExtension(pi);
	await pi.emit("session_start", { reason: "startup" });
	await pi.emit("agent_start");
	await pi.emit("turn_start", { turnIndex: 0, timestamp: Date.now() });

	// r1 starts and ends first (a single tool does not form a group yet). Render and register r1's invalidate.
	await pi.emit("tool_execution_start", { toolCallId: "r1", toolName: "read", args: { path: "a.txt" } });
	await pi.emit("tool_execution_end", { toolCallId: "r1", toolName: "read", result: { content: [{ type: "text", text: "x" }] }, isError: false });
	const first = renderCall(pi, "read", "r1", { path: "a.txt" });
	// Single tool: no group, renders as standalone "Read".
	assert.match(first.text, /Read/, `r1 should render Read, got: ${first.text}`);
	const before = first.invalidateCalls.count;

	// r2 joins → r1+r2 form a group. invalidateGroups should push r1 to re-render via its fallback invalidate.
	await pi.emit("tool_execution_start", { toolCallId: "r2", toolName: "read", args: { path: "b.txt" } });
	assert.ok(first.invalidateCalls.count > before, `a new member joining should push the leader to re-render, count ${before}->${first.invalidateCalls.count}`);

	// Re-render r1 → now the group leader, drawing the collapsed summary ("Read 2 files"); r2 hidden (0 rows).
	await pi.emit("tool_execution_end", { toolCallId: "r2", toolName: "read", result: { content: [{ type: "text", text: "y" }] }, isError: false });
	const leader = renderCall(pi, "read", "r1", { path: "a.txt" });
	// Generation not finished yet (no agent_end); under CC v2.1.234 semantics the group stays present tense "Reading".
	// This assertion only cares that the leader took over the whole group (count 2); either tense passes.
	assert.match(leader.text, /Read(ing)? 2 files/i, `leader should draw the group summary, got: ${leader.text}`);
	const hidden = renderCall(pi, "read", "r2", { path: "b.txt" });
	assert.equal(hidden.text, "", `non-leader members should render 0 rows, got: ${JSON.stringify(hidden.text)}`);
});

test("§5:399 after a new request (run) starts, history groups stay collapsed: leader draws the summary, members hidden (no explosion)", async () => {
	const pi = new FakePi();
	await loadExtension(pi);
	await pi.emit("session_start", { reason: "startup" });
	await pi.emit("agent_start");
	// Run 1: two reads form a group and finish. Mid-run turn_start (one per LLM
	// iteration) is no longer an archive boundary — the group window is run-level (agent_start..agent_end).
	await pi.emit("turn_start", { turnIndex: 0, timestamp: Date.now() });
	await pi.emit("tool_execution_start", { toolCallId: "r1", toolName: "read", args: { path: "a.txt" } });
	await pi.emit("tool_execution_start", { toolCallId: "r2", toolName: "read", args: { path: "b.txt" } });
	await pi.emit("tool_execution_end", { toolCallId: "r1", toolName: "read", result: { content: [{ type: "text", text: "x" }] }, isError: false });
	await pi.emit("tool_execution_end", { toolCallId: "r2", toolName: "read", result: { content: [{ type: "text", text: "y" }] }, isError: false });
	// Next LLM iteration within the run: must not explode the current group.
	await pi.emit("turn_start", { turnIndex: 1, timestamp: Date.now() });
	const midRun = renderCall(pi, "read", "r1", { path: "a.txt" }, false);
	assert.match(midRun.text, /Read(ing)? 2 files/i, `turn_start within a run should not explode the group, got: ${midRun.text}`);

	// Run 1 ends, run 2 begins (new user request): archive the run-1 group.
	await pi.emit("agent_end");
	await new Promise((r) => setTimeout(r, 0));
	await pi.emit("agent_start");

	// Simulate a Ctrl+O global rerender: repaint turn-1's members. History groups should stay collapsed.
	const leader = renderCall(pi, "read", "r1", { path: "a.txt" }, false);
	assert.match(leader.text, /Read 2 files|read 2 files/i, `history group leader should still draw the collapsed summary, got: ${leader.text}`);
	const hidden = renderCall(pi, "read", "r2", { path: "b.txt" }, false);
	assert.equal(hidden.text, "", `history group's non-leader members should stay hidden (no scattered rows), got: ${JSON.stringify(hidden.text)}`);

	// Expanded view: the leader draws the glance row (listing both members), not spreading members out individually.
	const expanded = renderCall(pi, "read", "r1", { path: "a.txt" }, true);
	assert.match(expanded.text, /a\.txt/, `expanded should include member a.txt, got: ${expanded.text}`);
	assert.match(expanded.text, /b\.txt/, `expanded should include member b.txt, got: ${expanded.text}`);
	const hiddenExpanded = renderCall(pi, "read", "r2", { path: "b.txt" }, true);
	assert.equal(hiddenExpanded.text, "", `non-leaders stay hidden when expanded (the leader draws them all), got: ${JSON.stringify(hiddenExpanded.text)}`);
});
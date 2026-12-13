/**
 * AUDIT §5 turn-footer.ts:48 (P1 ×5): the turn footer used to hang off
 * turn_end, but a pi turn is one agent-loop iteration (one LLM reply + its
 * tools); one user request = 1 agent_start + N turn_start/turn_end + 1
 * agent_end (AUDIT §3-2, pi agent-loop.js:43-131). So a multi-turn request
 * printed N `✻ Worked for Ns` rows.
 *
 * Fix: hang off agent_start (first timing) … agent_settled (settle once).
 * agent_settled fires exactly once per request in _runAgentPrompt's finally
 * (pi agent-session.js:744-756), covering the initial prompt + all
 * continuations (retry/compact/follow-up) — exactly CC's "one row per request"
 * semantics (CC REPL.tsx:4004).
 *
 * Here node:test's mock.timers controls Date.now to simulate a 40s request
 * spanning 3 turns and assert appendEntry is called once; then a <1s request
 * is simulated and asserted not to append.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { FakePi, loadExtension } from "./harness.js";

test("one >30s multi-turn request appends a single turn footer (no longer one per turn)", async (t) => {
	t.mock.timers.enable({ apis: ["Date"], now: 1_700_000_000_000 });
	const pi = new FakePi();
	await loadExtension(pi);

	const before = pi.appendedEntries.filter((e) => e.customType === "cc-turn-footer").length;

	// One request: agent_start → 3 turn_start/turn_end rounds (each advancing 15s) → agent_settled.
	// Total 45s > the 30s threshold.
	await pi.emit("agent_start");
	for (let i = 0; i < 3; i++) {
		await pi.emit("turn_start", { turnIndex: i, timestamp: Date.now() });
		t.mock.timers.tick(15_000);
		await pi.emit("turn_end", { turnIndex: i, message: { role: "assistant" }, toolResults: [] });
	}
	await pi.emit("agent_settled");

	const footers = pi.appendedEntries.filter((e) => e.customType === "cc-turn-footer");
	assert.equal(footers.length - before, 1, `one request should append exactly one footer, got ${footers.length - before}`);
	const data = footers[footers.length - 1]!.data as { ms: number; verb: string };
	assert.ok(data.ms >= 45_000, `duration should cover the whole request (≥45s), got ${data.ms}ms`);
});

test("short requests also append a footer (CC v2.1.234 shows 4s/11s), but <1s does not", async (t) => {
	t.mock.timers.enable({ apis: ["Date"], now: 1_700_000_000_000 });
	const pi = new FakePi();
	await loadExtension(pi);
	const count = () => pi.appendedEntries.filter((e) => e.customType === "cc-turn-footer").length;

	// 10s request: the old 30s threshold came from an outdated CC snapshot; v2.1.234 prints the footer every request.
	const before = count();
	await pi.emit("agent_start");
	await pi.emit("turn_start", { turnIndex: 0, timestamp: Date.now() });
	t.mock.timers.tick(10_000);
	await pi.emit("turn_end", { turnIndex: 0, message: { role: "assistant" }, toolResults: [] });
	await pi.emit("agent_settled");
	assert.equal(count() - before, 1, "a 10s request should also append a footer");

	// <1s request: CC never shows a "0s" footer.
	const mid = count();
	await pi.emit("agent_start");
	await pi.emit("turn_start", { turnIndex: 0, timestamp: Date.now() });
	t.mock.timers.tick(500);
	await pi.emit("turn_end", { turnIndex: 0, message: { role: "assistant" }, toolResults: [] });
	await pi.emit("agent_settled");
	assert.equal(count() - mid, 0, "a sub-second request should not append a footer");
});

test("two consecutive requests settle independently, durations do not bleed", async (t) => {
	t.mock.timers.enable({ apis: ["Date"], now: 1_700_000_000_000 });
	const pi = new FakePi();
	await loadExtension(pi);
	const kind = (e: { customType: string }) => e.customType === "cc-turn-footer";

	// Request 1: 40s
	await pi.emit("agent_start");
	await pi.emit("turn_start", { turnIndex: 0, timestamp: Date.now() });
	t.mock.timers.tick(40_000);
	await pi.emit("turn_end", { turnIndex: 0, message: { role: "assistant" }, toolResults: [] });
	await pi.emit("agent_settled");

	// 100s gap (not inside a request; must not count toward the next one)
	t.mock.timers.tick(100_000);

	// Request 2: 35s
	await pi.emit("agent_start");
	await pi.emit("turn_start", { turnIndex: 0, timestamp: Date.now() });
	t.mock.timers.tick(35_000);
	await pi.emit("turn_end", { turnIndex: 0, message: { role: "assistant" }, toolResults: [] });
	await pi.emit("agent_settled");

	const footers = pi.appendedEntries.filter(kind);
	assert.equal(footers.length, 2, "two requests, two footers");
	const d1 = footers[0]!.data as { ms: number };
	const d2 = footers[1]!.data as { ms: number };
	assert.ok(d1.ms >= 40_000 && d1.ms < 45_000, `request 1 should be ~40s, got ${d1.ms}`);
	assert.ok(d2.ms >= 35_000 && d2.ms < 40_000, `request 2 should be ~35s (excluding the 100s gap), got ${d2.ms}`);
});
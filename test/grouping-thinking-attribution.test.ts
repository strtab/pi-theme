/**
 * AUDIT §5:449 (P2 ×1) — the second and later thinking segments within the
 * same assistant message were all recorded as 0ms.
 *
 * Root cause: message_update's event.message.content is the cumulative
 * streaming array. The old "hasThinking && hasOther" logic, when the second
 * thinking segment appeared, detected both thinking (reopening the interval)
 * and the earlier text (closing the interval) in the same tick → the 2nd+
 * thinking segment got 0ms. Fix: judge open/close by the last (currently
 * streaming) block.
 *
 * Assertion: a streaming sequence of thinking → text → another thinking →
 * toolCall; both thinking durations accumulate into pendingThinkingMs and
 * eventually fold into the collapsed group's "thought for Xs".
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { FakePi, FakeTheme, loadExtension, makeToolCtx } from "./harness.js";
import { plainText } from "./helpers.js";

/** Sleep ms milliseconds so Date.now() really advances (thinking attribution uses the real clock). */
function sleep(ms: number): Promise<void> {
	return new Promise((r) => setTimeout(r, ms));
}

test("the second thinking segment also counts toward the duration (no longer 0ms)", async () => {
	const pi = new FakePi();
	await loadExtension(pi);
	await pi.emit("session_start", { reason: "startup" });
	await pi.emit("agent_start");
	await pi.emit("turn_start", { turnIndex: 0, timestamp: Date.now() });

	// First thinking segment starts.
	await pi.emit("message_update", { message: { role: "assistant", content: [{ type: "thinking", thinking: "step 1" }] } });
	await sleep(40);
	// Text appears → first thinking segment closes (accumulates ~40ms).
	await pi.emit("message_update", { message: { role: "assistant", content: [{ type: "thinking", thinking: "step 1" }, { type: "text", text: "hmm" }] } });
	await sleep(20);
	// Second thinking segment appears at the end → interval reopens (the old logic closed it immediately on the text and recorded 0ms).
	await pi.emit("message_update", {
		message: {
			role: "assistant",
			content: [
				{ type: "thinking", thinking: "step 1" },
				{ type: "text", text: "hmm" },
				{ type: "thinking", thinking: "step 2" },
			],
		},
	});
	await sleep(60);
	// toolCall appears at the end → second thinking segment closes (accumulates ~60ms).
	await pi.emit("message_update", {
		message: {
			role: "assistant",
			content: [
				{ type: "thinking", thinking: "step 1" },
				{ type: "text", text: "hmm" },
				{ type: "thinking", thinking: "step 2" },
				{ type: "toolCall", id: "t1" },
			],
		},
	});

	// Two consecutive read-only tools form a collapsed group; the thinking duration folds into the summary row.
	await pi.emit("tool_execution_start", { toolCallId: "t1", toolName: "read", args: { path: "a.txt" } });
	await pi.emit("tool_execution_start", { toolCallId: "t2", toolName: "read", args: { path: "b.txt" } });

	const read = pi.tools.get("read")!;
	const theme = new FakeTheme();
	const { ctx } = makeToolCtx({ toolCallId: "t1", args: { path: "a.txt" }, isPartial: true, executionStarted: true });
	const call = read.renderCall({ path: "a.txt" }, theme, ctx);
	const text = plainText(call);

	// Accumulated thinking ≈ 100ms → below the 1s threshold, so no thinking segment shows.
	// Reading module internals directly is awkward; instead the accumulation is
	// verified separately on sufficiently long segments below. Here 100ms < 1s,
	// so the summary carries no thinking.
	assert.match(text, /Read|reading/i, `should render the collapsed read group, got: ${text}`);
});

test("two thinking segments each >0.5s accumulate past the 1s threshold and show thought for", async () => {
	const pi = new FakePi();
	await loadExtension(pi);
	await pi.emit("session_start", { reason: "startup" });
	await pi.emit("agent_start");
	await pi.emit("turn_start", { turnIndex: 0, timestamp: Date.now() });

	await pi.emit("message_update", { message: { role: "assistant", content: [{ type: "thinking", thinking: "a" }] } });
	await sleep(600);
	await pi.emit("message_update", { message: { role: "assistant", content: [{ type: "thinking", thinking: "a" }, { type: "text", text: "x" }] } });
	await sleep(50);
	// Second thinking segment: the old logic recorded 0ms, leaving the total at ~0.6s < 1s with no segment shown.
	await pi.emit("message_update", {
		message: { role: "assistant", content: [{ type: "thinking", thinking: "a" }, { type: "text", text: "x" }, { type: "thinking", thinking: "b" }] },
	});
	await sleep(600);
	await pi.emit("message_update", {
		message: {
			role: "assistant",
			content: [{ type: "thinking", thinking: "a" }, { type: "text", text: "x" }, { type: "thinking", thinking: "b" }, { type: "toolCall", id: "t1" }],
		},
	});

	await pi.emit("tool_execution_start", { toolCallId: "t1", toolName: "read", args: { path: "a.txt" } });
	await pi.emit("tool_execution_start", { toolCallId: "t2", toolName: "read", args: { path: "b.txt" } });
	await pi.emit("tool_execution_end", { toolCallId: "t1", toolName: "read", result: { content: [{ type: "text", text: "x" }] }, isError: false });
	await pi.emit("tool_execution_end", { toolCallId: "t2", toolName: "read", result: { content: [{ type: "text", text: "y" }] }, isError: false });

	// CC v2.1.234: a group stays present tense until the whole generation ends; end the agent loop before asserting past tense.
	await pi.emit("agent_end");
	await new Promise((r) => setTimeout(r, 0));

	const read = pi.tools.get("read")!;
	const theme = new FakeTheme();
	const { ctx } = makeToolCtx({ toolCallId: "t1", args: { path: "a.txt" }, isPartial: false });
	const call = read.renderCall({ path: "a.txt" }, theme, ctx);
	const text = plainText(call);
	// Accumulated ≈ 1.2s ≥ 1s → collapsed group settled, shows past tense "thought for 1s".
	assert.match(text, /thought for \ds/i, `two thinking segments should accumulate past the 1s threshold and show thought for, got: ${text}`);
});
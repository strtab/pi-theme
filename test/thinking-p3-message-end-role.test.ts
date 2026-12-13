/**
 * AUDIT §5 thinking.ts:114 (P3 correctness): message_end also fires for user
 * prompts (agent-loop.js:53) and toolResults (:551), not just assistant. Without
 * a role filter, a user/toolResult message_end would wrongly clear the spinner's
 * (thinking) state while the assistant is still thinking.
 *
 * Ownership change: the spinner row's thinking segment (including the
 * message_end abort fallback) is now fully owned by spinner.ts (thinking.ts's
 * setWorkingMessage race path was removed; confirmed by adversarial review).
 * The role filter lives in spinner.ts's message_end handler (`event.message?.role
 * !== "assistant"` returns immediately).
 *
 * This test drives the full extension (loadExtension registers the spinner);
 * the spinner repaints every 50ms, so after an event we wait one tick before
 * reading FakeUI's workingMessage.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { FakePi, loadExtension } from "./harness.js";

const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 80));

async function openThinking(): Promise<FakePi> {
	const pi = new FakePi();
	await loadExtension(pi);
	await pi.emit("session_start", { reason: "startup" });
	await pi.emit("agent_start");
	await pi.emit("turn_start", { turnIndex: 0, timestamp: Date.now() });
	await pi.emit("message_update", {
		message: { role: "assistant", content: [{ type: "thinking", thinking: "x" }] },
		assistantMessageEvent: { type: "thinking_start", contentIndex: 0 },
	});
	await tick();
	return pi;
}

test("message_end for a user message leaves the spinner alone (thinking state kept)", async () => {
	const pi = await openThinking();
	assert.match(pi.ui.workingMessage ?? "", /thinking/i, `precondition: spinner is thinking, got: ${pi.ui.workingMessage}`);

	await pi.emit("message_end", { message: { role: "user" } });
	await tick();
	assert.match(pi.ui.workingMessage ?? "", /thinking/i, `a user message_end must not clear the thinking state, got: ${pi.ui.workingMessage}`);
});

test("message_end for a toolResult message leaves the spinner alone", async () => {
	const pi = await openThinking();
	await pi.emit("message_end", { message: { role: "toolResult" } });
	await tick();
	assert.match(pi.ui.workingMessage ?? "", /thinking/i, `a toolResult message_end must not clear the thinking state, got: ${pi.ui.workingMessage}`);
});

/** Poll until the spinner's 50ms repaint shows the expected state. */
async function waitFor(cond: () => boolean, ms: number): Promise<boolean> {
	const deadline = Date.now() + ms;
	while (Date.now() < deadline) {
		if (cond()) return true;
		await new Promise((r) => setTimeout(r, 60));
	}
	return cond();
}

test("only an assistant message_end settles the thinking state (CC 2s minimum → thought for → clear)", async () => {
	const pi = await openThinking();
	assert.match(pi.ui.workingMessage ?? "", /thinking/i, "precondition: spinner is thinking");

	await pi.emit("message_end", { message: { role: "assistant", content: [] } });
	// CC Spinner.tsx:136-155: the running state shows for at least 2s, then `thought for Ns`
	// shows for 2s, then clears.
	const sawThought = await waitFor(() => /thought for \d+s/.test(pi.ui.workingMessage ?? ""), 3500);
	assert.ok(sawThought, `after an assistant message_end it should switch to past tense thought for, got: ${pi.ui.workingMessage}`);
	const cleared = await waitFor(() => !/thinking|thought/i.test(pi.ui.workingMessage ?? ""), 3500);
	assert.ok(cleared, `after thought for shows for 2s it should clear, got: ${pi.ui.workingMessage}`);
});

test("message_end without message.role does not misfire (ignored as non-assistant)", async () => {
	const pi = await openThinking();
	await pi.emit("message_end", {}); // no message field
	await tick();
	assert.match(pi.ui.workingMessage ?? "", /thinking/i, `a message_end with no role should be ignored, got: ${pi.ui.workingMessage}`);
});
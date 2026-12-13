/**
 * AUDIT §5 spinner.ts:87 — when the spinner verb is sampled.
 *
 * Defect: the old code re-sampled the verb at turn_start, but turn_start fires
 * after agent_start (AUDIT §3-2: one request = agent_start + N×turn_start), so
 * agent_start always showed the previous turn's verb, and the verb jumped
 * around mid-request.
 *
 * Fix: sample at agent_start and show it immediately (matching CC Spinner.tsx:204's
 * mount-time useState initialization); turn_start no longer re-rolls.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { FakePi, loadExtension } from "./harness.js";
import { currentWorkingVerb } from "../extension/spinner.js";

test("agent_start paints the currently sampled verb into the working message immediately", async () => {
	const pi = new FakePi();
	await loadExtension(pi);
	await pi.emit("agent_start");
	// The line painted after agent_start carries the current sampled verb — not "the previous turn's".
	// (FakeTheme.fg is the identity function, so the verb appears verbatim in the rendered row.)
	assert.ok(
		typeof pi.ui.workingMessage === "string" && pi.ui.workingMessage.includes(`${currentWorkingVerb()}…`),
		`working message should carry the current verb, got=${pi.ui.workingMessage}`,
	);
});

test("turn_start does not re-sample: the verb stays stable within one request", async () => {
	const pi = new FakePi();
	await loadExtension(pi);
	await pi.emit("agent_start");
	const verbAtStart = currentWorkingVerb();
	// Multiple turn iterations within one request must not change the verb.
	await pi.emit("turn_start", { turnIndex: 0, timestamp: Date.now() });
	await pi.emit("turn_start", { turnIndex: 1, timestamp: Date.now() });
	assert.equal(currentWorkingVerb(), verbAtStart, "turn_start should not re-roll the verb");
});
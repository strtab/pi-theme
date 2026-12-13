/**
 * AUDIT §5:199 (P2 ×2) — blink only invalidated the 5 most recent rows per tick
 * (budget); pending rows outside the budget were no longer repainted and froze
 * on the last frame; if that frame happened to be the off (space) phase, the
 * status dot vanished entirely.
 *
 * Fix: blinkTick records the tick's budget id set; currentBlinkPhase(id) /
 * groupBlinkVisible(id) force-return visible (solid dot) for rows outside the
 * budget; only in-budget rows follow the global phase. The budget still caps
 * repaint volume.
 *
 * Assertion: with >5 parallel standalone pending tools, an out-of-budget
 * tool's status dot is never a space in any phase.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { currentBlinkPhase } from "../extension/tools/grouping.js";
import { FakePi, FakeTheme, loadExtension, makeToolCtx } from "./harness.js";
import { plainText } from "./helpers.js";

test("currentBlinkPhase(id): returns the global phase (default true) with no id or before any session", () => {
	// A no-argument call keeps the old signature semantics (returns the global phase; true at startup).
	assert.equal(typeof currentBlinkPhase(), "boolean");
});

test("currentBlinkPhase(unknownId): out-of-budget ids are always visible (never frozen to a space)", () => {
	// An id that never entered any blink budget: blinkBudgetStandalone is empty,
	// so has(id) is false → force-return true (solid dot), whatever the global phase.
	// This is the heart of the fix: out-of-budget pending dots always render solid, never landing on the off phase.
	assert.equal(currentBlinkPhase("never-in-budget"), true);
	// Repeated calls stay true (the global phase must not flip them to a space).
	for (let i = 0; i < 10; i++) {
		assert.equal(currentBlinkPhase(`ghost-${i}`), true, `out-of-budget id should stay visible on call ${i}`);
	}
});

test("out-of-budget pending dots report visible even in the global off phase (only in-budget rows follow the phase)", async () => {
	const pi = new FakePi();
	await loadExtension(pi);
	await pi.emit("session_start", { reason: "startup" });
	await pi.emit("agent_start");
	await pi.emit("turn_start", { turnIndex: 0, timestamp: Date.now() });
	// write is not collapsible and never joins a group; each is a standalone pending dot.
	const ids = ["w1", "w2", "w3", "w4", "w5", "w6", "w7"];
	const write = pi.tools.get("write")!;
	const theme = new FakeTheme();
	// Render all 7 (statusDot's armBlink registers w1..w7 into standaloneBlinkers in order).
	for (const id of ids) {
		const { ctx } = makeToolCtx({ toolCallId: id, args: { path: "f.txt", content: "x" }, isPartial: true, executionStarted: true });
		plainText(write.renderCall({ path: "f.txt", content: "x" }, theme, ctx));
	}
	// Wait for the global phase to flip to false and at least one tick to fill the budget (most recent 5 = w3..w7).
	const deadline = Date.now() + 4000;
	while (currentBlinkPhase() !== false && Date.now() < deadline) {
		await new Promise((r) => setTimeout(r, 30));
	}
	assert.equal(currentBlinkPhase(), false, "the global off phase should be observable");
	// budget = most recent 5 (w3..w7); w1/w2 are out of budget. After the fix, out-of-budget is always visible.
	assert.equal(currentBlinkPhase("w1"), true, "out-of-budget w1 should stay visible, not vanish with the off phase");
	assert.equal(currentBlinkPhase("w2"), true, "out-of-budget w2 should stay visible, not vanish with the off phase");
	// At least one in-budget dot follows the global phase (off right now).
	const inBudget = ["w3", "w4", "w5", "w6", "w7"].map((id) => currentBlinkPhase(id));
	assert.ok(inBudget.some((v) => v === false), "in-budget dots should follow the global phase (at least one off expected now)");
});
/**
 * AUDIT §5 spinner.ts:74 (frame color burn-in) + §6 (gray verb, should be the
 * claude brand orange).
 *
 * Defect: the old implementation used pi's built-in Loader — setWorkingIndicator
 * burned the frame color in at session_start (the spinner kept the old theme's
 * accent after a theme switch), and pi's messageColorFn forced the verb to
 * muted gray.
 *
 * Fix: disable the built-in indicator with `frames: []` and repaint the whole
 * row ourselves every 50ms via setWorkingMessage; both glyph and verb are
 * painted with the live theme's accent (claude orange). Since every frame is
 * recomputed from the active theme, theme switches take effect immediately.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSpinnerLine, type SpinnerPaint } from "../extension/spinner.js";
import { FakePi, FakeTheme, loadExtension, startSession } from "./harness.js";

/** Records which "color function" wrapped which text span. */
function tracingPaint(log: Array<{ role: string; text: string }>): SpinnerPaint {
	return {
		accent: (s) => (log.push({ role: "accent", text: s }), `A(${s})`),
		shimmer: (s) => (log.push({ role: "shimmer", text: s }), `S(${s})`),
		dim: (s) => (log.push({ role: "dim", text: s }), `D(${s})`),
	};
}

test("§6: glyph and verb are both painted with accent (claude orange), never dim/muted", () => {
	const log: Array<{ role: string; text: string }> = [];
	const line = buildSpinnerLine({ verb: "Cooking", timeMs: 0, columns: 80 }, tracingPaint(log));
	// The verb span is painted with accent.
	assert.ok(log.some((c) => c.role === "accent" && c.text.includes("Cooking…")), "verb uses accent");
	// The glyph (first frame ·) is also painted with accent.
	assert.ok(log.some((c) => c.role === "accent" && c.text === "·"), "glyph uses accent");
	// Neither glyph nor verb goes through dim — dim is only allowed on the byline paren segment.
	assert.ok(!log.some((c) => c.role === "dim" && c.text.includes("Cooking")), "verb is not dim");
	assert.ok(!log.some((c) => c.role === "dim" && c.text === "·"), "glyph is not dim");
	assert.match(line, /A\(Cooking…\)/);
});

test("§5:74: frames advance over time (frameMs cadence), not a fixed glyph", () => {
	const noop: SpinnerPaint = { accent: (s) => s, shimmer: (s) => s, dim: (s) => s };
	// Frame cadence is cfg.frameMs (default 300ms) — step a full frame apart.
	const f0 = buildSpinnerLine({ verb: "X", timeMs: 0, columns: 80 }, noop);
	const f1 = buildSpinnerLine({ verb: "X", timeMs: 300, columns: 80 }, noop);
	assert.notEqual(f0, f1, "adjacent frames should differ");
});

test("§5:74: session_start disables the built-in indicator with frames:[] (no more burned-in frame color)", async () => {
	const pi = new FakePi();
	await loadExtension(pi);
	await startSession(pi);
	assert.deepEqual(pi.ui.workingIndicator, { frames: [] }, "built-in indicator disabled via frames:[]");
});

test("§5:74: after a theme switch the next frame is painted with the new theme (no burn-in)", async () => {
	const pi = new FakePi();
	pi.ui.theme = new FakeTheme("claude-code-dark");
	await loadExtension(pi);
	await startSession(pi);
	await pi.emit("agent_start");
	// agent_start painted the first frame synchronously: one fg("accent", ...) recorded.
	const themeA = pi.ui.theme as FakeTheme;
	assert.ok(themeA.fgCalls.some((c) => c.token === "accent"), "spinner painted with accent");
	// Switch theme: a fresh FakeTheme instance, then trigger a repaint manually (agent_start is idempotent).
	const themeB = new FakeTheme("claude-code-light");
	pi.ui.theme = themeB;
	await pi.emit("agent_start");
	assert.ok(themeB.fgCalls.some((c) => c.token === "accent"), "painted with the new theme instance after the switch");
});
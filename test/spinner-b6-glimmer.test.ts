/**
 * AUDIT §6 (spinner glimmer sweep) — CC's most recognizable effect, entirely
 * missing from pi.
 *
 * CC SpinnerAnimationRow.tsx:139-147 + GlimmerMessage.tsx:103-141: a shimmer
 * highlight sweeps across the verb right-to-left at 200ms/column driven by the
 * useAnimationFrame(50) clock, wrapping back around once it leaves the screen.
 * The sweep position ±1 column uses the shimmer color, the rest the accent.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { glimmerMessage, buildSpinnerLine, type SpinnerPaint } from "../extension/spinner.js";

const marking: SpinnerPaint = {
	accent: (s) => `A[${s}]`,
	shimmer: (s) => `S[${s}]`,
	dim: (s) => `D[${s}]`,
};

test("sweep position ±1 column uses shimmer, the rest uses accent", () => {
	// glimmerIndex=3, message "Cook…" (5 cols): columns 2..4 (ok…) are shimmer.
	assert.equal(glimmerMessage("Cook…", 3, marking), "A[Co]S[ok…]");
});

test("sweep offscreen: the whole span falls back to accent, no shimmer segment", () => {
	assert.equal(glimmerMessage("Cook…", 15, marking), "A[Cook…]");
	assert.equal(glimmerMessage("Cook…", -5, marking), "A[Cook…]");
});

test("sweeps right-to-left over time: the shimmer segment's column moves left as timeMs grows", () => {
	// Mark with shimmer wrappers and find where the highlight first appears; it moves left over time.
	const paint: SpinnerPaint = { accent: (s) => s, shimmer: (s) => `<${s}>`, dim: (s) => s };
	function shimmerCol(timeMs: number): number {
		const line = buildSpinnerLine({ verb: "Abcdefgh", timeMs, columns: 80 }, paint);
		return line.indexOf("<");
	}
	// The sweep enters the verb from the right (~2200ms lands on the rightmost char),
	// then moves left (~3400ms is further left).
	const early = shimmerCol(2200);
	const later = shimmerCol(3400);
	assert.ok(early > 0, `early sweep should have entered the verb's right side: early=${early}`);
	assert.ok(later > 0 && later < early, `sweep should move right-to-left: early=${early} later=${later}`);
});

test("glimmer changes only coloring, never the visible text", () => {
	const paint: SpinnerPaint = { accent: (s) => s, shimmer: (s) => s, dim: (s) => s };
	const line = buildSpinnerLine({ verb: "Cooking", timeMs: 350, columns: 80 }, paint);
	// The row now ends with a dim byline ((0s · esc to interrupt)); the verb span itself must be intact.
	assert.ok(line.includes("Cooking…"), `visible text should be intact: ${line}`);
});
/**
 * Prompt-processing (prefill) spinner state: the `Processing` verb carries the
 * breathing animation and must not linger into generation (cleared on the
 * first output token).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSpinnerLine, type SpinnerPaint } from "../extension/spinner.js";

const marking: SpinnerPaint = {
  accent: (s) => `A[${s}]`,
  shimmer: (s) => `S[${s}]`,
  dim: (s) => `D[${s}]`,
};

const progress = { total: 2600, cache: 0, processed: 1300, time_ms: 10_000 };

test("progress state: verb is `Processing` painted with the breathing glow, no metrics byline", () => {
  const line = buildSpinnerLine(
    { verb: "Processing", progress, timeMs: 500, columns: 80 },
    marking,
  );
  assert.ok(line.includes("Processing…"), line);
  // The verb is truecolor breathing gray, not the accent/shimmer paints.
  assert.match(line, /\x1b\[38;2;\d+;\d+;\d+mProcessing…\x1b\[39m/);
  // No metrics byline.
  assert.ok(!line.includes("↑"), line);
});

test("breathing animates: the gray value of the verb changes over time", () => {
  const gray = (timeMs: number): string => {
    const line = buildSpinnerLine(
      { verb: "Processing", progress, timeMs, columns: 80 },
      marking,
    );
    return line.match(/\x1b\[38;2;(\d+);/)?.[1] ?? "";
  };
  // 2s sine period: quarter-period apart the value must differ.
  assert.notEqual(gray(0), gray(500));
});

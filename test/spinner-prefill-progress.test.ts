/**
 * Prompt-processing (prefill) spinner state: the random verb keeps its normal
 * glimmer treatment while the byline carries `↑ tokens · pct · processing`
 * with `processing` in the thinking-style breathing glow. The label must not
 * linger into generation (cleared on the first output token).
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

test("progress state: byline is `timer · ↑ tokens · pct · glowing processing`", () => {
  const line = buildSpinnerLine(
    { verb: "Working", progress, timeMs: 500, columns: 80 },
    marking,
  );
  // The random verb keeps its accent/glimmer treatment — no override.
  // Strip ANSI codes and the test's A[/S[/D[ paint markers.
  const plain = line
    .replace(/\x1b\[[0-9;]*m/g, "")
    .replace(/[ASD]\[/g, "")
    .replace(/\]/g, "");
  assert.ok(
    plain.includes("Working… (0s · ↑ 1.3k tokens · 50% · processing)"),
    plain,
  );
  // The `processing` label carries the truecolor breathing glow.
  assert.match(line, /\x1b\[38;2;\d+;\d+;\d+mprocessing\x1b\[39m/);
});

test("breathing animates: the glow gray changes over time", () => {
  const gray = (timeMs: number): string => {
    const line = buildSpinnerLine(
      { verb: "Working", progress, timeMs, columns: 80 },
      marking,
    );
    return line.match(/\x1b\[38;2;(\d+);/)?.[1] ?? "";
  };
  // 2s sine period: quarter-period apart the value must differ.
  assert.notEqual(gray(0), gray(500));
});

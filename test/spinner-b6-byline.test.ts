/**
 * AUDIT §6 spinner status line, re-checked against CC source + v2.1.234 user
 * observations:
 *
 *  - Segment order (SpinnerAnimationRow.tsx:203-215): elapsed · down tokens ·
 *    thinking, with thinking LAST; the normal byline has NO `esc to interrupt`
 *    (that only appears in the teammate branch).
 *  - Thinking states (Spinner.tsx:125-158): in progress `thinking${effortSuffix}`,
 *    after it ends `thought for Ns` (N = last block duration, min 1s); in
 *    v2.1.234 the in-progress copy escalates with duration: thinking →
 *    thinking more → thinking some more → almost done thinking (thresholds
 *    are duration approximations; the local CC snapshot predates this).
 *  - Narrow-width gating (SpinnerAnimationRow.tsx:176-196): thinking is kept
 *    first (degrading to bare `thinking` when it no longer fits), then the
 *    timer, then tokens last; the verb is never shrunk.
 *  - A thinking-only byline renders `(thinking)` (parens in the glow color,
 *    CC:193,210-211).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { stripTerminalSequences } from "@earendil-works/pi-tui";
import {
  buildSpinnerLine,
  formatElapsed,
  formatTokenCount,
  thinkingWording,
  toolPhase,
  type SpinnerPaint,
} from "../extension/spinner.js";
import { FakePi, loadExtension } from "./harness.js";
import { waitFor } from "./helpers.js";
import { currentWorkingVerb } from "../extension/spinner.js";

const plainPaint: SpinnerPaint = {
  accent: (s) => s,
  shimmer: (s) => s,
  dim: (s) => s,
};

/** The in-progress thinking state uses a hardcoded truecolor glow; strip ANSI before asserting. */
function plainLine(state: Parameters<typeof buildSpinnerLine>[0]): string {
  return stripTerminalSequences(buildSpinnerLine(state, plainPaint));
}

test("formatTokenCount: 847 → 847, 1234 → 1.2k, 25600 → 26k, 1000 → 1k", () => {
  assert.equal(formatTokenCount(847), "847");
  assert.equal(formatTokenCount(1234), "1.2k");
  assert.equal(formatTokenCount(25_600), "26k");
  assert.equal(formatTokenCount(1000), "1k");
});

test("formatElapsed: 12s / 1m 5s / 1h 2m 3s", () => {
  assert.equal(formatElapsed(12_000), "12s");
  assert.equal(formatElapsed(65_000), "1m 5s");
  assert.equal(formatElapsed(3_723_000), "1h 2m 3s");
});

test("byline carries timer and tokens, no esc to interrupt (CC's normal branch has none)", () => {
  const line = plainLine({
    verb: "Baking",
    timeMs: 12_000,
    columns: 120,
    tokens: 1234,
  });
  assert.ok(line.includes("Baking…"), `verb should remain: ${line}`);
  assert.ok(line.includes("(12s · ↓ 1.2k tokens)"), `byline shape: ${line}`);
  assert.ok(
    !line.includes("esc to interrupt"),
    `no esc segment expected: ${line}`,
  );
});

test("no token segment when tokens are 0/absent", () => {
  const line = plainLine({ verb: "Baking", timeMs: 5_000, columns: 120 });
  assert.ok(line.includes("(5s)"), `no token segment: ${line}`);
  assert.ok(!line.includes("tokens"), `no token wording expected: ${line}`);
});

test("in-progress thinking sits last in the paren segment, with effort suffix; verb is not displaced", () => {
  const line = plainLine({
    verb: "Pondering",
    timeMs: 12_000,
    columns: 120,
    tokens: 1234,
    thinkingStatus: "thinking",
    effortSuffix: " with high effort",
  });
  assert.ok(line.includes("Pondering…"), `verb should remain: ${line}`);
  assert.ok(
    line.includes("(12s · ↓ 1.2k tokens · thinking with high effort)"),
    `thinking should be the last byline segment: ${line}`,
  );
});

test("finished thinking: thought for Ns (min 1s), same last-segment slot", () => {
  const line = plainLine({
    verb: "Baking",
    timeMs: 6_000,
    columns: 120,
    tokens: 208,
    thinkingStatus: 5_000,
  });
  assert.ok(
    line.includes("(6s · ↓ 208 tokens · thought for 5s)"),
    `CC-observed shape: ${line}`,
  );
  const sub1s = plainLine({
    verb: "Baking",
    timeMs: 6_000,
    columns: 120,
    thinkingStatus: 300,
  });
  assert.ok(
    sub1s.includes("thought for 1s"),
    `under 1s rounds up to 1s (CC Math.max): ${sub1s}`,
  );
});

test("in-progress copy escalates with thinking duration (v2.1.234)", () => {
  assert.equal(thinkingWording(0), "thinking");
  assert.equal(thinkingWording(29_999), "thinking");
  assert.equal(thinkingWording(30_000), "thinking more");
  assert.equal(thinkingWording(60_000), "thinking some more");
  assert.equal(thinkingWording(120_000), "almost done thinking");
  const line = plainLine({
    verb: "Actioning",
    timeMs: 814_000,
    columns: 140,
    tokens: 39_700,
    thinkingStatus: "thinking",
    effortSuffix: " with xhigh effort",
    thinkingElapsedMs: 65_000,
  });
  assert.ok(
    line.includes("· thinking some more with xhigh effort)"),
    `escalated copy joins the last segment: ${line}`,
  );
});

test("narrow-width gating: thinking kept first (may degrade to bare thinking), then timer, tokens last", () => {
  const state = {
    verb: "Contemplating",
    timeMs: 12_000,
    tokens: 1234,
    thinkingStatus: "thinking" as const,
    effortSuffix: " with xhigh effort",
  };
  // Roomy: all segments, thinking closes with effort.
  const full = plainLine({ ...state, columns: 200 });
  assert.ok(
    full.includes("(12s · ↓ 1.2k tokens · thinking with xhigh effort)"),
    full,
  );
  // Narrower: effort suffix no longer fits → bare thinking; tokens dropped first.
  const mid = plainLine({ ...state, columns: 41 });
  assert.ok(
    mid.includes("(12s · thinking)"),
    `41 cols should be 12s + bare thinking: ${mid}`,
  );
  assert.ok(!mid.includes("tokens"), `41 cols should drop tokens: ${mid}`);
  // Narrower still: only thinking left (thinkingOnly → parens contain just thinking).
  const only = plainLine({ ...state, columns: 30 });
  assert.ok(only.includes("(thinking)"), `30 cols thinkingOnly: ${only}`);
  assert.ok(!only.includes("12s"), `30 cols should drop the timer: ${only}`);
  // Without thinking the timer holds on longest.
  const timerOnly = plainLine({
    verb: "Contemplating",
    timeMs: 12_000,
    tokens: 1234,
    columns: 25,
  });
  assert.ok(
    timerOnly.includes("(12s)"),
    `25 cols without thinking should keep the timer: ${timerOnly}`,
  );
  // Extremely narrow: only the verb.
  const bare = plainLine({ ...state, columns: 18 });
  assert.ok(bare.includes("Contemplating…"), `verb is never shrunk: ${bare}`);
  assert.ok(
    !bare.includes("("),
    `extremely narrow should have no byline: ${bare}`,
  );
});

/** After the emit chain completes, wait one macrotask so scheduleRepaint lands. */
async function settleRepaint(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 1));
}

test("integration: byline shows the token count once message_update streams usage.output", async () => {
  const pi = new FakePi();
  await loadExtension(pi);
  await pi.emit("agent_start");
  await pi.emit("message_update", {
    message: { role: "assistant" },
    assistantMessageEvent: {
      type: "text_delta",
      delta: "x",
      partial: { usage: { output: 1234 } },
    },
  });
  // Token changes piggyback on the 50ms spinner loop, not an explicit repaint.
  await waitFor(() => (pi.ui.workingMessage ?? "").includes("tokens"));
  const line = stripTerminalSequences(pi.ui.workingMessage ?? "");
  assert.ok(
    line.includes("↓ 1.2k tokens"),
    `working message should carry the token segment: ${line}`,
  );
  assert.ok(
    !line.includes("esc to interrupt"),
    `no esc segment expected: ${line}`,
  );
});

test("integration: after thinking_start the verb stays and the thinking segment is appended last", async () => {
  const pi = new FakePi();
  await loadExtension(pi);
  await pi.emit("agent_start");
  const verb = currentWorkingVerb();
  await pi.emit("message_update", {
    message: { role: "assistant" },
    assistantMessageEvent: {
      type: "thinking_start",
      contentIndex: 0,
      partial: { usage: { output: 0 } },
    },
  });
  await settleRepaint();
  const line = stripTerminalSequences(pi.ui.workingMessage ?? "");
  assert.ok(
    line.includes(`${verb}…`),
    `verb is not displaced during thinking: ${line}`,
  );
  assert.ok(
    /thinking( with \w+ effort)?\)$/.test(line.trimEnd()),
    `thinking should be the last segment: ${line}`,
  );
});

test("toolPhase: write/edit → Writing, read/grep/find/ls → Reading, Writing wins", () => {
  assert.equal(toolPhase([]), null);
  assert.equal(toolPhase(["bash"]), null);
  assert.equal(toolPhase(["read", "ls"]), "Reading");
  assert.equal(toolPhase(["grep", "find"]), "Reading");
  assert.equal(toolPhase(["write"]), "Writing");
  assert.equal(toolPhase(["edit"]), "Writing");
  assert.equal(
    toolPhase(["read", "edit"]),
    "Writing",
    "Writing wins in a parallel batch",
  );
});

test("integration: verb becomes Reading while a read tool executes, falls back after", async () => {
  const pi = new FakePi();
  await loadExtension(pi);
  await pi.emit("agent_start");
  const baseVerb = currentWorkingVerb();
  await pi.emit("tool_execution_start", {
    toolCallId: "t1",
    toolName: "read",
    args: {},
  });
  await settleRepaint();
  let line = stripTerminalSequences(pi.ui.workingMessage ?? "");
  assert.ok(
    line.includes("Reading…"),
    `should show Reading during read: ${line}`,
  );
  assert.ok(
    !line.includes(`${baseVerb}…`),
    `verb should be displaced: ${line}`,
  );
  await pi.emit("tool_execution_end", {
    toolCallId: "t1",
    toolName: "read",
    result: {},
    isError: false,
  });
  await settleRepaint();
  line = stripTerminalSequences(pi.ui.workingMessage ?? "");
  assert.ok(
    line.includes(`${baseVerb}…`),
    `should fall back to the random verb after: ${line}`,
  );
});

test("integration: verb becomes Writing while a write tool executes", async () => {
  const pi = new FakePi();
  await loadExtension(pi);
  await pi.emit("agent_start");
  await pi.emit("tool_execution_start", {
    toolCallId: "t1",
    toolName: "write",
    args: {},
  });
  await settleRepaint();
  const line = stripTerminalSequences(pi.ui.workingMessage ?? "");
  assert.ok(
    line.includes("Writing…"),
    `should show Writing during write: ${line}`,
  );
});

test("integration: message_end settles tokens, accumulating across messages", async () => {
  const pi = new FakePi();
  await loadExtension(pi);
  await pi.emit("agent_start");
  await pi.emit("message_update", {
    message: { role: "assistant" },
    assistantMessageEvent: {
      type: "text_delta",
      delta: "x",
      partial: { usage: { output: 1000 } },
    },
  });
  await pi.emit("message_end", {
    message: { role: "assistant", usage: { output: 1000, cost: { total: 0 } } },
  });
  await pi.emit("message_update", {
    message: { role: "assistant" },
    assistantMessageEvent: {
      type: "text_delta",
      delta: "y",
      partial: { usage: { output: 500 } },
    },
  });
  await settleRepaint();
  const line = stripTerminalSequences(pi.ui.workingMessage ?? "");
  assert.ok(
    line.includes("↓ 1.5k tokens"),
    `cross-message accumulation 1000+500: ${line}`,
  );
});

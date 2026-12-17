/**
 * Runtime (live) updating of status-line metrics during streaming:
 *  - ↓out must include the in-flight message's estimated tokens, so the
 *    counter ticks up while generating instead of jumping at message_end;
 *  - a token generation speed segment (N.Nt/s) appears while tokens stream
 *    and disappears when idle;
 *  - $cost folds in a catalog-price estimate of the in-flight output tokens.
 *
 * The footer re-renders every TUI frame (the spinner's 50ms loop drives
 * renders during streaming), and the factory reads module-level live stream
 * state at render time, so each render() call sees the current values.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { FakeTheme, loadExtension } from "./harness.js";
import { stripTerminalSequences } from "@earendil-works/pi-tui";

test("status line ticks live during streaming: ↓out, t/s and $cost include in-flight tokens", async () => {
  const pi = await loadExtension();
  // Catalog prices are per million tokens (pi-ai calculateCost).
  pi.model = {
    id: "fake-model",
    name: "Fake Model",
    contextWindow: 128_000,
    cost: { input: 3, output: 30, cacheRead: 0.3, cacheWrite: 3.75 },
  };
  await pi.emit("session_start", { reason: "startup" });

  const factory = pi.ui.footerFactory as any;
  assert.ok(factory, "setFooter should have been called");
  const footerData = {
    getAvailableProviderCount: () => 1,
  };
  const tui = { requestRender: () => {} };
  const theme = new FakeTheme("claude-code-dark");
  const renderLine = () =>
    stripTerminalSequences(factory(tui, theme, footerData).render(200)[0]);

  // Idle: no t/s segment, no ↓out (empty fake session).
  assert.ok(
    !/t\/s/.test(renderLine()),
    `idle footer should have no t/s: ${renderLine()}`,
  );

  // First streaming delta: 400 chars / 4 chars-per-token = 100 tokens.
  await pi.emit("agent_start", {});
  await pi.emit("message_update", {
    assistantMessageEvent: { type: "text_delta", delta: "x".repeat(400) },
  });

  const streaming = renderLine();
  // ↓out includes the in-flight estimate (100 tokens → "↓100").
  assert.match(
    streaming,
    /↓100\b/,
    `↓out should include in-flight tokens: ${streaming}`,
  );
  // t/s with the 0.5s elapsed floor: 100 tokens / 0.5s = 200 t/s.
  assert.match(
    streaming,
    /200\.0t\/s/,
    `a t/s segment should appear while streaming: ${streaming}`,
  );
  // Cost estimate: 100 tokens * 30 / 1e6 = 0.003 → "$0.003".
  assert.match(
    streaming,
    /\$0\.003/,
    `cost should include the in-flight estimate: ${streaming}`,
  );

  // message_end: stream state resets; t/s disappears (the settled message
  // would re-enter the totals via session entries in the real app).
  await pi.emit("message_end", {
    message: { role: "assistant", usage: { output: 100 } },
  });
  const after = renderLine();
  assert.ok(!/t\/s/.test(after), `t/s should disappear when idle: ${after}`);
});

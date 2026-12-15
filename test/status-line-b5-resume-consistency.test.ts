/**
 * Footer rewritten to pi's built-in single stats line (no pwd line, per the
 * 2026-09-22 rework): usage totals are recomputed per render from
 * sessionManager.getEntries(), so a resumed session shows the whole history
 * (cost/tokens) without any resume-time seeding.
 *
 * Assertions:
 *  1. The render is a single line (single-line footer, no pwd/branch row).
 *  2. Resumed history usage counts: $0.420, up/down/R, CH hit rate.
 *  3. No cwd leak (footer contains no paths).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { FakePi, FakeTheme } from "./harness.js";
import { registerStatusLine } from "../extension/status-line.js";
import { registerSpinner } from "../extension/spinner.js";
import { stripTerminalSequences } from "@earendil-works/pi-tui";

function makeFooter(pi: FakePi, width = 200, theme = new FakeTheme("claude-code-dark")): string {
	const factory = pi.ui.footerFactory as any;
	assert.ok(factory, "setFooter should have been called");
	const footerData = {
		onBranchChange: () => () => {},
		getGitBranch: () => undefined,
		getExtensionStatuses: () => new Map(),
		getAvailableProviderCount: () => 1,
	};
	const footer = factory({ requestRender: () => {} }, theme, footerData);
	const lines = footer.render(width) as string[];
	assert.equal(lines.length, 1, `footer should render one line, got ${lines.length}`);
	return stripTerminalSequences(lines[0]!);
}

test("resumed history usage counts in the stats segment (cost/up/down/R/CH), single line", async () => {
	const pi = new FakePi();
	pi.model = { id: "fake-model", name: "Fake Model", reasoning: true, contextWindow: 200000 };
	const usage = { input: 1000, output: 218, cacheRead: 7500, cacheWrite: 500, cost: { total: 0.42 } };
	const entries = [
		{ type: "message", id: "e1", parentId: null, timestamp: "2026-01-01T00:00:00.000Z", message: { role: "user", content: "hi" } },
		{ type: "message", id: "e2", parentId: "e1", timestamp: "2026-01-01T00:00:01.000Z", message: { role: "assistant", content: [], usage } },
		{ type: "message", id: "e3", parentId: "e2", timestamp: "2026-01-01T00:00:02.000Z", message: { role: "user", content: "again" } },
	];
	pi.sessionManager = {
		...pi.sessionManager,
		getEntries: () => entries as any,
	} as any;
	const ctxUsage = { tokens: 12345, contextWindow: 200000, percent: 6.17 };

	registerStatusLine(pi);
	// Override ctx with getContextUsage (FakePi.ctx returns undefined by default).
	const origCtx = pi.ctx.bind(pi);
	(pi as any).ctx = () => ({ ...origCtx(), getContextUsage: () => ctxUsage });
	await pi.emit("session_start", { reason: "resume" });

	const line = makeFooter(pi);
	assert.match(line, /\$0\.420/, `cost should include history $0.420, got: ${line}`);
	// formatTokens threshold: 1000 -> "1.0k" (below 10000 uses x.xk).
	assert.match(line, /↑1\.0k/, `input tokens segment, got: ${line}`);
	assert.match(line, /↓218/, `output tokens segment, got: ${line}`);
	assert.match(line, /R7\.5k/, `cacheRead segment, got: ${line}`);
	// CH = cacheRead/(input+cacheRead+cacheWrite)*100 = 7500/9000*100 = 83.3.
	assert.match(line, /CH83\.3%/, `cache hit-rate segment, got: ${line}`);
	assert.match(line, /6\.2%\/200k/, `context segment, got: ${line}`);
	assert.match(line, /fake-model medium/, `model + thinking segment, got: ${line}`);
	assert.doesNotMatch(line, /\/home\/|\/srv\/|cwd/, `footer should not contain paths, got: ${line}`);
});

test("fresh session (no history) has only the context segment", async () => {
	const pi = new FakePi();
	registerStatusLine(pi);
	await pi.emit("session_start", { reason: "startup" });
	const line = makeFooter(pi);
	assert.doesNotMatch(line, /\$|↑|↓|CH/, `no usage segment without history, got: ${line}`);
	assert.match(line, /fake-model/, `model name should appear, got: ${line}`);
});

test("unknown percent (just compacted) shows ?/window in the context segment", async () => {
	const pi = new FakePi();
	registerStatusLine(pi);
	const origCtx = pi.ctx.bind(pi);
	(pi as any).ctx = () => ({ ...origCtx(), getContextUsage: () => ({ tokens: null, contextWindow: 200000, percent: null }) });
	await pi.emit("session_start", { reason: "resume" });
	const line = makeFooter(pi);
	assert.match(line, /\?\/200k/, `unknown percent should show ?/200k, got: ${line}`);
});

test("multiple providers add a (provider) prefix on the right, narrow width falls back", async () => {
	const pi = new FakePi();
	pi.model = { id: "fake-model", name: "Fake Model", provider: "anthropic", reasoning: false, contextWindow: 200000 };
	registerStatusLine(pi);
	await pi.emit("session_start", { reason: "startup" });
	const factory = pi.ui.footerFactory as any;
	const footerData = {
		onBranchChange: () => () => {},
		getGitBranch: () => undefined,
		getExtensionStatuses: () => new Map(),
		getAvailableProviderCount: () => 3,
	};
	const footer = factory({ requestRender: () => {} }, new FakeTheme("claude-code-dark"), footerData);
	const wide = stripTerminalSequences((footer.render(200) as string[])[0]!);
	assert.match(wide, /\(anthropic\) fake-model/, `wide width should carry the provider prefix, got: ${wide}`);
	// Very narrow width: statsLeft already exceeds it, the right side is cut off, but no crash.
	const narrow = stripTerminalSequences((footer.render(10) as string[])[0]!);
	assert.ok(narrow.length <= 10, `narrow width should truncate, got: ${narrow}`);
});

test("context percent ticks up during streaming with the live token estimate", async () => {
	const pi = new FakePi();
	pi.model = { id: "fake-model", name: "Fake Model", reasoning: false, contextWindow: 200000 };
	registerStatusLine(pi);
	registerSpinner(pi);
	const origCtx = pi.ctx.bind(pi);
	(pi as any).ctx = () => ({ ...origCtx(), getContextUsage: () => ({ tokens: 100000, contextWindow: 200000, percent: 50 }) });
	await pi.emit("session_start", { reason: "startup" });
	assert.match(makeFooter(pi), /50\.0%\/200k/, `idle footer shows settled percent`);

	// 4000 streamed chars ~ 1000 tokens -> 101k/200k = 50.5%.
	await pi.emit("agent_start");
	await pi.emit("message_update", { assistantMessageEvent: { type: "text_delta", delta: "x".repeat(4000) } });
	assert.match(makeFooter(pi), /50\.5%\/200k/, `streaming footer should include the live estimate`);

	await pi.emit("message_end", { message: { role: "assistant", content: [] } });
	await pi.emit("agent_settled");
	assert.match(makeFooter(pi), /50\.0%\/200k/, `settled footer drops the stream estimate`);
});

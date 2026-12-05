/**
 * Footer rewritten to pi's built-in single stats line (no pwd line, per the
 * 2026-09-22 rework): usage totals are recomputed per render from
 * sessionManager.getEntries(), so a resumed session shows the whole history
 * (cost/tokens) without any resume-time seeding.
 *
 * 断言：
 *  1. 渲染结果只有一行（单行 footer，无 pwd/branch 行）。
 *  2. resume 后历史 usage 计入：$0.420、↑/↓/R、CH 命中率。
 *  3. 不泄漏 cwd（footer 不含路径）。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { FakePi, FakeTheme } from "./harness.js";
import { registerStatusLine } from "../extension/status-line.js";
import { stripTerminalSequences } from "@earendil-works/pi-tui";

function makeFooter(pi: FakePi, width = 200, theme = new FakeTheme("claude-code-dark")): string {
	const factory = pi.ui.footerFactory as any;
	assert.ok(factory, "setFooter 应已被调用");
	const footerData = {
		onBranchChange: () => () => {},
		getGitBranch: () => undefined,
		getExtensionStatuses: () => new Map(),
		getAvailableProviderCount: () => 1,
	};
	const footer = factory({ requestRender: () => {} }, theme, footerData);
	const lines = footer.render(width) as string[];
	assert.equal(lines.length, 1, `footer 应只渲染一行，实际 ${lines.length} 行`);
	return stripTerminalSequences(lines[0]!);
}

test("resume 后历史 usage 计入 stats 段（cost/↑/↓/R/CH），单行渲染", async () => {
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
	// 用带 getContextUsage 的 ctx 覆盖（FakePi.ctx 默认返回 undefined）。
	const origCtx = pi.ctx.bind(pi);
	(pi as any).ctx = () => ({ ...origCtx(), getContextUsage: () => ctxUsage });
	await pi.emit("session_start", { reason: "resume" });

	const line = makeFooter(pi);
	assert.match(line, /\$0\.420/, `cost 应含历史 $0.420，实际: ${line}`);
	// formatTokens 阈值：1000 -> "1.0k"（<10000 走 x.xk）。
	assert.match(line, /↑1\.0k/, `输入 tokens 段，实际: ${line}`);
	assert.match(line, /↓218/, `输出 tokens 段，实际: ${line}`);
	assert.match(line, /R7\.5k/, `cacheRead 段，实际: ${line}`);
	// CH = cacheRead/(input+cacheRead+cacheWrite)*100 = 7500/9000*100 = 83.3。
	assert.match(line, /CH83\.3%/, `cache 命中率段，实际: ${line}`);
	assert.match(line, /6\.2%\/200k \(auto\)/, `context 段，实际: ${line}`);
	assert.match(line, /fake-model • medium/, `模型 + thinking 段，实际: ${line}`);
	assert.doesNotMatch(line, /\/home\/|\/srv\/|cwd/, `footer 不应含路径，实际: ${line}`);
});

test("全新会话（无历史）只有 context 段", async () => {
	const pi = new FakePi();
	registerStatusLine(pi);
	await pi.emit("session_start", { reason: "startup" });
	const line = makeFooter(pi);
	assert.doesNotMatch(line, /\$|↑|↓|CH/, `无历史时不应出现 usage 段，实际: ${line}`);
	assert.match(line, /fake-model/, `模型名应出现，实际: ${line}`);
});

test("percent 未知（刚 compact 过）时 context 段显示 ?/窗口", async () => {
	const pi = new FakePi();
	registerStatusLine(pi);
	const origCtx = pi.ctx.bind(pi);
	(pi as any).ctx = () => ({ ...origCtx(), getContextUsage: () => ({ tokens: null, contextWindow: 200000, percent: null }) });
	await pi.emit("session_start", { reason: "resume" });
	const line = makeFooter(pi);
	assert.match(line, /\?\/200k \(auto\)/, `未知 percent 应显示 ?/200k，实际: ${line}`);
});

test("多 provider 时右侧带 (provider) 前缀，窄宽度回落", async () => {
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
	assert.match(wide, /\(anthropic\) fake-model/, `宽宽度应带 provider 前缀，实际: ${wide}`);
	// 极窄宽度：statsLeft 已超宽度，右侧被截掉，但不应崩溃。
	const narrow = stripTerminalSequences((footer.render(10) as string[])[0]!);
	assert.ok(narrow.length <= 10, `窄宽度应截断，实际: ${narrow}`);
});
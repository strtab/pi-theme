/**
 * CC 折叠 thinking 无痕。
 *
 * pi 1.10 的隐藏分支: hidden run + 空 hidden label → continue(assistant-message.js
 * hidden && !label.trim() → continue),transcript 里 0 行、无间距。展开分支走
 * Markdown + transformers,无 thinking transformer 时正文原样渲染。
 *
 * 本测试确认:全扩展 loadExtension 后不再注册任何 markdown transformer(旧的
 * thinking.ts 折叠方案已删),折叠完全交给 pi 自己的 hideThinkingBlock + 空 label。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { FakePi, loadExtension } from "./harness.js";

test("无 markdown transformer 注册(thinking.ts 折叠方案已删)", async () => {
	const pi = new FakePi();
	await loadExtension(pi);
	assert.equal(pi.markdownTransformers.length, 0, `预期 0 个 transformer,实际: ${pi.markdownTransformers.length}`);
});

test("无 alt+t 扩展快捷键(ctrl+t 是 pi 自带的 hideThinkingBlock toggle)", async () => {
	const pi = new FakePi();
	await loadExtension(pi);
	assert.equal(pi.shortcuts.get("alt+t"), undefined, "不应再注册 alt+t");
});

test("折叠标签为空——CC 折叠 thinking 在 transcript 无独立行", async () => {
	const pi = new FakePi();
	await loadExtension(pi);
	await pi.emit("session_start", { reason: "startup" });
	assert.equal(
		pi.ui.hiddenThinkingLabel,
		"",
		`折叠标签应为空串(覆盖 pi 默认 "Thinking..."),实际: ${JSON.stringify(pi.ui.hiddenThinkingLabel)}`,
	);
});

test("turn_start 维持空标签不变", async () => {
	const pi = new FakePi();
	await loadExtension(pi);
	await pi.emit("session_start", { reason: "startup" });
	await pi.emit("turn_start");
	assert.equal(pi.ui.hiddenThinkingLabel, "", `turn_start 后仍应是空标签,实际: ${JSON.stringify(pi.ui.hiddenThinkingLabel)}`);
});
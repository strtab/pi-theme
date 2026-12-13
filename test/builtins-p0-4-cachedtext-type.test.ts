/**
 * AUDIT §2 P0-4 — builtins.ts:750 / :270 cachedText/makeText type crash.
 *
 * Ctrl+O-expanding the write new-file result row goes through the DiffCardComponent branch
 * (expanded=true); collapsing again (expanded=false) leaves c.lastComponent as the
 * previous DiffCardComponent, and cachedText does (last as CachedTextComponent).setText(...)
 * with no type check → TypeError, so the result row degrades to pi's fallback raw text.
 *
 * After the fix: cachedText/makeText validate with instanceof; on a type mismatch they build a fresh component instead of throwing.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadExtension, FakePi, FakeTheme, startSession } from "./harness.js";
import { plainText } from "./helpers.js";

test("write new file: expand -> collapse does not throw TypeError (cachedText type check)", async () => {
	const pi = new FakePi();
	await loadExtension(pi);
	await startSession(pi);
	const write = pi.tools.get("write");
assert.ok(write, "write tool is registered");

	const theme = new FakeTheme("claude-code-dark");
	const content = "const a = 1;\nconst b = 2;\nconst c = 3;\n";
	const args = { path: "/tmp/p0-4-new.ts", content };
	const result = { content: [{ type: "text", text: "" }] };
	const mkCtx = (expanded: boolean, lastComponent: unknown): any => ({
		state: {}, lastComponent, invalidate: () => {}, toolCallId: "call-p0-4",
		cwd: process.cwd(), executionStarted: true, argsComplete: true, isPartial: false,
		expanded, isError: false, args,
	});

// 1) Collapsed render (new-file preview branch, CachedTextComponent).
	const collapsed1 = write.renderResult(result, { expanded: false, isPartial: false }, theme, mkCtx(false, undefined));
// 2) Expanded render (DiffCardComponent branch).
	const expanded = write.renderResult(result, { expanded: true, isPartial: false }, theme, mkCtx(true, collapsed1));
// 3) Collapse again: lastComponent is now DiffCardComponent — this threw TypeError before the fix.
	let collapsed2: unknown;
	assert.doesNotThrow(() => {
		collapsed2 = write.renderResult(result, { expanded: false, isPartial: false }, theme, mkCtx(false, expanded));
}, "cachedText should not throw when last is a DiffCardComponent");

// The rendered output is still the normal "Wrote N lines" result row, not a crash.
	const text = plainText(collapsed2, 100);
assert.match(text, /Wrote\s+3\s+lines to/, `after collapse the result row should render normally, got:\n${text}`);
});

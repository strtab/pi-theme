/**
 * AUDIT §5 ×1 P1 builtins.ts:403 — forward promptSnippet/promptGuidelines when overriding built-in tools.
 *
 * Before the fix the extension only forwarded description/parameters, so the
 * Available-tools snippets and Guidelines for read/bash/edit/write/grep/find/ls
 * all vanished from the system prompt. Now every tool forwards both fields from pi's create*ToolDefinition result.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadExtension } from "./harness.js";

test("all 7 built-in tools forward promptSnippet (matching the pi builtin)", async () => {
	const pi = await loadExtension();
	for (const name of ["read", "bash", "edit", "write", "grep", "find", "ls"]) {
		const tool = pi.tools.get(name)!;
assert.equal(typeof tool.promptSnippet, "string", `${name} should have promptSnippet`);
assert.ok(tool.promptSnippet.length > 0, `${name} promptSnippet is non-empty`);
	}
});

test("read/edit/write/bash forward promptGuidelines arrays (grep/find/ls have none in pi)", async () => {
	const pi = await loadExtension();
// Only read/edit/write/bash define promptGuidelines in pi (grep/find/ls do not).
	for (const name of ["read", "edit", "write", "bash"]) {
		const tool = pi.tools.get(name)!;
assert.ok(Array.isArray(tool.promptGuidelines), `${name} promptGuidelines should be an array, got ${typeof tool.promptGuidelines}`);
assert.ok(tool.promptGuidelines.length > 0, `${name} promptGuidelines is non-empty`);
	}
// grep/find/ls should forward undefined as-is (pi never defines it).
	for (const name of ["grep", "find", "ls"]) {
		const tool = pi.tools.get(name)!;
assert.equal(tool.promptGuidelines, undefined, `${name} promptGuidelines should be undefined`);
	}
});

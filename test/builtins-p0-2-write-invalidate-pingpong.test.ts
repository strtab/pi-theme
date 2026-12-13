/**
 * AUDIT §2 P0-2 — builtins.ts:745 write invalidate ping-pong for new files.
 *
 * Mechanism: the new-file write's renderResult re-arms warmHighlightCache().then(invalidate)
 * on every render. In real pi c.invalidate() → updateDisplay() → renderResult is
 * called again (tool-execution.js:182-184, 257), arming another .then → microtask →
 *
 * Key to reproducing: pre-warm the (code, lang, theme) used below into highlightCache
 * so warmHighlightCache inside renderResult is a CACHE HIT returning an already-resolved
 * promise; .then(invalidate) then fires on the very next microtask. This test wires the
 * fake ctx.invalidate to "call renderResult again" (replicating pi) and caps iterations:
 *   - Before the fix: every re-render re-arms .then → infinite self-feeding → hits the cap → assertion fails.
 *   - After the fix: the _wwkDone guard stops the second render from re-arming → converges to very few renders.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadExtension, FakePi, FakeTheme, startSession } from "./harness.js";
import { tick } from "./helpers.js";
import { warmHighlightCache } from "../extension/tools/diff.js";

test("write new file: renderResult does not create an infinite invalidate self-feeding loop", async () => {
	const pi = new FakePi();
	await loadExtension(pi);
	await startSession(pi);
	const write = pi.tools.get("write");
assert.ok(write, "write tool is registered");

	const theme = new FakeTheme("claude-code-dark");
	const content = "const a = 1;\nconst b = 2;\n";
	const args = { path: "/tmp/brand-new-file.ts", content };
// Same pre-warm key as inside renderResult: first 10 lines, typescript, github-dark.
	const shown = content.slice(0, -1).split("\n").slice(0, 10).join("\n");
	await warmHighlightCache(shown, "typescript", "github-dark");

	const state: Record<string, unknown> = {};
	let renders = 0;
	const CAP = 100;
	let lastComponent: unknown = undefined;
	const result = { content: [{ type: "text", text: "" }] };

	const doRender = (): void => {
		renders += 1;
if (renders > CAP) return; // cap: keep the pre-fix infinite recursion from hanging the process
		const ctx: any = {
			state,
			lastComponent,
invalidate: () => doRender(), // replicate pi: invalidate reruns renderResult
			toolCallId: "call-write-1",
			cwd: process.cwd(),
			executionStarted: true,
			argsComplete: true,
			isPartial: false,
			expanded: false,
			isError: false,
			args,
		};
		lastComponent = write.renderResult(result, { expanded: false, isPartial: false }, theme, ctx);
	};

	doRender();
	for (let i = 0; i < 20; i += 1) await tick();

assert.ok(renders <= CAP, `renderResult self-feeding out of control: ran ${renders} times (hit cap ${CAP})`);
assert.ok(renders <= 5, `expected convergence to very few renders, got ${renders}`);
});

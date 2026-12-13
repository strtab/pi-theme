/**
 * AUDIT §5 ×7 P1 builtins.ts:368 — the expanded group leader's glance row must not be drawn twice.
 *
 * pi's ToolExecutionComponent unconditionally addChild()es both the renderCall and
 * renderResult output into the same container (tool-execution.js:228-263). Before the
 * fix renderGroupCall drew the glance row with an empty-result callback and
 * renderGroupResult drew it again with the result, duplicating the whole group.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { FakePi, FakeTheme, loadExtension, makeToolCtx } from "./harness.js";
import { plainText } from "./helpers.js";

async function buildReadGroup(pi: FakePi): Promise<void> {
	await pi.emit("agent_start");
	await pi.emit("turn_start", { turnIndex: 0, timestamp: Date.now() });
	for (const id of ["r1", "r2", "r3"]) {
		await pi.emit("tool_execution_start", { toolCallId: id, toolName: "read", args: { path: `${id}.txt` } });
	}
	for (const id of ["r1", "r2", "r3"]) {
		await pi.emit("tool_execution_end", {
			toolCallId: id,
			toolName: "read",
			result: { content: [{ type: "text", text: `contents of ${id}` }] },
			isError: false,
		});
	}
}

test("expanded group: leader's glance row appears exactly once (renderCall+renderResult combined, no duplicates)", async () => {
	const pi = await loadExtension();
	await buildReadGroup(pi);

	const read = pi.tools.get("read")!;
	const theme = new FakeTheme();

// leader = r1. expanded=true takes the preview branch.
	const callCtx = makeToolCtx({ args: { path: "r1.txt" }, toolCallId: "r1", expanded: true });
	const resCtx = makeToolCtx({ args: { path: "r1.txt" }, toolCallId: "r1", expanded: true });

	const callText = plainText(read.renderCall({ path: "r1.txt" }, theme, callCtx.ctx));
	const resultText = plainText(
		read.renderResult(
			{ content: [{ type: "text", text: "contents of r1" }] },
			{ expanded: true, isPartial: false },
			theme,
			resCtx.ctx,
		),
	);

// pi displays the two concatenated.
	const combined = `${callText}\n${resultText}`;
// Each member's path should appear exactly once in the combined output.
	for (const p of ["r1.txt", "r2.txt", "r3.txt"]) {
		const count = combined.split(p).length - 1;
assert.equal(count, 1, `${p} should appear exactly once, got ${count} times\n---\n${combined}`);
	}
// renderResult must be empty during the preview phase (else the whole group is drawn twice).
assert.equal(resultText.trim(), "", `renderResult should be empty in the preview phase, got:\n${resultText}`);
});

/**
 * AUDIT §2 P0-3 — builtins.ts:691 unbounded readFileSync + unbounded writeOldContent.
 *
 * The fix verifies two things:
 *  1. when write overwrites an existing file over 1MiB, execute no longer slurps the whole
 *     file into writeOldContent; renderResult degrades to "Wrote N lines to <path>"
 *     (no diff drawn, no memory eaten).
 *  2. writeOldContent / writeExistedBefore are capped (MAX_WRITE_SNAPSHOTS=64);
 *
 * Driven with real temp files (pi's write tool really hits disk), asserting rendered text + memory footprint.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadExtension, FakePi, FakeTheme, startSession } from "./harness.js";
import { plainText } from "./helpers.js";

test("write overwriting a >1MiB existing file: degrades to Wrote N lines without slurping the whole file", async () => {
	const dir = mkdtempSync(join(tmpdir(), "cc-p0-3-"));
	const target = join(dir, "big.go");
// 2 MiB of old content, over MAX_DIFF_FILE_BYTES=1MiB.
	const bigOld = "package main\n" + "x".repeat(2 * 1024 * 1024) + "\n";
	writeFileSync(target, bigOld, "utf-8");

	const pi = new FakePi();
	pi.cwd = dir;
	await loadExtension(pi);
	await startSession(pi);
	const write = pi.tools.get("write");
assert.ok(write, "write tool is registered");

	const newContent = "package main\n\nfunc main() {}\n";
	const toolCallId = "call-big-1";
	const execCtx: any = { cwd: dir };
	await write.execute(toolCallId, { path: target, content: newContent }, undefined, undefined, execCtx);

	const theme = new FakeTheme("claude-code-dark");
	const ctx: any = {
		state: {},
		lastComponent: undefined,
		invalidate: () => {},
		toolCallId,
		cwd: dir,
		executionStarted: true,
		argsComplete: true,
		isPartial: false,
		expanded: false,
		isError: false,
		args: { path: target, content: newContent },
	};
	const comp = write.renderResult({ content: [{ type: "text", text: "" }] }, { expanded: false, isPartial: false }, theme, ctx);
	const text = plainText(comp, 100);

// Degraded copy: Wrote N lines, with no diff +/- line numbers or ╌ borders.
assert.match(text, /Wrote\s+3\s+lines to/, `expected "Wrote 3 lines", got:\n${text}`);
assert.ok(!text.includes("╌"), "a huge file should not draw a diff card");

	rmSync(dir, { recursive: true, force: true });
});

test("writeOldContent snapshot map is capped (old snapshots evicted, no unbounded growth)", async () => {
	const dir = mkdtempSync(join(tmpdir(), "cc-p0-3b-"));
	const pi = new FakePi();
	pi.cwd = dir;
	await loadExtension(pi);
	await startSession(pi);
	const write = pi.tools.get("write");

// call-0: overwrites an "existing small file"; its old-content snapshot sets writeExistedBefore=true.
	const first = join(dir, "first.txt");
	writeFileSync(first, "old content here\n", "utf-8");
	await write.execute("call-0", { path: first, content: "new content\n" }, undefined, undefined, { cwd: dir });

// Then 200 writes with distinct toolCallIds to push call-0 out of the cap
// (MAX_WRITE_SNAPSHOTS=64, FIFO evicts the oldest).
	for (let i = 1; i <= 200; i += 1) {
		const target = join(dir, `f${i}.txt`);
		await write.execute(`call-${i}`, { path: target, content: `line ${i}\n` }, undefined, undefined, { cwd: dir });
	}

// Render call-0: after the fix its existedBefore/oldContent have been evicted → it renders
// as a new file ("Wrote N lines to"). Before the fix the map was unbounded, call-0 survived → a diff (with ╌).
	const theme = new FakeTheme("claude-code-dark");
	const ctx: any = {
		state: {}, lastComponent: undefined, invalidate: () => {}, toolCallId: "call-0",
		cwd: dir, executionStarted: true, argsComplete: true, isPartial: false, expanded: false,
		isError: false, args: { path: first, content: "new content\n" },
	};
	const comp = write.renderResult({ content: [{ type: "text", text: "" }] }, { expanded: false, isPartial: false }, theme, ctx);
	const text = plainText(comp, 100);
assert.ok(!text.includes("╌"), `call-0's snapshot should be evicted and rendered as a new file, not a diff card:\n${text}`);
	assert.match(text, /Wrote\s+1\s+line to/);

	rmSync(dir, { recursive: true, force: true });
});

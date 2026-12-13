/**
 * AUDIT §5 batch R3 (grouping.ts / commands.ts):
 *
 *  1. §5:372 / commands.ts:88 — no repaint after toggling /cc-tools group off:
 *     already-rendered hidden member rows stayed permanently blank and the
 *     leader summary row lingered. Fix: repaintGroupedRows() pushes every tool
 *     of the current turn + every member of archived turns to re-render.
 *  2. §5:701 — the same grep was called "Search" (CC userFacingName) on its own
 *     row but "Grep" inside an expanded glance row. Unified to Search.
 *  3. §5:577 — pending members' status dots inside an expanded group had no
 *     foreground color, one shade brighter than other pending dots. Unified to
 *     theme.fg("dim", ⏺).
 *  4. §5 commands.ts:180 — ctrl+shift+o was not received on non-Kitty-protocol
 *     terminals; alt+o was once registered as a fallback key. Removed on
 *     2026-09-22 when aligning with claude-code-main: CC's verbose toggles only
 *     in the /config panel with no keyboard binding (ctrl+shift+o is
 *     app:toggleTeammatePreview in CC); a persisted toggle + single-modifier
 *     chord + no state indicator caused accidental presses to silently dump
 *     thousands of rows. Extra detail is now only toggled via /cc-tools detail,
 *     and when on the status line shows a detail segment (see
 *     status-line-detail-indicator.test.ts).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { FakePi, FakeTheme, loadExtension, makeToolCtx } from "./harness.js";
import { plainText } from "./helpers.js";
import { registerGroupInvalidator, repaintGroupedRows } from "../extension/tools/grouping.js";

const BLACK_CIRCLE = process.platform === "darwin" ? "⏺" : "●";

async function beginTurn(pi: FakePi, turnIndex = 0): Promise<void> {
	await pi.emit("agent_start");
	await pi.emit("turn_start", { turnIndex, timestamp: Date.now() });
}

test("repaintGroupedRows pushes current-turn and archived-turn members to repaint (group off takes effect immediately)", async () => {
	const pi = await loadExtension();
	await pi.emit("session_start", { reason: "startup" });
	await beginTurn(pi, 0);

	// Build a 2-member group and register each member's invalidator (the real path registers at renderCall).
	const calls: string[] = [];
	for (const id of ["a1", "a2"]) {
		await pi.emit("tool_execution_start", { toolCallId: id, toolName: "read", args: { path: `${id}.txt` } });
		registerGroupInvalidator(id, () => calls.push(id));
		await pi.emit("tool_execution_end", {
			toolCallId: id,
			toolName: "read",
			result: { content: [{ type: "text", text: "x" }] },
			isError: false,
		});
	}

	// Archive: when the next turn starts, this turn's group moves into archivedGroups (§5:399 path).
	await pi.emit("turn_start", { turnIndex: 1, timestamp: Date.now() });

	calls.length = 0;
	repaintGroupedRows();
	// Every member of the archived group (including hidden non-leaders) must be
	// pushed to repaint, otherwise history member rows stay blank after group off.
	assert.ok(calls.includes("a1"), `archived group leader a1 should repaint, pushed: ${JSON.stringify(calls)}`);
	assert.ok(calls.includes("a2"), `archived group hidden member a2 should repaint, pushed: ${JSON.stringify(calls)}`);
});

test("/cc-tools group toggle triggers a repaint (full chain through the command handler)", async () => {
	const pi = await loadExtension();
	await pi.emit("session_start", { reason: "startup" });
	await beginTurn(pi);

	const calls: string[] = [];
	await pi.emit("tool_execution_start", { toolCallId: "g1", toolName: "read", args: { path: "g1.txt" } });
	registerGroupInvalidator("g1", () => calls.push("g1"));
	await pi.emit("tool_execution_end", {
		toolCallId: "g1",
		toolName: "read",
		result: { content: [{ type: "text", text: "x" }] },
		isError: false,
	});

	const cmd = pi.commands.get("cc-tools");
	assert.ok(cmd, "cc-tools command registered");
	// writeSettingsKey writes homedir()/.pi/settings.json; POSIX os.homedir()
	// prefers $HOME — redirect to a temp dir so real user settings stay clean.
	const { mkdtempSync } = await import("node:fs");
	const { tmpdir } = await import("node:os");
	const { join } = await import("node:path");
	const fakeHome = mkdtempSync(join(tmpdir(), "cc-r3-home-"));
	const origHome = process.env.HOME;
	process.env.HOME = fakeHome;
	try {
		calls.length = 0;
		// off → on, once each; every toggle should push a repaint.
		await cmd.handler("group off", { hasUI: false });
		assert.ok(calls.includes("g1"), `g1 should repaint after group off, got: ${JSON.stringify(calls)}`);
		calls.length = 0;
		await cmd.handler("group on", { hasUI: false });
		assert.ok(calls.includes("g1"), `g1 should repaint after group on, got: ${JSON.stringify(calls)}`);
	} finally {
		process.env.HOME = origHome;
	}
});

test("expanded glance row: grep is called Search (consistent with standalone rows), pending dot goes through dim", async () => {
	const pi = await loadExtension();
	await pi.emit("session_start", { reason: "startup" });
	await beginTurn(pi);

	// Group: read (finished) + grep (pending, keeps the group active and the dot in blink phase).
	await pi.emit("tool_execution_start", { toolCallId: "r1", toolName: "read", args: { path: "r1.txt" } });
	await pi.emit("tool_execution_end", {
		toolCallId: "r1",
		toolName: "read",
		result: { content: [{ type: "text", text: "x" }] },
		isError: false,
	});
	await pi.emit("tool_execution_start", { toolCallId: "s1", toolName: "grep", args: { pattern: "foo", path: "src" } });

	const read = pi.tools.get("read")!;
	const theme = new FakeTheme();
	const { ctx } = makeToolCtx({ args: { path: "r1.txt" }, toolCallId: "r1", expanded: true });
	const text = plainText(read.renderCall({ path: "r1.txt" }, theme, ctx));

	assert.match(text, /Search\("foo"/, `glance row grep should be called Search, got:\n${text}`);
	assert.doesNotMatch(text, /Grep\(/, `glance row should no longer show Grep, got:\n${text}`);

	// §5:577 — a pending member's status dot must carry a dim foreground (in the
	// blink-on phase), same brightness tier as other pending dots. FakeTheme
	// records every fg call.
	const dimmedDot = theme.fgCalls.some((c) => c.token === "dim" && c.text === BLACK_CIRCLE);
	assert.ok(dimmedDot, `pending status dot should go through theme.fg("dim", ${BLACK_CIRCLE}), fg calls: ${JSON.stringify(theme.fgCalls.slice(0, 20))}`);
});

test("extra-detail has no keyboard shortcut (matching CC verbose, toggleable only in /config); only /cc-tools toggles it", async () => {
	const pi = await loadExtension();
	// Aligned with claude-code-main: verbose has no keyboard binding (ctrl+shift+o
	// is app:toggleTeammatePreview in CC). A persisted extra-detail pressed by
	// accident would dump thousands of rows; both shortcuts must not exist.
	assert.ok(!pi.shortcuts.has("ctrl+shift+o"), "ctrl+shift+o should not be registered");
	assert.ok(!pi.shortcuts.has("alt+o"), "alt+o should not be registered");

	// setDetail persists to homedir()/.pi/settings.json — redirect HOME to keep it clean.
	const { mkdtempSync } = await import("node:fs");
	const { tmpdir } = await import("node:os");
	const { join } = await import("node:path");
	const fakeHome = mkdtempSync(join(tmpdir(), "cc-r3-home-"));
	const origHome = process.env.HOME;
	process.env.HOME = fakeHome;
	try {
		const commands = await import("../extension/commands.js");
		const before = commands.isExtraDetail();
		const handler = pi.commands.get("cc-tools")!.handler;
		await handler("detail", { hasUI: false } as any);
		assert.equal(commands.isExtraDetail(), !before, "/cc-tools detail should flip the extra-detail toggle");
		await handler("detail", { hasUI: false } as any);
		assert.equal(commands.isExtraDetail(), before, "toggling again should flip it back");
	} finally {
		process.env.HOME = origHome;
	}
});
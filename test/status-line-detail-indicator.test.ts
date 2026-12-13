/**
 * 2026-09-22 screen-flooding incident: extra detail (≈CC verbose) is a persisted
 * toggle, but the status line gave no indication — after an accidental
 * alt+o/ctrl+shift+o the user faced thousands of rows per screen with no idea
 * where they came from.
 *
 * Fix (aligned with claude-code-main's verbose visibility):
 *  1. While extra detail is on, the CC status line (footer) must show a `detail`
 *     indicator segment. CC's own status line has no verbose segment (verified
 *     in StatusLine.tsx), so this is our own element: dim only as a mode
 *     indicator — not warning, which is reserved for alerts like a nearly-full
 *     context window.
 *  2. No indicator while off.
 *  3. The indicator reads isExtraDetail() at render time, so toggling via
 *     /cc-tools detail takes effect without a restart.
 *
 * This test loads under a fake HOME (no ccToolsExtraDetail by default), asserts
 * no indicator while off, then turns it on via the /cc-tools command and asserts
 * the indicator appears.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("the status line shows a detail indicator when extra detail is on, and none when off", async () => {
	// commands.ts reads settings at module top level — redirect HOME to an empty dir before importing (default off).
	const fakeHome = mkdtempSync(join(tmpdir(), "cc-detail-indicator-home-"));
	const origHome = process.env.HOME;
	process.env.HOME = fakeHome;
	try {
		const { FakeTheme, loadExtension } = await import("./harness.js");
		const { stripTerminalSequences } = await import("@earendil-works/pi-tui");

		// Full load (includes registerCommands → /cc-tools and registerStatusLine).
		const pi = await loadExtension();
		await pi.emit("session_start", { reason: "startup" });

		const factory = pi.ui.footerFactory as any;
		assert.ok(factory, "setFooter should have been called");
		const footerData = {
			onBranchChange: () => () => {},
			getGitBranch: () => undefined,
			getExtensionStatuses: () => new Map(),
			getAvailableProviderCount: () => 1,
		};
		const tui = { requestRender: () => {} };
		const theme = new FakeTheme("claude-code-dark");
		const renderLine = () => stripTerminalSequences(factory(tui, theme, footerData).render(200)[0]);

		// Default off: no detail segment.
		assert.ok(!/\bdetail\b/.test(renderLine()), `no detail indicator expected while off: ${renderLine()}`);

		// /cc-tools detail on → indicator appears (dim mode indicator; FakeTheme records fg calls).
		const handler = pi.commands.get("cc-tools")!.handler;
		await handler("detail on", { hasUI: false } as any);
		const line = renderLine();
		assert.match(line, /\bdetail\b/, `the status line should show the detail indicator once on: ${line}`);
		assert.ok(
			theme.fgCalls.some((c) => c.token === "dim" && c.text === "detail"),
			`the detail indicator should use the dim mode color (not warning — reserved for context alerts), actual fg calls: ${JSON.stringify(theme.fgCalls)}`,
		);

		// Turn off again → indicator disappears (read at render time, no restart).
		await handler("detail off", { hasUI: false } as any);
		assert.ok(!/\bdetail\b/.test(renderLine()), `the detail indicator should disappear once off: ${renderLine()}`);
	} finally {
		process.env.HOME = origHome;
	}
});
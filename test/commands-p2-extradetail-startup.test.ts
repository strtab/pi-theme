/**
 * AUDIT §4 / §5:71 (P2 ×11): commands.ts reads and persists extraDetail from
 * ccToolsExtraDetail in ~/.pi/settings.json, but builtins.ts's module-level
 * extraDetail only defaulted to false and was only ever changed by
 * setExtraDetail(). Nothing fed the persisted value back into builtins at
 * startup:
 *   - the status line reads commands.ts's extraDetail → shows "on"
 *   - builtins still truncates at previewLimit()=8 → behavior is off
 *   - the first Ctrl+Shift+O did setDetail(!extraDetail)=setDetail(false) →
 *     landed on off, looking like "the first keypress does nothing / turns it off".
 *
 * Fix: registerCommands calls setExtraDetail(extraDetail) once at startup so
 * builtins' toggle matches the persisted/displayed state.
 *
 * This test freshly loads the extension in a temp cwd with
 * ccToolsExtraDetail:true (module-level state is one process per test file, so
 * files don't pollute each other), then observes builtins' "actual behavior
 * side": a 20-line bash output should render fully expanded with no
 * "... (N earlier lines)" truncation — proving extraDetail really reaches
 * builtins instead of being on only in commands.ts and off in builtins.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("startup feeds the persisted ccToolsExtraDetail back into builtins (status on means behavior on)", async () => {
	// 1) Create a temp cwd with .pi/settings.json { ccToolsExtraDetail: true }.
	//    readSettings merges process.cwd()+/.pi/settings.json with homedir; the
	//    cwd side comes earlier in the merge (cwd assigned first, then home), so
	//    setting only the cwd side is enough to hit it.
	const dir = mkdtempSync(join(tmpdir(), "cc-extra-detail-"));
	mkdirSync(join(dir, ".pi"), { recursive: true });
	writeFileSync(join(dir, ".pi", "settings.json"), JSON.stringify({ ccToolsExtraDetail: true }) + "\n");

	const origCwd = process.cwd();
	process.chdir(dir);
	// readSettings merges [cwd, homedir] (homedir later wins). Isolate HOME to an
	// empty dir so an explicit ccToolsExtraDetail in the real ~/.pi/settings.json
	// cannot override the value we set on the cwd side (POSIX os.homedir()
	// prefers $HOME).
	const fakeHome = mkdtempSync(join(tmpdir(), "cc-extra-detail-home-"));
	const origHome = process.env.HOME;
	process.env.HOME = fakeHome;
	try {
		// 2) Dynamic import only after chdir — commands.ts reads settings at
		//    module top level (lines 70-71); the import timing decides whether it
		//    sees the cwd settings we fabricated.
		const { FakePi, loadExtension } = await import("./harness.js");
		const commands = await import("../extension/commands.js");

		// Precondition: commands.ts read the persisted on.
		assert.equal(commands.isExtraDetail(), true, "commands.ts should read on from settings");

		// 3) Full extension load (= startup path): registerBuiltins registers bash
		//    and friends; registerCommands feeds extraDetail back into builtins
		//    once at startup via setExtraDetail(extraDetail). Before the fix,
		//    registerCommands pushed nothing to builtins.
		const pi = new FakePi();
		await loadExtension(pi);

		// 4) Observe builtins' "actual behavior side": 20 lines of successful bash output.
		//    off (cap=8) → only the last 8 lines plus "... (12 earlier lines)".
		//    on (cap=12000) → all 20 lines expanded, no "earlier lines" truncation.
		const bash = pi.tools.get("bash");
		assert.ok(bash, "bash tool registered");
		const { FakeTheme } = await import("./harness.js");
		const { plainText } = await import("./helpers.js");
		const theme = new FakeTheme("claude-code-dark");

		const lines = Array.from({ length: 20 }, (_, i) => `line-${i + 1}`).join("\n");
		const result = { content: [{ type: "text", text: lines }] };
		const ctx: any = {
			state: {}, lastComponent: undefined, invalidate: () => {}, toolCallId: "call-extra",
			cwd: dir, executionStarted: true, argsComplete: true, isPartial: false,
			expanded: false, isError: false, args: { command: "seq 20" },
		};
		const rendered = bash.renderResult(result, { expanded: false, isPartial: false }, theme, ctx);
		const text = plainText(rendered, 100);

		assert.doesNotMatch(text, /earlier lines/, `no truncation expected once extraDetail reaches builtins, got:\n${text}`);
		assert.match(text, /line-1\b/, `line 1 should be visible (fully expanded), got:\n${text}`);
		assert.match(text, /line-20\b/, `line 20 should be visible, got:\n${text}`);
	} finally {
		process.chdir(origCwd);
		process.env.HOME = origHome;
	}
});
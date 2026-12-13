/**
 * AUDIT §5 ×2 P2 builtins.ts:120 — Bash header detail truncated by visible width, without splitting surrogate pairs/CJK.
 *
 * Before the fix the check and slice used command.length (UTF-16 code units), so CJK
 * commands could stretch to 320 columns and emoji surrogate pairs/CJK got cut in half.
 * Now uses visibleWidth + truncateToWidth (grapheme-safe; the ellipsis counts toward the budget).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { FakePi, FakeTheme, loadExtension, makeToolCtx } from "./harness.js";
import { plain, width } from "./helpers.js";

/** Grab the parenthesized detail from the bash header's first line, dropping Text's trailing padding spaces. */
function bashDetail(pi: FakePi, theme: FakeTheme, cmd: string): string {
	const bash = pi.tools.get("bash")!;
	const { ctx } = makeToolCtx({ args: { command: cmd } });
	// Render at a very wide width to avoid wrapping; then trimEnd each line to drop padding spaces and join back.
	const joined = plain(bash.renderCall({ command: cmd }, theme, ctx), 1000)
		.map((l) => l.replace(/\s+$/, ""))
		.join("");
	return joined.replace(/^.*?Bash\(/, "").replace(/\)$/, "");
}

test("CJK bash command header: visible width stays within 160 columns (ellipsis included)", async () => {
	const pi = await loadExtension();
	const theme = new FakeTheme();
	// 200 CJK characters = 400 visible columns, far beyond 160.
	const cmd = "echo " + "中".repeat(200);
	const inner = bashDetail(pi, theme, cmd);
assert.ok(width(inner) <= 160, `detail visible width should be <=160, got ${width(inner)}:\n${inner}`);
assert.match(inner, /…$/, "should end with …");
});

test("emoji command header truncation leaves no half surrogate pair (visible width conserved)", async () => {
	const pi = await loadExtension();
	const theme = new FakeTheme();
const cmd = "echo " + "😀".repeat(120); // each emoji is 2 wide -> 240 columns
	const inner = bashDetail(pi, theme, cmd);
assert.ok(width(inner) <= 160, `detail visible width should be <=160, got ${width(inner)}`);
// Should contain no U+FFFD replacement character (a sign a surrogate pair got escaped).
assert.doesNotMatch(inner, /\uFFFD/, "no replacement character expected (split surrogate pair)");
});

test("short commands are unaffected (no truncation, no ellipsis)", async () => {
	const pi = await loadExtension();
	const theme = new FakeTheme();
	const inner = bashDetail(pi, theme, "ls -la");
assert.equal(inner, "ls -la", `short command should render as-is, got:[${inner}]`);
});

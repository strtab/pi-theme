/**
 * AUDIT §5 ×2 P1 builtins.ts:241 — continuation indent of the `⎿` result body.
 *
 * Before the fix: the result body went through pi-tui Text(paddingX=0), and long
 * logical lines word-wrapped with continuations falling back to column 0, breaking
 * the 5-column `⎿  ` hanging indent. Now CachedTextComponent does its own wrapping.
 *
 * Note: result-body wrapping is now aligned with CC (terminal.ts:19-60 wrapText) —
 * hard column cuts instead of word wraps, so a continuation's content can itself start
 * with a space (CC only trimEnds). Assertions therefore check "gutter is exactly 5
 * columns" instead of "content starts at column 6".
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { FakePi, FakeTheme, loadExtension, makeToolCtx } from "./harness.js";
import { plain, renderLines, width } from "./helpers.js";

test("single very long result line: continuations indent to column 5, not back to 0", async () => {
	const pi = await loadExtension();
	const bash = pi.tools.get("bash")!;
	const theme = new FakeTheme();

// One line over 40 columns to force wrapping in a narrow terminal.
	const longLine = "alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma tau";
	const { ctx } = makeToolCtx({ args: { command: "echo x" }, expanded: false });
	const comp = bash.renderResult(
		{ content: [{ type: "text", text: longLine }] },
		{ expanded: false, isPartial: false },
		theme,
		ctx,
	);
	const lines = plain(comp, 40);
assert.ok(lines.length >= 2, `should wrap to multiple lines, got ${lines.length} rows:\n${lines.join("\n")}`);
// Line 0 is `  ⎿  <content>`; continuation gutters are exactly 5 columns (content
// starts at column 6; hard column cuts may leave a leading space, so no non-whitespace assertion).
	assert.match(lines[0]!, /^ {2}⎿ {2}\S/, `first line should carry the ⎿ lead:\n${lines[0]}`);
	for (let i = 1; i < lines.length; i++) {
assert.match(lines[i]!, /^ {5}/, `continuation ${i} should indent to column 5:\n[${lines[i]}]`);
assert.doesNotMatch(lines[i]!, /^ {6,}\S*$/, `continuation ${i} should not be over-indented:\n[${lines[i]}]`);
assert.ok(width(lines[i]!) <= 40, `continuation ${i} width ${width(lines[i]!)} exceeds 40:\n[${lines[i]}]`);
	}
// No duplicate lines for the same content (sliceByColumn's 3rd arg is a length,
// not an end column; passing it wrong makes each chunk wider and repeats the tail).
assert.equal(new Set(lines).size, lines.length, `no duplicate lines expected:\n${lines.join("\n")}`);
});

test("long lines inside a multi-line result: every logical line's continuation indents to column 5", async () => {
	const pi = await loadExtension();
	const bash = pi.tools.get("bash")!;
	const theme = new FakeTheme();

	const text = "short line one\nthis is a very long second line that definitely needs to wrap across the terminal width boundary here";
	const { ctx } = makeToolCtx({ args: { command: "echo x" }, expanded: false });
	const comp = bash.renderResult(
		{ content: [{ type: "text", text }] },
		{ expanded: false, isPartial: false },
		theme,
		ctx,
	);
	const lines = plain(comp, 40);
// Any non-empty continuation that is not the first line should not start with a
// visible character in columns 0-4. Check: no continuation has a visible char in columns 0-4 (first line exempt).
	for (let i = 1; i < lines.length; i++) {
		const line = lines[i]!;
		if (line.trim() === "") continue;
// The logical line start (short line one) should also stay at column 5, since the result body is uniformly indented.
assert.match(line, /^ {5}/, `line ${i} should indent at least 5 columns:\n[${line}]`);
	}
});

test("first output after a streaming Bash status keeps its gutter; the Go tab row must not overflow", async () => {
	const pi = await loadExtension();
	const bash = pi.tools.get("bash")!;
	const theme = new FakeTheme();
	const terminalWidth = 62;
// Real Go test output is `?   \\t<package>\\t[no test files]`. Before, the first
// preview was unindented and the wrapper mistook `?   \\t` for a 5-column gutter, rendering 64 columns.
	const output = "?   \tcode.byted.org/douyin/discovery_hot_event/application/eventbus\t[no test files]";
	const { ctx } = makeToolCtx({ args: { command: "go test ./application/eventbus" }, isPartial: true });
	const comp = bash.renderResult(
		{ content: [{ type: "text", text: output }] },
		{ expanded: false, isPartial: true },
		theme,
		ctx,
	);

	const rendered = renderLines(comp, terminalWidth);
	for (const line of rendered) {
assert.ok(width(line) <= terminalWidth, `line width ${width(line)} must not exceed ${terminalWidth}: ${JSON.stringify(line)}`);
	}
	const text = plain(comp, terminalWidth);
assert.match(text[1]!, /^ {5}\?/, `output after the Running status should start at column 5:\n${text.join("\n")}`);
});
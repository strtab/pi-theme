/**
 * host-patches.ts — prototype wraps on PUBLIC pi exports (the technique npm's
 * pi-claude-code-ui ships with; pi's loader aliases the package specifier to
 * the host's live module, so in production the same class object is patched).
 *
 * Patch 1: AssistantMessageComponent.render → all-whitespace output becomes []
 *   (kills the ghost-Spacer stacking: 8+ blank rows after a collapsed tool
 *   group with a thinking model).
 * Patch 2: InteractiveMode.showStatus → "Tool output: expanded|collapsed" is
 *   dropped entirely (Ctrl+O left a permanent status row in the transcript);
 *   all other notices pass through.
 *
 * Tests build instances via Object.create(prototype) so no theme/session
 * bootstrapping is needed.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { AssistantMessageComponent, InteractiveMode, initTheme } from "@earendil-works/pi-coding-agent";
import { installHostPatches } from "../extension/host-patches.js";

// The original showStatus reads theme.fg("dim") — pass-through cases need an initialized theme.
initTheme("dark");
installHostPatches();

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function fakeAssistant(childLines: string[]): any {
	const fake = Object.create(AssistantMessageComponent.prototype);
	fake.children = [{ render: () => [...childLines] }];
	fake.hasToolCalls = false;
	return fake;
}

test("patch1: all-whitespace render (incl. ANSI/OSC wrapping) returns [] — ghost Spacers vanish", () => {
	const fake = fakeAssistant([
		"   ",
		"\x1b[2m   \x1b[22m", // ANSI-wrapped whitespace
		"\x1b]133;A\x07 ", // OSC133 zone marker + whitespace
		"",
	]);
	assert.deepEqual(fake.render(80), [], "an all-whitespace message should render to zero rows");
});

test("patch1: messages with visible content pass through unchanged (no false positives)", () => {
	const fake = fakeAssistant(["", "hello world", ""]);
	const lines = fake.render(80) as string[];
	assert.equal(lines.length, 3, "row count unchanged");
	assert.ok(
		lines.some((l) => l.includes("hello world")),
		"visible content preserved",
	);
});

test("patch1: leading consecutive blanks fold into 1 (the double Spacer after a cleared thinking), keeping the first row's OSC marker", () => {
	// [top Spacer, trailing Spacer after thinking→0 rows, body] — CC shows only 1 blank row.
	const fake = fakeAssistant(["", "\x1b[2m \x1b[22m", "body text", ""]);
	const lines = fake.render(80) as string[];
	// The original render prefixes lines[0] with the OSC133 zone-start (hasToolCalls=false).
	assert.equal(lines.length, 3, `2 leading blanks should fold into 1, got ${JSON.stringify(lines)}`);
	assert.ok(lines[0]!.startsWith("\x1b]133;A\x07"), "first row keeps the zone-start marker");
	assert.equal(lines[1], "body text");
});

test("patch1: a single leading blank row is not folded (normal layout unaffected)", () => {
	const fake = fakeAssistant(["", "body", ""]);
	assert.equal((fake.render(80) as string[]).length, 3);
});

test("patch1: empty-array output passes through untouched (no interference when the host already renders zero rows)", () => {
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	const fake: any = Object.create(AssistantMessageComponent.prototype);
	fake.children = [];
	fake.hasToolCalls = false;
	assert.deepEqual(fake.render(80), []);
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function fakeMode(): { mode: any; children: unknown[] } {
	const children: unknown[] = [];
	const mode = Object.create(InteractiveMode.prototype);
	mode.chatContainer = {
		children,
		addChild(c: unknown) {
			children.push(c);
		},
	};
	mode.lastStatusText = undefined;
	mode.lastStatusSpacer = undefined;
	mode.ui = { requestRender() {} };
	return { mode, children };
}

test("patch2: 'Tool output: collapsed/expanded' is dropped entirely (neither Spacer nor Text appended)", () => {
	const { mode, children } = fakeMode();
	mode.showStatus("Tool output: collapsed");
	mode.showStatus("Tool output: expanded");
	assert.equal(children.length, 0, `the ctrl+o status must not enter the transcript, got ${children.length} components appended`);
});

test("patch2: other statuses are appended as usual (one Spacer+Text pair)", () => {
	const { mode, children } = fakeMode();
	mode.showStatus("Switched to some-model");
	assert.equal(children.length, 2, `a normal status should append Spacer+Text, got ${children.length}`);
});

test("patch2: near-miss copy that is not an exact match is not killed", () => {
	const { mode, children } = fakeMode();
	mode.showStatus("Tool output: collapsed for now"); // same prefix but not the host's exact string
	assert.equal(children.length, 2, "only exact host strings are dropped");
});

test("idempotent: repeated installHostPatches does not double-wrap", () => {
	const amBefore = (AssistantMessageComponent.prototype as { render: unknown }).render;
	const imBefore = (InteractiveMode.prototype as { showStatus: unknown }).showStatus;
	installHostPatches();
	installHostPatches();
	assert.equal((AssistantMessageComponent.prototype as { render: unknown }).render, amBefore);
	assert.equal((InteractiveMode.prototype as { showStatus: unknown }).showStatus, imBefore);
});
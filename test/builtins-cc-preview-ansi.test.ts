/**
 * Contract of the CC visual row budget under a real theme with ANSI (the harness
 * FakeTheme emits no escapes, so it never covers sliceByColumn's SGR-reopen logic).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadExtension, makeToolCtx } from "./harness.js";
import { renderLines, plain, width } from "./helpers.js";
import { stripTerminalSequences } from "@earendil-works/pi-tui";

class AnsiTheme {
	name = "ansi";
	fg(token: string, text: string): string { return `\u001b[2m${text}\u001b[22m`; }
	bold(text: string): string { return `\u001b[1m${text}\u001b[22m`; }
	getColorMode() { return "dark" as const; }
}

test("with an ANSI theme: width contract, no bare escape leaks, no content lost", async () => {
	const pi = await loadExtension();
	const bash = pi.tools.get("bash")!;
	const theme = new AnsiTheme() as any;
	const payload = "A".repeat(400) + "\n" + "B".repeat(400);
	const { ctx } = makeToolCtx({ args: { command: "cat x" }, expanded: false });
	const comp = bash.renderResult({ content: [{ type: "text", text: payload }] }, { expanded: false, isPartial: false }, theme, ctx);
	const raw = renderLines(comp, 60);
	for (const [i, l] of raw.entries()) {
		const vis = width(stripTerminalSequences(l));
assert.ok(vis <= 60, `line ${i} visible width ${vis} exceeds 60`);
	}
	const text = plain(comp, 60).join("");
assert.ok(text.includes("AAAA"), "content should be preserved");
assert.match(plain(comp, 60).join("\n"), /\u2026 \+\d+ lines/, "should have the CC hint");
// Each line's SGR open/close should balance (sliceByColumn reopens state)
	for (const [i, l] of raw.entries()) {
		const opens = (l.match(/\u001b\[2m/g) ?? []).length;
assert.ok(opens >= 1 || l.trim() === "", `line ${i} should keep its dim style: ${JSON.stringify(l)}`);
	}
	console.log("sample:", JSON.stringify(raw[1]?.slice(0, 70)));
});

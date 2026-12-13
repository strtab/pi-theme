/**
 * AUDIT §5 ×2 P2 ansi-color — palette.ts:191 (fallback palette diff word highlight invisible).
 *
 * pi exposes only one foreground token per diff side (toolDiffAdded /
 * toolDiffRemoved). The old fallback palette mapped both the "whole-row
 * background" and the "word-level background" to the same token → identical
 * values → word-level highlights (diff.ts:645-646 paints BG_*_W on top of
 * BG_*) were completely invisible under any non-CC truecolor theme.
 *
 * Fix: the resolved token is treated as the vivid "word-level" color, and the
 * whole-row background is mixed from it toward the canvas one step darker/lighter;
 * only when the token is undefined do we fall back to CC's own already-distinct
 * hardcoded pair.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { resolvePalette } from "../extension/palette.js";

/** Build a tokenFg: given token → truecolor fg escape. */
function tokenFgFrom(map: Record<string, string>): (token: string) => string | undefined {
	return (token) => {
		const hex = map[token];
		if (!hex) return undefined;
		const r = parseInt(hex.slice(1, 3), 16);
		const g = parseInt(hex.slice(3, 5), 16);
		const b = parseInt(hex.slice(5, 7), 16);
		return `\x1b[38;2;${r};${g};${b}m`;
	};
}

test("non-CC themes: whole-row and word-level diff backgrounds must differ (else word highlight is invisible)", () => {
	const tokenFg = tokenFgFrom({ toolDiffAdded: "#33AA55", toolDiffRemoved: "#CC4455" });
	const p = resolvePalette("some-random-dark-theme", tokenFg);
	assert.equal(p.isCcTheme, false, "this should take the fallback branch");
	assert.notEqual(p.cc.diffAddedBg, p.cc.diffAddedWord, "add whole-row bg ≠ word-level bg");
	assert.notEqual(p.cc.diffRemovedBg, p.cc.diffRemovedWord, "del whole-row bg ≠ word-level bg");
	// The word-level color should equal the token itself (the vivid tier).
	assert.equal(p.cc.diffAddedWord, "#33aa55");
	assert.equal(p.cc.diffRemovedWord, "#cc4455");
});

test("non-CC theme: whole-row bg is darker than the word color (dark scheme mixes toward the canvas)", () => {
	const tokenFg = tokenFgFrom({ toolDiffAdded: "#33AA55" });
	const p = resolvePalette("mytheme-dark", tokenFg);
	const bg = String(p.cc.diffAddedBg);
	const word = String(p.cc.diffAddedWord);
	const lum = (hex: string) => {
		const r = parseInt(hex.slice(1, 3), 16);
		const g = parseInt(hex.slice(3, 5), 16);
		const b = parseInt(hex.slice(5, 7), 16);
		return 0.299 * r + 0.587 * g + 0.114 * b;
	};
	assert.ok(lum(bg) < lum(word), "under dark the whole-row bg should be darker than the word color");
});

test("non-CC light theme: whole-row bg is lighter than the word color", () => {
	const tokenFg = tokenFgFrom({ toolDiffAdded: "#33AA55" });
	const p = resolvePalette("mytheme-light", tokenFg);
	const lum = (hex: string) => {
		const r = parseInt(hex.slice(1, 3), 16);
		const g = parseInt(hex.slice(3, 5), 16);
		const b = parseInt(hex.slice(5, 7), 16);
		return 0.299 * r + 0.587 * g + 0.114 * b;
	};
	assert.ok(lum(String(p.cc.diffAddedBg)) > lum(String(p.cc.diffAddedWord)), "under light the whole-row bg should be lighter than the word color");
});

test("when the token is undefined, fall back to CC's own distinct hardcoded pair", () => {
	const p = resolvePalette("bare-dark-theme", () => undefined);
	assert.equal(p.cc.diffAddedBg, "#225C2B");
	assert.equal(p.cc.diffAddedWord, "#38A660");
	assert.equal(p.cc.diffRemovedBg, "#7A2936");
	assert.equal(p.cc.diffRemovedWord, "#B3596B");
	assert.notEqual(p.cc.diffAddedBg, p.cc.diffAddedWord);
	assert.notEqual(p.cc.diffRemovedBg, p.cc.diffRemovedWord);
});

test("CC themes use the built-in table, unaffected by the fallback logic", () => {
	const p = resolvePalette("claude-code-dark", () => undefined);
	assert.equal(p.isCcTheme, true);
	assert.equal(p.cc.diffAddedBg, "#225C2B");
	assert.equal(p.cc.diffAddedWord, "#38A660");
});
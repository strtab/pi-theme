/**
 * AUDIT §5 ×1 P2 ansi-color — palette.ts:221 (ignores getColorMode, always emits 24-bit truecolor).
 *
 * fgAnsi/bgAnsi used to always emit `38;2`/`48;2` truecolor escapes for hex. On
 * 256color terminals pi's own renderer downgrades hex to `38;5;N` (theme.js
 * fgAnsi), but the extension sent truecolor directly → on 256-color-only
 * terminals the colors were approximated a second time by the terminal,
 * inconsistent with pi's native rendering; even the *-ansi themes' diff chrome
 * was hardcoded RGB.
 *
 * Fix: resolvePalette probes the color mode from pi theme's actual output (pi
 * already downgraded hex to 38;5;≥16), and fgAnsi/bgAnsi downgrade hex to
 * 38;5/48;5 under 256color using the same 6x6x6 cube algorithm as pi.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { resolvePalette, fgAnsi, bgAnsi, setActiveColorMode, getActiveColorMode } from "../extension/palette.js";

/** pi's theme.fg on a truecolor terminal: hex → 38;2 truecolor. */
function truecolorTokenFg(token: string): string | undefined {
	const map: Record<string, string> = { accent: "#D77757", error: "#FF6B80", success: "#4EBA65" };
	const hex = map[token];
	if (!hex) return undefined;
	const r = parseInt(hex.slice(1, 3), 16);
	const g = parseInt(hex.slice(3, 5), 16);
	const b = parseInt(hex.slice(5, 7), 16);
	return `\x1b[38;2;${r};${g};${b}m`;
}

/** pi's theme.fg on a 256color terminal: hex already downgraded to 38;5;N (N≥16). */
function color256TokenFg(token: string): string | undefined {
	const map: Record<string, number> = { accent: 173, error: 204, success: 71 };
	const idx = map[token];
	if (idx === undefined) return undefined;
	return `\x1b[38;5;${idx}m`;
}

test("probe: pi outputs 38;5;≥16 → 256color", () => {
	const p = resolvePalette("mytheme-256", color256TokenFg);
	assert.equal(p.colorMode, "256color");
});

test("probe: pi outputs 38;2 truecolor → truecolor", () => {
	const p = resolvePalette("mytheme-tc", truecolorTokenFg);
	assert.equal(p.colorMode, "truecolor");
});

test("probe: no evidence at all → default truecolor (no regression of the old behavior)", () => {
	const p = resolvePalette("mytheme-empty", () => undefined);
	assert.equal(p.colorMode, "truecolor");
});

test("under truecolor mode fgAnsi/bgAnsi emit 38;2 / 48;2", () => {
	setActiveColorMode("truecolor");
	assert.equal(fgAnsi("#D77757"), "\x1b[38;2;215;119;87m");
	assert.equal(bgAnsi("#225C2B"), "\x1b[48;2;34;92;43m");
});

test("under 256color mode fgAnsi/bgAnsi emit 38;5 / 48;5 with indices matching pi", () => {
	setActiveColorMode("256color");
	// pi rgbTo256(#D77757 = 215,119,87): cube index 16+36*4+6*2+2 = 173
	assert.equal(fgAnsi("#D77757"), "\x1b[38;5;173m");
	// pi rgbTo256(#225C2B = 34,92,43): cube index 16+36*0+6*1+0 = 22
	assert.equal(bgAnsi("#225C2B"), "\x1b[48;5;22m");
	setActiveColorMode("truecolor"); // reset, so later tests in the same process are not polluted
});

test("ANSI index colors (numbers) emit basic SGR in both modes, unaffected", () => {
	setActiveColorMode("256color");
	assert.equal(fgAnsi(9), "\x1b[91m"); // 9 → 90+ (bright)
	assert.equal(bgAnsi(2), "\x1b[42m");
	setActiveColorMode("truecolor");
	assert.equal(fgAnsi(9), "\x1b[91m");
	assert.equal(bgAnsi(2), "\x1b[42m");
});

test("resolvePalette folds color mode into the cache key: same theme name in different modes yields different instances", () => {
	const tc = resolvePalette("dualmode-theme", truecolorTokenFg);
	const c256 = resolvePalette("dualmode-theme", color256TokenFg);
	assert.notEqual(tc, c256, "same name but different color mode must not hit the same cache instance");
	assert.equal(tc.colorMode, "truecolor");
	assert.equal(c256.colorMode, "256color");
});

test("resolvePalette syncs the active mode globally (fgAnsi depends on it)", () => {
	resolvePalette("sync-check-256", color256TokenFg);
	assert.equal(getActiveColorMode(), "256color");
	resolvePalette("sync-check-tc", truecolorTokenFg);
	assert.equal(getActiveColorMode(), "truecolor");
});
/**
 * AUDIT §5 ×1 P2 correctness — palette.ts:139.
 *
 * Two bugs:
 * 1. paletteKeyForThemeName used `themeName.replace(/^claude-code-/, "")` then
 *    checked `in PALETTES`. pi's builtin themes are literally named "dark"/
 *    "light" (theme.js getBuiltinThemes); the replace is a no-op for them →
 *    "dark" in PALETTES hits → pi's neutral themes got painted with the CC
 *    orange palette.
 * 2. isLightThemeName used substring matching includes("light"), so names like
 *    "moonlight"/"highlight" were misdetected as light.
 *
 * After the fix: only `claude-code-<key>` counts as a CC theme; the light
 * check uses word boundaries.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { paletteKeyForThemeName, isLightThemeName, resolvePalette } from "../extension/palette.js";

test("pi builtins dark/light are not misdetected as CC themes", () => {
	assert.equal(paletteKeyForThemeName("dark"), undefined, "pi builtin 'dark' is not a CC theme");
	assert.equal(paletteKeyForThemeName("light"), undefined, "pi builtin 'light' is not a CC theme");
});

test("claude-code-* prefixed themes still resolve to the CC key", () => {
	assert.equal(paletteKeyForThemeName("claude-code-dark"), "dark");
	assert.equal(paletteKeyForThemeName("claude-code-light"), "light");
	assert.equal(paletteKeyForThemeName("claude-code-dark-daltonized"), "dark-daltonized");
	assert.equal(paletteKeyForThemeName("claude-code-light-ansi"), "light-ansi");
});

test("non-CC / unknown / empty theme names return undefined", () => {
	assert.equal(paletteKeyForThemeName(undefined), undefined);
	assert.equal(paletteKeyForThemeName(""), undefined);
	assert.equal(paletteKeyForThemeName("solarized"), undefined);
	assert.equal(paletteKeyForThemeName("claude-code-unknown"), undefined);
	// `in` walks the prototype chain; hasOwnProperty does not: these must not hit.
	assert.equal(paletteKeyForThemeName("claude-code-toString"), undefined);
	assert.equal(paletteKeyForThemeName("claude-code-constructor"), undefined);
});

test("isLightThemeName uses word boundaries, not substrings", () => {
	assert.equal(isLightThemeName("light"), true);
	assert.equal(isLightThemeName("claude-code-light"), true);
	assert.equal(isLightThemeName("claude-code-light-ansi"), true);
	assert.equal(isLightThemeName("solarized-light"), true);
	// Counterexamples where substring matching would misfire
	assert.equal(isLightThemeName("moonlight"), false);
	assert.equal(isLightThemeName("highlight"), false);
	assert.equal(isLightThemeName("delightful"), false);
	// CC dark family
	assert.equal(isLightThemeName("dark"), false);
	assert.equal(isLightThemeName("claude-code-dark"), false);
	assert.equal(isLightThemeName("claude-code-dark-daltonized"), false);
	assert.equal(isLightThemeName(undefined), false);
});

test("pi builtin dark takes the fallback branch (isCcTheme=false), not reusing CC orange", () => {
	// tokenFg returns undefined → fallback uses default colors; the key point is isCcTheme must be false.
	const p = resolvePalette("dark", () => undefined);
	assert.equal(p.isCcTheme, false, "pi builtin dark must not be treated as a CC theme");
	assert.equal(p.scheme, "dark");
});
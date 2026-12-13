/**
 * AUDIT §2 P0-1 — diff.ts:466 + palette.ts:167 synchronous infinite loop.
 *
 * Mechanism: while setDiffPalette iterated highlightCache.keys(), a
 * warmHighlightCache cache hit ran touchCache synchronously (delete+set),
 * which per the JS Map spec moves the current key to the end of iteration
 * order — so the live for..of iterator would revisit it forever, freezing the
 * TUI in a synchronous main-thread loop. Before the fix this test hung (node:test
 * treats a whole-suite timeout as failure); after the fix setDiffPalette returns immediately.
 *
 * The other half: resolvePalette returned a fresh object literal every time,
 * making diff.ts:460's `p === activeSgrPalette` reference guard always false.
 * After the fix, the same theme name returns the same instance.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { resolvePalette } from "../extension/palette.js";
import { setDiffPalette, warmHighlightCache, clearHighlightCache } from "../extension/tools/diff.js";

test("resolvePalette returns the same instance for the same theme name (the reference guard depends on it)", () => {
	const a = resolvePalette("claude-code-dark", () => undefined);
	const b = resolvePalette("claude-code-dark", () => undefined);
	assert.equal(a, b, "same theme name must reuse the instance, else diff.ts:460's reference guard is always false");
	const c = resolvePalette("claude-code-light", () => undefined);
	assert.notEqual(a, c, "different theme names must be different instances, else theme switches never trigger a re-warm");
});

test("setDiffPalette must terminate when the cache is non-empty (no infinite loop)", async () => {
	clearHighlightCache();
	const dark = resolvePalette("claude-code-dark", () => undefined);
	setDiffPalette(dark);

	// Warm a few dark-scheme cache entries (shiki export name mismatch → touchCache
	// downgrade path, still stored).
	for (let i = 0; i < 5; i += 1) {
		await warmHighlightCache(`const x${i} = ${i};`, "typescript", "github-dark");
	}

	// Switch to another dark-scheme theme instance: the shiki theme is still
	// github-dark, so every key is a cache hit → triggers touchCache's Map mutation.
	// Before the fix this deadlocked here.
	const daltonized = resolvePalette("claude-code-dark-daltonized", () => undefined);
	setDiffPalette(daltonized);

	// Reaching this line proves the iteration terminated.
	assert.ok(true, "setDiffPalette returned without an infinite loop");
});

test("setDiffPalette is idempotent: a second call with the same instance is a no-op (value identity takes effect)", () => {
	const p = resolvePalette("claude-code-dark", () => undefined);
	setDiffPalette(p);
	setDiffPalette(p); // no throw, no hang
	assert.ok(true);
});
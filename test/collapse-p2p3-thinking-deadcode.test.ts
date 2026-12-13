/**
 * AUDIT §4 / §5: collapse.ts:387 (P2 ×3) + grouping.ts:266 (P3 ×2) +
 * grouping.ts:40 (P3 ×1) — GroupInfo.thinkingSince was never assigned
 * anywhere; the open-interval accumulation in groupThinkingMs was dead code.
 *
 * CC criterion (from CC v2.1.234 in-session observation; the local source
 * snapshot is outdated): the collapsed group row itself carries the thinking
 * duration — present tense "thinking for Xs" while the group is in progress,
 * past tense "thought for Xs" once settled. The duration is the value
 * attributed to the group when the thinking span closes (a fixed value, no
 * ticking seconds); the live `thinking` → `thought for Xs` stopwatch is a
 * separate signal on the spinner row (SpinnerAnimationRow), not in the
 * collapsed group. So what got removed is the open-interval
 * `now - thinkingSince` dead code; the thinkingMs accumulation + tense-aware
 * copy stay.
 *
 * This test locks in:
 *  1. groupThinkingMs returns only the accumulated value; the `now` open
 *     interval is gone.
 *  2. collapsedSummary's thinking segment follows the group's tense:
 *     active → "thinking for", settled → "thought for".
 *  3. No thinking segment while thinkingMs is under the 1s threshold.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
	collapsedSummary,
	groupThinkingMs,
	type CollapsedGroup,
} from "../extension/tools/collapse.js";

function makeGroup(over: Partial<CollapsedGroup> = {}): CollapsedGroup {
	return {
		searchCount: 0,
		readCount: 0,
		listCount: 0,
		bashCount: 0,
		mcpCallCount: 0,
		mcpServers: [],
		thinkingMs: 0,
		running: false,
		active: false,
		failed: false,
		...over,
	};
}

test("groupThinkingMs returns only the accumulated value (no more now open interval)", () => {
	// After the dead code was removed groupThinkingMs takes a single argument; passing a second one changes nothing.
	const g = makeGroup({ thinkingMs: 3_000 });
	assert.equal(groupThinkingMs(g), 3_000);
	// Returns 0 when the accumulation is 0; negatives clamp to 0.
	assert.equal(groupThinkingMs(makeGroup({ thinkingMs: 0 })), 0);
	assert.equal(groupThinkingMs(makeGroup({ thinkingMs: -50 })), 0);
	// The function declares exactly one parameter: there is no "tick via now" second argument.
	assert.equal(groupThinkingMs.length, 1, "groupThinkingMs should have a single parameter");
});

test("collapsedSummary's thinking segment follows the group's tense: active → 'thinking for', settled → 'thought for'", () => {
	// Group in progress (running=true): present tense "thinking for Xs", consistent with the
	// present tense of the search/read segments.
	const running = makeGroup({ thinkingMs: 2_000, readCount: 2, running: true, active: true });
	const sRun = collapsedSummary(running);
	assert.match(sRun, /thinking for 2s/i, `a running group should be present tense, got: ${sRun}`);
	assert.doesNotMatch(sRun, /thought for/i, `a running group should not be past tense, got: ${sRun}`);

	// Group settled: past tense "thought for Xs".
	const settled = makeGroup({ thinkingMs: 5_000, readCount: 3 });
	const sSet = collapsedSummary(settled);
	assert.match(sSet, /thought for 5s/i, `a settled group should be past tense, got: ${sSet}`);
	assert.doesNotMatch(sSet, /thinking for/i, `a settled group should not be present tense, got: ${sSet}`);
});

test("no thinking segment while thinkingMs is under the 1s threshold", () => {
	const g = makeGroup({ thinkingMs: 999, readCount: 1 });
	const s = collapsedSummary(g);
	assert.doesNotMatch(s, /thought|thinking/i, `below the threshold there should be no thinking segment, got: ${s}`);
	assert.match(s, /Read 1 file/, `the read segment should still be there, got: ${s}`);
});

test("collapsedSummary no longer takes a now argument (signature is group, styleCount?)", () => {
	// The second argument is styleCount (bolds the counts). Passing a function should
	// take effect; here we only verify the signature semantics: styleCount applies to counts.
	const g = makeGroup({ readCount: 4 });
	const styled = collapsedSummary(g, (n) => `<${n}>`);
	assert.match(styled, /Read <4> files/, `styleCount should apply to the count, got: ${styled}`);
});
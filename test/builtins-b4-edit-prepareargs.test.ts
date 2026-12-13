/**
 * AUDIT §5 ×3 P1 builtins.ts:778 — the edit override must pass prepareArguments through.
 *
 * pi's edit tool uses prepareEditArguments to normalize (a) edits sent as a JSON string
 * and (b) the legacy top-level oldText/newText format into an edits[] array. When the
 * extension overrides edit without forwarding it, both shapes fail before schema validation.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadExtension } from "./harness.js";

test("edit forwards prepareArguments (present and a function)", async () => {
	const pi = await loadExtension();
	const edit = pi.tools.get("edit")!;
assert.equal(typeof edit.prepareArguments, "function", "edit.prepareArguments should be a function");
});

test("prepareArguments parses an edits JSON string into an array", async () => {
	const pi = await loadExtension();
	const edit = pi.tools.get("edit")!;
	const out = edit.prepareArguments({ path: "a.ts", edits: JSON.stringify([{ oldText: "x", newText: "y" }]) });
assert.ok(Array.isArray(out.edits), "edits should be parsed into an array");
	assert.equal(out.edits[0].oldText, "x");
	assert.equal(out.edits[0].newText, "y");
});

test("prepareArguments lifts top-level oldText/newText into edits[]", async () => {
	const pi = await loadExtension();
	const edit = pi.tools.get("edit")!;
	const out = edit.prepareArguments({ path: "a.ts", oldText: "foo", newText: "bar" });
assert.ok(Array.isArray(out.edits), "an edits array should be produced");
	assert.equal(out.edits.at(-1).oldText, "foo");
	assert.equal(out.edits.at(-1).newText, "bar");
});

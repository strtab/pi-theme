# Test conventions

## Running

```bash
# All tests
npx tsx --test test/*.test.ts

# A single file
npx tsx --test test/smoke.test.ts
```

## Three test layers

1. **Pure-function unit tests**: directly `import { fn } from "../extension/xxx.js"`,
   feed input, assert output. Preferred — diff parsing, width math, copy formatting,
   and palette resolution all go through this layer.
2. **Renderer tests**: get `pi.tools.get(name)` from `loadExtension()`, call
   `renderCall/renderResult`, and assert plain-text rows with `plain(component, width)`.
   `makeToolCtx()` builds the ToolRenderContext; `invalidateCalls` is a spy.
3. **Event-flow tests**: `pi.emit("tool_execution_start", {...})` triggers the
   extension's event handlers; assert on `pi.ui.*` / `pi.appendedEntries` /
   grouping render results.

## Base files

- `test/harness.ts` — `FakePi` / `FakeUI` / `FakeTheme` / `makeToolCtx` / `loadExtension` / `startSession`
- `test/helpers.ts` — `renderLines` / `plain` / `plainText` / `width` / `tick` / `waitFor`

## Rules

- One entry per test file: `test/<module>-<short-description>.test.ts`, landed
  together with the fix commit.
- Tool results use the Anthropic content-blocks shape:
  `{ content: [{ type: "text", text: "..." }] }`, not `{ content: "..." }`
  (builtins.ts:131 resultText only accepts arrays).
- footer/header are only set inside `session_start`; tests call
  `await startSession(pi)` first.
- The ESM module graph is cached: within one process `loadExtension()` shares
  extension module-level state. Tests needing a clean state go in their own
  file (node:test runs one process per file).
- Event payload fields follow `pi-coding-agent/dist/core/extensions/types.d.ts:537-600`.
- Assert rendered text with `plain()` (strips ANSI); assert colors with
  `renderLines()` to see the raw escapes.
/**
 * pi-theme — Claude Code visual identity for pi.
 *
 * Layers:
 *   1. themes/            six CC color themes (JSON, loaded by pi)
 *   2. chrome             banner (welcome box), spinner, status line, turn footer
 *   3. tools/             CC-style tool rendering (builtins, diff, grouping)
 *
 * Layers 1-3 use only pi public extension APIs. host-patches.ts additionally
 * wraps two prototype methods of PUBLIC pi exports (AssistantMessageComponent,
 * InteractiveMode) as the extension-side landing of the upstream PR draft —
 * see its header for scope and removal criteria.
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { installHostPatches } from "./host-patches.js";
import { registerSpinner } from "./spinner.js";
import { registerTurnFooter } from "./turn-footer.js";
import { registerBanner } from "./banner.js";
import { registerStatusLine } from "./status-line.js";
import { registerGrouping } from "./tools/grouping.js";
import { registerBuiltins } from "./tools/builtins.js";
import { registerCommands } from "./commands.js";
import { registerPromptPointer } from "./prompt-editor.js";

/**
 * Thinking collapse is CC-style: a hidden thinking run leaves NO line in the
 * transcript. pi 1.10 renders a hidden run as nothing when the hidden label is
 * blank (assistant-message.js: hidden && !label.trim() → continue), so we only
 * need to keep the label blank. pi resets it to its default ("Thinking...") on
 * session invalidate (resetExtensionUI → interactive-mode.js), hence re-assert
 * on session_start and turn_start.
 *
 * Expand/collapse is pi's own ctrl+t (hideThinkingBlock setting) — no
 * extension-side toggle; the extension no longer registers alt+t.
 */
const HIDDEN_LABEL_THINKING = "";

function assertHiddenLabel(
	pi: ExtensionAPI,
	event: "session_start" | "turn_start",
): void {
	pi.on(event, async (_event, ctx) => {
		if (!ctx.hasUI) return;
		try {
			ctx.ui.setHiddenThinkingLabel?.(HIDDEN_LABEL_THINKING);
		} catch {
			/* older pi without setHiddenThinkingLabel */
		}
	});
}

export default function (pi: ExtensionAPI) {
	// Host patches (ghost blank rows, ctrl+o status residue) — before any render.
	installHostPatches();

	// Layer 2: chrome
	registerSpinner(pi);
	registerTurnFooter(pi);
	registerBanner(pi);
	registerStatusLine(pi);
	registerPromptPointer(pi);

	// Layer 3: tool rendering
	registerGrouping(pi);
	registerBuiltins(pi);

	// Thinking collapse: blank hidden label (see above).
	assertHiddenLabel(pi, "session_start");
	assertHiddenLabel(pi, "turn_start");

	// Commands + shortcuts
	registerCommands(pi);
}
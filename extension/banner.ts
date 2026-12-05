/**
 * Welcome banner — a two-row pi glyph carrying the version, followed by the
 * keybinding cheat-sheet (escape/ctrl+c/ctrl+p/...). Static text: the only
 * dynamic input is VERSION at startup.
 */
import type { ExtensionAPI, Theme } from "@earendil-works/pi-coding-agent";
import { VERSION } from "@earendil-works/pi-coding-agent";
import { truncateToWidth } from "@earendil-works/pi-tui";
import { BG_DEFAULT, bgAnsi, fgAnsi, fg as paletteFg, resolvePalette } from "./palette.js";

/** Brand colors, fixed across themes (pi-logo.ts CORAL/BLUE/YELLOW). */
const CORAL = "#e48a7a";
const BLUE = "#4f8eb3";
const YELLOW = "#eab65d";

/** The pi mark, 4 cells wide, 2 lines tall (ported from coding-agent
 *  pi-logo.ts: the top line's first cell is a coral half-block over a blue
 *  background — the blue lower half visually joins it to the `█▀` below). */
function glyphTop(): string {
	return `${fgAnsi(CORAL)}${bgAnsi(BLUE)}▀${BG_DEFAULT}${paletteFg(CORAL, "▀█")} `;
}

function glyphBottom(): string {
	return `${paletteFg(BLUE, "█▀")} ${paletteFg(YELLOW, "█")}`;
}

/** Cheat-sheet rows; the first one sits on the glyph's second row. */
const HINTS: readonly string[] = [
	"escape to interrupt",
	"ctrl+c to clear",
	"ctrl+c twice to exit",
	"ctrl+d to exit (empty)",
	"ctrl+z to suspend",
	"ctrl+k to delete to end",
	"shift+tab to cycle thinking level",
	"ctrl+p/shift+ctrl+p to cycle models",
	"alt+p to select model",
	"ctrl+o to expand tools",
	"ctrl+t to expand thinking",
	"ctrl+g for external editor",
	"/ for commands",
	"! to run bash",
	"!! to run bash (no context)",
	"alt+enter to queue follow-up",
	"alt+up to edit all queued messages",
];

export class BannerComponent {
	render(width: number, theme: Theme): string[] {
		const bold = (s: string): string => theme.bold(s);
		const dim = (s: string): string => theme.fg("dim", s);
		// Set the active color mode (truecolor vs 256color) before the fg/bg helpers.
		resolvePalette(theme.name, () => undefined);
		// The glyph's 4th top cell is empty (its trailing space), then the version.
		const rows: string[] = [`${glyphTop()} ${bold(`v${VERSION}`)}`];
		for (let i = 0; i < HINTS.length; i++) {
			// The glyph's second row leads the first hint; the rest stand alone.
			const lead = i === 0 ? `${glyphBottom()} ` : "";
			rows.push(`${lead}${dim(HINTS[i]!)}`);
		}
		return rows.map((row) => truncateToWidth(row, Math.max(1, width), ""));
	}

	invalidate(): void {}
}

export function registerBanner(pi: ExtensionAPI): void {
	pi.on("session_start", async (_event, ctx) => {
		if (ctx.mode !== "tui") return;
		const banner = new BannerComponent();
		ctx.ui.setHeader((_tui, theme) => ({
			render(width: number): string[] {
				return banner.render(width, theme);
			},
			invalidate(): void {
				banner.invalidate();
			},
		}));
	});
}
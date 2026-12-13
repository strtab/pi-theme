/**
 * Welcome banner — a two-row pi glyph carrying the version, followed by the
 * realpath of the current directory. Static text: the only dynamic inputs are
 * VERSION and the cwd at startup.
 */
import type { ExtensionAPI, Theme } from "@earendil-works/pi-coding-agent";
import { VERSION } from "@earendil-works/pi-coding-agent";
import { truncateToWidth } from "@earendil-works/pi-tui";
import { BG_DEFAULT, bgAnsi, fgAnsi, fg as paletteFg, resolvePalette } from "./palette.js";
import * as nodeFs from "node:fs";
import * as nodePath from "node:path";

/** Brand colors, fixed across themes (pi-logo.ts CORAL/BLUE/YELLOW). */
const CORAL = "#e48a7a";
const BLUE = "#4f8eb3";
const YELLOW = "#eab65d";

/** The pi mark, 4 cells wide, 2 lines tall (ported from coding-agent
 *  pi-logo.ts: the top line's first cell is a coral half-block over a blue
 *  background — the blue lower half visually joins it to the `█▀` below). */
function glyphTop(): string {
	return ` ${fgAnsi(CORAL)}${bgAnsi(BLUE)}▀${BG_DEFAULT}${paletteFg(CORAL, "▀█")} `;
}

function glyphBottom(): string {
	return ` ${paletteFg(BLUE, "█▀")} ${paletteFg(YELLOW, "█")}`;
}

export class BannerComponent {
	render(width: number, theme: Theme): string[] {
		const bold = (s: string): string => theme.bold(s);
		const dim = (s: string): string => theme.fg("dim", s);
		// Set the active color mode (truecolor vs 256color) before the fg/bg helpers.
		resolvePalette(theme.name, () => undefined);
		// A space flanks the glyph; then bold "Pi" followed by the plain version.
		const cwd = nodeFs.realpathSync(nodePath.resolve(process.cwd()));
		const rows: string[] = ["", `${glyphTop()} ${bold("Pi")} ${dim(`v${VERSION}`)}`, `${glyphBottom()} ${dim(cwd)}`, ""];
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
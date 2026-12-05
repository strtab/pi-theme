/** Banner renders the glyph+version row plus every cheat-sheet hint, clamped to width. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { VERSION } from "@earendil-works/pi-coding-agent";
import { BannerComponent } from "../extension/banner.js";
import { FakeTheme } from "./harness.js";
import { plain, plainText, renderLines, width as vw } from "./helpers.js";

/** Bind theme so the helper's render(width) works, as the old banner tests did. */
function bind(banner: BannerComponent, theme: FakeTheme) {
	return { render: (width: number): string[] => banner.render(width, theme as never), invalidate: () => banner.invalidate() };
}

test("banner rows: glyph row, then hints with the glyph leading the first", () => {
	const theme = new FakeTheme();
	const banner = new BannerComponent();
	const rows = plain(bind(banner, theme), 100);
	assert.equal(rows[0], `▀▀█  v${VERSION}`);
	assert.equal(rows[1], "█▀ █ escape to interrupt");
	assert.equal(rows[2], "ctrl+c to clear");
	assert.equal(rows.at(-1), "alt+up to edit all queued messages");
	for (const row of rows) assert.ok(vw(row) <= 100);
});

test("glyph carries the pi-logo colors: coral/blue/yellow fg, blue bg on the top half-block", () => {
	const theme = new FakeTheme();
	const raw = renderLines(bind(new BannerComponent(), theme), 100);
	const fgAnsi = (hex: string): string => `\x1b[38;2;${hex.match(/\w\w/g)!.map((h) => parseInt(h, 16)).join(";")}m`;
	assert.ok(raw[0]!.includes(`${fgAnsi("e48a7a")}\x1b[48;2;79;142;179m▀`), "top cell: coral fg on blue bg");
	assert.ok(raw[0]!.includes(fgAnsi("e48a7a")), "coral on the top row");
	assert.ok(raw[1]!.includes(fgAnsi("4f8eb3")), "blue on the bottom row");
	assert.ok(raw[1]!.includes(fgAnsi("eab65d")), "yellow on the bottom row");
});

test("narrow width truncates instead of overflowing", () => {
	const theme = new FakeTheme();
	const banner = new BannerComponent();
	const bound = bind(banner, theme);
	for (const width of [1, 5, 17]) {
		const rows = plain(bound, width);
		assert.equal(rows.length, 18);
		for (const row of rows) assert.ok(vw(row) <= width, `row overflows at ${width}: ${row}`);
	}
});
/**
 * Render assertion helpers: pi-tui components all have render(width): string[]
 * (pi-tui tui.d.ts:11); rendered lines carry ANSI, and the plain* family uses
 * pi-tui's stripTerminalSequences to reduce them to plain text.
 */
import { stripTerminalSequences, visibleWidth } from "@earendil-works/pi-tui";

/** Render a component to an array of ANSI lines. */
export function renderLines(component: any, width = 80): string[] {
	return component.render(width);
}

/** Render a component to an array of plain-text lines (ANSI stripped). */
export function plain(component: any, width = 80): string[] {
	return renderLines(component, width).map((l) => stripTerminalSequences(l));
}

/** Render a component to plain text (lines joined with \n). */
export function plainText(component: any, width = 80): string {
	return plain(component, width).join("\n");
}

/** Visible width of plain text (CJK-friendly, surrogate-pair safe). */
export function width(text: string): number {
	return visibleWidth(text);
}

/** Wrap multi-line text by visible width (plain-text wrapper around pi-tui wrapTextWithAnsi). */
export function wrapPlain(text: string, width: number): string[] {
	const out: string[] = [];
	for (const line of text.split("\n")) {
		if (visibleWidth(line) <= width) {
			out.push(line);
			continue;
		}
		let cur = "";
		let curW = 0;
		for (const ch of line) {
			const w = visibleWidth(ch);
			if (curW + w > width) {
				out.push(cur);
				cur = ch;
				curW = w;
			} else {
				cur += ch;
				curW += w;
			}
		}
		if (cur) out.push(cur);
	}
	return out;
}

/** Wait one microtask cycle (let .then(invalidate)-style callbacks finish). */
export async function tick(): Promise<void> {
	await new Promise((r) => setImmediate(r));
}

/** Wait for a condition with a timeout (2s by default). Throws if never met. */
export async function waitFor(cond: () => boolean, timeoutMs = 2000, label = "condition"): Promise<void> {
	const start = Date.now();
	while (!cond()) {
		if (Date.now() - start > timeoutMs) throw new Error(`waitFor timeout: ${label}`);
		await new Promise((r) => setTimeout(r, 10));
	}
}

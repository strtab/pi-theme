/**
 * CC-style single-line status footer, via setFooter.
 *
 * Mirrors pi's built-in footer stats line (dist 0.84.2 footer.js), with two
 * deliberate deviations:
 *   - one line total: the pwd/cwd/branch line is not rendered;
 *   - left side is pi's stats: `↑in ↓out RcacheWrite... CH% $cost pct%/window`.
 * Right side is the model id with a `• thinkingLevel` suffix and a
 * `(provider)` prefix when several providers are configured.
 *
 * Usage totals are recomputed per render from session entries (pi's own loop),
 * so resume/compaction stay consistent without extra state. The custom
 * `detail` indicator (extra-detail flood guard) is appended dim.
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { homedir } from "node:os";
import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { isExtraDetail } from "./commands.js";

/**
 * Collapse the home-dir prefix of an absolute path to `~` (getDisplayPath,
 * file.ts:163-166): only rewrite when the path actually sits under home,
 * guarded by a `home + "/"` boundary. A bare `cwd.replace(HOME ?? "", "~")`
 * injects a stray leading `~` when HOME is unset (`replace("", "~")` matches
 * at index 0) (AUDIT §5 status-line.ts:66). Used by the banner.
 */
export function tildeHome(cwd: string): string {
	const home = homedir();
	if (!home) return cwd;
	if (cwd === home) return "~";
	if (cwd.startsWith(home + "/")) return "~" + cwd.slice(home.length);
	return cwd;
}

/** Minimal usage shape shared by assistant/toolResult/compaction entries. */
interface Usage {
	input?: number;
	output?: number;
	cacheRead?: number;
	cacheWrite?: number;
	cost?: { total?: number };
}

interface UsageTotals {
	input: number;
	output: number;
	cacheRead: number;
	cacheWrite: number;
	cost: number;
}

function addUsageToTotals(totals: UsageTotals, usage: Usage): void {
	totals.input += usage.input ?? 0;
	totals.output += usage.output ?? 0;
	totals.cacheRead += usage.cacheRead ?? 0;
	totals.cacheWrite += usage.cacheWrite ?? 0;
	totals.cost += usage.cost?.total ?? 0;
}

/** Same thresholds as pi's footer formatTokens (components/footer.js). */
function formatTokens(count: number): string {
	if (count < 1000) return count.toString();
	if (count < 10000) return `${(count / 1000).toFixed(1)}k`;
	if (count < 1000000) return `${Math.round(count / 1000)}k`;
	if (count < 10000000) return `${(count / 1000000).toFixed(1)}M`;
	return `${Math.round(count / 1000000)}M`;
}

export function registerStatusLine(pi: ExtensionAPI): void {
	pi.on("session_start", async (_event, ctx) => {
		if (ctx.mode !== "tui") return;

		ctx.ui.setFooter((_tui, theme, footerData) => ({
			dispose() {},
			invalidate() {},
			render(width: number): string[] {
				// Cumulative usage from ALL session entries (not just the branch).
				const totals: UsageTotals = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 };
				let latestCacheHitRate: number | undefined;
				for (const entry of ctx.sessionManager.getEntries()) {
					if (entry.type === "message" && entry.message.role === "assistant") {
						addUsageToTotals(totals, entry.message.usage ?? {});
						const promptTokens = (entry.message.usage?.input ?? 0) + (entry.message.usage?.cacheRead ?? 0) + (entry.message.usage?.cacheWrite ?? 0);
						latestCacheHitRate = promptTokens > 0 ? ((entry.message.usage?.cacheRead ?? 0) / promptTokens) * 100 : undefined;
					} else if (entry.type === "message" && entry.message.role === "toolResult" && entry.message.usage) {
						addUsageToTotals(totals, entry.message.usage);
					} else if ((entry.type === "branch_summary" || entry.type === "compaction") && entry.usage) {
						addUsageToTotals(totals, entry.usage);
					}
				}

				const statsParts: string[] = [];
				if (totals.input) statsParts.push(`↑${formatTokens(totals.input)}`);
				if (totals.output) statsParts.push(`↓${formatTokens(totals.output)}`);
				if (totals.cacheRead) statsParts.push(`R${formatTokens(totals.cacheRead)}`);
				if (totals.cacheWrite) statsParts.push(`W${formatTokens(totals.cacheWrite)}`);
				if ((totals.cacheRead > 0 || totals.cacheWrite > 0) && latestCacheHitRate !== undefined) {
					statsParts.push(`CH${latestCacheHitRate.toFixed(1)}%`);
				}
				if (totals.cost) statsParts.push(`$${totals.cost.toFixed(3)}`);

				// Context segment. ctx.getContextUsage() handles compaction
				// correctly (percent null when unknown until the next response).
				const contextUsage = ctx.getContextUsage();
				const contextWindow = contextUsage?.contextWindow ?? ctx.model?.contextWindow ?? 0;
				const percent = contextUsage?.percent;
				const contextDisplay = percent == null ? `?/${formatTokens(contextWindow)} (auto)` : `${percent.toFixed(1)}%/${formatTokens(contextWindow)} (auto)`;
				let contextSegment = contextDisplay;
				if (percent != null && percent > 90) contextSegment = theme.fg("error", contextDisplay);
				else if (percent != null && percent > 70) contextSegment = theme.fg("warning", contextDisplay);
				statsParts.push(contextSegment);

				// extra detail (≈CC verbose) is a persistent toggle; when triggered accidentally
				// it can flood thousands of lines per screen, so it must be visible in the
				// status bar — otherwise users have no way to know the source of the flood
				// (2026-09-22 incident). Dim mode indicator only: warning is reserved for
				// states like near-exhaustion, not mode toggles. Rendered as its own dim part
				// so it survives truncation of the stats before it.
				const detailPart = isExtraDetail() ? theme.fg("dim", "detail") : undefined;
				let statsLeft = statsParts.join(" ");
				if (detailPart) statsLeft = statsLeft ? `${statsLeft} ${detailPart}` : detailPart;
				let statsLeftWidth = visibleWidth(statsLeft);
				if (statsLeftWidth > width) {
					statsLeft = truncateToWidth(statsLeft, width, "...");
					statsLeftWidth = visibleWidth(statsLeft);
				}

				// Right side: model id, thinking suffix when the model reasons,
				// optional (provider) prefix when several providers exist and it fits.
				const modelName = ctx.model?.id || "no-model";
				let rightSide = modelName;
				if (ctx.model?.reasoning) {
					const level = ctx.thinkingLevel ?? "off";
					rightSide = level === "off" ? `${modelName} • thinking off` : `${modelName} • ${level}`;
				}
				let rightSideWithoutProvider = rightSide;
				if (footerData.getAvailableProviderCount() > 1 && ctx.model) {
					rightSide = `(${ctx.model.provider}) ${rightSideWithoutProvider}`;
					if (statsLeftWidth + 2 + visibleWidth(rightSide) > width) {
						rightSide = rightSideWithoutProvider;
					}
				}

				const rightSideWidth = visibleWidth(rightSide);
				const minPadding = 2;
				let statsLine: string;
				if (statsLeftWidth + minPadding + rightSideWidth <= width) {
					statsLine = statsLeft + " ".repeat(width - statsLeftWidth - rightSideWidth) + rightSide;
				} else {
					const availableForRight = width - statsLeftWidth - minPadding;
					if (availableForRight > 0) {
						const truncatedRight = truncateToWidth(rightSide, availableForRight, "");
						const padding = " ".repeat(Math.max(0, width - statsLeftWidth - visibleWidth(truncatedRight)));
						statsLine = statsLeft + padding + truncatedRight;
					} else {
						statsLine = statsLeft;
					}
				}

				// Dim each part separately: statsLeft may contain color codes (context %)
				// ending in a reset that would clear an outer dim wrapper.
				const dimStatsLeft = theme.fg("dim", statsLeft);
				const dimRemainder = theme.fg("dim", statsLine.slice(statsLeft.length));
				return [truncateToWidth(dimStatsLeft + dimRemainder, width, "")];
			},
		}));
	});
}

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
import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { isExtraDetail } from "./commands.js";
import {
  currentStreamTokens,
  currentStreamTps,
  currentPrefillTps,
} from "./spinner.js";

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
        const totals: UsageTotals = {
          input: 0,
          output: 0,
          cacheRead: 0,
          cacheWrite: 0,
          cost: 0,
        };
        let latestCacheHitRate: number | undefined;
        for (const entry of ctx.sessionManager.getEntries()) {
          if (entry.type === "message" && entry.message.role === "assistant") {
            addUsageToTotals(totals, entry.message.usage ?? {});
            const promptTokens =
              (entry.message.usage?.input ?? 0) +
              (entry.message.usage?.cacheRead ?? 0) +
              (entry.message.usage?.cacheWrite ?? 0);
            latestCacheHitRate =
              promptTokens > 0
                ? ((entry.message.usage?.cacheRead ?? 0) / promptTokens) * 100
                : undefined;
          } else if (
            entry.type === "message" &&
            entry.message.role === "toolResult" &&
            entry.message.usage
          ) {
            addUsageToTotals(totals, entry.message.usage);
          } else if (
            (entry.type === "branch_summary" || entry.type === "compaction") &&
            entry.usage
          ) {
            addUsageToTotals(totals, entry.usage);
          }
        }

        // Live in-flight values: the streaming message is not in the session
        // entries yet, so fold its estimated tokens into the totals here —
        // otherwise ↓out/$cost only update at message_end. The footer
        // re-renders every frame (the spinner's 50ms loop drives renders),
        // so all metrics tick live during generation.
        const streamTokens = currentStreamTokens();
        if (streamTokens > 0) {
          totals.output += streamTokens;
          // Catalog price is per million tokens (pi-ai models.js calculateCost);
          // estimate the in-flight output cost the same way.
          const outRate = ctx.model?.cost?.output;
          if (outRate) totals.cost += (streamTokens / 1_000_000) * outRate;
        }

        const statsParts: string[] = [];
        if (totals.input) statsParts.push(`↑${formatTokens(totals.input)}`);
        if (totals.output) statsParts.push(`↓${formatTokens(totals.output)}`);
        if (totals.cacheRead)
          statsParts.push(`R${formatTokens(totals.cacheRead)}`);
        if (totals.cacheWrite)
          statsParts.push(`W${formatTokens(totals.cacheWrite)}`);
        if (
          (totals.cacheRead > 0 || totals.cacheWrite > 0) &&
          latestCacheHitRate !== undefined
        ) {
          statsParts.push(`CH${latestCacheHitRate.toFixed(1)}%`);
        }
        if (totals.cost) statsParts.push(`$${totals.cost.toFixed(3)}`);

        // Context segment. ctx.getContextUsage() handles compaction
        // correctly (percent null when unknown until the next response).
        // Like the spinner byline, add the live estimate of the in-flight
        // response (0 when idle) so the percent ticks up during streaming.
        const contextUsage = ctx.getContextUsage();
        const contextWindow =
          contextUsage?.contextWindow ?? ctx.model?.contextWindow ?? 0;
        const percent = contextUsage?.percent;
        let contextDisplay: string;
        if (percent == null) {
          contextDisplay = `?/${formatTokens(contextWindow)}`;
        } else {
          const liveTokens = (contextUsage?.tokens ?? 0) + streamTokens;
          contextDisplay = `${((liveTokens / contextWindow) * 100).toFixed(1)}%/${formatTokens(contextWindow)}`;
        }
        statsParts.push(contextDisplay);

        // extra detail (≈CC verbose) is a persistent toggle; when triggered accidentally
        // it can flood thousands of lines per screen, so it must be visible in the
        // status bar — otherwise users have no way to know the source of the flood
        // (2026-09-22 incident). Dim mode indicator only: warning is reserved for
        // states like near-exhaustion, not mode toggles. Rendered as its own dim part
        // so it survives truncation of the stats before it.
        const detailPart = isExtraDetail()
          ? theme.fg("dim", "detail")
          : undefined;
        let statsLeft = statsParts.join(" ");
        if (detailPart)
          statsLeft = statsLeft ? `${statsLeft} ${detailPart}` : detailPart;
        // Live generation speed is the last metric on the line.
        const tps = currentStreamTps();
        if (tps > 0)
          statsLeft = statsLeft
            ? `${statsLeft} ${tps.toFixed(1)}t/s`
            : `${tps.toFixed(1)}t/s`;
        // Live prompt-processing (prefill) speed, same treatment. Mutually
        // exclusive with the generation rate: no tokens stream until prefill
        // finishes, so both never show at once.
        const prefillTps = currentPrefillTps();
        if (prefillTps > 0)
          statsLeft = statsLeft
            ? `${statsLeft} ${prefillTps.toFixed(1)}t/s`
            : `${prefillTps.toFixed(1)}t/s`;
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
          rightSide =
            level === "off" ? `${modelName} off` : `${modelName} ${level}`;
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
          statsLine =
            statsLeft +
            " ".repeat(width - statsLeftWidth - rightSideWidth) +
            rightSide;
        } else {
          const availableForRight = width - statsLeftWidth - minPadding;
          if (availableForRight > 0) {
            const truncatedRight = truncateToWidth(
              rightSide,
              availableForRight,
              "",
            );
            const padding = " ".repeat(
              Math.max(
                0,
                width - statsLeftWidth - visibleWidth(truncatedRight),
              ),
            );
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

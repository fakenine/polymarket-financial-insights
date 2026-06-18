import { z } from "zod";
import type { GammaClient } from "../polymarket/gammaClient.js";
import type {
  RawEvent,
  RawMarket,
  EventBrief,
  BriefOutcome,
  BriefMarket,
} from "../polymarket/types.js";
import {
  toProbabilities,
  parseStringArray,
  eventStatus,
  normalizeVolume,
  classifyReliability,
  trendFromChange,
  resolvedLabel,
} from "../format/snapshot.js";

export const getMarketSnapshotSchema = {
  eventIdOrSlug: z
    .string()
    .min(1)
    .describe("Polymarket event id or slug (from a search_markets candidate)."),
};

const DISCLAIMER =
  "Polymarket prices reflect crowd betting and sentiment, not guaranteed forecasts. Treat as one input among others, not a prediction.";

/** Build the per-outcome rows for one market. Trust signals are market-level
 *  (same on each outcome); the 7d/1d change is the market's (Yes-side) move, so
 *  for a 2-outcome market the complementary outcome's change is negated. */
function buildOutcomes(m: RawMarket): BriefOutcome[] {
  const probs = toProbabilities(m.outcomes, m.outcomePrices);
  if (probs.length === 0) return [];
  const spread = normalizeVolume(m.spread);
  const volume24h = normalizeVolume(m.volume24hr);
  const reliability = classifyReliability(spread, volume24h);
  const c1 = normalizeVolume(m.oneDayPriceChange);
  const c7 = normalizeVolume(m.oneWeekPriceChange);
  const binary = probs.length === 2;
  const tokenIds = parseStringArray(m.clobTokenIds);
  return probs.map((p, i) => {
    const sign = i === 0 ? 1 : binary ? -1 : null;
    const change1d = sign === null || c1 === null ? null : c1 * sign;
    const change7d = sign === null || c7 === null ? null : c7 * sign;
    return {
      label: p.label,
      probability: p.probability,
      change1d,
      change7d,
      trend: trendFromChange(change7d),
      reliability,
      spread,
      volume24h,
      tokenId: tokenIds[i] ?? null,
    };
  });
}

/** For a negRisk event, take each market's first ("Yes") outcome as a rung,
 *  relabel it with the market's groupItemTitle, and sort by probability desc. */
function buildLadder(built: { raw: RawMarket; outcomes: BriefOutcome[] }[]): BriefOutcome[] {
  return built
    .map(({ raw, outcomes }) => ({ ...outcomes[0], label: raw.groupItemTitle ?? outcomes[0].label }))
    .sort((a, b) => b.probability - a.probability);
}

export function makeGetMarketSnapshotHandler(gamma: GammaClient) {
  return async (args: { eventIdOrSlug: string }) => {
    const ev = await gamma.getEventByIdOrSlug(args.eventIdOrSlug);
    if (!ev) {
      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify({ message: `No market found for "${args.eventIdOrSlug}".` }),
          },
        ],
      };
    }

    const status = eventStatus(ev.closed, ev.active);
    const rawMarkets = (ev.markets ?? []).filter(
      (m) => toProbabilities(m.outcomes, m.outcomePrices).length > 0,
    );
    const built = rawMarkets.map((m) => ({ raw: m, outcomes: buildOutcomes(m) }));

    const base: EventBrief = {
      eventId: ev.id,
      slug: ev.slug ?? "",
      title: ev.title ?? "",
      url: ev.slug ? `https://polymarket.com/event/${ev.slug}` : "",
      status,
      endDate: ev.endDate,
      kind: "binary",
      resolutionRules: null,
      resolvedOutcome: null,
      disclaimer: DISCLAIMER,
    };

    let brief: EventBrief;
    if (ev.negRisk === true && built.length > 1) {
      const ladder = buildLadder(built);
      brief = {
        ...base,
        kind: "ladder",
        resolutionRules: ev.description ?? null,
        resolvedOutcome: status === "closed" ? resolvedLabel(ladder) : null,
        ladder,
      };
    } else if (built.length === 1) {
      const only = built[0];
      brief = {
        ...base,
        kind: "binary",
        resolutionRules: only.raw.description ?? ev.description ?? null,
        resolvedOutcome: status === "closed" ? resolvedLabel(only.outcomes) : null,
        outcomes: only.outcomes,
      };
    } else {
      const markets: BriefMarket[] = built.map(({ raw, outcomes }) => ({
        marketId: raw.id,
        question: raw.question ?? "",
        resolutionRules: raw.description ?? null,
        outcomes,
      }));
      brief = {
        ...base,
        kind: "grouped",
        resolutionRules: ev.description ?? null,
        resolvedOutcome: null,
        markets,
      };
    }

    return { content: [{ type: "text" as const, text: JSON.stringify(brief, null, 2) }] };
  };
}

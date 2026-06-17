import { z } from "zod";
import type { GammaClient } from "../polymarket/gammaClient.js";
import type { ClobClient } from "../polymarket/clobClient.js";
import type {
  RawEvent,
  RawMarket,
  EventSnapshot,
  MarketSnapshot,
  OutcomeSnapshot,
  PriceSeries,
} from "../polymarket/types.js";
import {
  toProbabilities,
  compute24hChange,
  normalizeVolume,
  parseStringArray,
} from "../format/snapshot.js";

export const getMarketSnapshotSchema = {
  eventIdOrSlug: z
    .string()
    .min(1)
    .describe("Polymarket event id or slug (from a search_markets candidate)."),
};

const SNAPSHOT_INTERVAL = "1w";
const SNAPSHOT_FIDELITY = 60;

export function makeGetMarketSnapshotHandler(
  gamma: GammaClient,
  clob: ClobClient,
  now: () => number = Date.now,
) {
  return async (args: { eventIdOrSlug: string }) => {
    const ev = await gamma.getEventByIdOrSlug(args.eventIdOrSlug);
    if (!ev) {
      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify({
              message: `No market found for "${args.eventIdOrSlug}".`,
            }),
          },
        ],
      };
    }

    const nowTs = Math.floor(now() / 1000);
    const markets: MarketSnapshot[] = [];
    const priceHistory: PriceSeries[] = [];

    for (const m of ev.markets ?? []) {
      const probs = toProbabilities(m.outcomes, m.outcomePrices);
      const tokenIds = parseStringArray(m.clobTokenIds);

      let change0: number | null = null;
      if (tokenIds.length > 0) {
        const points = await clob.getPricesHistory(tokenIds[0], {
          interval: SNAPSHOT_INTERVAL,
          fidelity: SNAPSHOT_FIDELITY,
        });
        change0 = compute24hChange(points, nowTs);
        if (points.length > 0) {
          priceHistory.push({
            tokenId: tokenIds[0],
            label: probs[0]?.label ?? "outcome 0",
            points,
          });
        }
      }

      const outcomes: OutcomeSnapshot[] = probs.map((p, i) => ({
        label: p.label,
        probability: p.probability,
        change24h:
          i === 0 ? change0 : probs.length === 2 && change0 !== null ? -change0 : null,
      }));

      markets.push({ marketId: m.id, question: m.question ?? "", outcomes });
    }

    const snapshot: EventSnapshot = {
      eventId: ev.id,
      slug: ev.slug ?? "",
      title: ev.title ?? "",
      url: ev.slug ? `https://polymarket.com/event/${ev.slug}` : "",
      status: ev.closed ? "closed" : "open",
      endDate: ev.endDate,
      resolutionSource: firstResolutionSource(ev),
      volume: normalizeVolume(ev.volume),
      liquidity: normalizeVolume(ev.liquidity),
      markets,
      priceHistory,
    };

    return { content: [{ type: "text" as const, text: JSON.stringify(snapshot, null, 2) }] };
  };
}

function firstResolutionSource(ev: RawEvent): string | null {
  const m = (ev.markets ?? []).find((mk: RawMarket) => mk.resolutionSource);
  return m?.resolutionSource ?? null;
}

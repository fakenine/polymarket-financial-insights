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
  PricePoint,
} from "../polymarket/types.js";
import {
  toProbabilities,
  compute24hChange,
  eventStatus,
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

    // Build each market concurrently (one CLOB call per outcome). A failed
    // price-history fetch degrades to an empty series rather than failing the
    // whole snapshot. Markets with no parseable outcomes are dropped.
    const built = await Promise.all(
      (ev.markets ?? []).map(async (m) => {
        const probs = toProbabilities(m.outcomes, m.outcomePrices);
        if (probs.length === 0) return null;
        const tokenIds = parseStringArray(m.clobTokenIds);

        const histories = await Promise.all(
          tokenIds.map((tokenId) =>
            clob
              .getPricesHistory(tokenId, {
                interval: SNAPSHOT_INTERVAL,
                fidelity: SNAPSHOT_FIDELITY,
              })
              .catch(() => [] as PricePoint[]),
          ),
        );

        const outcomes: OutcomeSnapshot[] = probs.map((p, i) => ({
          label: p.label,
          probability: p.probability,
          change24h: histories[i] ? compute24hChange(histories[i], nowTs) : null,
        }));

        const series: PriceSeries[] = [];
        tokenIds.forEach((tokenId, i) => {
          const points = histories[i];
          if (points && points.length > 0) {
            series.push({ tokenId, label: probs[i]?.label ?? `outcome ${i}`, points });
          }
        });

        const market: MarketSnapshot = { marketId: m.id, question: m.question ?? "", outcomes };
        return { market, series };
      }),
    );

    const markets: MarketSnapshot[] = [];
    const priceHistory: PriceSeries[] = [];
    for (const b of built) {
      if (!b) continue;
      markets.push(b.market);
      priceHistory.push(...b.series);
    }

    const snapshot: EventSnapshot = {
      eventId: ev.id,
      slug: ev.slug ?? "",
      title: ev.title ?? "",
      url: ev.slug ? `https://polymarket.com/event/${ev.slug}` : "",
      status: eventStatus(ev.closed, ev.active),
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

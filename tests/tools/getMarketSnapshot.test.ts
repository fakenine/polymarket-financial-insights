import { describe, it, expect } from "vitest";
import { makeGetMarketSnapshotHandler } from "../../src/tools/getMarketSnapshot.js";
import type { RawEvent, PricePoint } from "../../src/polymarket/types.js";
import eventFixture from "../fixtures/gamma-event.json" with { type: "json" };
import historyFixture from "../fixtures/clob-history.json" with { type: "json" };

// milliseconds (Date.now() units); the handler divides by 1000 → 1750100000s,
// matching the latest point's `t` in clob-history.json.
const NOW = 1750100000 * 1000;

function fakeGamma(ev: RawEvent | null) {
  return { getEventByIdOrSlug: async () => ev } as any;
}
function fakeClob(points: PricePoint[]) {
  return { getPricesHistory: async () => points } as any;
}

describe("get_market_snapshot handler", () => {
  it("builds a structured snapshot with probabilities, 24h change and history", async () => {
    const handler = makeGetMarketSnapshotHandler(
      fakeGamma(eventFixture as unknown as RawEvent),
      fakeClob(historyFixture.history as PricePoint[]),
      () => NOW,
    );
    const res = await handler({ eventIdOrSlug: "100" });
    const snap = JSON.parse(res.content[0].text);

    expect(snap.eventId).toBe("100");
    expect(snap.url).toBe("https://polymarket.com/event/fed-decision-july-2026");
    expect(snap.status).toBe("open");
    expect(snap.resolutionSource).toBe("Federal Reserve FOMC statement");

    const market = snap.markets[0];
    expect(market.outcomes[0]).toMatchObject({ label: "Yes", probability: 0.28 });
    // latest 0.28 minus point closest to NOW-86400 (0.12) => 0.16
    expect(market.outcomes[0].change24h).toBeCloseTo(0.16, 5);
    // binary complement
    expect(market.outcomes[1]).toMatchObject({ label: "No", probability: 0.72 });
    expect(market.outcomes[1].change24h).toBeCloseTo(-0.16, 5);

    expect(snap.priceHistory[0].tokenId).toBe("111");
    expect(snap.priceHistory[0].points).toHaveLength(3);
  });

  it("returns an explicit message when the event is not found", async () => {
    const handler = makeGetMarketSnapshotHandler(fakeGamma(null), fakeClob([]), () => NOW);
    const res = await handler({ eventIdOrSlug: "nope" });
    const parsed = JSON.parse(res.content[0].text);
    expect(parsed.message).toMatch(/no market found/i);
  });
});

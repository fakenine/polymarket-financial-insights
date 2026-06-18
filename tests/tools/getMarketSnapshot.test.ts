import { describe, it, expect } from "vitest";
import { makeGetMarketSnapshotHandler } from "../../src/tools/getMarketSnapshot.js";
import type { RawEvent } from "../../src/polymarket/types.js";
import eventFixture from "../fixtures/gamma-event.json" with { type: "json" };
import ladderFixture from "../fixtures/gamma-ladder.json" with { type: "json" };
import groupedFixture from "../fixtures/gamma-grouped.json" with { type: "json" };

function fakeGamma(ev: RawEvent | null) {
  return { getEventByIdOrSlug: async () => ev } as any;
}

describe("get_market_snapshot handler", () => {
  it("emits a binary brief with trust + trajectory signals", async () => {
    const handler = makeGetMarketSnapshotHandler(fakeGamma(eventFixture as unknown as RawEvent));
    const res = await handler({ eventIdOrSlug: "100" });
    const brief = JSON.parse(res.content[0].text);

    expect(brief.eventId).toBe("100");
    expect(brief.url).toBe("https://polymarket.com/event/fed-decision-july-2026");
    expect(brief.status).toBe("open");
    expect(brief.kind).toBe("binary");
    expect(brief.disclaimer).toMatch(/not guaranteed forecasts/i);
    expect(brief.resolutionRules).toMatch(/FOMC lowers the target range/i);
    expect(brief.resolvedOutcome).toBeNull();

    const [yes, no] = brief.outcomes;
    expect(yes).toMatchObject({
      label: "Yes",
      probability: 0.28,
      change7d: 0.08,
      trend: "rising",
      reliability: "high", // spread 0.01 tight, volume24hr 250k active
    });
    // complementary outcome's change is negated
    expect(no).toMatchObject({ label: "No", probability: 0.72, change7d: -0.08, trend: "falling" });

    // token ids are surfaced per outcome
    expect(yes.tokenId).toBe("111");
    expect(no.tokenId).toBe("222");

    // 1d change: fixture has oneDayPriceChange 0.03; No side is negated
    expect(no.change1d).toBeCloseTo(-0.03, 6);

    // the brief carries no price-history payload
    expect(brief.priceHistory).toBeUndefined();
  });

  it("reports the winner for a closed event", async () => {
    const closed = JSON.parse(JSON.stringify(eventFixture));
    closed.closed = true;
    closed.markets[0].outcomePrices = '["1", "0"]';
    const handler = makeGetMarketSnapshotHandler(fakeGamma(closed as RawEvent));
    const brief = JSON.parse((await handler({ eventIdOrSlug: "100" })).content[0].text);
    expect(brief.status).toBe("closed");
    expect(brief.resolvedOutcome).toBe("Yes");
  });

  it("returns an explicit message when the event is not found", async () => {
    const handler = makeGetMarketSnapshotHandler(fakeGamma(null));
    const res = await handler({ eventIdOrSlug: "nope" });
    expect(JSON.parse(res.content[0].text).message).toMatch(/no market found/i);
  });

  it("collapses a negRisk event into a sorted ladder of rungs", async () => {
    const handler = makeGetMarketSnapshotHandler(fakeGamma(ladderFixture as unknown as RawEvent));
    const brief = JSON.parse((await handler({ eventIdOrSlug: "300" })).content[0].text);

    expect(brief.kind).toBe("ladder");
    expect(brief.outcomes).toBeUndefined();
    expect(brief.markets).toBeUndefined();
    expect(brief.resolutionRules).toMatch(/target range in July 2026/i);

    expect(brief.ladder.map((r: any) => r.label)).toEqual(["Hold", "Cut 25 bps", "Cut 50 bps"]);
    expect(brief.ladder[0]).toMatchObject({ probability: 0.6, change7d: 0.05, trend: "rising" });
    // thin rung: spread 0.06 wide => low reliability
    expect(brief.ladder[2]).toMatchObject({ probability: 0.1, reliability: "low" });
  });

  it("emits a grouped brief for a multi-market non-negRisk event", async () => {
    const handler = makeGetMarketSnapshotHandler(fakeGamma(groupedFixture as unknown as RawEvent));
    const brief = JSON.parse((await handler({ eventIdOrSlug: "400" })).content[0].text);
    expect(brief.kind).toBe("grouped");
    expect(brief.outcomes).toBeUndefined();
    expect(brief.ladder).toBeUndefined();
    expect(brief.markets).toHaveLength(2);
    expect(brief.markets[0]).toMatchObject({ marketId: "500", question: expect.any(String) });
    expect(brief.markets[0].resolutionRules).toMatch(/Apple/i);
    expect(brief.markets[0].outcomes[0].tokenId).toBe("d1");
  });

  it("does not synthesize a single winner for a closed grouped event", async () => {
    const closed = JSON.parse(JSON.stringify(groupedFixture));
    closed.closed = true;
    closed.markets[0].outcomePrices = '["1", "0"]';
    const handler = makeGetMarketSnapshotHandler(fakeGamma(closed as RawEvent));
    const brief = JSON.parse((await handler({ eventIdOrSlug: "400" })).content[0].text);
    expect(brief.kind).toBe("grouped");
    expect(brief.status).toBe("closed");
    expect(brief.resolvedOutcome).toBeNull();
  });
});

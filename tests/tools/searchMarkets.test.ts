import { describe, it, expect } from "vitest";
import { makeSearchMarketsHandler } from "../../src/tools/searchMarkets.js";
import type { RawEvent } from "../../src/polymarket/types.js";

function fakeGamma(events: RawEvent[]) {
  return { searchEvents: async () => events } as any;
}

const sample: RawEvent = {
  id: "100",
  slug: "fed-decision-july-2026",
  title: "Fed decision July 2026",
  description: "Will the Fed cut rates at the July 2026 FOMC meeting?",
  volume: 1500000,
  liquidity: 50000,
  startDate: null,
  endDate: "2026-07-31T00:00:00Z",
  closed: false,
  active: true,
  markets: [],
};

describe("search_markets handler", () => {
  it("maps events to concise candidates", async () => {
    const handler = makeSearchMarketsHandler(fakeGamma([sample]));
    const res = await handler({ query: "fed" });
    const parsed = JSON.parse(res.content[0].text);
    expect(parsed.candidates).toEqual([
      {
        title: "Fed decision July 2026",
        slug: "fed-decision-july-2026",
        eventId: "100",
        description: "Will the Fed cut rates at the July 2026 FOMC meeting?",
        status: "open",
        endDate: "2026-07-31T00:00:00Z",
        volume: 1500000,
      },
    ]);
  });

  it("returns an explicit message when there are no results", async () => {
    const handler = makeSearchMarketsHandler(fakeGamma([]));
    const res = await handler({ query: "nothing" });
    const parsed = JSON.parse(res.content[0].text);
    expect(parsed.candidates).toEqual([]);
    expect(parsed.message).toMatch(/no markets found/i);
  });
});

import { describe, it, expect } from "vitest";
import { makeGetPriceHistoryHandler } from "../../src/tools/getPriceHistory.js";
import type { PricePoint } from "../../src/polymarket/types.js";

function fakeClob(points: PricePoint[], spy?: (args: any) => void) {
  return {
    getPricesHistory: async (_tokenId: string, opts: any) => {
      spy?.(opts);
      return points;
    },
  } as any;
}

describe("get_price_history handler", () => {
  it("returns the series and echoes the interval", async () => {
    const handler = makeGetPriceHistoryHandler(
      fakeClob([
        { t: 1, p: 0.1 },
        { t: 2, p: 0.2 },
      ]),
    );
    const res = await handler({ tokenId: "111", interval: "1d" });
    const parsed = JSON.parse(res.content[0].text);
    expect(parsed.tokenId).toBe("111");
    expect(parsed.interval).toBe("1d");
    expect(parsed.points).toHaveLength(2);
    expect(parsed.volatility).toBeCloseTo(0.05, 6); // stdev of [0.1, 0.2]
  });

  it("passes interval and fidelity through to the client", async () => {
    let seen: any;
    const handler = makeGetPriceHistoryHandler(fakeClob([{ t: 1, p: 0.1 }], (o) => (seen = o)));
    await handler({ tokenId: "111", interval: "6h", fidelity: 5 });
    expect(seen).toMatchObject({ interval: "6h", fidelity: 5 });
  });

  it("reports an explicit message on empty history", async () => {
    const handler = makeGetPriceHistoryHandler(fakeClob([]));
    const res = await handler({ tokenId: "111" });
    const parsed = JSON.parse(res.content[0].text);
    expect(parsed.points).toEqual([]);
    expect(parsed.volatility).toBeNull();
    expect(parsed.message).toMatch(/no price history/i);
  });
});

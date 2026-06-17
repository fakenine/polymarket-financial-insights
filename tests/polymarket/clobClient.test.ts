import { describe, it, expect, vi, afterEach } from "vitest";
import { ClobClient } from "../../src/polymarket/clobClient.js";
import history from "../fixtures/clob-history.json" with { type: "json" };

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

afterEach(() => vi.unstubAllGlobals());

describe("ClobClient", () => {
  it("returns the history array as PricePoint[]", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse(history)));
    const points = await new ClobClient().getPricesHistory("111");
    expect(points).toHaveLength(3);
    expect(points[0]).toEqual({ t: 1750000000, p: 0.1 });
  });

  it("passes the token id as `market` and applies interval/fidelity defaults", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(history));
    vi.stubGlobal("fetch", fetchMock);
    await new ClobClient().getPricesHistory("111");
    const url = fetchMock.mock.calls[0][0] as string;
    expect(url).toContain("market=111");
    expect(url).toContain("interval=1w");
    expect(url).toContain("fidelity=60");
  });

  it("uses explicit interval/startTs/endTs when given (and omits interval if a range is set)", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(history));
    vi.stubGlobal("fetch", fetchMock);
    await new ClobClient().getPricesHistory("111", { startTs: 1, endTs: 2, fidelity: 10 });
    const url = fetchMock.mock.calls[0][0] as string;
    expect(url).toContain("startTs=1");
    expect(url).toContain("endTs=2");
    expect(url).toContain("fidelity=10");
    expect(url).not.toContain("interval=");
  });

  it("returns [] when history is missing", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({})));
    const points = await new ClobClient().getPricesHistory("111");
    expect(points).toEqual([]);
  });
});

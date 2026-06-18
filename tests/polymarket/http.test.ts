import { describe, it, expect, vi, afterEach } from "vitest";
import { getJson, PolymarketApiError } from "../../src/polymarket/http.js";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

afterEach(() => vi.unstubAllGlobals());

describe("getJson", () => {
  it("returns parsed JSON on 200", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ ok: 1 })));
    await expect(getJson("https://x.test/a")).resolves.toEqual({ ok: 1 });
  });

  it("retries once on 5xx then succeeds", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({}, 503))
      .mockResolvedValueOnce(jsonResponse({ ok: 2 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(getJson("https://x.test/a")).resolves.toEqual({ ok: 2 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("throws PolymarketApiError with status on a non-retried 4xx", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({}, 404));
    vi.stubGlobal("fetch", fetchMock);
    await expect(getJson("https://x.test/a")).rejects.toMatchObject({
      kind: "http",
      status: 404,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1); // no retry on 4xx
  });

  it("retries on network error then gives up as PolymarketApiError", async () => {
    const fetchMock = vi.fn().mockRejectedValue(new TypeError("boom"));
    vi.stubGlobal("fetch", fetchMock);
    await expect(getJson("https://x.test/a", { retries: 1 })).rejects.toBeInstanceOf(
      PolymarketApiError,
    );
    expect(fetchMock).toHaveBeenCalledTimes(2); // initial + 1 retry
  });

  it("always throws a PolymarketApiError, never undefined, even with retries < 0", async () => {
    vi.stubGlobal("fetch", vi.fn());
    await expect(getJson("https://x.test/a", { retries: -1 })).rejects.toBeInstanceOf(
      PolymarketApiError,
    );
  });
});

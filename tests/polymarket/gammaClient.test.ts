import { describe, it, expect, vi, afterEach } from "vitest";
import { GammaClient } from "../../src/polymarket/gammaClient.js";
import { TtlCache } from "../../src/polymarket/cache.js";
import search from "../fixtures/gamma-search.json" with { type: "json" };
import event from "../fixtures/gamma-event.json" with { type: "json" };

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

afterEach(() => vi.unstubAllGlobals());

describe("GammaClient", () => {
  it("searchEvents returns the events array", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse(search)));
    const events = await new GammaClient().searchEvents("fed");
    expect(events).toHaveLength(1);
    expect(events[0].slug).toBe("fed-decision-july-2026");
  });

  it("searchEvents serves a second identical call from cache (one fetch)", async () => {
    let t = 0;
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(search));
    vi.stubGlobal("fetch", fetchMock);
    const client = new GammaClient({ cache: new TtlCache(60_000, () => t) });
    await client.searchEvents("fed");
    await client.searchEvents("fed");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("getEventByIdOrSlug fetches /events/{id} for a numeric id", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(event));
    vi.stubGlobal("fetch", fetchMock);
    const ev = await new GammaClient().getEventByIdOrSlug("100");
    expect(ev?.id).toBe("100");
    expect(fetchMock.mock.calls[0][0]).toContain("/events/100");
  });

  it("getEventByIdOrSlug fetches /events?slug= for a non-numeric id and takes the first", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse([event]));
    vi.stubGlobal("fetch", fetchMock);
    const ev = await new GammaClient().getEventByIdOrSlug("fed-decision-july-2026");
    expect(ev?.slug).toBe("fed-decision-july-2026");
    expect(fetchMock.mock.calls[0][0]).toContain("slug=fed-decision-july-2026");
  });

  it("getEventByIdOrSlug returns null on 404", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({}, 404)));
    const ev = await new GammaClient().getEventByIdOrSlug("999");
    expect(ev).toBeNull();
  });
});

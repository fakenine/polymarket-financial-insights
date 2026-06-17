import { getJson, PolymarketApiError } from "./http.js";
import { TtlCache } from "./cache.js";
import type { RawEvent, RawSearchResponse } from "./types.js";

const DEFAULT_BASE = "https://gamma-api.polymarket.com";

export class GammaClient {
  private cache: TtlCache<unknown>;
  private baseUrl: string;

  constructor(opts: { cache?: TtlCache<unknown>; baseUrl?: string } = {}) {
    this.cache = opts.cache ?? new TtlCache(60_000);
    this.baseUrl = opts.baseUrl ?? DEFAULT_BASE;
  }

  private async cached<T>(key: string, fetcher: () => Promise<T>): Promise<T> {
    const hit = this.cache.get(key) as T | undefined;
    if (hit !== undefined) return hit;
    const value = await fetcher();
    this.cache.set(key, value);
    return value;
  }

  async searchEvents(query: string, limit = 10): Promise<RawEvent[]> {
    const url = `${this.baseUrl}/public-search?q=${encodeURIComponent(query)}&limit_per_type=${limit}`;
    return this.cached(`search:${query}:${limit}`, async () => {
      const res = await getJson<RawSearchResponse>(url);
      return res.events ?? [];
    });
  }

  async getEventByIdOrSlug(idOrSlug: string): Promise<RawEvent | null> {
    const isNumeric = /^\d+$/.test(idOrSlug);
    const url = isNumeric
      ? `${this.baseUrl}/events/${idOrSlug}`
      : `${this.baseUrl}/events?slug=${encodeURIComponent(idOrSlug)}`;
    return this.cached(`event:${idOrSlug}`, async () => {
      try {
        const data = await getJson<RawEvent | RawEvent[]>(url);
        if (Array.isArray(data)) return data[0] ?? null;
        return data;
      } catch (err) {
        if (err instanceof PolymarketApiError && err.status === 404) return null;
        throw err;
      }
    });
  }
}

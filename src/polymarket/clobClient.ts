import { getJson } from "./http.js";
import type { PricePoint, RawPricesHistory } from "./types.js";

const DEFAULT_BASE = "https://clob.polymarket.com";

export class ClobClient {
  private baseUrl: string;

  constructor(opts: { baseUrl?: string } = {}) {
    this.baseUrl = opts.baseUrl ?? DEFAULT_BASE;
  }

  /** Price history for a CLOB asset/token id. Never cached (time-sensitive). */
  async getPricesHistory(
    tokenId: string,
    opts: { interval?: string; fidelity?: number; startTs?: number; endTs?: number } = {},
  ): Promise<PricePoint[]> {
    const params = new URLSearchParams({ market: tokenId });
    const hasRange = opts.startTs !== undefined || opts.endTs !== undefined;
    if (opts.startTs !== undefined) params.set("startTs", String(opts.startTs));
    if (opts.endTs !== undefined) params.set("endTs", String(opts.endTs));
    // `interval` and an explicit timestamp range are mutually exclusive on the API.
    if (!hasRange) params.set("interval", opts.interval ?? "1w");
    params.set("fidelity", String(opts.fidelity ?? 60));

    const url = `${this.baseUrl}/prices-history?${params.toString()}`;
    const res = await getJson<RawPricesHistory>(url);
    return res.history ?? [];
  }
}

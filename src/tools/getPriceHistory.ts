import { z } from "zod";
import type { ClobClient } from "../polymarket/clobClient.js";
import { volatility } from "../format/snapshot.js";

export const getPriceHistorySchema = {
  tokenId: z
    .string()
    .min(1)
    .describe("CLOB asset/token id (from a get_market_snapshot outcome's tokenId field)."),
  interval: z
    .enum(["1h", "6h", "1d", "1w", "max", "all"])
    .optional()
    .describe("Time window (default 1w)."),
  fidelity: z
    .number()
    .int()
    .min(1)
    .optional()
    .describe("Resolution in minutes (default 60)."),
};

export function makeGetPriceHistoryHandler(clob: ClobClient) {
  return async (args: { tokenId: string; interval?: string; fidelity?: number }) => {
    const interval = args.interval ?? "1w";
    const points = await clob.getPricesHistory(args.tokenId, {
      interval,
      fidelity: args.fidelity ?? 60,
    });
    const payload =
      points.length === 0
        ? { tokenId: args.tokenId, interval, points, volatility: null, message: "No price history returned for this token." }
        : { tokenId: args.tokenId, interval, points, volatility: volatility(points) };
    return { content: [{ type: "text" as const, text: JSON.stringify(payload) }] };
  };
}

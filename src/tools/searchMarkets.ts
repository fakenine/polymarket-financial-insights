import { z } from "zod";
import type { GammaClient } from "../polymarket/gammaClient.js";
import type { RawEvent, SearchCandidate } from "../polymarket/types.js";
import { eventStatus, normalizeVolume } from "../format/snapshot.js";

export const searchMarketsSchema = {
  query: z
    .string()
    .min(1)
    .describe(
      "English search keywords extracted (and translated if needed) from the user's question, which may be in any language (e.g. French). Polymarket content is in English, so always query in English.",
    ),
  limit: z.number().int().min(1).max(50).optional().describe("Max candidates to return (default 10)."),
};

function toCandidate(ev: RawEvent): SearchCandidate {
  const description = (ev.description ?? "").slice(0, 200);
  return {
    title: ev.title ?? "",
    slug: ev.slug ?? "",
    eventId: ev.id,
    description,
    status: eventStatus(ev.closed, ev.active),
    endDate: ev.endDate,
    volume: normalizeVolume(ev.volume),
  };
}

export function makeSearchMarketsHandler(gamma: GammaClient) {
  return async (args: { query: string; limit?: number }) => {
    const events = await gamma.searchEvents(args.query, args.limit ?? 10);
    const candidates = events.map(toCandidate);
    const payload =
      candidates.length === 0
        ? { candidates, message: "No markets found. Try different or broader keywords." }
        : { candidates };
    return { content: [{ type: "text" as const, text: JSON.stringify(payload, null, 2) }] };
  };
}

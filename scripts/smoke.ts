/**
 * Live smoke test (hors-CI). Hits the real Polymarket APIs to confirm the
 * frozen contracts in the plan's Global Constraints still hold.
 * Run: `npm run smoke`. Exits non-zero on the first broken assumption.
 */
import { GammaClient } from "../src/polymarket/gammaClient.js";
import { ClobClient } from "../src/polymarket/clobClient.js";
import { parseStringArray } from "../src/format/snapshot.js";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`SMOKE FAIL: ${msg}`);
}

async function main() {
  const gamma = new GammaClient();
  const clob = new ClobClient();

  const events = await gamma.searchEvents("fed", 5);
  assert(Array.isArray(events) && events.length > 0, "public-search returned no events for 'fed'");
  const event = await gamma.getEventByIdOrSlug(events[0].id);
  assert(event && event.id === events[0].id, "getEventByIdOrSlug did not round-trip the event id");

  const market = (event!.markets ?? [])[0];
  assert(market, "event has no markets");
  const tokenIds = parseStringArray(market.clobTokenIds);
  assert(tokenIds.length > 0, "market.clobTokenIds did not parse to token ids");

  const points = await clob.getPricesHistory(tokenIds[0], { interval: "1w", fidelity: 60 });
  assert(Array.isArray(points), "prices-history did not return an array");
  assert(
    points.length === 0 || (typeof points[0].t === "number" && typeof points[0].p === "number"),
    "price point shape changed (expected {t:number, p:number})",
  );

  console.log(
    `SMOKE OK — searched ${events.length} events, snapshot "${event!.title}", ${points.length} price points.`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

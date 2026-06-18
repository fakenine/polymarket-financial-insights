# Polymarket Financial Insights — Meeting-Brief Enhancements

**Date:** 2026-06-18
**Status:** Approved (design), pending implementation plan
**Builds on:** `2026-06-17-polymarket-financial-insights-design.md`

## Context & audience

The tool is used **conversationally by financial advisors preparing client
meetings**. It is a way to bring *market sentiment* into a conversation or a
decision — "here's how the prediction market currently feels about X" — **not** a
forecasting engine. Prediction markets are not always right, and the output must
carry that caveat.

Design consequence: **curation is the feature.** The Gamma `/events` response we
already fetch returns ~70 fields per market; dumping them is the failure mode.
`get_market_snapshot` must return a short, glanceable **meeting brief**. Raw depth
stays one tool-call away in `get_price_history`.

## What we keep from the original design

- Read-only, no auth. Three tools. Server returns clean data; Claude writes prose.
- `search_markets` is unchanged.
- The split "server = facts, Claude = interpretation" holds. The new flags are
  **deterministic classifications of facts** (threshold rules), not predictions.

## Key finding: the data is already in the response

`get_market_snapshot` already fetches the full Gamma event (via
`/events?slug=` or `/events/{id}`). The enrichment is mostly **reading fields we
currently drop**, not new API calls. Verified live (2026-06-18) on the slug path:

- **Trust:** `spread`, `bestBid`, `bestAsk`, `lastTradePrice`, `volume24hr`,
  `liquidityNum`; event-level `openInterest`, `competitive`.
- **Trajectory:** `oneDayPriceChange`, `oneWeekPriceChange`, `oneMonthPriceChange`
  — Gamma pre-computes momentum (no need to derive it from CLOB history).
- **Resolution:** market-level `description` (exact rules); event-level `negRisk`
  marks mutually-exclusive ladders; `groupItemTitle` is the rung label.

## Decision: default snapshot makes zero CLOB calls

Today the snapshot makes **one CLOB `prices-history` call per outcome**, only to
derive `change24h`. Momentum now comes from Gamma, so:

- `get_market_snapshot` no longer calls CLOB. Output is leaner **and** faster.
- Charts / curve / volatility live in `get_price_history`, called on demand when
  the advisor wants to dig in ("since when has it moved?").
- `compute24hChange` and `PriceSeries`/`priceHistory` on the snapshot become
  orphaned by this change and are removed (with their tests). The CLOB client and
  `get_price_history` are untouched.

Mental model: **`get_market_snapshot` = the brief you walk into the meeting with;
`get_price_history` = the chart you pull up if the client asks "since when?"**

## The meeting brief (`get_market_snapshot` output)

A compact, curated object. Numbers stay raw (0..1 probabilities, decimal changes);
Claude formats them as `%` in prose.

```
EventBrief {
  eventId, slug, title, url
  status: "open" | "closed" | "paused"
  endDate: string | null
  kind: "binary" | "ladder" | "grouped"
  resolutionRules: string | null     // market `description`, the precise criteria
  resolvedOutcome: string | null     // set only when status == "closed"
  disclaimer: string                 // constant, always present
  // exactly one of the following, per `kind`:
  outcomes?: BriefOutcome[]          // kind == "binary"  (single market)
  ladder?: BriefRung[]               // kind == "ladder"  (negRisk, normalized)
  markets?: BriefMarket[]            // kind == "grouped" (>1 non-negRisk market)
}

BriefOutcome {
  label: string
  probability: number                // 0..1, from outcomePrices
  change1d: number | null            // oneDayPriceChange
  change7d: number | null            // oneWeekPriceChange
  trend: "rising" | "falling" | "steady"
  reliability: "high" | "moderate" | "low"
  spread: number | null              // secondary, for elaboration
  volume24h: number | null           // secondary, for elaboration
}

BriefRung   = BriefOutcome           // label = groupItemTitle; probability = "Yes" price
BriefMarket { marketId, question, resolutionRules, outcomes: BriefOutcome[] }
```

### `kind` selection

- `negRisk === true` → **ladder**: one rung per child market, `label =
  groupItemTitle`, `probability =` that market's "Yes" price. Sorted by
  probability descending. (Fed/CPI/"who wins" — the distribution *is* the
  headline; we do not also dump the per-market Yes/No pairs.)
- exactly one market → **binary**: that market's outcomes.
- otherwise → **grouped**: each market compacted into a `BriefMarket`.

## Pure functions (in `format/snapshot.ts`, unit-tested, no network)

- `classifyReliability(spread, volume24h) -> "high" | "moderate" | "low"`
  - spread tight ≤ 0.02, mid ≤ 0.05, else wide (probability units).
  - volume24h active ≥ 50_000, quiet ≥ 1_000, else stale (USD).
  - **high** = tight AND active; **low** = wide OR stale OR either input missing
    (conservative: never claim "high" confidence on incomplete data);
    **moderate** otherwise.
  - Thresholds are constants in one place, tunable, to be calibrated against real
    finance markets later.
- `trendFromChange(change7d) -> "rising" | "falling" | "steady"`
  - deadband: `|change7d| < 0.01` → `steady`; null → `steady`.
- `buildLadder(markets) -> BriefRung[]` — map each market to its "Yes" price +
  `groupItemTitle`, sort desc.
- `resolvedOutcome(market(s)) -> string | null` — outcome with probability ≥ 0.99
  when closed (the winning rung for a ladder).
- `volatility(points) -> number | null` — population stdev of the price series;
  **used by `get_price_history`, not the brief.** ≥ 2 points required.

`toProbabilities`, `eventStatus`, `normalizeVolume`, `parseStringArray` are reused.
Note Gamma returns `spread`/`volume24hr`/`oneDayPriceChange` as JSON numbers (not
the stringified arrays `outcomePrices` uses), so they need coercion-to-null, not
array parsing.

## `get_price_history` change (small)

Add `volatility: number | null` to the returned payload (stdev of `points`).
This is the deep-dive home for "how choppy is it." Interval/fidelity inputs
unchanged.

## Type changes

- `RawMarket` += `description`, `spread`, `bestBid`, `bestAsk`, `lastTradePrice`,
  `volume24hr`, `oneDayPriceChange`, `oneWeekPriceChange`, `oneMonthPriceChange`,
  `liquidityNum`. (`groupItemTitle` already present.)
- `RawEvent` += `negRisk`, `openInterest`, `competitive`. (`description` present.)
- Replace `EventSnapshot`/`MarketSnapshot`/`OutcomeSnapshot` with the brief types
  above. Remove `PriceSeries` entirely (orphaned — `get_price_history` returns
  `PricePoint[]`, not `PriceSeries`). `PricePoint` stays.

## The disclaimer (constant)

> "Polymarket prices reflect crowd betting and sentiment, not guaranteed
> forecasts. Treat as one input among others, not a prediction."

Travels on every brief so the advisor always has a compliant framing handy.

## Error handling (unchanged + additions)

- Missing/null new fields degrade gracefully: numeric fields → `null`,
  `reliability` → `"low"`, `trend` → `"steady"`.
- Event not found, no search results, API retry/timeout: as in the original spec.
- Closed/resolved markets: now also surface `resolvedOutcome` explicitly.

## Testing (vitest)

- Unit: each new pure function, incl. **threshold boundaries** (exactly 0.02 /
  0.05 / 50_000 / 1_000), deadband edges, missing-input → `low`/`steady`, ladder
  sort + Yes-price extraction, resolved detection, volatility on a known series.
- Handler: extend `gamma-event.json` fixture with the new fields; add a
  `negRisk` ladder fixture. Assert `kind` selection and that the brief omits the
  dropped fields. Assert the snapshot makes **no CLOB calls** (mock asserts not
  called).
- Update/remove tests orphaned by dropping `compute24hChange` and snapshot
  history.

## Out of scope (YAGNI, unchanged)

- No discovery/trending tool (explicitly deferred).
- No write/trading. No server-side charts.
- No verbosity flag — lean-by-default + `get_price_history` for depth is enough.
- `openInterest`/`competitive`/`lastTradePrice`/`bestBid`/`bestAsk` are read into
  types but **not surfaced in the brief** yet; available if a later need appears.
```

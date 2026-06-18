# Meeting-Brief Enhancements Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn `get_market_snapshot` into a curated, advisor-facing "meeting brief" (headline probabilities, trust flag, trend, resolution rules) and move chart/volatility depth into `get_price_history`.

**Architecture:** The snapshot already fetches the full Gamma event. We read fields currently dropped (spread, 24h volume, pre-computed momentum, market description, negRisk), classify them with deterministic threshold rules in pure functions, and emit a compact brief. The default snapshot stops calling the CLOB entirely; momentum comes from Gamma. `get_price_history` gains a volatility number.

**Tech Stack:** TypeScript (ESM, `.js` import specifiers), `@modelcontextprotocol/sdk`, `zod`, `vitest`.

## Global Constraints

- ESM only: all relative imports use `.js` specifiers (e.g. `../format/snapshot.js`).
- Node 20+.
- Server returns clean structured data as JSON in `content[0].text`; Claude writes prose. No server-side prose/charts.
- New flags are deterministic classifications of facts, never predictions.
- Probabilities/changes stay raw numbers (0..1, decimals); never pre-format as `%`.
- Disclaimer constant (verbatim): `"Polymarket prices reflect crowd betting and sentiment, not guaranteed forecasts. Treat as one input among others, not a prediction."`
- Reliability thresholds (verbatim): spread tight `<= 0.02`, wide `> 0.05`; volume24h active `>= 50_000`, stale `< 1_000`.
- Trend deadband (verbatim): `|change7d| <= 0.01` → `steady`.

---

### Task 1: Pure trust/trajectory functions

Add deterministic, network-free helpers to `format/snapshot.ts`. These are the only places thresholds live.

**Files:**
- Modify: `src/format/snapshot.ts`
- Modify: `src/polymarket/types.ts` (add `Reliability`, `TrendDir` literal types)
- Test: `tests/format/snapshot.test.ts`

**Interfaces:**
- Consumes: `PricePoint` from `types.ts`.
- Produces:
  - `classifyReliability(spread: number | null, volume24h: number | null): Reliability`
  - `trendFromChange(change7d: number | null): TrendDir`
  - `volatility(points: PricePoint[]): number | null`
  - `resolvedLabel(outcomes: { label: string; probability: number }[]): string | null`
  - `type Reliability = "high" | "moderate" | "low"`
  - `type TrendDir = "rising" | "falling" | "steady"`

- [ ] **Step 1: Add the literal types to `types.ts`**

At the top of `src/polymarket/types.ts`, add:

```ts
export type Reliability = "high" | "moderate" | "low";
export type TrendDir = "rising" | "falling" | "steady";
```

- [ ] **Step 2: Write the failing tests**

Append to `tests/format/snapshot.test.ts` (and add the four names to the existing import from `../../src/format/snapshot.js`):

```ts
describe("classifyReliability", () => {
  it("is high only when spread tight AND volume active", () => {
    expect(classifyReliability(0.02, 50_000)).toBe("high"); // boundaries inclusive
    expect(classifyReliability(0.001, 2_000_000)).toBe("high");
  });
  it("is low when spread wide OR volume stale OR any input missing", () => {
    expect(classifyReliability(0.06, 1_000_000)).toBe("low"); // wide
    expect(classifyReliability(0.001, 999)).toBe("low"); // stale
    expect(classifyReliability(null, 1_000_000)).toBe("low");
    expect(classifyReliability(0.001, null)).toBe("low");
  });
  it("is moderate in between", () => {
    expect(classifyReliability(0.05, 60_000)).toBe("moderate"); // not tight, not wide
    expect(classifyReliability(0.001, 1_000)).toBe("moderate"); // active? no (quiet), tight yes
  });
});

describe("trendFromChange", () => {
  it("classifies rising/falling/steady with a 0.01 deadband", () => {
    expect(trendFromChange(0.02)).toBe("rising");
    expect(trendFromChange(-0.02)).toBe("falling");
    expect(trendFromChange(0.01)).toBe("steady"); // deadband edge
    expect(trendFromChange(-0.01)).toBe("steady");
    expect(trendFromChange(null)).toBe("steady");
  });
});

describe("volatility", () => {
  it("is the population stdev of the price series", () => {
    expect(volatility([{ t: 1, p: 0.2 }, { t: 2, p: 0.4 }])).toBeCloseTo(0.1, 6);
  });
  it("is null with fewer than 2 points", () => {
    expect(volatility([{ t: 1, p: 0.2 }])).toBeNull();
    expect(volatility([])).toBeNull();
  });
});

describe("resolvedLabel", () => {
  it("returns the label of the outcome pinned to ~1", () => {
    expect(resolvedLabel([{ label: "Yes", probability: 1 }, { label: "No", probability: 0 }])).toBe("Yes");
    expect(resolvedLabel([{ label: "Yes", probability: 0.995 }, { label: "No", probability: 0.005 }])).toBe("Yes");
  });
  it("returns null when nothing is resolved", () => {
    expect(resolvedLabel([{ label: "Yes", probability: 0.6 }, { label: "No", probability: 0.4 }])).toBeNull();
  });
});
```

- [ ] **Step 3: Run tests to verify they fail**

Run: `npx vitest run tests/format/snapshot.test.ts`
Expected: FAIL — `classifyReliability is not a function` (and the other three new names).

- [ ] **Step 4: Implement the functions**

Append to `src/format/snapshot.ts`. Add `Reliability`, `TrendDir` to the existing `import type` from `../polymarket/types.js`:

```ts
const SPREAD_TIGHT = 0.02;
const SPREAD_WIDE = 0.05;
const VOL_ACTIVE = 50_000;
const VOL_STALE = 1_000;
const TREND_DEADBAND = 0.01;

/** Composite tradability flag from bid-ask spread and 24h volume. Conservative:
 *  missing inputs => "low" (never claim high confidence on incomplete data). */
export function classifyReliability(
  spread: number | null,
  volume24h: number | null,
): Reliability {
  if (spread === null || volume24h === null) return "low";
  if (spread > SPREAD_WIDE || volume24h < VOL_STALE) return "low";
  if (spread <= SPREAD_TIGHT && volume24h >= VOL_ACTIVE) return "high";
  return "moderate";
}

/** Direction of a 7-day price change, with a deadband so tiny drift reads steady. */
export function trendFromChange(change7d: number | null): TrendDir {
  if (change7d === null) return "steady";
  if (change7d > TREND_DEADBAND) return "rising";
  if (change7d < -TREND_DEADBAND) return "falling";
  return "steady";
}

/** Population standard deviation of a price series. Null with <2 points. */
export function volatility(points: { t: number; p: number }[]): number | null {
  if (points.length < 2) return null;
  const mean = points.reduce((s, pt) => s + pt.p, 0) / points.length;
  const variance = points.reduce((s, pt) => s + (pt.p - mean) ** 2, 0) / points.length;
  return Math.sqrt(variance);
}

/** Label of the outcome resolved to ~1, or null if none. */
export function resolvedLabel(
  outcomes: { label: string; probability: number }[],
): string | null {
  const won = outcomes.find((o) => o.probability >= 0.99);
  return won ? won.label : null;
}
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `npx vitest run tests/format/snapshot.test.ts`
Expected: PASS (all describe blocks).

- [ ] **Step 6: Commit**

```bash
git add src/format/snapshot.ts src/polymarket/types.ts tests/format/snapshot.test.ts
git commit -m "feat: pure reliability/trend/volatility/resolved helpers"
```

---

### Task 2: Rewrite the snapshot handler as a brief (binary + grouped, no CLOB)

Replace the snapshot output with the curated brief. Drop CLOB usage and the orphaned `compute24hChange` / `PriceSeries`. Ladder handling comes in Task 3.

**Files:**
- Modify: `src/polymarket/types.ts` (extend `RawMarket`/`RawEvent`; add brief types; remove `PriceSeries` + old snapshot types)
- Modify: `src/tools/getMarketSnapshot.ts` (full rewrite)
- Modify: `src/format/snapshot.ts` (remove `compute24hChange`)
- Modify: `src/index.ts` (handler no longer takes `clob`; update description)
- Modify: `tests/fixtures/gamma-event.json` (add new fields)
- Modify: `tests/tools/getMarketSnapshot.test.ts` (rewrite)
- Modify: `tests/format/snapshot.test.ts` (remove `compute24hChange` block + import)

**Interfaces:**
- Consumes: `classifyReliability`, `trendFromChange`, `resolvedLabel`, `toProbabilities`, `eventStatus`, `normalizeVolume` from `format/snapshot.js`; `GammaClient.getEventByIdOrSlug`.
- Produces:
  - `makeGetMarketSnapshotHandler(gamma: GammaClient, now?: () => number)` (note: **no `clob` param**).
  - Brief types (see Step 2).

- [ ] **Step 1: Extend Raw types and add brief types**

In `src/polymarket/types.ts`, add these fields to `RawMarket` (alongside existing ones):

```ts
  description: string | null;
  spread: number | null;
  bestBid: number | null;
  bestAsk: number | null;
  lastTradePrice: number | null;
  volume24hr: number | null;
  oneDayPriceChange: number | null;
  oneWeekPriceChange: number | null;
  oneMonthPriceChange: number | null;
  liquidityNum: number | null;
```

Add to `RawEvent`:

```ts
  negRisk: boolean | null;
  openInterest: number | null;
  competitive: number | null;
```

Remove `PriceSeries`, `OutcomeSnapshot`, `MarketSnapshot`, `EventSnapshot` and add:

```ts
export interface BriefOutcome {
  label: string;
  probability: number;
  change1d: number | null;
  change7d: number | null;
  trend: TrendDir;
  reliability: Reliability;
  spread: number | null;
  volume24h: number | null;
}

export interface BriefMarket {
  marketId: string;
  question: string;
  resolutionRules: string | null;
  outcomes: BriefOutcome[];
}

export interface EventBrief {
  eventId: string;
  slug: string;
  title: string;
  url: string;
  status: "open" | "closed" | "paused";
  endDate: string | null;
  kind: "binary" | "ladder" | "grouped";
  resolutionRules: string | null;
  resolvedOutcome: string | null;
  disclaimer: string;
  outcomes?: BriefOutcome[]; // kind === "binary"
  ladder?: BriefOutcome[]; // kind === "ladder" (rungs)
  markets?: BriefMarket[]; // kind === "grouped"
}
```

Keep `PricePoint`, `RawPricesHistory`, `SearchCandidate`.

- [ ] **Step 2: Update the gamma-event fixture**

Replace `tests/fixtures/gamma-event.json` with:

```json
{
  "id": "100",
  "slug": "fed-decision-july-2026",
  "title": "Fed decision July 2026",
  "description": "Will the Fed cut rates at the July 2026 FOMC meeting?",
  "volume": 1500000,
  "liquidity": 50000,
  "startDate": "2026-06-01T00:00:00Z",
  "endDate": "2026-07-31T00:00:00Z",
  "closed": false,
  "active": true,
  "negRisk": false,
  "openInterest": 800000,
  "competitive": 0.9,
  "markets": [
    {
      "id": "200",
      "question": "Will the Fed cut rates in July 2026?",
      "description": "Resolves YES if the FOMC lowers the target range at the July 2026 meeting, per the FOMC statement.",
      "outcomes": "[\"Yes\", \"No\"]",
      "outcomePrices": "[\"0.28\", \"0.72\"]",
      "clobTokenIds": "[\"111\", \"222\"]",
      "enableOrderBook": true,
      "volume": "1500000",
      "liquidity": "50000",
      "volume24hr": 250000,
      "liquidityNum": 50000,
      "spread": 0.01,
      "bestBid": 0.275,
      "bestAsk": 0.285,
      "lastTradePrice": 0.28,
      "oneDayPriceChange": 0.03,
      "oneWeekPriceChange": 0.08,
      "oneMonthPriceChange": -0.02,
      "closed": false,
      "endDate": "2026-07-31T00:00:00Z",
      "groupItemTitle": "July 2026",
      "resolutionSource": "Federal Reserve FOMC statement"
    }
  ]
}
```

- [ ] **Step 3: Rewrite the handler tests (failing)**

Replace the body of `tests/tools/getMarketSnapshot.test.ts` with:

```ts
import { describe, it, expect } from "vitest";
import { makeGetMarketSnapshotHandler } from "../../src/tools/getMarketSnapshot.js";
import type { RawEvent } from "../../src/polymarket/types.js";
import eventFixture from "../fixtures/gamma-event.json" with { type: "json" };

const NOW = 1750100000 * 1000;

function fakeGamma(ev: RawEvent | null) {
  return { getEventByIdOrSlug: async () => ev } as any;
}

describe("get_market_snapshot handler", () => {
  it("emits a binary brief with trust + trajectory signals", async () => {
    const handler = makeGetMarketSnapshotHandler(
      fakeGamma(eventFixture as unknown as RawEvent),
      () => NOW,
    );
    const res = await handler({ eventIdOrSlug: "100" });
    const brief = JSON.parse(res.content[0].text);

    expect(brief.eventId).toBe("100");
    expect(brief.url).toBe("https://polymarket.com/event/fed-decision-july-2026");
    expect(brief.status).toBe("open");
    expect(brief.kind).toBe("binary");
    expect(brief.disclaimer).toMatch(/not guaranteed forecasts/i);
    expect(brief.resolutionRules).toMatch(/FOMC lowers the target range/i);
    expect(brief.resolvedOutcome).toBeNull();

    const [yes, no] = brief.outcomes;
    expect(yes).toMatchObject({
      label: "Yes",
      probability: 0.28,
      change7d: 0.08,
      trend: "rising",
      reliability: "high", // spread 0.01 tight, volume24hr 250k active
    });
    // complementary outcome's change is negated
    expect(no).toMatchObject({ label: "No", probability: 0.72, change7d: -0.08, trend: "falling" });

    // the brief carries no price-history payload
    expect(brief.priceHistory).toBeUndefined();
  });

  it("reports the winner for a closed event", async () => {
    const closed = JSON.parse(JSON.stringify(eventFixture));
    closed.closed = true;
    closed.markets[0].outcomePrices = '["1", "0"]';
    const handler = makeGetMarketSnapshotHandler(fakeGamma(closed as RawEvent), () => NOW);
    const brief = JSON.parse((await handler({ eventIdOrSlug: "100" })).content[0].text);
    expect(brief.status).toBe("closed");
    expect(brief.resolvedOutcome).toBe("Yes");
  });

  it("returns an explicit message when the event is not found", async () => {
    const handler = makeGetMarketSnapshotHandler(fakeGamma(null), () => NOW);
    const res = await handler({ eventIdOrSlug: "nope" });
    expect(JSON.parse(res.content[0].text).message).toMatch(/no market found/i);
  });
});
```

- [ ] **Step 4: Run tests to verify they fail**

Run: `npx vitest run tests/tools/getMarketSnapshot.test.ts`
Expected: FAIL — handler still returns the old shape / TypeScript errors on the new signature.

- [ ] **Step 5: Rewrite the handler**

Replace `src/tools/getMarketSnapshot.ts` entirely with:

```ts
import { z } from "zod";
import type { GammaClient } from "../polymarket/gammaClient.js";
import type {
  RawEvent,
  RawMarket,
  EventBrief,
  BriefOutcome,
  BriefMarket,
} from "../polymarket/types.js";
import {
  toProbabilities,
  eventStatus,
  normalizeVolume,
  classifyReliability,
  trendFromChange,
  resolvedLabel,
} from "../format/snapshot.js";

export const getMarketSnapshotSchema = {
  eventIdOrSlug: z
    .string()
    .min(1)
    .describe("Polymarket event id or slug (from a search_markets candidate)."),
};

const DISCLAIMER =
  "Polymarket prices reflect crowd betting and sentiment, not guaranteed forecasts. Treat as one input among others, not a prediction.";

/** Build the per-outcome rows for one market. Trust signals are market-level
 *  (same on each outcome); the 7d/1d change is the market's (Yes-side) move, so
 *  for a 2-outcome market the complementary outcome's change is negated. */
function buildOutcomes(m: RawMarket): BriefOutcome[] {
  const probs = toProbabilities(m.outcomes, m.outcomePrices);
  if (probs.length === 0) return [];
  const spread = normalizeVolume(m.spread);
  const volume24h = normalizeVolume(m.volume24hr);
  const reliability = classifyReliability(spread, volume24h);
  const c1 = normalizeVolume(m.oneDayPriceChange);
  const c7 = normalizeVolume(m.oneWeekPriceChange);
  const binary = probs.length === 2;
  return probs.map((p, i) => {
    const sign = i === 0 ? 1 : binary ? -1 : null;
    const change1d = sign === null || c1 === null ? null : c1 * sign;
    const change7d = sign === null || c7 === null ? null : c7 * sign;
    return {
      label: p.label,
      probability: p.probability,
      change1d,
      change7d,
      trend: trendFromChange(change7d),
      reliability,
      spread,
      volume24h,
    };
  });
}

export function makeGetMarketSnapshotHandler(gamma: GammaClient, _now: () => number = Date.now) {
  return async (args: { eventIdOrSlug: string }) => {
    const ev = await gamma.getEventByIdOrSlug(args.eventIdOrSlug);
    if (!ev) {
      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify({ message: `No market found for "${args.eventIdOrSlug}".` }),
          },
        ],
      };
    }

    const status = eventStatus(ev.closed, ev.active);
    const rawMarkets = (ev.markets ?? []).filter(
      (m) => toProbabilities(m.outcomes, m.outcomePrices).length > 0,
    );
    const built = rawMarkets.map((m) => ({ raw: m, outcomes: buildOutcomes(m) }));

    const base: EventBrief = {
      eventId: ev.id,
      slug: ev.slug ?? "",
      title: ev.title ?? "",
      url: ev.slug ? `https://polymarket.com/event/${ev.slug}` : "",
      status,
      endDate: ev.endDate,
      kind: "binary",
      resolutionRules: null,
      resolvedOutcome: null,
      disclaimer: DISCLAIMER,
    };

    let brief: EventBrief;
    if (built.length === 1) {
      const only = built[0];
      brief = {
        ...base,
        kind: "binary",
        resolutionRules: only.raw.description ?? ev.description ?? null,
        resolvedOutcome: status === "closed" ? resolvedLabel(only.outcomes) : null,
        outcomes: only.outcomes,
      };
    } else {
      const markets: BriefMarket[] = built.map(({ raw, outcomes }) => ({
        marketId: raw.id,
        question: raw.question ?? "",
        resolutionRules: raw.description ?? null,
        outcomes,
      }));
      const flat = built.flatMap((b) => b.outcomes);
      brief = {
        ...base,
        kind: "grouped",
        resolutionRules: ev.description ?? null,
        resolvedOutcome: status === "closed" ? resolvedLabel(flat) : null,
        markets,
      };
    }

    return { content: [{ type: "text" as const, text: JSON.stringify(brief, null, 2) }] };
  };
}
```

(`_now` is retained for signature stability / future use but unused; prefix keeps the linter quiet.)

- [ ] **Step 6: Remove the orphaned `compute24hChange`**

Delete the `compute24hChange` function from `src/format/snapshot.ts`. Delete the `compute24hChange` import and its entire `describe("compute24hChange", ...)` block from `tests/format/snapshot.test.ts`.

- [ ] **Step 7: Update `index.ts`**

In `src/index.ts`, change the snapshot registration so the handler no longer receives `clob`, and update the description:

```ts
  server.registerTool(
    "get_market_snapshot",
    {
      description:
        "Curated 'meeting brief' for one event: headline implied probabilities, 7d/1d trend, a reliability flag (high/moderate/low) from spread + 24h volume, exact resolution rules, status, URL, and a disclaimer. Lean by design — use get_price_history for charts. Closed events report the resolved winner, not a live prediction.",
      inputSchema: getMarketSnapshotSchema,
    },
    safeHandler(makeGetMarketSnapshotHandler(gamma)),
  );
```

(`clob` is still constructed and still passed to `get_price_history`; leave that line.)

- [ ] **Step 8: Run the full suite**

Run: `npx vitest run`
Expected: PASS. If TypeScript complains about unused `PricePoint` imports anywhere, remove them.

- [ ] **Step 9: Typecheck the build**

Run: `npx tsc --noEmit`
Expected: no errors.

- [ ] **Step 10: Commit**

```bash
git add src/ tests/
git commit -m "feat: curated meeting-brief snapshot (binary/grouped), drop CLOB from snapshot"
```

---

### Task 3: Ladder kind for negRisk events

Multi-outcome neg-risk events (Fed/CPI/"who wins") collapse to a normalized distribution of rungs.

**Files:**
- Modify: `src/tools/getMarketSnapshot.ts`
- Create: `tests/fixtures/gamma-ladder.json`
- Modify: `tests/tools/getMarketSnapshot.test.ts`

**Interfaces:**
- Consumes: `built` array + `EventBrief` from Task 2.
- Produces: `kind: "ladder"` with `ladder: BriefOutcome[]` (rungs, label = `groupItemTitle`, sorted by probability desc).

- [ ] **Step 1: Create the ladder fixture**

Create `tests/fixtures/gamma-ladder.json`:

```json
{
  "id": "300",
  "slug": "fed-july-2026-bps",
  "title": "Fed July 2026 rate decision",
  "description": "How much will the FOMC change the target range in July 2026?",
  "volume": 4000000,
  "liquidity": 120000,
  "endDate": "2026-07-31T00:00:00Z",
  "closed": false,
  "active": true,
  "negRisk": true,
  "markets": [
    {
      "id": "301",
      "question": "Fed holds in July 2026?",
      "description": "Resolves YES if the FOMC leaves the target range unchanged.",
      "outcomes": "[\"Yes\", \"No\"]",
      "outcomePrices": "[\"0.6\", \"0.4\"]",
      "clobTokenIds": "[\"a1\", \"a2\"]",
      "volume24hr": 200000,
      "spread": 0.01,
      "oneDayPriceChange": 0.02,
      "oneWeekPriceChange": 0.05,
      "closed": false,
      "groupItemTitle": "Hold",
      "resolutionSource": "FOMC statement"
    },
    {
      "id": "302",
      "question": "Fed cuts 25 bps in July 2026?",
      "description": "Resolves YES if the FOMC lowers the range by 25 bps.",
      "outcomes": "[\"Yes\", \"No\"]",
      "outcomePrices": "[\"0.3\", \"0.7\"]",
      "clobTokenIds": "[\"b1\", \"b2\"]",
      "volume24hr": 150000,
      "spread": 0.02,
      "oneDayPriceChange": -0.01,
      "oneWeekPriceChange": -0.03,
      "closed": false,
      "groupItemTitle": "Cut 25 bps",
      "resolutionSource": "FOMC statement"
    },
    {
      "id": "303",
      "question": "Fed cuts 50 bps in July 2026?",
      "description": "Resolves YES if the FOMC lowers the range by 50 bps.",
      "outcomes": "[\"Yes\", \"No\"]",
      "outcomePrices": "[\"0.1\", \"0.9\"]",
      "clobTokenIds": "[\"c1\", \"c2\"]",
      "volume24hr": 9000,
      "spread": 0.06,
      "oneDayPriceChange": 0.0,
      "oneWeekPriceChange": 0.0,
      "closed": false,
      "groupItemTitle": "Cut 50 bps",
      "resolutionSource": "FOMC statement"
    }
  ]
}
```

- [ ] **Step 2: Write the failing ladder test**

Add to `tests/tools/getMarketSnapshot.test.ts` (add the import near the top):

```ts
import ladderFixture from "../fixtures/gamma-ladder.json" with { type: "json" };
```

```ts
  it("collapses a negRisk event into a sorted ladder of rungs", async () => {
    const handler = makeGetMarketSnapshotHandler(
      fakeGamma(ladderFixture as unknown as RawEvent),
      () => NOW,
    );
    const brief = JSON.parse((await handler({ eventIdOrSlug: "300" })).content[0].text);

    expect(brief.kind).toBe("ladder");
    expect(brief.outcomes).toBeUndefined();
    expect(brief.markets).toBeUndefined();
    expect(brief.resolutionRules).toMatch(/target range in July 2026/i);

    expect(brief.ladder.map((r: any) => r.label)).toEqual(["Hold", "Cut 25 bps", "Cut 50 bps"]);
    expect(brief.ladder[0]).toMatchObject({ probability: 0.6, change7d: 0.05, trend: "rising" });
    // thin rung: spread 0.06 wide => low reliability
    expect(brief.ladder[2]).toMatchObject({ probability: 0.1, reliability: "low" });
  });
```

- [ ] **Step 3: Run to verify it fails**

Run: `npx vitest run tests/tools/getMarketSnapshot.test.ts -t ladder`
Expected: FAIL — `brief.kind` is `"grouped"`, `brief.ladder` undefined.

- [ ] **Step 4: Implement ladder selection**

In `src/tools/getMarketSnapshot.ts`, add a helper above the handler:

```ts
/** For a negRisk event, take each market's first ("Yes") outcome as a rung,
 *  relabel it with the market's groupItemTitle, and sort by probability desc. */
function buildLadder(built: { raw: RawMarket; outcomes: BriefOutcome[] }[]): BriefOutcome[] {
  return built
    .map(({ raw, outcomes }) => ({ ...outcomes[0], label: raw.groupItemTitle ?? outcomes[0].label }))
    .sort((a, b) => b.probability - a.probability);
}
```

Then change the branch selection in the handler. Replace the `if (built.length === 1) { ... } else { ... }` block with:

```ts
    let brief: EventBrief;
    if (ev.negRisk === true && built.length > 1) {
      const ladder = buildLadder(built);
      brief = {
        ...base,
        kind: "ladder",
        resolutionRules: ev.description ?? null,
        resolvedOutcome: status === "closed" ? resolvedLabel(ladder) : null,
        ladder,
      };
    } else if (built.length === 1) {
      const only = built[0];
      brief = {
        ...base,
        kind: "binary",
        resolutionRules: only.raw.description ?? ev.description ?? null,
        resolvedOutcome: status === "closed" ? resolvedLabel(only.outcomes) : null,
        outcomes: only.outcomes,
      };
    } else {
      const markets: BriefMarket[] = built.map(({ raw, outcomes }) => ({
        marketId: raw.id,
        question: raw.question ?? "",
        resolutionRules: raw.description ?? null,
        outcomes,
      }));
      const flat = built.flatMap((b) => b.outcomes);
      brief = {
        ...base,
        kind: "grouped",
        resolutionRules: ev.description ?? null,
        resolvedOutcome: status === "closed" ? resolvedLabel(flat) : null,
        markets,
      };
    }
```

- [ ] **Step 5: Run to verify it passes**

Run: `npx vitest run tests/tools/getMarketSnapshot.test.ts`
Expected: PASS (binary, closed, ladder, not-found).

- [ ] **Step 6: Commit**

```bash
git add src/tools/getMarketSnapshot.ts tests/
git commit -m "feat: collapse negRisk events into a normalized ladder"
```

---

### Task 4: Volatility in get_price_history

The deep-dive tool gains a single "how choppy" number.

**Files:**
- Modify: `src/tools/getPriceHistory.ts`
- Modify: `tests/tools/getPriceHistory.test.ts`

**Interfaces:**
- Consumes: `volatility(points)` from `format/snapshot.js` (Task 1).
- Produces: `get_price_history` payload gains `volatility: number | null`.

- [ ] **Step 1: Write the failing test**

In `tests/tools/getPriceHistory.test.ts`, extend the first test (the one with two points `0.1`, `0.2`) to assert volatility:

```ts
    expect(parsed.points).toHaveLength(2);
    expect(parsed.volatility).toBeCloseTo(0.05, 6); // stdev of [0.1, 0.2]
```

And in the empty-history test, assert it is null:

```ts
    expect(parsed.points).toEqual([]);
    expect(parsed.volatility).toBeNull();
    expect(parsed.message).toMatch(/no price history/i);
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run tests/tools/getPriceHistory.test.ts`
Expected: FAIL — `parsed.volatility` is `undefined`.

- [ ] **Step 3: Implement**

In `src/tools/getPriceHistory.ts`, import `volatility` and add it to both payload branches:

```ts
import { volatility } from "../format/snapshot.js";
```

```ts
    const payload =
      points.length === 0
        ? { tokenId: args.tokenId, interval, points, volatility: null, message: "No price history returned for this token." }
        : { tokenId: args.tokenId, interval, points, volatility: volatility(points) };
```

- [ ] **Step 4: Run to verify it passes**

Run: `npx vitest run tests/tools/getPriceHistory.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/tools/getPriceHistory.ts tests/tools/getPriceHistory.test.ts
git commit -m "feat: add volatility to get_price_history"
```

---

### Task 5: Full verification + docs touch-up

**Files:**
- Modify: `README.md` (only if it documents the snapshot output shape)

- [ ] **Step 1: Run the entire suite**

Run: `npx vitest run`
Expected: PASS, no skipped/failed.

- [ ] **Step 2: Typecheck + build**

Run: `npx tsc --noEmit && npm run build`
Expected: no errors. (If `build` script differs, use the one in `package.json`.)

- [ ] **Step 3: Sync README if needed**

Search the README for stale references: `grep -n "change24h\|priceHistory\|resolutionSource\|snapshot" README.md`. If the README documents the old snapshot fields, update those lines to describe the brief (`kind`, `outcomes`/`ladder`/`markets`, `reliability`, `trend`, `resolutionRules`, `resolvedOutcome`, `disclaimer`). Do not rewrite unrelated sections.

- [ ] **Step 4: Commit (if README changed)**

```bash
git add README.md
git commit -m "docs: describe meeting-brief snapshot output"
```

---

## Self-Review notes

- **Spec coverage:** Trust flag + raw spread/volume (Task 1+2); multi-horizon momentum via Gamma + trend (Task 2); volatility (Task 1 fn, Task 4 wiring); resolution rules + resolvedOutcome (Task 2); ladder normalization (Task 3); zero-CLOB default snapshot + orphan removal of `compute24hChange`/`PriceSeries` (Task 2); disclaimer constant (Task 2); `get_price_history` depth (Task 4). All spec sections map to a task.
- **Deferred per spec (no task, intentional):** `openInterest`/`competitive`/`bestBid`/`bestAsk`/`lastTradePrice` are read into `RawMarket`/`RawEvent` but not surfaced in the brief; no discovery tool; no verbosity flag.
- **Type consistency:** `Reliability`/`TrendDir` defined Task 1, used in `BriefOutcome` Task 2. `buildOutcomes`/`buildLadder` names consistent. Handler signature `makeGetMarketSnapshotHandler(gamma, now?)` — `index.ts` (Task 2 Step 7) and all tests call it without `clob`.
```

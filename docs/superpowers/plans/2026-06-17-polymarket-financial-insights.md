# Polymarket Financial Insights Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a read-only MCP server (TypeScript/Node, stdio) exposing 3 tools — `search_markets`, `get_market_snapshot`, `get_price_history` — that give Claude clean, structured Polymarket data about financial prediction markets, which Claude then formats and interprets.

**Architecture:** A thin MCP server over the two public Polymarket HTTP APIs. `polymarket/` holds typed HTTP clients (Gamma + CLOB) plus shared infra (retrying fetch, TTL cache). `format/` holds pure, network-free calculation functions (prices→probabilities, 24h change, volume normalization). `tools/` orchestrates clients + format behind zod-validated schemas and contains no calculation logic. `index.ts` registers the tools and connects stdio. The server never guesses or disambiguates — it returns clean data and lets Claude decide.

**Tech Stack:** TypeScript (ESM, NodeNext), `@modelcontextprotocol/sdk`, `zod`, `vitest`, `tsx`. Node's global `fetch` (no HTTP library). Build with `tsc`, run with `node dist/index.js`.

## Global Constraints

- **Runtime:** Node.js `>=20` (relies on global `fetch`, `AbortController`).
- **Module system:** ESM. `package.json` has `"type": "module"`. tsconfig `module`/`moduleResolution` = `NodeNext`, `target` `ES2022`. **All relative imports in `.ts` source use a `.js` extension** (NodeNext requirement), e.g. `import { toProbabilities } from "../format/snapshot.js"`.
- **MCP SDK pin:** `@modelcontextprotocol/sdk@^1.12.0`. Tools registered with `server.registerTool(name, { description, inputSchema }, handler)` where `inputSchema` is a **Zod raw shape** (a plain object of zod validators, e.g. `{ query: z.string() }`), which the SDK wraps internally. Imports come from `@modelcontextprotocol/sdk/server/mcp.js` and `@modelcontextprotocol/sdk/server/stdio.js`.
- **Read-only:** No auth, no wallet, no keys, no write/trade operations anywhere.
- **No network in CI:** Unit tests mock `fetch` via `vi.stubGlobal`. The only live-network code is `scripts/smoke.ts`, run manually outside CI.
- **Cache scope:** The TTL cache (~60s) wraps **search/meta only** (`public-search`, `events`). It NEVER wraps price history.
- **Frozen API contracts** (verified 2026-06-17 against `docs.polymarket.com`; re-confirm with `scripts/smoke.ts` — Task 11):
  - **Gamma** base `https://gamma-api.polymarket.com`
    - `GET /public-search?q=<string>` → `{ events: Event[] | null, tags: [], profiles: [], pagination: { hasMore, totalResults } }`
    - `GET /events/{id}` → `Event`
    - `GET /events?slug=<slug>` → `Event[]` (slug lookup; returns an array)
    - `Event` fields used: `id` (string), `slug`, `title`, `description`, `volume` (number|null), `liquidity`, `startDate`, `endDate`, `closed` (bool), `active` (bool), `markets: Market[]`.
    - `Market` fields used: `id`, `question`, `outcomes` (JSON-encoded string array, e.g. `"[\"Yes\", \"No\"]"`), `outcomePrices` (JSON-encoded string array, e.g. `"[\"0.62\", \"0.38\"]"`), `clobTokenIds` (JSON-encoded string array of CLOB asset ids), `enableOrderBook` (bool), `volume` (string|null), `liquidity`, `closed`, `endDate`, `groupItemTitle`, `resolutionSource`.
  - **CLOB** base `https://clob.polymarket.com`
    - `GET /prices-history?market=<tokenId>&interval=<i>&fidelity=<minutes>&startTs=<n>&endTs=<n>` → `{ history: { t: number /*unix seconds*/, p: number /*price 0..1*/ }[] }`
    - `interval` allowed values: `1h`, `6h`, `1d`, `1w`, `max`, `all`. `fidelity` = resolution in minutes (default 1). `market` is the **CLOB asset/token id** (an entry from a market's `clobTokenIds`), NOT the Gamma market `id`.
- **Spec naming note:** Spec tool #3 is written `get_price_history(marketId, interval)`. Polymarket's CLOB calls the token id the "market (asset id)". The tool therefore takes a `tokenId` parameter (a CLOB asset id) — these ids are surfaced in `get_market_snapshot` output so Claude can chain the calls. This is a deliberate clarification of the spec's loose `marketId` wording, not a deviation in behavior.
- **Public market URL:** `https://polymarket.com/event/{slug}`.

---

## File Structure

| File | Responsibility |
|------|----------------|
| `package.json`, `tsconfig.json`, `vitest.config.ts`, `.gitignore` | Tooling, deps, build/test config |
| `src/format/snapshot.ts` | Pure functions: parse stringified arrays, prices→probabilities, 24h change, volume normalization |
| `src/polymarket/types.ts` | Domain types: `PricePoint`, `SearchCandidate`, `OutcomeSnapshot`, `MarketSnapshot`, `EventSnapshot`, raw API shapes |
| `src/polymarket/http.ts` | `getJson` — fetch with timeout + 1× retry on 5xx/timeout/network; `PolymarketApiError` |
| `src/polymarket/cache.ts` | `TtlCache` — in-memory TTL map (injectable clock) |
| `src/polymarket/gammaClient.ts` | Typed Gamma wrapper: `searchEvents`, `getEventByIdOrSlug` (cached) |
| `src/polymarket/clobClient.ts` | Typed CLOB wrapper: `getPricesHistory` (never cached) |
| `src/tools/searchMarkets.ts` | zod shape + handler → `SearchCandidate[]` |
| `src/tools/getMarketSnapshot.ts` | zod shape + handler → `EventSnapshot` (orchestrates gamma + clob + format) |
| `src/tools/getPriceHistory.ts` | zod shape + handler → `PricePoint[]` |
| `src/index.ts` | MCP bootstrap: construct server, register 3 tools, connect stdio |
| `scripts/smoke.ts` | Manual live check that API contracts still hold (hors-CI) |
| `README.md` | Install docs for Claude Code & Claude Desktop |
| `tests/**` | vitest unit tests + recorded JSON fixtures |

Build order respects dependencies: tooling → pure format → infra (http, cache, types) → clients → tools → bootstrap → smoke/docs.

---

### Task 1: Project scaffold & tooling

**Files:**
- Create: `package.json`, `tsconfig.json`, `vitest.config.ts`, `.gitignore`
- Test: `tests/sanity.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: a working `npm test` (vitest) and `npm run build` (tsc) toolchain; ESM + NodeNext settings every later task relies on.

- [ ] **Step 1: Write the failing test**

Create `tests/sanity.test.ts`:

```ts
import { describe, it, expect } from "vitest";

describe("toolchain", () => {
  it("runs vitest", () => {
    expect(1 + 1).toBe(2);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npx vitest run tests/sanity.test.ts`
Expected: FAIL — vitest is not installed / no config (`command not found` or config error).

- [ ] **Step 3: Create `package.json`**

```json
{
  "name": "polymarket-financial-insights",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "bin": { "polymarket-financial-insights": "dist/index.js" },
  "engines": { "node": ">=20" },
  "scripts": {
    "build": "tsc",
    "start": "node dist/index.js",
    "dev": "tsx src/index.ts",
    "test": "vitest run",
    "smoke": "tsx scripts/smoke.ts"
  },
  "dependencies": {
    "@modelcontextprotocol/sdk": "^1.12.0",
    "zod": "^3.23.8"
  },
  "devDependencies": {
    "tsx": "^4.19.0",
    "typescript": "^5.5.0",
    "vitest": "^2.0.0"
  }
}
```

- [ ] **Step 4: Create `tsconfig.json`**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "outDir": "dist",
    "rootDir": "src",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "declaration": false,
    "sourceMap": true
  },
  "include": ["src"],
  "exclude": ["node_modules", "dist", "tests", "scripts"]
}
```

- [ ] **Step 5: Create `vitest.config.ts`**

```ts
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
  },
});
```

- [ ] **Step 6: Create `.gitignore`**

```gitignore
node_modules/
dist/
*.log
```

- [ ] **Step 7: Install and run the test**

Run: `npm install && npx vitest run tests/sanity.test.ts`
Expected: PASS (1 test).

- [ ] **Step 8: Verify the build runs (no source yet, must not error on config)**

Run: `npx tsc --noEmit` (no `src/` files yet → exits 0 with nothing to compile, or "No inputs were found" — acceptable at this stage). Once `src/` files exist later tasks re-verify.
Expected: exit 0 (or the benign "No inputs found" message).

- [ ] **Step 9: Commit**

```bash
git add package.json tsconfig.json vitest.config.ts .gitignore tests/sanity.test.ts package-lock.json
git commit -m "chore: scaffold TypeScript MCP project with vitest"
```

---

### Task 2: Pure format functions & domain types

**Files:**
- Create: `src/polymarket/types.ts`, `src/format/snapshot.ts`
- Test: `tests/format/snapshot.test.ts`

**Interfaces:**
- Consumes: nothing (pure).
- Produces (consumed by clients & tools):
  - `types.ts`:
    - `interface PricePoint { t: number; p: number }`
    - `interface SearchCandidate { title: string; slug: string; eventId: string; description: string; status: "open" | "closed"; endDate: string | null; volume: number | null }`
    - `interface OutcomeSnapshot { label: string; probability: number; change24h: number | null }`
    - `interface PriceSeries { tokenId: string; label: string; points: PricePoint[] }`
    - `interface MarketSnapshot { marketId: string; question: string; outcomes: OutcomeSnapshot[] }`
    - `interface EventSnapshot { eventId: string; slug: string; title: string; url: string; status: "open" | "closed"; endDate: string | null; resolutionSource: string | null; volume: number | null; liquidity: number | null; markets: MarketSnapshot[]; priceHistory: PriceSeries[] }`
    - Raw API shapes: `RawMarket`, `RawEvent`, `RawSearchResponse`, `RawPricesHistory` (see Step 3).
  - `snapshot.ts`:
    - `parseStringArray(raw: string | null | undefined): string[]`
    - `toProbabilities(outcomesRaw: string | null | undefined, pricesRaw: string | null | undefined): { label: string; probability: number }[]`
    - `compute24hChange(history: PricePoint[], nowTs: number): number | null`
    - `normalizeVolume(raw: string | number | null | undefined): number | null`

- [ ] **Step 1: Write the failing test**

Create `tests/format/snapshot.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import {
  parseStringArray,
  toProbabilities,
  compute24hChange,
  normalizeVolume,
} from "../../src/format/snapshot.js";

describe("parseStringArray", () => {
  it("parses a JSON-encoded string array", () => {
    expect(parseStringArray('["Yes", "No"]')).toEqual(["Yes", "No"]);
  });
  it("returns [] for null/empty/garbage", () => {
    expect(parseStringArray(null)).toEqual([]);
    expect(parseStringArray("")).toEqual([]);
    expect(parseStringArray("not json")).toEqual([]);
  });
});

describe("toProbabilities", () => {
  it("zips outcomes with parsed prices", () => {
    expect(toProbabilities('["Yes", "No"]', '["0.62", "0.38"]')).toEqual([
      { label: "Yes", probability: 0.62 },
      { label: "No", probability: 0.38 },
    ]);
  });
  it("returns [] when lengths mismatch or input missing", () => {
    expect(toProbabilities('["Yes", "No"]', '["0.62"]')).toEqual([]);
    expect(toProbabilities(null, null)).toEqual([]);
  });
});

describe("compute24hChange", () => {
  const now = 1_000_000; // arbitrary unix seconds
  it("returns latest minus the point closest to 24h ago", () => {
    const history = [
      { t: now - 90_000, p: 0.1 }, // older than 24h
      { t: now - 86_400, p: 0.12 }, // ~24h ago
      { t: now - 3_600, p: 0.3 },
      { t: now, p: 0.28 }, // latest
    ];
    expect(compute24hChange(history, now)).toBeCloseTo(0.16, 5); // 0.28 - 0.12
  });
  it("returns null with fewer than 2 points", () => {
    expect(compute24hChange([{ t: now, p: 0.5 }], now)).toBeNull();
    expect(compute24hChange([], now)).toBeNull();
  });
});

describe("normalizeVolume", () => {
  it("parses numeric strings and numbers", () => {
    expect(normalizeVolume("12345.6")).toBeCloseTo(12345.6, 4);
    expect(normalizeVolume(42)).toBe(42);
  });
  it("returns null for missing/non-numeric", () => {
    expect(normalizeVolume(null)).toBeNull();
    expect(normalizeVolume("abc")).toBeNull();
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npx vitest run tests/format/snapshot.test.ts`
Expected: FAIL — `Cannot find module '../../src/format/snapshot.js'`.

- [ ] **Step 3: Create `src/polymarket/types.ts`**

```ts
export interface PricePoint {
  t: number; // unix seconds
  p: number; // price / implied probability, 0..1
}

export interface SearchCandidate {
  title: string;
  slug: string;
  eventId: string;
  description: string;
  status: "open" | "closed";
  endDate: string | null;
  volume: number | null;
}

export interface OutcomeSnapshot {
  label: string;
  probability: number;
  change24h: number | null;
}

export interface PriceSeries {
  tokenId: string;
  label: string;
  points: PricePoint[];
}

export interface MarketSnapshot {
  marketId: string;
  question: string;
  outcomes: OutcomeSnapshot[];
}

export interface EventSnapshot {
  eventId: string;
  slug: string;
  title: string;
  url: string;
  status: "open" | "closed";
  endDate: string | null;
  resolutionSource: string | null;
  volume: number | null;
  liquidity: number | null;
  markets: MarketSnapshot[];
  priceHistory: PriceSeries[];
}

// ---- Raw Gamma/CLOB API shapes (only fields we read) ----

export interface RawMarket {
  id: string;
  question: string | null;
  outcomes: string | null; // JSON-encoded string array
  outcomePrices: string | null; // JSON-encoded string array
  clobTokenIds: string | null; // JSON-encoded string array
  enableOrderBook: boolean | null;
  volume: string | null;
  liquidity: string | null;
  closed: boolean | null;
  endDate: string | null;
  groupItemTitle: string | null;
  resolutionSource: string | null;
}

export interface RawEvent {
  id: string;
  slug: string | null;
  title: string | null;
  description: string | null;
  volume: number | null;
  liquidity: number | null;
  startDate: string | null;
  endDate: string | null;
  closed: boolean | null;
  active: boolean | null;
  markets: RawMarket[] | null;
}

export interface RawSearchResponse {
  events: RawEvent[] | null;
  pagination?: { hasMore: boolean; totalResults: number };
}

export interface RawPricesHistory {
  history: { t: number; p: number }[];
}
```

- [ ] **Step 4: Create `src/format/snapshot.ts`**

```ts
import type { PricePoint } from "../polymarket/types.js";

/** Parse Gamma's JSON-encoded string arrays (e.g. '["Yes","No"]'). Never throws. */
export function parseStringArray(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map((x) => String(x)) : [];
  } catch {
    return [];
  }
}

/** Zip outcome labels with their implied probabilities (parsed from price strings). */
export function toProbabilities(
  outcomesRaw: string | null | undefined,
  pricesRaw: string | null | undefined,
): { label: string; probability: number }[] {
  const labels = parseStringArray(outcomesRaw);
  const prices = parseStringArray(pricesRaw);
  if (labels.length === 0 || labels.length !== prices.length) return [];
  const out: { label: string; probability: number }[] = [];
  for (let i = 0; i < labels.length; i++) {
    const p = Number.parseFloat(prices[i]);
    if (Number.isNaN(p)) return [];
    out.push({ label: labels[i], probability: p });
  }
  return out;
}

/** Latest price minus the price at the point closest to (nowTs - 24h). Null if <2 points. */
export function compute24hChange(history: PricePoint[], nowTs: number): number | null {
  if (history.length < 2) return null;
  const latest = history[history.length - 1];
  const target = nowTs - 86_400;
  let ref = history[0];
  for (const pt of history) {
    if (Math.abs(pt.t - target) < Math.abs(ref.t - target)) ref = pt;
  }
  return latest.p - ref.p;
}

/** Coerce Gamma's stringly-typed volume to a number, or null. */
export function normalizeVolume(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  const n = typeof raw === "number" ? raw : Number.parseFloat(raw);
  return Number.isNaN(n) ? null : n;
}
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `npx vitest run tests/format/snapshot.test.ts`
Expected: PASS (all cases).

- [ ] **Step 6: Commit**

```bash
git add src/polymarket/types.ts src/format/snapshot.ts tests/format/snapshot.test.ts
git commit -m "feat: domain types and pure format functions"
```

---

### Task 3: Retrying HTTP helper

**Files:**
- Create: `src/polymarket/http.ts`
- Test: `tests/polymarket/http.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces (consumed by both clients):
  - `class PolymarketApiError extends Error { kind: "http" | "timeout" | "network"; status: number | null }`
  - `function getJson<T>(url: string, opts?: { timeoutMs?: number; retries?: number }): Promise<T>` — GET + parse JSON. Retries `retries` times (default 1) on 5xx, timeout, or network error. On a 4xx, throws immediately (no retry). Default `timeoutMs` 8000.

- [ ] **Step 1: Write the failing test**

Create `tests/polymarket/http.test.ts`:

```ts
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
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npx vitest run tests/polymarket/http.test.ts`
Expected: FAIL — `Cannot find module '../../src/polymarket/http.js'`.

- [ ] **Step 3: Create `src/polymarket/http.ts`**

```ts
export class PolymarketApiError extends Error {
  constructor(
    public kind: "http" | "timeout" | "network",
    public status: number | null,
    message: string,
  ) {
    super(message);
    this.name = "PolymarketApiError";
  }
}

interface Opts {
  timeoutMs?: number;
  retries?: number;
}

async function attempt<T>(url: string, timeoutMs: number): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      throw new PolymarketApiError("http", res.status, `HTTP ${res.status} for ${url}`);
    }
    return (await res.json()) as T;
  } catch (err) {
    if (err instanceof PolymarketApiError) throw err;
    if (err instanceof Error && err.name === "AbortError") {
      throw new PolymarketApiError("timeout", null, `Timeout after ${timeoutMs}ms for ${url}`);
    }
    throw new PolymarketApiError("network", null, `Network error for ${url}: ${String(err)}`);
  } finally {
    clearTimeout(timer);
  }
}

function isRetryable(err: PolymarketApiError): boolean {
  return err.kind === "timeout" || err.kind === "network" || (err.status ?? 0) >= 500;
}

/** GET `url` and parse JSON. Retries `retries` times (default 1) on 5xx/timeout/network. */
export async function getJson<T>(url: string, opts: Opts = {}): Promise<T> {
  const timeoutMs = opts.timeoutMs ?? 8000;
  const retries = opts.retries ?? 1;
  let lastErr: PolymarketApiError | undefined;
  for (let i = 0; i <= retries; i++) {
    try {
      return await attempt<T>(url, timeoutMs);
    } catch (err) {
      lastErr = err as PolymarketApiError;
      if (!isRetryable(lastErr)) throw lastErr;
    }
  }
  throw lastErr;
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run tests/polymarket/http.test.ts`
Expected: PASS (4 cases).

- [ ] **Step 5: Commit**

```bash
git add src/polymarket/http.ts tests/polymarket/http.test.ts
git commit -m "feat: retrying HTTP helper with typed errors"
```

---

### Task 4: TTL cache

**Files:**
- Create: `src/polymarket/cache.ts`
- Test: `tests/polymarket/cache.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces (consumed by `gammaClient`):
  - `class TtlCache<T> { constructor(ttlMs: number, now?: () => number); get(key: string): T | undefined; set(key: string, value: T): void }`

- [ ] **Step 1: Write the failing test**

Create `tests/polymarket/cache.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { TtlCache } from "../../src/polymarket/cache.js";

describe("TtlCache", () => {
  it("returns a stored value before expiry", () => {
    let t = 0;
    const cache = new TtlCache<number>(60_000, () => t);
    cache.set("k", 7);
    t = 59_000;
    expect(cache.get("k")).toBe(7);
  });

  it("evicts a value after the TTL elapses", () => {
    let t = 0;
    const cache = new TtlCache<number>(60_000, () => t);
    cache.set("k", 7);
    t = 60_001;
    expect(cache.get("k")).toBeUndefined();
  });

  it("returns undefined for unknown keys", () => {
    const cache = new TtlCache<number>(60_000, () => 0);
    expect(cache.get("missing")).toBeUndefined();
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npx vitest run tests/polymarket/cache.test.ts`
Expected: FAIL — `Cannot find module '../../src/polymarket/cache.js'`.

- [ ] **Step 3: Create `src/polymarket/cache.ts`**

```ts
/** Tiny in-memory TTL cache. Clock is injectable for deterministic tests. */
export class TtlCache<T> {
  private store = new Map<string, { value: T; expires: number }>();

  constructor(
    private ttlMs: number,
    private now: () => number = Date.now,
  ) {}

  get(key: string): T | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (this.now() > entry.expires) {
      this.store.delete(key);
      return undefined;
    }
    return entry.value;
  }

  set(key: string, value: T): void {
    this.store.set(key, { value, expires: this.now() + this.ttlMs });
  }
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run tests/polymarket/cache.test.ts`
Expected: PASS (3 cases).

- [ ] **Step 5: Commit**

```bash
git add src/polymarket/cache.ts tests/polymarket/cache.test.ts
git commit -m "feat: lightweight TTL cache"
```

---

### Task 5: Gamma client (search + event)

**Files:**
- Create: `src/polymarket/gammaClient.ts`
- Test: `tests/polymarket/gammaClient.test.ts`, `tests/fixtures/gamma-search.json`, `tests/fixtures/gamma-event.json`

**Interfaces:**
- Consumes: `getJson` (Task 3), `TtlCache` (Task 4), `RawSearchResponse`, `RawEvent` (Task 2).
- Produces (consumed by tools):
  - `class GammaClient { constructor(opts?: { cache?: TtlCache<unknown>; baseUrl?: string }); searchEvents(query: string, limit?: number): Promise<RawEvent[]>; getEventByIdOrSlug(idOrSlug: string): Promise<RawEvent | null> }`
  - `searchEvents` calls `GET /public-search?q=...&limit_per_type=<limit>`; returns `events ?? []`. Cached by query+limit.
  - `getEventByIdOrSlug`: numeric → `GET /events/{id}` (single object); non-numeric → `GET /events?slug=...` (array, take first or null). Cached by key. Returns `null` on 404.

- [ ] **Step 1: Create fixtures**

Create `tests/fixtures/gamma-search.json`:

```json
{
  "events": [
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
      "markets": []
    }
  ],
  "pagination": { "hasMore": false, "totalResults": 1 }
}
```

Create `tests/fixtures/gamma-event.json`:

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
  "markets": [
    {
      "id": "200",
      "question": "Will the Fed cut rates in July 2026?",
      "outcomes": "[\"Yes\", \"No\"]",
      "outcomePrices": "[\"0.28\", \"0.72\"]",
      "clobTokenIds": "[\"111\", \"222\"]",
      "enableOrderBook": true,
      "volume": "1500000",
      "liquidity": "50000",
      "closed": false,
      "endDate": "2026-07-31T00:00:00Z",
      "groupItemTitle": "July 2026",
      "resolutionSource": "Federal Reserve FOMC statement"
    }
  ]
}
```

- [ ] **Step 2: Write the failing test**

Create `tests/polymarket/gammaClient.test.ts`:

```ts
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
```

- [ ] **Step 3: Run it to verify it fails**

Run: `npx vitest run tests/polymarket/gammaClient.test.ts`
Expected: FAIL — `Cannot find module '../../src/polymarket/gammaClient.js'`.

- [ ] **Step 4: Create `src/polymarket/gammaClient.ts`**

```ts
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
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `npx vitest run tests/polymarket/gammaClient.test.ts`
Expected: PASS (5 cases).

- [ ] **Step 6: Commit**

```bash
git add src/polymarket/gammaClient.ts tests/polymarket/gammaClient.test.ts tests/fixtures/gamma-search.json tests/fixtures/gamma-event.json
git commit -m "feat: Gamma client with cached search and event lookup"
```

---

### Task 6: CLOB client (price history)

**Files:**
- Create: `src/polymarket/clobClient.ts`
- Test: `tests/polymarket/clobClient.test.ts`, `tests/fixtures/clob-history.json`

**Interfaces:**
- Consumes: `getJson` (Task 3), `PricePoint`, `RawPricesHistory` (Task 2).
- Produces (consumed by tools):
  - `class ClobClient { constructor(opts?: { baseUrl?: string }); getPricesHistory(tokenId: string, opts?: { interval?: string; fidelity?: number; startTs?: number; endTs?: number }): Promise<PricePoint[]> }`
  - Calls `GET /prices-history?market=<tokenId>` plus any provided `interval`/`fidelity`/`startTs`/`endTs`. Returns `history` as `PricePoint[]` (never cached). Default when nothing given: `interval=1w&fidelity=60`.

- [ ] **Step 1: Create fixture**

Create `tests/fixtures/clob-history.json`:

```json
{
  "history": [
    { "t": 1750000000, "p": 0.1 },
    { "t": 1750013600, "p": 0.12 },
    { "t": 1750100000, "p": 0.28 }
  ]
}

> Fixture note: the middle point `t=1750013600` is exactly `1750100000 - 86400`
> (24h before the latest point) so `compute24hChange` selects `p=0.12` as the
> reference. Task 8 relies on this.
```

- [ ] **Step 2: Write the failing test**

Create `tests/polymarket/clobClient.test.ts`:

```ts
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
```

- [ ] **Step 3: Run it to verify it fails**

Run: `npx vitest run tests/polymarket/clobClient.test.ts`
Expected: FAIL — `Cannot find module '../../src/polymarket/clobClient.js'`.

- [ ] **Step 4: Create `src/polymarket/clobClient.ts`**

```ts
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
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `npx vitest run tests/polymarket/clobClient.test.ts`
Expected: PASS (4 cases).

- [ ] **Step 6: Commit**

```bash
git add src/polymarket/clobClient.ts tests/polymarket/clobClient.test.ts tests/fixtures/clob-history.json
git commit -m "feat: CLOB client for price history"
```

---

### Task 7: `search_markets` tool

**Files:**
- Create: `src/tools/searchMarkets.ts`
- Test: `tests/tools/searchMarkets.test.ts`

**Interfaces:**
- Consumes: `GammaClient` (Task 5), `SearchCandidate` (Task 2), `normalizeVolume` (Task 2).
- Produces (consumed by `index.ts`):
  - `const searchMarketsSchema = { query: z.string()..., limit: z.number().int().optional() }` (a zod raw shape).
  - `function makeSearchMarketsHandler(gamma: GammaClient): (args: { query: string; limit?: number }) => Promise<{ content: { type: "text"; text: string }[] }>`
  - The handler maps each `RawEvent` → `SearchCandidate` (status from `closed`, description truncated to 200 chars) and returns them as JSON text. Empty results → a clear `"no markets found"` message object.

- [ ] **Step 1: Write the failing test**

Create `tests/tools/searchMarkets.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { makeSearchMarketsHandler } from "../../src/tools/searchMarkets.js";
import type { RawEvent } from "../../src/polymarket/types.js";

function fakeGamma(events: RawEvent[]) {
  return { searchEvents: async () => events } as any;
}

const sample: RawEvent = {
  id: "100",
  slug: "fed-decision-july-2026",
  title: "Fed decision July 2026",
  description: "Will the Fed cut rates at the July 2026 FOMC meeting?",
  volume: 1500000,
  liquidity: 50000,
  startDate: null,
  endDate: "2026-07-31T00:00:00Z",
  closed: false,
  active: true,
  markets: [],
};

describe("search_markets handler", () => {
  it("maps events to concise candidates", async () => {
    const handler = makeSearchMarketsHandler(fakeGamma([sample]));
    const res = await handler({ query: "fed" });
    const parsed = JSON.parse(res.content[0].text);
    expect(parsed.candidates).toEqual([
      {
        title: "Fed decision July 2026",
        slug: "fed-decision-july-2026",
        eventId: "100",
        description: "Will the Fed cut rates at the July 2026 FOMC meeting?",
        status: "open",
        endDate: "2026-07-31T00:00:00Z",
        volume: 1500000,
      },
    ]);
  });

  it("returns an explicit message when there are no results", async () => {
    const handler = makeSearchMarketsHandler(fakeGamma([]));
    const res = await handler({ query: "nothing" });
    const parsed = JSON.parse(res.content[0].text);
    expect(parsed.candidates).toEqual([]);
    expect(parsed.message).toMatch(/no markets found/i);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npx vitest run tests/tools/searchMarkets.test.ts`
Expected: FAIL — `Cannot find module '../../src/tools/searchMarkets.js'`.

- [ ] **Step 3: Create `src/tools/searchMarkets.ts`**

```ts
import { z } from "zod";
import type { GammaClient } from "../polymarket/gammaClient.js";
import type { RawEvent, SearchCandidate } from "../polymarket/types.js";
import { normalizeVolume } from "../format/snapshot.js";

export const searchMarketsSchema = {
  query: z.string().min(1).describe("Keywords to search Polymarket events (extracted from the user's question)."),
  limit: z.number().int().min(1).max(50).optional().describe("Max candidates to return (default 10)."),
};

function toCandidate(ev: RawEvent): SearchCandidate {
  const description = (ev.description ?? "").slice(0, 200);
  return {
    title: ev.title ?? "",
    slug: ev.slug ?? "",
    eventId: ev.id,
    description,
    status: ev.closed ? "closed" : "open",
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
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run tests/tools/searchMarkets.test.ts`
Expected: PASS (2 cases).

- [ ] **Step 5: Commit**

```bash
git add src/tools/searchMarkets.ts tests/tools/searchMarkets.test.ts
git commit -m "feat: search_markets tool"
```

---

### Task 8: `get_market_snapshot` tool

**Files:**
- Create: `src/tools/getMarketSnapshot.ts`
- Test: `tests/tools/getMarketSnapshot.test.ts`

**Interfaces:**
- Consumes: `GammaClient` (Task 5), `ClobClient` (Task 6), `toProbabilities`, `compute24hChange`, `normalizeVolume`, `parseStringArray` (Task 2), `EventSnapshot` & related types (Task 2).
- Produces (consumed by `index.ts`):
  - `const getMarketSnapshotSchema = { eventIdOrSlug: z.string()... }` (zod raw shape).
  - `function makeGetMarketSnapshotHandler(gamma: GammaClient, clob: ClobClient, now?: () => number): (args: { eventIdOrSlug: string }) => Promise<{ content: { type: "text"; text: string }[] }>`
  - Behavior: fetch event; if null → `{ message: "no market found..." }`. For each market: probabilities from `outcomes`/`outcomePrices`. Fetch default price history (`interval=1w`, `fidelity=60`) for **the first outcome's token** of each market; build one `PriceSeries` per market. Per-outcome `change24h`: computed for outcome 0 from its history; for a 2-outcome market outcome 1 = `-change0`; otherwise `null`. Mark closed events clearly via `status`.

- [ ] **Step 1: Write the failing test**

Create `tests/tools/getMarketSnapshot.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { makeGetMarketSnapshotHandler } from "../../src/tools/getMarketSnapshot.js";
import type { RawEvent, PricePoint } from "../../src/polymarket/types.js";
import eventFixture from "../fixtures/gamma-event.json" with { type: "json" };
import historyFixture from "../fixtures/clob-history.json" with { type: "json" };

// milliseconds (Date.now() units); the handler divides by 1000 → 1750100000s,
// matching the latest point's `t` in clob-history.json.
const NOW = 1750100000 * 1000;

function fakeGamma(ev: RawEvent | null) {
  return { getEventByIdOrSlug: async () => ev } as any;
}
function fakeClob(points: PricePoint[]) {
  return { getPricesHistory: async () => points } as any;
}

describe("get_market_snapshot handler", () => {
  it("builds a structured snapshot with probabilities, 24h change and history", async () => {
    const handler = makeGetMarketSnapshotHandler(
      fakeGamma(eventFixture as unknown as RawEvent),
      fakeClob(historyFixture.history as PricePoint[]),
      () => NOW,
    );
    const res = await handler({ eventIdOrSlug: "100" });
    const snap = JSON.parse(res.content[0].text);

    expect(snap.eventId).toBe("100");
    expect(snap.url).toBe("https://polymarket.com/event/fed-decision-july-2026");
    expect(snap.status).toBe("open");
    expect(snap.resolutionSource).toBe("Federal Reserve FOMC statement");

    const market = snap.markets[0];
    expect(market.outcomes[0]).toMatchObject({ label: "Yes", probability: 0.28 });
    // latest 0.28 minus point closest to NOW-86400 (0.12) => 0.16
    expect(market.outcomes[0].change24h).toBeCloseTo(0.16, 5);
    // binary complement
    expect(market.outcomes[1]).toMatchObject({ label: "No", probability: 0.72 });
    expect(market.outcomes[1].change24h).toBeCloseTo(-0.16, 5);

    expect(snap.priceHistory[0].tokenId).toBe("111");
    expect(snap.priceHistory[0].points).toHaveLength(3);
  });

  it("returns an explicit message when the event is not found", async () => {
    const handler = makeGetMarketSnapshotHandler(fakeGamma(null), fakeClob([]), () => NOW);
    const res = await handler({ eventIdOrSlug: "nope" });
    const parsed = JSON.parse(res.content[0].text);
    expect(parsed.message).toMatch(/no market found/i);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npx vitest run tests/tools/getMarketSnapshot.test.ts`
Expected: FAIL — `Cannot find module '../../src/tools/getMarketSnapshot.js'`.

- [ ] **Step 3: Create `src/tools/getMarketSnapshot.ts`**

```ts
import { z } from "zod";
import type { GammaClient } from "../polymarket/gammaClient.js";
import type { ClobClient } from "../polymarket/clobClient.js";
import type {
  RawEvent,
  RawMarket,
  EventSnapshot,
  MarketSnapshot,
  OutcomeSnapshot,
  PriceSeries,
} from "../polymarket/types.js";
import {
  toProbabilities,
  compute24hChange,
  normalizeVolume,
  parseStringArray,
} from "../format/snapshot.js";

export const getMarketSnapshotSchema = {
  eventIdOrSlug: z
    .string()
    .min(1)
    .describe("Polymarket event id or slug (from a search_markets candidate)."),
};

const SNAPSHOT_INTERVAL = "1w";
const SNAPSHOT_FIDELITY = 60;

export function makeGetMarketSnapshotHandler(
  gamma: GammaClient,
  clob: ClobClient,
  now: () => number = Date.now,
) {
  return async (args: { eventIdOrSlug: string }) => {
    const ev = await gamma.getEventByIdOrSlug(args.eventIdOrSlug);
    if (!ev) {
      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify({
              message: `No market found for "${args.eventIdOrSlug}".`,
            }),
          },
        ],
      };
    }

    const nowTs = Math.floor(now() / 1000);
    const markets: MarketSnapshot[] = [];
    const priceHistory: PriceSeries[] = [];

    for (const m of ev.markets ?? []) {
      const probs = toProbabilities(m.outcomes, m.outcomePrices);
      const tokenIds = parseStringArray(m.clobTokenIds);

      let change0: number | null = null;
      if (tokenIds.length > 0) {
        const points = await clob.getPricesHistory(tokenIds[0], {
          interval: SNAPSHOT_INTERVAL,
          fidelity: SNAPSHOT_FIDELITY,
        });
        change0 = compute24hChange(points, nowTs);
        if (points.length > 0) {
          priceHistory.push({
            tokenId: tokenIds[0],
            label: probs[0]?.label ?? "outcome 0",
            points,
          });
        }
      }

      const outcomes: OutcomeSnapshot[] = probs.map((p, i) => ({
        label: p.label,
        probability: p.probability,
        change24h:
          i === 0 ? change0 : probs.length === 2 && change0 !== null ? -change0 : null,
      }));

      markets.push({ marketId: m.id, question: m.question ?? "", outcomes });
    }

    const snapshot: EventSnapshot = {
      eventId: ev.id,
      slug: ev.slug ?? "",
      title: ev.title ?? "",
      url: ev.slug ? `https://polymarket.com/event/${ev.slug}` : "",
      status: ev.closed ? "closed" : "open",
      endDate: ev.endDate,
      resolutionSource: firstResolutionSource(ev),
      volume: normalizeVolume(ev.volume),
      liquidity: normalizeVolume(ev.liquidity),
      markets,
      priceHistory,
    };

    return { content: [{ type: "text" as const, text: JSON.stringify(snapshot, null, 2) }] };
  };
}

function firstResolutionSource(ev: RawEvent): string | null {
  const m = (ev.markets ?? []).find((mk: RawMarket) => mk.resolutionSource);
  return m?.resolutionSource ?? null;
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run tests/tools/getMarketSnapshot.test.ts`
Expected: PASS (2 cases).

- [ ] **Step 5: Commit**

```bash
git add src/tools/getMarketSnapshot.ts tests/tools/getMarketSnapshot.test.ts
git commit -m "feat: get_market_snapshot tool"
```

---

### Task 9: `get_price_history` tool

**Files:**
- Create: `src/tools/getPriceHistory.ts`
- Test: `tests/tools/getPriceHistory.test.ts`

**Interfaces:**
- Consumes: `ClobClient` (Task 6), `PricePoint` (Task 2).
- Produces (consumed by `index.ts`):
  - `const getPriceHistorySchema = { tokenId: z.string()..., interval: z.enum([...]).optional(), fidelity: z.number().int().optional() }` (zod raw shape).
  - `function makeGetPriceHistoryHandler(clob: ClobClient): (args: { tokenId: string; interval?: string; fidelity?: number }) => Promise<{ content: { type: "text"; text: string }[] }>`
  - Returns `{ tokenId, interval, points }` JSON. Empty history → `points: []` plus a `message`.

- [ ] **Step 1: Write the failing test**

Create `tests/tools/getPriceHistory.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { makeGetPriceHistoryHandler } from "../../src/tools/getPriceHistory.js";
import type { PricePoint } from "../../src/polymarket/types.js";

function fakeClob(points: PricePoint[], spy?: (args: any) => void) {
  return {
    getPricesHistory: async (_tokenId: string, opts: any) => {
      spy?.(opts);
      return points;
    },
  } as any;
}

describe("get_price_history handler", () => {
  it("returns the series and echoes the interval", async () => {
    const handler = makeGetPriceHistoryHandler(
      fakeClob([
        { t: 1, p: 0.1 },
        { t: 2, p: 0.2 },
      ]),
    );
    const res = await handler({ tokenId: "111", interval: "1d" });
    const parsed = JSON.parse(res.content[0].text);
    expect(parsed.tokenId).toBe("111");
    expect(parsed.interval).toBe("1d");
    expect(parsed.points).toHaveLength(2);
  });

  it("passes interval and fidelity through to the client", async () => {
    let seen: any;
    const handler = makeGetPriceHistoryHandler(fakeClob([{ t: 1, p: 0.1 }], (o) => (seen = o)));
    await handler({ tokenId: "111", interval: "6h", fidelity: 5 });
    expect(seen).toMatchObject({ interval: "6h", fidelity: 5 });
  });

  it("reports an explicit message on empty history", async () => {
    const handler = makeGetPriceHistoryHandler(fakeClob([]));
    const res = await handler({ tokenId: "111" });
    const parsed = JSON.parse(res.content[0].text);
    expect(parsed.points).toEqual([]);
    expect(parsed.message).toMatch(/no price history/i);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npx vitest run tests/tools/getPriceHistory.test.ts`
Expected: FAIL — `Cannot find module '../../src/tools/getPriceHistory.js'`.

- [ ] **Step 3: Create `src/tools/getPriceHistory.ts`**

```ts
import { z } from "zod";
import type { ClobClient } from "../polymarket/clobClient.js";

export const getPriceHistorySchema = {
  tokenId: z
    .string()
    .min(1)
    .describe("CLOB asset/token id (from a get_market_snapshot priceHistory entry)."),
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
        ? { tokenId: args.tokenId, interval, points, message: "No price history returned for this token." }
        : { tokenId: args.tokenId, interval, points };
    return { content: [{ type: "text" as const, text: JSON.stringify(payload) }] };
  };
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run tests/tools/getPriceHistory.test.ts`
Expected: PASS (3 cases).

- [ ] **Step 5: Commit**

```bash
git add src/tools/getPriceHistory.ts tests/tools/getPriceHistory.test.ts
git commit -m "feat: get_price_history tool"
```

---

### Task 10: MCP server bootstrap

**Files:**
- Create: `src/index.ts`
- Test: `tests/index.test.ts`

**Interfaces:**
- Consumes: all three tool factories + their schemas (Tasks 7–9), `GammaClient`, `ClobClient`, `TtlCache`.
- Produces:
  - `function buildServer(deps?: { gamma?: GammaClient; clob?: ClobClient }): McpServer` — constructs the server and registers the 3 tools (exported for testing).
  - A `main()` that connects `StdioServerTransport` and runs only when the module is the entry point.

- [ ] **Step 1: Write the failing test**

Create `tests/index.test.ts` (drives the server through an in-memory transport pair from the SDK):

```ts
import { describe, it, expect } from "vitest";
import { buildServer } from "../src/index.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

describe("MCP server", () => {
  it("registers exactly the three tools", async () => {
    const server = buildServer();
    const client = new Client({ name: "test", version: "0.0.0" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name).sort();
    expect(names).toEqual(["get_market_snapshot", "get_price_history", "search_markets"]);

    await client.close();
  });
});
```

> Note: `tests/index.test.ts` lives directly under `tests/` and imports `../src/index.js`. If the SDK's in-memory path differs in the pinned version, confirm the export with `node -e "import('@modelcontextprotocol/sdk/inMemory.js').then(m=>console.log(Object.keys(m)))"` and adjust the import — the rest of the test is unaffected.

- [ ] **Step 2: Run it to verify it fails**

Run: `npx vitest run tests/index.test.ts`
Expected: FAIL — `Cannot find module '../src/index.js'`.

- [ ] **Step 3: Create `src/index.ts`**

```ts
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { GammaClient } from "./polymarket/gammaClient.js";
import { ClobClient } from "./polymarket/clobClient.js";
import { TtlCache } from "./polymarket/cache.js";
import { searchMarketsSchema, makeSearchMarketsHandler } from "./tools/searchMarkets.js";
import {
  getMarketSnapshotSchema,
  makeGetMarketSnapshotHandler,
} from "./tools/getMarketSnapshot.js";
import { getPriceHistorySchema, makeGetPriceHistoryHandler } from "./tools/getPriceHistory.js";

export function buildServer(deps: { gamma?: GammaClient; clob?: ClobClient } = {}): McpServer {
  const gamma = deps.gamma ?? new GammaClient({ cache: new TtlCache(60_000) });
  const clob = deps.clob ?? new ClobClient();

  const server = new McpServer({
    name: "polymarket-financial-insights",
    version: "0.1.0",
  });

  server.registerTool(
    "search_markets",
    {
      description:
        "Search Polymarket prediction markets (finance-focused) by keywords. Returns concise event candidates for disambiguation. Never guesses — returns all strong matches.",
      inputSchema: searchMarketsSchema,
    },
    makeSearchMarketsHandler(gamma),
  );

  server.registerTool(
    "get_market_snapshot",
    {
      description:
        "Aggregated snapshot for one event: per-outcome implied probabilities, 24h change, volume/liquidity, resolution source, status, URL, and a default price-history window. Closed events report final resolution, not a live prediction.",
      inputSchema: getMarketSnapshotSchema,
    },
    makeGetMarketSnapshotHandler(gamma, clob),
  );

  server.registerTool(
    "get_price_history",
    {
      description:
        "Custom-window price history for a CLOB token id (from a snapshot's priceHistory entries). Use to spot moves over time.",
      inputSchema: getPriceHistorySchema,
    },
    makeGetPriceHistoryHandler(clob),
  );

  return server;
}

async function main() {
  const server = buildServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

// Run only when executed directly (not when imported by tests).
if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run tests/index.test.ts`
Expected: PASS (3 tools listed).

- [ ] **Step 5: Run the full suite and the build**

Run: `npm test && npm run build`
Expected: all test files PASS; `tsc` emits `dist/` with no type errors.

- [ ] **Step 6: Verify the server starts over stdio**

Run: `node dist/index.js <<< ''` then Ctrl-C (or just confirm it does not exit/crash immediately).
Expected: process stays alive waiting for stdio input (no stack trace).

- [ ] **Step 7: Commit**

```bash
git add src/index.ts tests/index.test.ts
git commit -m "feat: MCP server bootstrap registering all three tools"
```

---

### Task 11: Live smoke script (hors-CI contract check)

**Files:**
- Create: `scripts/smoke.ts`

**Interfaces:**
- Consumes: `GammaClient`, `ClobClient`.
- Produces: a manually-run script (`npm run smoke`) that hits the real APIs and asserts the frozen contracts still hold. Not part of `npm test`; never runs in CI.

- [ ] **Step 1: Create `scripts/smoke.ts`**

```ts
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
```

- [ ] **Step 2: Run the smoke script against live APIs**

Run: `npm run smoke`
Expected: prints `SMOKE OK — ...`. If it fails, the API contract drifted — update the frozen contracts in this plan's Global Constraints and the affected client before proceeding.

- [ ] **Step 3: Commit**

```bash
git add scripts/smoke.ts
git commit -m "test: live smoke script verifying Polymarket API contracts"
```

---

### Task 12: README & install docs

**Files:**
- Create: `README.md`

**Interfaces:**
- Consumes: the built `dist/index.js` and the tool descriptions.
- Produces: install instructions for Claude Code and Claude Desktop, plus a tool reference.

- [ ] **Step 1: Create `README.md`**

````markdown
# Polymarket Financial Insights (MCP server)

A read-only [Model Context Protocol](https://modelcontextprotocol.io) server that
lets Claude answer natural-language questions about what **Polymarket prediction
markets** think about **financial** events (Fed/rates, earnings, economic
indicators, crypto, indices). The server returns clean, structured data; Claude
does the formatting and interpretation.

It uses only Polymarket's **public** APIs — no auth, no wallet, no keys, no trading.

## Tools

| Tool | Purpose |
|------|---------|
| `search_markets(query, limit?)` | Find event candidates by keywords (for disambiguation). |
| `get_market_snapshot(eventIdOrSlug)` | Per-outcome implied probabilities, 24h change, volume/liquidity, resolution source, status, URL, and a default price-history window. |
| `get_price_history(tokenId, interval?, fidelity?)` | Custom-window price history for a CLOB token id (ids come from a snapshot). |

## Install

```bash
npm install
npm run build
```

### Claude Code

```bash
claude mcp add polymarket-financial-insights -- node /absolute/path/to/dist/index.js
```

Or add to `.mcp.json` in your project:

```json
{
  "mcpServers": {
    "polymarket-financial-insights": {
      "command": "node",
      "args": ["/absolute/path/to/dist/index.js"]
    }
  }
}
```

### Claude Desktop

Add to `claude_desktop_config.json`
(macOS: `~/Library/Application Support/Claude/claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "polymarket-financial-insights": {
      "command": "node",
      "args": ["/absolute/path/to/dist/index.js"]
    }
  }
}
```

Restart Claude Desktop afterwards.

## Example questions

- "What do prediction markets think about the next Fed decision?"
- "What do prediction markets expect from Accenture's earnings this quarter?"

Claude will call `search_markets`, disambiguate if needed, then
`get_market_snapshot` (and optionally `get_price_history`) and present a table of
probabilities with a short interpretation. Any external context (analyst
consensus, bond market) is best-effort via Claude's web search and shown in a
section clearly separated from Polymarket data.

## Development

```bash
npm test         # unit tests, no network
npm run smoke    # live contract check against the real APIs (hors-CI)
npm run dev      # run the server from source via tsx
```
````

- [ ] **Step 2: Verify the build artifact path referenced in the README exists**

Run: `npm run build && ls dist/index.js`
Expected: `dist/index.js` exists (matches the path used in the install snippets).

- [ ] **Step 3: Commit**

```bash
git add README.md
git commit -m "docs: README with Claude Code and Desktop install instructions"
```

---

## Self-Review

**1. Spec coverage**

| Spec element | Task(s) |
|--------------|---------|
| MCP server, TypeScript/Node, `@modelcontextprotocol/sdk`, stdio | Task 1 (stack), Task 10 (server + stdio) |
| Read-only, no auth/wallet/keys | Global Constraints; clients send plain GETs only |
| Hybrid tool split (search + snapshot + price history) | Tasks 7, 8, 9 |
| `search_markets` → concise candidates (title, slug, eventId, description, status, endDate, volume) | Task 7 |
| `get_market_snapshot` → meta, resolution source, endDate, status, URL, per-outcome probability + 24h change, volume, liquidity, default price-history window | Task 8 |
| `get_price_history` first-class, custom window | Task 9 |
| Gamma client (search, events, markets) | Task 5 |
| CLOB client (prices-history) | Task 6 |
| `format/` pure functions: outcomePrices→probabilities, 24h change, volume normalization | Task 2 |
| Tools orchestrate clients + format, no calc logic in tools | Tasks 7–9 delegate to Task 2 functions |
| Error: no results → explicit message | Tasks 7, 8 |
| Error: multiple matches → return all, never guess | Task 7 (returns full candidate list) |
| Error: API error/timeout → retry 1× then graceful typed error | Task 3 |
| Error: closed/resolved market → flagged clearly | Task 8 (`status: "closed"`); README note |
| Light cache (~60s) on search/meta only, not price history | Task 4 + Task 5 (cached); Task 6 (never cached) |
| Tests: unit on format, mocked clients, mocked handlers, smoke live hors-CI | Tasks 2–11 |
| Distribution: README for Claude Code + Desktop, tsc build, node run | Tasks 1, 12 |
| Endpoint paths verified against docs at implementation start | Done 2026-06-17 (Global Constraints); re-checkable via Task 11 |

**Deferred by design (noted, not gaps):**
- *Finance tag biasing in search* (spec: "privilégier/filtrer les tags financiers quand pertinent") — left to Claude's keyword construction + disambiguation, consistent with the spec's "le serveur ne devine jamais". No fragile tag-id table baked in (YAGNI). Revisit if search precision proves insufficient.
- *Market context (analyst consensus, bond market)* — explicitly Claude's best-effort web search, not a server tool (spec Flux step 7). README documents the separation.
- *Per-outcome 24h change for >2 outcomes* — computed for the primary outcome; binary complement derived; `null` for additional outcomes (avoids N price-history calls per snapshot). Sufficient for the finance binary/grouped-binary markets in scope.

**2. Placeholder scan:** No `TODO`/`TBD`/"add error handling"/"similar to Task N" — every code step contains full code; every test step contains full assertions.

**3. Type consistency:** `PricePoint`, `SearchCandidate`, `OutcomeSnapshot`, `PriceSeries`, `MarketSnapshot`, `EventSnapshot` defined once in Task 2 and consumed unchanged. `getJson`, `PolymarketApiError` (Task 3) used by both clients. `GammaClient.searchEvents`/`getEventByIdOrSlug` and `ClobClient.getPricesHistory` signatures match between definition (Tasks 5, 6) and use (Tasks 7–10). Tool factory names (`makeSearchMarketsHandler`, `makeGetMarketSnapshotHandler`, `makeGetPriceHistoryHandler`) and schema exports match between definition (Tasks 7–9) and registration (Task 10).

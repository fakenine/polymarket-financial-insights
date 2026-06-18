export type Reliability = "high" | "moderate" | "low";
export type TrendDir = "rising" | "falling" | "steady";

export interface PricePoint {
  t: number; // unix seconds
  p: number; // price / implied probability, 0..1
}

export interface SearchCandidate {
  title: string;
  slug: string;
  eventId: string;
  description: string;
  status: "open" | "closed" | "paused";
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
  status: "open" | "closed" | "paused";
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

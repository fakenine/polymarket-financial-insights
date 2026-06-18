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

export interface BriefOutcome {
  label: string;
  probability: number;
  change1d: number | null;
  change7d: number | null;
  trend: TrendDir;
  reliability: Reliability;
  spread: number | null;
  volume24h: number | null;
  tokenId: string | null;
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

// ---- Raw Gamma/CLOB API shapes (only fields we read) ----

export interface RawMarket {
  id: string;
  question: string | null;
  description: string | null;
  outcomes: string | null; // JSON-encoded string array
  outcomePrices: string | null; // JSON-encoded string array
  clobTokenIds: string | null; // JSON-encoded string array
  enableOrderBook: boolean | null;
  volume: string | null;
  liquidity: string | null;
  spread: number | null;
  bestBid: number | null;
  bestAsk: number | null;
  lastTradePrice: number | null;
  volume24hr: number | null;
  oneDayPriceChange: number | null;
  oneWeekPriceChange: number | null;
  oneMonthPriceChange: number | null;
  liquidityNum: number | null;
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
  negRisk: boolean | null;
  openInterest: number | null;
  competitive: number | null;
  markets: RawMarket[] | null;
}

export interface RawSearchResponse {
  events: RawEvent[] | null;
  pagination?: { hasMore: boolean; totalResults: number };
}

export interface RawPricesHistory {
  history: { t: number; p: number }[];
}

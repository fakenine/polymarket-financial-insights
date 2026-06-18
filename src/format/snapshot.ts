import type { PricePoint, Reliability, TrendDir } from "../polymarket/types.js";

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

/** Latest price minus the price at the point closest to (nowTs - 24h). Null if <2 points, or if no point lies within 12h of 24h-ago (history too short to measure a real 24h change). Assumes `history` is in ascending time order (oldest first); the latest price is the last element. */
export function compute24hChange(history: PricePoint[], nowTs: number): number | null {
  if (history.length < 2) return null;
  const latest = history[history.length - 1];
  const target = nowTs - 86_400;
  let ref = history[0];
  for (const pt of history) {
    if (Math.abs(pt.t - target) < Math.abs(ref.t - target)) ref = pt;
  }
  // If the closest available point is far from 24h ago, the difference would be
  // a shorter-window change mislabeled as 24h — report null instead.
  if (Math.abs(ref.t - target) > 43_200) return null;
  return latest.p - ref.p;
}

/** Derive a status from Gamma's `closed`/`active` flags. A resolved market is
 *  "closed"; an unresolved-but-inactive market (delisted/halted/not yet live)
 *  is "paused"; otherwise "open". */
export function eventStatus(
  closed: boolean | null,
  active: boolean | null,
): "open" | "closed" | "paused" {
  if (closed) return "closed";
  if (active === false) return "paused";
  return "open";
}

/** Coerce Gamma's stringly-typed volume to a number, or null. */
export function normalizeVolume(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  const n = typeof raw === "number" ? raw : Number.parseFloat(raw);
  return Number.isNaN(n) ? null : n;
}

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

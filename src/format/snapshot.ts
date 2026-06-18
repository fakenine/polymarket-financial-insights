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

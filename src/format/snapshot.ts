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

/** Latest price minus the price at the point closest to (nowTs - 24h). Null if <2 points. Assumes `history` is in ascending time order (oldest first); the latest price is the last element. */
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

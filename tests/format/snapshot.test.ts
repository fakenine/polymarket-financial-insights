import { describe, it, expect } from "vitest";
import {
  parseStringArray,
  toProbabilities,
  compute24hChange,
  eventStatus,
  normalizeVolume,
  classifyReliability,
  trendFromChange,
  volatility,
  resolvedLabel,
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
  it("returns null when no point is near 24h ago (history too short)", () => {
    const history = [
      { t: now - 3_600, p: 0.2 }, // ~1h old, far from 24h-ago target
      { t: now, p: 0.25 },
    ];
    expect(compute24hChange(history, now)).toBeNull();
  });
});

describe("eventStatus", () => {
  it("is closed when resolved, regardless of active", () => {
    expect(eventStatus(true, true)).toBe("closed");
    expect(eventStatus(true, false)).toBe("closed");
  });
  it("is paused when unresolved but inactive", () => {
    expect(eventStatus(false, false)).toBe("paused");
  });
  it("is open when unresolved and active (or active unknown)", () => {
    expect(eventStatus(false, true)).toBe("open");
    expect(eventStatus(false, null)).toBe("open");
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

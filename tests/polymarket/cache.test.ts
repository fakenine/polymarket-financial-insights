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

  it("sweeps expired entries on set so distinct keys don't accumulate", () => {
    let t = 0;
    const cache = new TtlCache<number>(60_000, () => t);
    cache.set("a", 1);
    t = 60_001; // "a" is now expired
    cache.set("b", 2); // set sweeps "a" out
    expect(cache.size).toBe(1);
    expect(cache.get("a")).toBeUndefined();
    expect(cache.get("b")).toBe(2);
  });
});

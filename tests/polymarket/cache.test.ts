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

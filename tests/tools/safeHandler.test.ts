import { describe, it, expect } from "vitest";
import { safeHandler } from "../../src/tools/safeHandler.js";
import { PolymarketApiError } from "../../src/polymarket/http.js";

describe("safeHandler", () => {
  it("converts a PolymarketApiError into a structured error result", async () => {
    const wrapped = safeHandler(async () => {
      throw new PolymarketApiError("timeout", null, "Timeout after 8000ms for https://x.test");
    });
    const res = await wrapped({});
    const parsed = JSON.parse(res.content[0].text);
    expect(parsed.error).toMatch(/timeout/i);
  });

  it("passes a successful result through unchanged", async () => {
    const ok = { content: [{ type: "text" as const, text: "{}" }] };
    const wrapped = safeHandler(async () => ok);
    expect(await wrapped({})).toBe(ok);
  });

  it("rethrows non-Polymarket errors (real bugs)", async () => {
    const wrapped = safeHandler(async () => {
      throw new Error("bug");
    });
    await expect(wrapped({})).rejects.toThrow("bug");
  });
});

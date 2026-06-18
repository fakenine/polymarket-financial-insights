import { PolymarketApiError } from "../polymarket/http.js";

type ToolResult = { content: { type: "text"; text: string }[] };

/** Wrap a tool handler so a Polymarket API failure (timeout/network/5xx/HTTP)
 *  becomes a structured error result instead of an uncaught throw, matching the
 *  structured shape the handlers already use for "not found". Non-API errors
 *  (programming bugs) still propagate. */
export function safeHandler<A>(
  handler: (args: A) => Promise<ToolResult>,
): (args: A) => Promise<ToolResult> {
  return async (args: A) => {
    try {
      return await handler(args);
    } catch (err) {
      if (err instanceof PolymarketApiError) {
        return {
          content: [{ type: "text" as const, text: JSON.stringify({ error: err.message }) }],
        };
      }
      throw err;
    }
  };
}

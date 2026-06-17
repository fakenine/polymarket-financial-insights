import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { GammaClient } from "./polymarket/gammaClient.js";
import { ClobClient } from "./polymarket/clobClient.js";
import { TtlCache } from "./polymarket/cache.js";
import { searchMarketsSchema, makeSearchMarketsHandler } from "./tools/searchMarkets.js";
import {
  getMarketSnapshotSchema,
  makeGetMarketSnapshotHandler,
} from "./tools/getMarketSnapshot.js";
import { getPriceHistorySchema, makeGetPriceHistoryHandler } from "./tools/getPriceHistory.js";

export function buildServer(deps: { gamma?: GammaClient; clob?: ClobClient } = {}): McpServer {
  const gamma = deps.gamma ?? new GammaClient({ cache: new TtlCache(60_000) });
  const clob = deps.clob ?? new ClobClient();

  const server = new McpServer({
    name: "polymarket-financial-insights",
    version: "0.1.0",
  });

  server.registerTool(
    "search_markets",
    {
      description:
        "Search Polymarket prediction markets (finance-focused) by keywords. Works for questions in any language (e.g. French) — pass English keywords, since Polymarket content is in English. Returns concise event candidates for disambiguation. Never guesses — returns all strong matches.",
      inputSchema: searchMarketsSchema,
    },
    makeSearchMarketsHandler(gamma),
  );

  server.registerTool(
    "get_market_snapshot",
    {
      description:
        "Aggregated snapshot for one event: per-outcome implied probabilities, 24h change, volume/liquidity, resolution source, status, URL, and a default price-history window. Closed events report final resolution, not a live prediction.",
      inputSchema: getMarketSnapshotSchema,
    },
    makeGetMarketSnapshotHandler(gamma, clob),
  );

  server.registerTool(
    "get_price_history",
    {
      description:
        "Custom-window price history for a CLOB token id (from a snapshot's priceHistory entries). Use to spot moves over time.",
      inputSchema: getPriceHistorySchema,
    },
    makeGetPriceHistoryHandler(clob),
  );

  return server;
}

async function main() {
  const server = buildServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

// Run only when executed directly (not when imported by tests).
if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

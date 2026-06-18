#!/usr/bin/env node
import { realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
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
import { safeHandler } from "./tools/safeHandler.js";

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
    safeHandler(makeSearchMarketsHandler(gamma)),
  );

  server.registerTool(
    "get_market_snapshot",
    {
      description:
        "Curated 'meeting brief' for one event: headline implied probabilities, 7d/1d trend, a reliability flag (high/moderate/low) from spread + 24h volume, exact resolution rules, status, URL, and a disclaimer. Lean by design — use get_price_history for charts. Closed events report the resolved winner, not a live prediction.",
      inputSchema: getMarketSnapshotSchema,
    },
    safeHandler(makeGetMarketSnapshotHandler(gamma)),
  );

  server.registerTool(
    "get_price_history",
    {
      description:
        "Custom-window price history for a CLOB token id (from a snapshot outcome's tokenId field). Use to spot moves over time.",
      inputSchema: getPriceHistorySchema,
    },
    safeHandler(makeGetPriceHistoryHandler(clob)),
  );

  return server;
}

async function main() {
  const server = buildServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

// Run only when executed directly (not when imported by tests). realpathSync
// resolves the bin symlink npm creates, so the guard holds when launched via
// the installed `polymarket-financial-insights` command, not just `node dist/index.js`.
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

# Polymarket Financial Insights (MCP server)

A read-only [Model Context Protocol](https://modelcontextprotocol.io) server that
lets Claude answer natural-language questions about what **Polymarket prediction
markets** think about **financial** events (Fed/rates, earnings, economic
indicators, crypto, indices). The server returns clean, structured data; Claude
does the formatting and interpretation.

It uses only Polymarket's **public** APIs — no auth, no wallet, no keys, no trading.

## Tools

| Tool | Purpose |
|------|---------|
| `search_markets(query, limit?)` | Find event candidates by keywords (for disambiguation). |
| `get_market_snapshot(eventIdOrSlug)` | Per-outcome implied probabilities, 24h change, volume/liquidity, resolution source, status, URL, and a default price-history window. |
| `get_price_history(tokenId, interval?, fidelity?)` | Custom-window price history for a CLOB token id (ids come from a snapshot). |

## Install

Requires Node.js 20 or newer (uses global `fetch` and `AbortController`).

```bash
npm install
npm run build
```

### Claude Code

```bash
claude mcp add polymarket-financial-insights -- node /absolute/path/to/dist/index.js
```

Or add to `.mcp.json` in your project:

```json
{
  "mcpServers": {
    "polymarket-financial-insights": {
      "command": "node",
      "args": ["/absolute/path/to/dist/index.js"]
    }
  }
}
```

### Claude Desktop

Add to `claude_desktop_config.json`
(macOS: `~/Library/Application Support/Claude/claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "polymarket-financial-insights": {
      "command": "node",
      "args": ["/absolute/path/to/dist/index.js"]
    }
  }
}
```

Restart Claude Desktop afterwards.

## Example questions

- "What do prediction markets think about the next Fed decision?"
- "What do prediction markets expect from Accenture's earnings this quarter?"

Questions in any language work too — Claude maps the intent to the tools and
queries Polymarket in English. For example, in French:

- « Qu'attendent les marchés prédictifs de la prochaine décision de la Fed ? »

Claude will call `search_markets`, disambiguate if needed, then
`get_market_snapshot` (and optionally `get_price_history`) and present a table of
probabilities with a short interpretation. Any external context (analyst
consensus, bond market) is best-effort via Claude's web search and shown in a
section clearly separated from Polymarket data.

## Development

```bash
npm test         # unit tests, no network
npm run smoke    # live contract check against the real APIs (hors-CI)
npm run dev      # run the server from source via tsx
```

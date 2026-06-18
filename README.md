# Polymarket Financial Insights (MCP server)

A read-only [Model Context Protocol](https://modelcontextprotocol.io) server that
lets Claude answer natural-language questions about what **Polymarket prediction
markets** think about **financial** events (Fed/rates, earnings, economic
indicators, crypto, indices). The server returns clean, structured data; Claude
does the formatting and interpretation.

It uses only Polymarket's **public** APIs — no auth, no wallet, no keys, no trading.

## Tools

| Tool                                               | Purpose                                                                                                                                                                                                                                     |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `search_markets(query, limit?)`                    | Find event candidates by keywords (for disambiguation).                                                                                                                                                                                     |
| `get_market_snapshot(eventIdOrSlug)`               | Meeting-brief snapshot: per-outcome probabilities, 1d/7d change, trend, reliability flag, resolution rules, resolved winner, disclaimer. Binary / ladder (negRisk) / grouped variants. Lean by design — use `get_price_history` for charts. |
| `get_price_history(tokenId, interval?, fidelity?)` | Custom-window price history for a CLOB token id (ids come from a snapshot); includes `volatility` (population stdev of the series).                                                                                                         |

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

### Detailed response examples

```
❯ Qu'attendent les marchés prédictifs de la prochaine décision de la FED ?

  Called polymarket-financial-insights 3 times (ctrl+o to expand)

● The next decision is the July 28-29, 2026 FOMC meeting. Let me pull the live snapshot.

  Called polymarket-financial-insights (ctrl+o to expand)

● Voici ce que les marchés prédictifs (Polymarket) anticipent pour la prochaine décision de la FED — réunion du FOMC des 28-29 juillet 2026 :

  ┌──────────────────────────────┬───────────────────────┬────────────────────────────┐
  │           Scénario           │ Probabilité implicite │       Tendance (7j)        │
  ├──────────────────────────────┼───────────────────────┼────────────────────────────┤
  │ Aucun changement (statu quo) │ ~80 %                 │ en léger recul             │
  ├──────────────────────────────┼───────────────────────┼────────────────────────────┤
  │ Hausse de 25 pb              │ ~20 %                 │ en hausse (+14 pts sur 7j) │
  ├──────────────────────────────┼───────────────────────┼────────────────────────────┤
  │ Baisse de 25 pb              │ ~1 %                  │ stable                     │
  ├──────────────────────────────┼───────────────────────┼────────────────────────────┤
  │ Baisse de 50 pb ou +         │ ~0,5 %                │ stable                     │
  ├──────────────────────────────┼───────────────────────┼────────────────────────────┤
  │ Hausse de 50 pb ou +         │ ~0,5 %                │ stable                     │
  └──────────────────────────────┴───────────────────────┴────────────────────────────┘

  Lecture :
  - Le marché table très majoritairement sur un maintien des taux.
  - Le fait notable : la hausse (20 %) est désormais nettement plus probable qu'une baisse (~1,5 % cumulés), et c'est le seul scénario en progression sur la semaine. Le marché a donc retiré
  toute attente de baisse à court terme et commence à pricer un léger risque de resserrement.
  - Fiabilité des cotes jugée élevée (spreads serrés ~0,1-1 %, volume 24h > 1,5 M$).

  Détails complémentaires :
  - Il existe aussi un marché annexe sur le nombre de dissidences lors de cette réunion de juillet (encore très peu liquide).
  - Données issues de Polymarket : Fed Decision in July?

  ⚠️  Ces prix reflètent les paris et le sentiment de la foule, pas une prévision garantie — à considérer comme un indicateur parmi d'autres. Pour une vision plus « officielle », l'outil CME
  FedWatch (basé sur les futures sur fonds fédéraux) donne généralement des probabilités comparables et fait référence pour les marchés de taux.

  Veux-tu que je regarde l'évolution historique de ces cotes (graphique sur plusieurs semaines) ou les réunions suivantes (septembre, décembre 2026) ?
```

```
 Qu'attendent les marchés prédictifs du prix du S&P 500 d'ici la fin du mois?

● Je vais chercher les marchés prédictifs pertinents sur le S&P 500. Laissez-moi charger les outils Polymarket.

  Called polymarket-financial-insights (ctrl+o to expand)

● Le marché le plus pertinent est « What will S&P 500 (SPY) hit in June 2026 » (résolution au 1er juillet). Récupérons son snapshot.

  Called polymarket-financial-insights (ctrl+o to expand)

● Voici ce que disent les marchés prédictifs Polymarket. Le marché de référence pour « d'ici la fin du mois » est « What will S&P 500 (SPY) hit in June 2026? » (résolution le 1er juillet,
  ~410 k$ de volume). Attention : ces marchés portent sur l'ETF SPY (≈ 1/10 de l'indice S&P 500), et ils mesurent si un seuil est touché à un moment du mois, pas le niveau de clôture.

  Ce qui est déjà acté en juin (probabilité ~100 %)

  - Plus-haut ≥ 760 $ atteint
  - Plus-bas ≤ 730 $ atteint

  → Le marché a donc déjà oscillé en gros dans une fourchette ~725–765 $ (soit ≈ 7 250–7 650 sur l'indice).

  Ce que le marché attend pour le reste du mois

  Les seuils non encore franchis restent jugés peu probables — autrement dit, le marché s'attend très majoritairement à rester dans la fourchette actuelle, sans nouvel extrême :

  ┌────────────────────┬───────────────────┬────────────────────┬───────┐
  │ Casser à la hausse │       Prob.       │ Casser à la baisse │ Prob. │
  ├────────────────────┼───────────────────┼────────────────────┼───────┤
  │ ≥ 770 $            │ ~20 % (en hausse) │ ≤ 720 $            │ ~22 % │
  ├────────────────────┼───────────────────┼────────────────────┼───────┤
  │ ≥ 780 $            │ ~5 %              │ ≤ 710 $            │ ~15 % │
  ├────────────────────┼───────────────────┼────────────────────┼───────┤
  │ ≥ 790 $            │ ~3 %              │ ≤ 700 $            │ ~10 % │
  ├────────────────────┼───────────────────┼────────────────────┼───────┤
  │ ≥ 800 $            │ ~2 %              │ ≤ 690 $            │ ~4 %  │
  ├────────────────────┼───────────────────┼────────────────────┼───────┤
  │ ≥ 810 $            │ ~1 %              │ ≤ 680 $            │ ~3 %  │
  └────────────────────┴───────────────────┴────────────────────┴───────┘

  Lecture

  - Scénario central : statu quo / range-bound. ~80 % de chances de ne pas dépasser 770 $ et ~78 % de ne pas descendre sous 720 $ d'ici fin juin. Le marché ne price ni rallye ni krach.
  - Légère asymétrie haussière à court terme : la proba de toucher 770 $ a grimpé (+9,5 pts sur 7 jours, tendance « rising »), pendant que les seuils baissiers (720/710/700) ont nettement
  reculé sur la semaine → le sentiment s'est amélioré récemment.
  - Fiabilité : modérée sur les seuils proches (720, 770, 700 — volumes 4–6 k$/24 h), faible sur les seuils extrêmes (peu de volume).

  ⚠️  Ces prix reflètent les paris de la foule, pas une prévision garantie — à prendre comme un signal parmi d'autres. Source : Polymarket.

  Veux-tu que je convertisse précisément en niveaux d'indice S&P 500, ou que je regarde aussi le marché hebdomadaire (semaine du 15 juin) qui se résout demain ?
```

## Development

```bash
npm test         # unit tests, no network
npm run smoke    # live contract check against the real APIs (hors-CI)
npm run dev      # run the server from source via tsx
```

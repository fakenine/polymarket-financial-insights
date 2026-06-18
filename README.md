# Polymarket Financial Insights (MCP server)

A read-only [Model Context Protocol](https://modelcontextprotocol.io) server that
lets Claude answer natural-language questions about what **Polymarket prediction
markets** think about **financial** events (Fed/rates, earnings, economic
indicators, crypto, indices). The server returns clean, structured data; Claude
does the formatting and interpretation.

It uses only Polymarket's **public** APIs — no auth, no wallet, no keys, no trading.

## Tools

| Tool                                               | Purpose                                                                                                                              |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `search_markets(query, limit?)`                    | Find event candidates by keywords (for disambiguation).                                                                              |
| `get_market_snapshot(eventIdOrSlug)`               | Meeting-brief snapshot: per-outcome probabilities, 1d/7d change, trend, reliability flag, resolution rules, resolved winner, disclaimer. Binary / ladder (negRisk) / grouped variants. Lean by design — use `get_price_history` for charts. |
| `get_price_history(tokenId, interval?, fidelity?)` | Custom-window price history for a CLOB token id (ids come from a snapshot); includes `volatility` (population stdev of the series).  |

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

● Je vais interroger les marchés Polymarket pour obtenir les données en temps réel sur les anticipations de la Fed.

  Called polymarket-financial-insights 6 times (ctrl+o to expand)

● Voici ce que les marchés Polymarket signalent en temps réel (données de ce jour, 17 juin 2026) :

  ---
  Résultat de la réunion FOMC de juin 2026 (aujourd'hui)

  - Baisse de taux d'ici juin 2026 : 0% (résolu en "Non") → taux maintenus
  - Hausse de taux d'ici juin 2026 : 0% (résolu en "Non") → pas de hausse non plus

  La Fed a donc maintenu ses taux inchangés lors de la réunion d'aujourd'hui.

  ---
  Signal majeur : un repricing brutal vient de se produire

  Les marchés ont enregistré un choc intraday exceptionnel — visiblement en réaction à la déclaration ou la conférence de presse de ce jour (sous Kevin Warsh, nouveau président de la Fed
  depuis le 22 mai 2026) :

  ┌────────────────┬───────────────────────┬───────────────┐
  │    Réunion     │ Probabilité de hausse │ Variation 24h │
  ├────────────────┼───────────────────────┼───────────────┤
  │ Juillet 2026   │ 38%                   │ +32,5 pts     │
  ├────────────────┼───────────────────────┼───────────────┤
  │ Septembre 2026 │ 32%                   │ +15 pts       │
  ├────────────────┼───────────────────────┼───────────────┤
  │ Octobre 2026   │ 38%                   │ +18 pts       │
  └────────────────┴───────────────────────┴───────────────┘

  Jusqu'à quelques heures avant la clôture, ces probabilités étaient quasi nulles (< 1%). Le marché a littéralement revu ses anticipations de 0% à ~38% en quelques heures.

  ---
  Lecture

  Les marchés prédictifs anticipent désormais une possible hausse de taux lors des prochaines réunions (juillet, septembre, ou octobre 2026), probablement en réaction au ton hawkish du
  communiqué FOMC d'aujourd'hui. C'est un retournement spectaculaire par rapport aux attentes de baisses qui dominaient jusqu'ici.

  Volume du marché sur les coupes : 2,4M$ — signal de liquidité sérieux.
```

```
 Que pensent les marchés prédictifs des performance du S&P 500 cet été ?

  Called polymarket-financial-insights 5 times (ctrl+o to expand)

● Je vais extraire les données clés des deux fichiers volumineux.

  Read 2 files (ctrl+o to expand)

● Voici une synthèse complète des trois marchés disponibles :

  ---
  SPY — Cette semaine (15-19 juin 2026)

  Le marché révèle la situation actuelle du S&P 500 :

  ┌────────────────────┬──────────────────────────┬─────────────┬───────────────┐
  │       Niveau       │           Type           │ Probabilité │ Variation 24h │
  ├────────────────────┼──────────────────────────┼─────────────┼───────────────┤
  │ $755 / $750 / $745 │ HIGH déjà touché         │ 100%        │ —             │
  ├────────────────────┼──────────────────────────┼─────────────┼───────────────┤
  │ $740               │ LOW déjà touché          │ 100%        │ +70 pts       │
  ├────────────────────┼──────────────────────────┼─────────────┼───────────────┤
  │ $760               │ HIGH ce reste de semaine │ 5%          │ -17 pts       │
  ├────────────────────┼──────────────────────────┼─────────────┼───────────────┤
  │ $735               │ LOW restant              │ 42%         │ +28 pts       │
  ├────────────────────┼──────────────────────────┼─────────────┼───────────────┤
  │ $730               │ LOW restant              │ 22%         │ +14 pts       │
  └────────────────────┴──────────────────────────┴─────────────┴───────────────┘

  Lecture : SPY est autour de $740-755 en ce moment. Il a chuté jusqu'à $740 aujourd'hui (vraisemblablement en réaction au choc hawkish de la Fed). Un rebond au-dessus de $760 cette semaine
  semble quasi exclu (5%).

  ---
  SPY — Reste de juin 2026 (jusqu'au 1er juillet)

  ┌────────┬──────────────────────────────┬─────────────┬───────────────┐
  │ Niveau │             Type             │ Probabilité │ Variation 24h │
  ├────────┼──────────────────────────────┼─────────────┼───────────────┤
  │ $760   │ HIGH déjà confirmé           │ 100%        │ —             │
  ├────────┼──────────────────────────────┼─────────────┼───────────────┤
  │ $770   │ HIGH possible d'ici fin juin │ 15%         │ -17 pts       │
  ├────────┼──────────────────────────────┼─────────────┼───────────────┤
  │ $780   │ HIGH                         │ 5.5%        │ -4 pts        │
  ├────────┼──────────────────────────────┼─────────────┼───────────────┤
  │ $720   │ LOW possible                 │ 17.5%       │ +4.5 pts      │
  ├────────┼──────────────────────────────┼─────────────┼───────────────┤
  │ $710   │ LOW possible                 │ 15%         │ +6 pts        │
  ├────────┼──────────────────────────────┼─────────────┼───────────────┤
  │ $700   │ LOW possible                 │ 11%         │ +4 pts        │
  └────────┴──────────────────────────────┴─────────────┴───────────────┘

  Signal clair : les probabilités de monter ($770+) ont fortement chuté aujourd'hui, tandis que les probabilités de descendre ($710-720) ont augmenté — directement corrélé à la surprise
  hawkish de la Fed ce matin.

  ---
  Performance 2026 : S&P 500 vs Gold vs Bitcoin

  ┌─────────┬─────────────────────┐
  │  Asset  │ Meilleure perf 2026 │
  ├─────────┼─────────────────────┤
  │ S&P 500 │ 44.5% (favori)      │
  ├─────────┼─────────────────────┤
  │ Or      │ 35%                 │
  ├─────────┼─────────────────────┤
  │ Bitcoin │ 15.5%               │
  └─────────┴─────────────────────┘

  Volume : 842 000$ — marché liquide et fiable.

  ---
  Synthèse

  Les marchés prédictifs peignent un tableau court terme baissier, long terme modérément confiant :
  - Cette semaine, le SPY a déjà chuté à $740 et les chances de rebond sont faibles
  - Le risque de descendre sous $710-720 d'ici fin juin a bondi aujourd'hui avec la surprise hawkish de la Fed
  - Sur l'année 2026, le S&P reste néanmoins le favori face à l'or et Bitcoin, mais sans conviction forte (44.5% seulement)
```

## Development

```bash
npm test         # unit tests, no network
npm run smoke    # live contract check against the real APIs (hors-CI)
npm run dev      # run the server from source via tsx
```

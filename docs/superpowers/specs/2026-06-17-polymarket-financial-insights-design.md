# Polymarket Financial Insights — Design

**Date:** 2026-06-17
**Status:** Approved (design), pending implementation plan

## Objectif

Permettre de poser des questions en **langage naturel** sur ce que pensent les
marchés prédictifs Polymarket d'événements **financiers**, et obtenir une réponse
avec des données carrées (probabilités implicites, volume, évolution) **mises en
forme par Claude** accompagnées d'un texte d'interprétation.

Exemples d'usage :
- « Que pensent les marchés prédictifs d'une décision de la Fed ? »
- « Que pensent les marchés prédictifs des résultats d'Accenture ce trimestre ? »

## Décisions de cadrage

| Sujet | Décision |
|-------|----------|
| Surface d'usage | **Les deux** : Claude Code (terminal) ET Claude Desktop/web → impose un **serveur MCP** |
| Périmètre | **Finance uniquement** (Fed/taux, earnings, indicateurs éco, crypto, indices) |
| Mode | **Read-only** sur les APIs publiques Polymarket (pas d'auth, pas de wallet, pas de clé) |
| Stack | **TypeScript / Node**, SDK MCP officiel `@modelcontextprotocol/sdk`, transport stdio |
| Découpage des outils | **Approche hybride (C)** : `search` enrichi + `snapshot` agrégé |
| Données affichées | Probas par issue + volume, évolution historique, dates & méta, contexte marché (best effort) |

Répartition des responsabilités : **le serveur MCP fournit des données propres et
structurées ; c'est Claude qui rédige le texte et met en forme** (tableaux,
tendances). « Bien présenté + interprétation » = travail de Claude.

## Architecture

```
Question (langage naturel)
        │
        ▼
   Claude (Code ou Desktop)
        │   appels d'outils MCP
        ▼
┌─────────────────────────────┐
│  Serveur MCP (TypeScript)   │
│  - search_markets           │
│  - get_market_snapshot      │
│  - get_price_history (opt.) │
└───────────┬─────────────────┘
            │  HTTP read-only
   ┌────────┴────────┐
   ▼                 ▼
Gamma API        CLOB API (public)
gamma-api.       clob.polymarket.com
polymarket.com   (historique/prix)
```

Le même serveur s'installe dans **Claude Code** (`claude mcp add` / `.mcp.json`)
et dans **Claude Desktop** (snippet de config) — documenté dans le README.

## Sources de données (APIs publiques Polymarket)

- **Gamma** (`https://gamma-api.polymarket.com`) — sans auth :
  - `GET /public-search?q=...` — recherche événements/marchés.
  - `GET /events` / `GET /events/{id}` — événements (titre, slug, volume,
    liquidité, dates, statut, marchés rattachés).
  - `GET /markets` / `GET /markets/{id}` — marchés (issues `outcomes`, prix
    implicites `outcomePrices`, `enableOrderBook`, token ids CLOB).
- **CLOB public** (`https://clob.polymarket.com`) — endpoints prix sans auth :
  - historique de prix (`prices-history` par token id + intervalle/fidelity),
  - prix courant / midpoint.

> ⚠️ Les chemins et paramètres exacts des endpoints (notamment l'historique CLOB :
> `market`/token id, `interval`, `fidelity`, `startTs`/`endTs`) seront **vérifiés
> contre `docs.polymarket.com` / `docs.polymarket.com/llms.txt` au début de
> l'implémentation**, et figés dans `clobClient.ts`.

## Les outils MCP (approche C — hybride)

### 1. `search_markets(query: string, opts?)`
- Appelle Gamma `/public-search`.
- Renvoie une **liste concise de candidats** : `title`, `slug`, `eventId`,
  `description` courte, `status` (ouvert/clos), `endDate`, `volume`.
- Objectif : donner à Claude assez d'infos pour **trancher en un coup** ou
  **demander à l'utilisateur** (« juillet ou septembre ? »).
- Biais finance : privilégier/filtrer les tags financiers quand pertinent.

### 2. `get_market_snapshot(eventIdOrSlug: string)`
Agrège en **un seul appel** :
- Méta événement : `title`, **critère de résolution exact**, `endDate`/date de
  résolution, `status`, **URL Polymarket**.
- Par issue : `label`, **probabilité implicite** (depuis `outcomePrices`),
  **variation 24 h**.
- `volume`, `liquidity`.
- Fenêtre d'**historique de prix par défaut** (série prête à tracer) pour la/les
  issue(s) principale(s).
- Renvoie un objet JSON structuré et propre.

### 3. `get_price_history(marketId: string, interval)`
- Outil de **premier rang** (pas optionnel) : sert à **repérer les mouvements**
  (« la proba de baisse est passée de 10 % à 28 % en une semaine »).
- Historique sur une **plage personnalisée** (intervalle/fenêtre), quand Claude
  veut creuser au-delà de la fenêtre par défaut du snapshot.
- Séparé du snapshot (qui inclut déjà une fenêtre par défaut, plus courte).

**3 outils**, chacun avec un périmètre clair.

## Flux de données (cas nominal)

1. L'utilisateur pose une question financière en langage naturel.
2. Claude appelle `search_markets` avec des mots-clés extraits.
3. Candidats renvoyés → Claude désambiguïse (choix automatique si évident,
   sinon question à l'utilisateur). **Le serveur ne devine jamais.**
4. Claude appelle `get_market_snapshot(eventId)`.
5. Optionnellement `get_price_history` pour une analyse temporelle plus fine.
6. **Claude compose la réponse** : tableau des probabilités par issue, volume,
   tendance historique, + texte d'interprétation.
7. **Contexte marché** (consensus analystes pour earnings, marché obligataire
   pour la Fed) : **best effort** via la recherche web de Claude, présenté dans
   une section **clairement séparée** des données Polymarket.

## Structure du code

```
src/
  index.ts                  # bootstrap MCP + enregistrement des outils
  polymarket/
    gammaClient.ts          # wrapper typé Gamma (search, events, markets)
    clobClient.ts           # wrapper typé CLOB public (prices-history, prix)
    types.ts                # types domaine : Event, Market, Outcome, PricePoint
  tools/
    searchMarkets.ts        # schéma zod + handler
    getMarketSnapshot.ts    # schéma zod + handler
    getPriceHistory.ts      # schéma zod + handler
  format/
    snapshot.ts             # fonctions pures : outcomePrices→probas, variation 24h,
                            #   normalisation volume — testables isolément
```

Chaque unité : une responsabilité claire, une interface bien définie, testable
indépendamment. Les `tools/*` orchestrent clients + `format/` ; ils ne contiennent
pas de logique de calcul (déléguée à `format/`).

## Gestion d'erreurs

| Cas | Comportement |
|-----|--------------|
| Aucun résultat de recherche | Message explicite « aucun marché trouvé » → Claude reformule / informe l'utilisateur |
| Plusieurs forts matches | On renvoie **tous** les candidats — on ne devine pas |
| Erreur / timeout API | Retry **1×** sur 5xx/timeout, puis message gracieux typé (statut) |
| Marché clos / résolu | **Signalé clairement** (probas = résolution finale, pas une prédiction live) |
| Sollicitation répétée | **Cache mémoire léger** (TTL ~60 s) sur les appels de **recherche/méta uniquement** (`public-search`, `events`) — **pas** sur l'historique de prix. ~20 lignes, évite le rate-limit, données à peine différées |

## Tests (vitest)

- **Unitaires** sur `format/` : calcul de probas, variation 24 h, normalisation —
  déterministes, sans réseau.
- **Clients** : fixtures de réponses Gamma/CLOB enregistrées (fetch mocké) —
  **aucun réseau en CI**.
- **Handlers d'outils** : clients mockés → on vérifie la forme de sortie.
- **Smoke live** (script hors CI, optionnel) : tape les vraies APIs pour vérifier
  que les endpoints/contrats n'ont pas changé.

## Distribution

- `README` avec instructions d'installation pour **Claude Code** et
  **Claude Desktop**.
- Build via `tsc`, exécution `node`. Publication `npx`-able envisageable plus tard.

## Hors périmètre (YAGNI)

- Aucune fonction d'écriture/trading (read-only strict).
- Aucun marché non financier dans un premier temps (extensible plus tard).
- Pas de génération d'images/graphiques côté serveur — Claude met en forme
  (tableaux markdown, description de tendance). À reconsidérer seulement si la
  présentation texte se révèle insuffisante.
```

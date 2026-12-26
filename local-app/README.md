# Pokéfolio

Search every Pokémon card (English, Japanese + 13 other languages), see prices, check eBay, and track your portfolio's value over time.

## Run
    node server.js        # needs Node 18+, no npm install; open http://localhost:3000
    npm run demo          # fake data, no internet needed

## eBay price reference
1. Create free keys at https://developer.ebay.com → Application Keys → **Production**.
2. `cp .env.example .env`, fill `EBAY_CLIENT_ID` / `EBAY_CLIENT_SECRET`, restart.

With keys, every card shows the **median of active eBay Buy-It-Now listings** (lots, proxies, sealed product and, for raw cards, graded slabs are filtered out; outliers trimmed). That median becomes the price used for your portfolio.
Without keys it falls back to TCGplayer (USD), then Cardmarket (EUR→USD). eBay's *sold* data isn't in the free API, so each card has a one-click "eBay sold listings" link.

## Data
- Catalog + TCGplayer/Cardmarket prices: TCGdex (free, no key). Japanese sets have Cardmarket prices.
- Portfolio is stored in `data/portfolio.json`. Prices refresh every 6 h while the server runs (or press **Refresh prices**); each refresh adds a point to the growth chart. Adding a card seeds an approximate history from Cardmarket's 1/7/30-day averages.

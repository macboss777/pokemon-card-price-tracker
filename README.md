# pokemon-card-price-tracker

Pokémon card price tracker with a collection portfolio, trade analyzer, sealed products and card scanning.
Covers English, Japanese and 10 more languages (about 40,000 cards with pictures, 3,000+ sealed products).

Live site: https://pokefolio-cards.netlify.app

## What is in here

| Folder | What it is |
|---|---|
| `netlify-site/` | The website with its own username + password accounts (Netlify static files + functions). Prices refresh every day at 00:00 Warsaw time. |
| `claude-artifact/` | The same page as a claude.ai artifact (uses Claude sign-in and storage instead of accounts). |
| `local-app/` | A small zero-dependency Node app you run on your own computer (`node server.js`). |
| `tools/` | The data pipeline that builds the card catalog, picture sheets, sealed-product data and the picture-match fingerprints. |

## Features
- Instant search over every card, ranked by name match then popularity; typo detection with "Did you mean…" suggestions.
- Card and sealed-product prices (TCGplayer / Cardmarket data) with 7- and 30-day change.
- Portfolio with value over time, profit/loss and biggest movers.
- Trade analyzer (You give / They give, balance bar, saved trades).
- Scan a card by photo, library picture or live camera: finds the most similar cards by picture.
- eBay links filtered to ungraded cards, a "Where to buy" row, and (with eBay keys) live offers from trusted sellers.

## Run it

**Website (Netlify)** — see `netlify-site/README.md`. The picture sheets `netlify-site/public/s/` and `public/p/` (about 215 MB of generated images) are stored in git so Netlify can deploy straight from this repository; they can be rebuilt with `tools/` (see `tools/README.md`).

**Local app**
```bash
cd local-app
node server.js          # http://localhost:3000   (MOCK=1 node server.js for demo data)
```
Optional keys go in `local-app/.env` (copy `.env.example`). Never commit `.env`.

## Secrets
No keys or passwords are stored in this repository. eBay keys are set as Netlify environment variables
(`EBAY_CLIENT_ID`, `EBAY_CLIENT_SECRET`); see `netlify-site/README.md`.

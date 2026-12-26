# Pokéfolio on Netlify (own accounts)

(Part of the pokemon-card-price-tracker repository.)

Website with its own username + password accounts. Each person gets a private portfolio and saved trades.
Prices update automatically every night at 00:00 Warsaw time.

## What you need
- A free Netlify account (https://www.netlify.com)
- Node.js (LTS) on your computer (https://nodejs.org)

## Put the files together
The card picture sheets are stored in git (about 215 MB): `public/s/` (384 files) and `public/p/` (41 files). They can be rebuilt with the scripts in `../tools/` (see `../tools/README.md`).
Run `npm install` once in this folder (installs `@netlify/blobs`).

## Deploy from GitHub (automatic)
In Netlify: Project configuration → Build & deploy → Continuous deployment → Link repository → GitHub → pick this repository. Set **Base directory** `netlify-site`, **Publish directory** `public`, **Functions directory** `netlify/functions`, and leave the build command empty. Every push to `main` then deploys automatically.

## Deploy (first time)
Open a terminal in the `pokefolio` folder and run, one after another:

    npx netlify-cli login
    npx netlify-cli deploy --prod --dir=public --functions=netlify/functions

The first deploy asks whether to create a new site — choose "Create & configure a new site", pick a name. The upload is about 250 MB, so it takes a few minutes. When it ends it prints your site address (https://your-name.netlify.app).

Later updates: run the same `deploy` command again.

## After the first deploy
1. Open the site and press **Create account**. The FIRST account becomes the admin.
2. Press **Update prices now** (top right, admin only). It downloads today's prices (takes a few minutes), then reload the page.
3. From now on prices refresh by themselves at 00:00 Warsaw time (a scheduled function checks every hour and starts the update when today's prices are missing — so at 00:00 Warsaw time, with automatic retries every hour if it fails). To use another timezone, edit `netlify/functions/cron.mjs` (`timeZone`) and redeploy.

## Live eBay prices (optional)
Each card already has eBay links that open eBay filtered to **ungraded** cards (graded PSA/BGS/CGC slabs are excluded). To also show the typical eBay price of normal copies (median, range and listing links) inside the card window:
1. Create free keys at https://developer.ebay.com (Application Keys → **Production**). eBay may ask you to confirm how you handle "marketplace account deletion" notifications or to request an exemption — follow what their page says.
2. In Netlify: Project configuration → Environment variables → add `EBAY_CLIENT_ID` and `EBAY_CLIENT_SECRET` (and optionally `EBAY_MARKETPLACE`, e.g. `EBAY_US`, `EBAY_GB`, `EBAY_DE`, `EBAY_PL`).
3. Deploy again. Until the keys exist the card window says live eBay prices are not switched on.

## Good to know
- **No password reset.** There is no email, so a forgotten password means that account's data cannot be recovered. Passwords are stored hashed (scrypt), never in plain text. After 8 wrong attempts a login is blocked for 15 minutes.
- **Where data lives:** Netlify Blobs (built in, no database to set up). Portfolios/trades are private per user; prices are shared.
- **Not included here:** the Claude-powered features of the claude.ai version (live web/eBay price check, reading card text from a photo, trade second opinion). Everything else works: library, sealed products, all languages, scanning by picture match, prices and trends, portfolio, trade analyzer.
- **Sealed-product prices** come from tcgcsv.com. If that site ever refuses the request, the sealed prices simply keep their last values (card prices still update).
- **Camera:** on a normal website the *Take photo* button opens the phone camera.
- Check Netlify's current free-plan limits (function runs, bandwidth) — personal use with friends should fit.

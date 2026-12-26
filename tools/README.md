# Data pipeline

These scripts were run in a working directory that holds the downloads (`raw/`, `raw2/`, `sraw/`) and intermediate JSON
(`manifest*.json`, `details.json`, `jaen.json`, `names.json`, `sealed_raw.json`), none of which are committed.
Several scripts still write to the absolute output folder `/home/user/w2` (catalog.json, fp.bin, `s/`, `p/`);
change those paths to your own output folder before running. Needs Node 18+, Python 3 with Pillow and NumPy.
Card data comes from TCGdex (api.tcgdex.net); sealed products from tcgcsv.com.

Order:
1. `node full.js` — card lists and low-resolution pictures for English + Japanese → `manifest.json`, `raw/`
2. `node details.js` — rarity and TCGplayer/Cardmarket prices per card → `details.json`
3. `node dex.js` — English names for Japanese cards (via Pokédex number) → `jaen.json`
4. `python3 catalog2.py` — base `catalog.json`
5. `node langdata.js` — translated names (fr, de, es, it, pt) and the extra languages (zh-tw, id, th, ko, zh-cn) → `names.json`, `manifest2.json`, `raw2/`
6. `python3 catalog3.py` — merges translations and extra-language cards into `catalog.json`
7. `python3 resheet.py` — packs all card pictures into 10×8 sprite sheets `s/N.webp` (160×224 tiles)
8. `node sealed.js` then `python3 sealed_build.py` — sealed products → `sealed.json` and sprite sheets `p/N.webp`
9. `python3 fp_build.py` then `python3 fp_to_json.py` — picture-match fingerprints → `fp.json`

`update_prices.js` is the daily price refresh (the same logic runs inside the Netlify background function).
`fp_eval*.py` measure how well photo matching finds the right card.
Copy the results (`catalog.json`, `sealed.json`, `fp.json`) to `netlify-site/public/`; the sheets go in `netlify-site/public/s/` and `public/p/`.

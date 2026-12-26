#!/usr/bin/env bash
# Saves today's prices from the live site to the price-backup branch.
# The branch always holds one commit with one file, so yesterday's copy is replaced.
set -euo pipefail
url="${PRICES_URL:-https://pokefolio-cards.netlify.app/api/prices}"
remote="$(git remote get-url origin)"
auth="$(git config --get http.https://github.com/.extraheader || true)"   # the sign-in that actions/checkout sets up
tmp="$(mktemp -d)"
curl -fsS --retry 3 -m 120 "$url" -o "$tmp/prices.json"

# only keep a complete copy from today (Warsaw date); otherwise leave the old backup alone
python3 -I - "$tmp/prices.json" "$(TZ=Europe/Warsaw date +%F)" <<'PY'
import json, sys
meta = json.load(open(sys.argv[1]))["docs"]["meta"]
if meta["asOf"] != sys.argv[2] or meta["cards"] < 20000:
    sys.exit("prices not ready: %s" % meta)
PY

cd "$tmp"
git init -q -b price-backup
git add prices.json
git -c user.name="price backup" -c user.email="actions@users.noreply.github.com" commit -q -m "Prices $(TZ=Europe/Warsaw date +%F) [skip netlify]"
git ${auth:+-c "http.https://github.com/.extraheader=$auth"} push -q --force "$remote" price-backup
echo "saved $(wc -c < prices.json) bytes"

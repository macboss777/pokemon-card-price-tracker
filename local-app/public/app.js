'use strict';
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (v, c = 'USD') => v == null ? '—' : new Intl.NumberFormat('en-US', { style: 'currency', currency: c, maximumFractionDigits: 2 }).format(v);
const pct = v => v == null || !isFinite(v) ? '—' : (v >= 0 ? '+' : '') + v.toFixed(1) + '%';
const cls = v => v == null ? 'muted' : v >= 0 ? 'up' : 'down';
const LANGNAME = { en: 'English', ja: 'Japanese 日本語', fr: 'French', de: 'German', es: 'Spanish', it: 'Italian', pt: 'Portuguese', nl: 'Dutch', pl: 'Polish', ru: 'Russian', ko: 'Korean', 'zh-tw': 'Chinese (Trad.)', 'zh-cn': 'Chinese (Simp.)', id: 'Indonesian', th: 'Thai' };
const FLAG = { en: 'EN', ja: 'JP', ko: 'KR', 'zh-tw': 'TW', 'zh-cn': 'CN' };
let cfg = {}, state = { q: '', lang: 'en', page: 1, mode: 'search' }, pf = null, range = 0;

// Card pictures are saved as files by the server (data/images) and always served from there.
const img = u => u && /^https:\/\//.test(u) ? '/img?u=' + encodeURIComponent(u) : u;
async function j(url, opts) {
  const r = await fetch(url, opts && opts.body ? { ...opts, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(opts.body) } : opts);
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || r.statusText);
  return d;
}

// ---------- boot ----------
(async function () {
  cfg = await j('/api/config');
  const opts = l => `<option value="${l}">${LANGNAME[l] || l}</option>`;
  $('#lang').innerHTML = '<option value="all">English + Japanese</option>' + cfg.langs.map(opts).join('');
  $('#setlang').innerHTML = cfg.langs.map(opts).join('');
  $('#status').innerHTML = (cfg.mock ? '<b>DEMO DATA</b> · ' : '') + (cfg.ebay ? `eBay ${cfg.marketplace} connected` : 'eBay not connected — <a href="#" id="whyebay" style="color:var(--accent)">set up</a>');
  const w = $('#whyebay'); if (w) w.onclick = e => { e.preventDefault(); alert('Get free keys at developer.ebay.com, copy .env.example to .env, fill EBAY_CLIENT_ID and EBAY_CLIENT_SECRET, restart the server.\n\nUntil then prices come from TCGplayer / Cardmarket and every card links to eBay sold listings.'); };
  await loadPortfolio();
  $('#q').focus();
})();

document.querySelectorAll('nav button').forEach(b => b.onclick = () => {
  document.querySelectorAll('nav button').forEach(x => x.classList.toggle('on', x === b));
  $('#tab-search').hidden = b.dataset.tab !== 'search'; $('#tab-portfolio').hidden = b.dataset.tab !== 'portfolio';
  if (b.dataset.tab === 'portfolio') renderPortfolio();
});

// ---------- search ----------
function cardTile(c) {
  const el = document.createElement('button'); el.className = 'card';
  el.innerHTML = `${c.image ? `<img loading="lazy" src="${esc(img(c.image))}" alt="">` : '<div class="ph"></div>'}<div class="n">${esc(c.name)}</div><div class="s"><span class="flag">${FLAG[c.lang] || c.lang.toUpperCase()}</span>${esc(c.setId)} · #${esc(c.localId)}</div>`;
  el.querySelector('img')?.addEventListener('error', e => { e.target.replaceWith(Object.assign(document.createElement('div'), { className: 'ph' })); });
  el.onclick = () => openCard(c.lang, c.id);
  return el;
}
async function runSearch(append) {
  const msg = $('#msg'); if (!append) { state.page = 1; $('#grid').innerHTML = ''; }
  msg.className = 'msg'; msg.textContent = 'Searching…'; $('#more').hidden = true;
  try {
    const d = await j(`/api/search?q=${encodeURIComponent(state.q)}&lang=${state.lang}&page=${state.page}`);
    d.results.forEach(c => $('#grid').append(cardTile(c)));
    msg.textContent = $('#grid').children.length ? '' : 'No cards found.';
    $('#more').hidden = !d.more;
  } catch (e) { msg.className = 'msg err'; msg.textContent = 'Search failed: ' + e.message; }
}
$('#sform').onsubmit = e => { e.preventDefault(); state = { ...state, q: $('#q').value.trim(), lang: $('#lang').value, mode: 'search' }; $('#setbar').hidden = true; if (state.q) runSearch(false); };
$('#more').onclick = () => { state.page++; runSearch(true); };
$('#browse').onclick = () => { $('#setbar').hidden = !$('#setbar').hidden; if (!$('#setbar').hidden) loadSets(); };
$('#setlang').onchange = loadSets;
async function loadSets() {
  const sel = $('#setsel'); sel.innerHTML = '<option>Loading sets…</option>';
  try {
    const sets = await j('/api/sets?lang=' + $('#setlang').value);
    sel.innerHTML = '<option value="">Choose a set (' + sets.length + ')…</option>' + sets.map(s => `<option value="${esc(s.id)}">${esc(s.name)} — ${esc(s.id)}${s.total ? ' (' + s.total + ')' : ''}</option>`).join('');
  } catch (e) { sel.innerHTML = '<option>Failed to load sets</option>'; }
}
$('#dlset').onclick = async e => {
  const id = $('#setsel').value; if (!id) return alert('Choose a set first.');
  const b = e.target; b.disabled = true; b.textContent = 'Downloading…';
  const t = setInterval(async () => { try { const s = await j('/api/cache-status'); if (s.job) b.textContent = `Downloading ${s.job.done + s.job.failed}/${s.job.total}…`; } catch {} }, 1000);
  try { const r = await j(`/api/cache-set?lang=${$('#setlang').value}&id=${encodeURIComponent(id)}`, { method: 'POST' }); b.textContent = `Saved ${r.done} pictures${r.failed ? ' (' + r.failed + ' failed)' : ''}`; }
  catch (err) { b.textContent = 'Failed: ' + err.message; }
  clearInterval(t); setTimeout(() => { b.disabled = false; b.textContent = 'Save set pictures to disk'; }, 3000);
};
$('#setsel').onchange = async e => {
  if (!e.target.value) return; const msg = $('#msg'); $('#grid').innerHTML = ''; $('#more').hidden = true; msg.className = 'msg'; msg.textContent = 'Loading set…';
  try { const d = await j(`/api/set?lang=${$('#setlang').value}&id=${encodeURIComponent(e.target.value)}`); d.results.forEach(c => $('#grid').append(cardTile(c))); msg.textContent = `${d.name} — ${d.results.length} cards`; }
  catch (err) { msg.className = 'msg err'; msg.textContent = err.message; }
};

// ---------- card modal ----------
function closeModal() { $('#modal').hidden = true; }
$('#modal').onclick = e => { if (e.target.id === 'modal') closeModal(); };
addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); });

async function openCard(lang, id) {
  const sheet = $('#sheet'); $('#modal').hidden = false; sheet.innerHTML = '<div class="muted">Loading…</div>';
  let d; try { d = await j(`/api/card?lang=${lang}&id=${encodeURIComponent(id)}`); } catch (e) { sheet.innerHTML = `<div class="msg err">${esc(e.message)}</div>`; return; }
  const c = d.card, p = c.prices, tp = p.tcgplayer, cm = p.cardmarket;
  const cell = (l, v, s) => `<div><div class="l">${l}</div><div class="v">${v}</div><div class="s">${s || ''}</div></div>`;
  sheet.innerHTML = `<button class="close" onclick="closeModal()">×</button>
  <div>${c.image ? `<img class="big" src="${esc(img(c.image))}" alt="">` : '<div class="ph"></div>'}</div>
  <div>
    <h3>${esc(c.name)}</h3>
    <div class="muted"><span class="flag">${FLAG[lang] || lang.toUpperCase()}</span>${esc(c.set?.name || '')} · #${esc(c.localId)}${c.set?.official ? '/' + c.set.official : ''}${c.rarity ? ' · ' + esc(c.rarity) : ''}</div>
    <div class="pr" id="prices">
      <div id="ebcell"><div class="l">eBay listings (median)</div><div class="v">${cfg.ebay ? '…' : '—'}</div><div class="s">${cfg.ebay ? 'loading' : 'connect eBay keys to enable'}</div></div>
      ${cell('TCGplayer market', tp ? money(tp.price, tp.currency) : '—', tp ? `low ${money(tp.low, tp.currency)} · ${esc(tp.variant)}` : 'no data')}
      ${cell('Cardmarket trend', cm ? money(cm.price, cm.currency) : '—', cm ? `7d ${money(cm.avg7, cm.currency)} · 30d ${money(cm.avg30, cm.currency)}` : 'no data')}
      ${d.extra.pokemontcg ? cell('Pokémon TCG API', money(d.extra.pokemontcg.price), `TCGplayer market · low ${money(d.extra.pokemontcg.low)}`) : ''}
      ${d.extra.pricecharting ? cell('PriceCharting', money(d.extra.pricecharting.raw), `PSA 9 ${money(d.extra.pricecharting.psa9)} · PSA 10 ${money(d.extra.pricecharting.psa10)}<br>${esc(d.extra.pricecharting.product)}`) : ''}
    </div>
    <div class="links"><a href="${d.links.sold}" target="_blank" rel="noopener">eBay sold listings ↗</a><a href="${d.links.active}" target="_blank" rel="noopener">eBay active ↗</a></div>
    <div class="add">
      <label>Qty<input id="aq" type="number" min="1" value="1"></label>
      <label>Paid each (USD)<input id="ap" type="number" min="0" step="0.01" placeholder="market"></label>
      <label>Type<select id="ag"><option value="0">Raw</option><option value="1">Graded (PSA/BGS/CGC)</option></select></label>
      <label>Condition<select id="ac"><option>NM</option><option>LP</option><option>MP</option><option>HP</option><option>DMG</option><option>PSA 10</option><option>PSA 9</option><option>BGS 9.5</option></select></label>
      <button class="primary" id="addbtn">Add to portfolio</button>
    </div>
    <div class="note" id="addnote">${!tp && !cm && !cfg.ebay ? 'No market price source has data for this card (common for Japanese cards). Enter what you paid; connect eBay keys for live price reference.' : ''}</div>
    <div id="listings" class="listings"></div>
  </div>`;
  $('#addbtn').onclick = async e => {
    const b = e.target; b.disabled = true; b.textContent = 'Adding…';
    try {
      pf = await j('/api/portfolio', { method: 'POST', body: { lang, cardId: c.id, qty: $('#aq').value, buyPrice: $('#ap').value, graded: $('#ag').value === '1', condition: $('#ac').value } });
      b.textContent = '✓ Added'; renderBadge(); setTimeout(() => { b.disabled = false; b.textContent = 'Add to portfolio'; }, 1200);
    } catch (err) { b.disabled = false; b.textContent = 'Add to portfolio'; $('#addnote').textContent = 'Failed: ' + err.message; }
  };
  const loadEbay = async () => {
    if (!cfg.ebay) return;
    const g = $('#ag').value === '1';
    const e = await j(`/api/ebay?q=${encodeURIComponent(d.ebayQuery)}&graded=${g ? 1 : 0}`);
    const box = $('#ebcell'); if (!box) return;
    if (e.error) box.innerHTML = `<div class="l">eBay listings</div><div class="v">—</div><div class="s">${esc(e.error)}</div>`;
    else if (!e.count) box.innerHTML = `<div class="l">eBay listings</div><div class="v">—</div><div class="s">no matching listings</div>`;
    else { box.innerHTML = `<div class="l">eBay listings (median)</div><div class="v">${money(e.median, e.currency)}</div><div class="s">${e.count} listings · ${money(e.low, e.currency)}–${money(e.high, e.currency)}</div>`; if (!$('#ap').value) $('#ap').placeholder = e.median; }
    $('#listings').innerHTML = (e.items || []).slice(0, 8).map(i => `<a href="${esc(i.url)}" target="_blank" rel="noopener"><span>${esc(i.title)}</span><b>${money(i.price, i.currency)}</b></a>`).join('');
  };
  $('#ag').onchange = () => { loadEbay().catch(() => {}); };
  loadEbay().catch(err => { const b = $('#ebcell'); if (b) b.querySelector('.s').textContent = err.message; });
}

// ---------- portfolio ----------
async function loadPortfolio() { pf = await j('/api/portfolio'); renderBadge(); }
function renderBadge() { const n = pf.holdings.reduce((a, h) => a + h.qty, 0); $('#pcount').textContent = n || ''; }
const histAt = (h, t) => { const a = h.price?.history || []; let v = null; for (const [ts, p] of a) { if (ts <= t) v = p; else break; } return v; };

function renderPortfolio() {
  if (!pf) return;
  const { holdings, totals, now } = pf, tl = totals.length;
  const day = 864e5, t0 = Date.now();
  const valAt = (ms) => { let v = null; for (const [t, val] of totals) { if (t <= ms) v = val; else break; } return v; };
  const pl = now.value - now.cost, plp = now.cost ? pl / now.cost * 100 : null;
  const v7 = valAt(t0 - 7 * day), v1 = valAt(t0 - day);
  const first = totals[0]?.[0];
  const ch = (base, label) => base ? `<span class="${cls(now.value - base)}">${pct((now.value - base) / base * 100)}</span> ${label}` : `<span class="muted">${label}: building history…</span>`;
  $('#tiles').innerHTML = `
    <div class="tile"><div class="l">Market value</div><div class="v">${money(now.value)}</div><div class="d">${ch(v1, '24h')} · ${ch(v7, '7d')}</div></div>
    <div class="tile"><div class="l">Amount paid</div><div class="v">${money(now.cost)}</div><div class="d muted">${holdings.reduce((a, h) => a + h.qty, 0)} cards · ${holdings.length} lots</div></div>
    <div class="tile"><div class="l">Profit / loss</div><div class="v ${cls(pl)}">${(pl >= 0 ? '+' : '−') + money(Math.abs(pl))}</div><div class="d ${cls(plp)}">${pct(plp)} since purchase</div></div>
    <div class="tile"><div class="l">Verdict</div><div class="v ${Math.abs(plp || 0) < 0.5 ? 'muted' : cls(pl)}">${!holdings.length ? '—' : Math.abs(plp || 0) < 0.5 ? '➖ Flat' : pl >= 0 ? '📈 Growing' : '📉 Down'}</div><div class="d muted">${now.unpriced ? now.unpriced + ' lot(s) without a price' : 'all lots priced'}</div></div>`;
  $('#upd').textContent = pf.updated ? 'Updated ' + new Date(pf.updated).toLocaleString() : '';
  drawChart();
  if (!holdings.length) { $('#holdings').innerHTML = '<div class="empty">No cards yet. Search for a card and press “Add to portfolio”.</div>'; return; }
  const rows = holdings.map(h => {
    const p = h.price, cur = p?.price, paid = h.buyPrice, val = cur != null ? cur * h.qty : null, cost = paid * h.qty, gain = val != null ? val - cost : null;
    const w = histAt(h, t0 - 7 * day) ?? p?.history?.[0]?.[1], d7 = cur != null && w ? (cur - w) / w * 100 : null;
    return `<tr data-u="${h.uid}">
      <td><div class="cardcell" onclick="openCard('${h.lang}','${esc(h.cardId)}')">${h.image ? `<img src="${esc(img(h.image))}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">` : ''}<div><b>${esc(h.name)}</b><span class="muted"><span class="flag">${FLAG[h.lang] || h.lang.toUpperCase()}</span>${esc(h.setName || '')} #${esc(h.localId)} · ${esc(h.condition)}</span></div></div></td>
      <td><input class="qin" type="number" min="1" value="${h.qty}" style="width:60px" data-f="qty"></td>
      <td><input class="qin" type="number" min="0" step="0.01" value="${paid}" style="width:84px" data-f="buyPrice"></td>
      <td>${money(cur)}<div class="muted" style="font-size:11px">${esc(p?.source || '')}</div></td>
      <td class="hide-m ${cls(d7)}">${pct(d7)}</td>
      <td class="hide-m">${spark(p?.history)}</td>
      <td>${money(val)}</td>
      <td class="${cls(gain)}">${gain == null ? '—' : (gain >= 0 ? '+' : '−') + money(Math.abs(gain))}<div style="font-size:11px">${pct(gain != null && cost ? gain / cost * 100 : null)}</div></td>
      <td><button class="x" title="Remove" data-del="${h.uid}">✕</button></td></tr>`;
  }).join('');
  $('#holdings').innerHTML = `<table><thead><tr><th>Card</th><th>Qty</th><th>Paid ea.</th><th>Price now</th><th class="hide-m">7d</th><th class="hide-m">Trend</th><th>Value</th><th>P/L</th><th></th></tr></thead><tbody>${rows}</tbody></table>`;
  document.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => { if (confirm('Remove this lot from your portfolio?')) { pf = await j('/api/portfolio/' + b.dataset.del, { method: 'DELETE' }); renderBadge(); renderPortfolio(); } });
  document.querySelectorAll('.qin').forEach(i => i.onchange = async () => { pf = await j('/api/portfolio/' + i.closest('tr').dataset.u, { method: 'PATCH', body: { [i.dataset.f]: i.value } }); renderBadge(); renderPortfolio(); });
}
function spark(h) {
  if (!h || h.length < 2) return '<span class="muted">—</span>';
  const v = h.slice(-30).map(x => x[1]), mn = Math.min(...v), mx = Math.max(...v), W = 80, H = 24;
  const pts = v.map((y, i) => `${(i / (v.length - 1) * W).toFixed(1)},${(H - 2 - (mx === mn ? .5 : (y - mn) / (mx - mn)) * (H - 4)).toFixed(1)}`).join(' ');
  return `<svg width="${W}" height="${H}"><polyline fill="none" stroke="${v[v.length - 1] >= v[0] ? 'var(--up)' : 'var(--down)'}" stroke-width="1.8" points="${pts}"/></svg>`;
}
function drawChart() {
  const box = $('#chart'); let data = pf.totals;
  if (range) data = data.filter(d => d[0] >= Date.now() - range * 864e5);
  if (data.length < 2) { box.innerHTML = '<div class="empty">The chart fills in as prices refresh (every 6 hours, or press “Refresh prices”).</div>'; return; }
  const W = 900, H = 260, P = { l: 56, r: 12, t: 12, b: 24 };
  const xs = data.map(d => d[0]), ys = data.flatMap(d => [d[1], d[2]]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs); let y0 = Math.min(...ys), y1 = Math.max(...ys); const pad = (y1 - y0) * .1 || 1; y0 = Math.max(0, y0 - pad); y1 += pad;
  const X = t => P.l + (t - x0) / (x1 - x0 || 1) * (W - P.l - P.r), Y = v => P.t + (1 - (v - y0) / (y1 - y0)) * (H - P.t - P.b);
  const line = i => data.map((d, k) => `${k ? 'L' : 'M'}${X(d[0]).toFixed(1)},${Y(d[i]).toFixed(1)}`).join('');
  const grid = [0, .25, .5, .75, 1].map(f => { const v = y0 + (y1 - y0) * f; return `<line x1="${P.l}" x2="${W - P.r}" y1="${Y(v)}" y2="${Y(v)}" stroke="#283142"/><text x="${P.l - 8}" y="${Y(v) + 4}" text-anchor="end" fill="#8a96a8" font-size="11">${money(v).replace(/\.\d+/, '')}</text>`; }).join('');
  const fmt = t => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${grid}
    <text x="${P.l}" y="${H - 6}" fill="#8a96a8" font-size="11">${fmt(x0)}</text><text x="${W - P.r}" y="${H - 6}" fill="#8a96a8" font-size="11" text-anchor="end">${fmt(x1)}</text>
    <path d="${line(2)}" fill="none" stroke="#8a96a8" stroke-width="1.6" stroke-dasharray="5 4"/>
    <path d="${line(1)}" fill="none" stroke="#f5c451" stroke-width="2.4"/>
    <line id="cur" y1="${P.t}" y2="${H - P.b}" stroke="#8a96a8" visibility="hidden"/></svg><div class="tip" hidden></div>`;
  const svg = box.querySelector('svg'), tip = box.querySelector('.tip'), cur = box.querySelector('#cur');
  svg.onmousemove = e => {
    const r = svg.getBoundingClientRect(), t = x0 + ((e.clientX - r.left) / r.width * W - P.l) / (W - P.l - P.r) * (x1 - x0);
    const d = data.reduce((a, b) => Math.abs(b[0] - t) < Math.abs(a[0] - t) ? b : a);
    cur.setAttribute('x1', X(d[0])); cur.setAttribute('x2', X(d[0])); cur.setAttribute('visibility', 'visible');
    tip.hidden = false; tip.style.left = (X(d[0]) / W * r.width) + 'px'; tip.style.top = (Y(d[1]) / H * r.height) + 'px';
    tip.innerHTML = `${new Date(d[0]).toLocaleString()}<br><b>${money(d[1])}</b> value · ${money(d[2])} paid`;
  };
  svg.onmouseleave = () => { tip.hidden = true; cur.setAttribute('visibility', 'hidden'); };
}
$('#range').onclick = e => { const b = e.target.closest('button'); if (!b) return; range = +b.dataset.r; document.querySelectorAll('#range button').forEach(x => x.classList.toggle('on', x === b)); drawChart(); };
$('#refresh').onclick = async e => { const b = e.target; b.disabled = true; b.textContent = 'Refreshing…'; try { pf = await j('/api/refresh', { method: 'POST' }); } catch (err) { alert(err.message); } b.disabled = false; b.textContent = 'Refresh prices'; renderPortfolio(); };
$('#csv').onclick = () => {
  const rows = [['name', 'language', 'set', 'number', 'condition', 'qty', 'paid_each_usd', 'price_now_usd', 'source', 'value_usd']];
  pf.holdings.forEach(h => rows.push([h.name, h.lang, h.setName, h.localId, h.condition, h.qty, h.buyPrice, h.price?.price ?? '', h.price?.source ?? '', h.price?.price != null ? (h.price.price * h.qty).toFixed(2) : '']));
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([rows.map(r => r.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n')], { type: 'text/csv' })), download: 'pokefolio.csv' }); a.click();
};

// Makes the page easy for AI agents (and screen readers, keyboards) to use: names on every control,
// stable card ids, and a small script API at window.pokefolio. See llms.txt.
(function () {
  const all = (s, r = document) => r.querySelectorAll(s);
  const attr = (el, k, v) => { if (el && el.getAttribute(k) !== String(v)) el.setAttribute(k, v); };
  const text = (el, s) => { const x = el.querySelector(s); return x ? x.textContent.trim() : ''; };
  const NAMES = { q: 'Search cards', lang: 'Card language', lset: 'Choose a set', lq: 'Filter this set', sq: 'Search sealed products',
    stype: 'Sealed product type', slang: 'Sealed product language', ebsite: 'eBay site', tsaved: 'Saved trades', pkq: 'Search products to add to the trade',
    dq: 'Quantity', dp: 'Paid each (USD)', dg: 'Raw or graded', dc: 'Condition', file: 'Card picture to identify', rowfile: 'Photo of my card' };
  const idOf = t => {
    if (t.dataset.k != null) return cidOf(CAT.cards[+t.dataset.k]);
    if (t.dataset.c != null) return cidOf(CAT.cards[+t.dataset.c]);
    if (t.dataset.s != null) return 'sealed:' + SEAL.items[+t.dataset.s][1];
    return t.dataset.h || '';
  };

  function label() {
    for (const [id, n] of Object.entries(NAMES)) attr(document.getElementById(id), 'aria-label', n);
    all('.closex').forEach(b => attr(b, 'aria-label', 'Close'));
    all('.lt').forEach(t => {
      const title = t.querySelector('.tn,.tn2'); if (!title) return;
      const what = [title.textContent.trim(), text(t, '.ts'), text(t, '.ts2')].filter(Boolean).join(', ');
      attr(t, 'data-card-id', idOf(t));
      // the title is the "open" button; its click reaches the tile's own handler
      attr(title, 'role', 'button'); attr(title, 'tabindex', 0);
      attr(title, 'aria-label', (t.closest('#picker') ? 'Add to trade: ' : 'Open ') + what + ', ' + text(t, '.tp'));
      const plus = t.querySelector('.plus'); if (plus) attr(plus, 'aria-label', 'Add 1 to portfolio: ' + what);
    });
    all('#hold tbody tr').forEach(tr => {
      const what = text(tr, 'b');
      all('input[data-f]', tr).forEach(i => attr(i, 'aria-label', ({ qty: 'Quantity', buy: 'Paid each', price: 'Price now' })[i.dataset.f] + ' of ' + what));
      all('[data-del]', tr).forEach(b => attr(b, 'aria-label', 'Remove ' + what + ' from portfolio'));
    });
  }
  let queued = false;
  new MutationObserver(() => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; label(); }); } })
    .observe(document.body, { childList: true, subtree: true });
  label();
  document.addEventListener('keydown', e => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.lt [role=button]')) { e.preventDefault(); e.target.click(); }
  });
  const zone = document.getElementById('dropzone');
  ['dragenter', 'dragover'].forEach(n => zone.addEventListener(n, () => zone.classList.add('over')));
  ['dragleave', 'drop'].forEach(n => zone.addEventListener(n, () => zone.classList.remove('over')));

  // ---------- script API ----------
  const ready = () => new Promise((done, fail) => {
    const t0 = Date.now();
    (function wait() {
      if (CAT && NH && col) return done();
      if (Date.now() - t0 > 30000) return fail(new Error('not ready: log in or continue as guest first'));
      setTimeout(wait, 100);
    })();
  });
  const card = i => { const k = CAT.cards[i], st = CAT.sets[k[0]];
    return { id: cidOf(k), name: k[2], set: st.name, number: k[1] + (st.official ? '/' + st.official : ''), language: st.lang, variant: CAT.var[k[6] - 1] || '', priceUSD: k[7] ?? null }; };

  window.pokefolio = {
    ready,
    async search(query, limit = 10) { await ready(); return searchCards(String(query), '').hits.slice(0, limit).map(card); },
    async add(id, { qty = 1, paidEach = null, condition = 'NM', graded = false } = {}) {
      await ready();
      const i = CAT.cards.findIndex(k => cidOf(k) === id);
      if (i < 0) throw new Error('unknown card id: ' + id);
      return addCardK(i, { qty, buy: paidEach, condition, graded });
    },
    async portfolio() { await ready(); return holdings.map(h => ({ id: h.cid, name: h.name, set: h.set, number: h.number, qty: h.qty, paidEach: h.buy, priceUSD: h.price ?? null, condition: h.condition })); },
    // picture: a File, a Blob, or a data:/same-site URL. Returns the most similar cards, best first.
    async identify(picture) {
      await ready();
      const file = typeof picture === 'string' ? await (await fetch(picture)).blob() : picture;
      await openScan(file);
      const found = () => [...all('#scanres .lt')].map(t => card(+t.dataset.k));
      for (let n = 0; n < 100 && !found().length && !document.querySelector('#scanbox .err'); n++) await new Promise(r => setTimeout(r, 100));
      return found();
    },
  };
})();

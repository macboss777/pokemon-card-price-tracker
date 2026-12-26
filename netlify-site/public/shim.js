// Makes the Pokéfolio page work on its own server: replaces Claude's sign-in / storage with this site's accounts.
(function () {
  const rid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
  async function api(path, opts) {
    opts = opts || {};
    const r = await fetch('/api/' + path, { method: opts.method || 'GET', credentials: 'same-origin', headers: { 'content-type': 'application/json', 'x-pf': '1' }, body: opts.body ? JSON.stringify(opts.body) : undefined });
    let d = null; try { d = await r.json(); } catch (e) {}
    if (!r.ok) { const e = new Error((d && d.error) || r.statusText); e.code = (d && d.code) || 'http_' + r.status; e.status = r.status; throw e; }
    return d;
  }
  let ME;
  async function me() { if (ME !== undefined) return ME; try { ME = await api('me'); } catch (e) { ME = null; } return ME; }
  window.PF = { api, me: () => ME, logout: async () => { try { await api('logout', { method: 'POST', body: {} }); } catch (e) {} location.reload(); } };

  // ---------- login / register screen ----------
  function showLogin() {
    const css = document.createElement('style');
    css.textContent = '#pfl{position:fixed;inset:0;background:#0e1117;z-index:100;display:flex;align-items:center;justify-content:center;padding:16px;font:15px/1.45 ui-sans-serif,system-ui,sans-serif;color:#e8ecf3}#pfl form{background:#161b24;border:1px solid #283142;border-radius:18px;padding:28px;width:100%;max-width:380px}#pfl h1{margin:0 0 4px;font-size:26px}#pfl p{margin:0 0 16px;color:#8a96a8}#pfl label{display:block;font-size:12px;color:#8a96a8;margin:10px 0 4px}#pfl input{width:100%;background:#0e1117;border:1px solid #283142;border-radius:10px;padding:11px 12px;color:#e8ecf3;font:inherit}#pfl input:focus{outline:2px solid #f5c451}#pfl .row{display:flex;gap:8px;margin:16px 0 0}#pfl button{flex:1;padding:11px;border-radius:10px;border:1px solid #283142;background:#1d2430;color:#e8ecf3;font:inherit;cursor:pointer}#pfl button.pri{background:#f5c451;border-color:#f5c451;color:#1a1300;font-weight:700}#pfl .err{color:#ff6b6b;min-height:20px;margin-top:10px;font-size:13px}#pfl .note{font-size:12px;color:#8a96a8;margin-top:12px}';
    document.head.append(css);
    const d = document.createElement('div'); d.id = 'pfl';
    d.innerHTML = '<form id="pff"><h1>Pokéfolio</h1><p id="pft">Log in to your collection</p><label for="pfu">Username</label><input id="pfu" autocomplete="username" autocapitalize="none" spellcheck="false" required><label for="pfp">Password</label><input id="pfp" type="password" autocomplete="current-password" required><div id="pfc" hidden><label for="pfp2">Repeat password</label><input id="pfp2" type="password" autocomplete="new-password"></div><div class="err" id="pfe"></div><div class="row"><button type="button" id="pfs">Create account</button><button class="pri" id="pfg">Log in</button></div><div class="note" id="pfn">New here? Press “Create account”. Pick a password you can remember — there is no password reset.</div></form>';
    document.body.append(d);
    let reg = false; const $ = id => document.getElementById(id);
    function mode(r) { reg = r; $('pfc').hidden = !r; $('pft').textContent = r ? 'Create your account' : 'Log in to your collection'; $('pfg').textContent = r ? 'Create account' : 'Log in'; $('pfs').textContent = r ? 'I already have an account' : 'Create account'; $('pfp').autocomplete = r ? 'new-password' : 'current-password'; $('pfn').textContent = r ? 'Username: 3–24 letters, numbers . - _  ·  Password: at least 8 characters. There is no password reset, so remember it.' : 'New here? Press “Create account”. Pick a password you can remember — there is no password reset.'; $('pfe').textContent = ''; }
    $('pfs').onclick = () => mode(!reg);
    $('pff').onsubmit = async e => {
      e.preventDefault(); $('pfe').textContent = '';
      const u = $('pfu').value.trim().toLowerCase(), p = $('pfp').value;
      if (reg && p !== $('pfp2').value) { $('pfe').textContent = 'The two passwords do not match.'; return; }
      $('pfg').disabled = true;
      try { await api(reg ? 'register' : 'login', { method: 'POST', body: { username: u, password: p } }); location.reload(); }
      catch (err) { $('pfe').textContent = err.message; $('pfg').disabled = false; }
    };
    $('pfu').focus();
  }

  // ---------- document store, same shape as the claude db API the page uses ----------
  const subs = {};                                   // collection path -> Set of refresh functions
  const parent = p => p.slice(0, p.lastIndexOf('/'));
  const notify = path => { const s = subs[parent(path)]; if (s) s.forEach(f => f()); };
  const snapDocs = docs => ({ docs: docs.map(d => ({ id: d.id, exists: true, data: () => d.data, metadata: { fromCache: false } })), size: docs.length, empty: !docs.length, metadata: { fromCache: false } });
  // ---------- prices: saved on this device, downloaded again only when a new day starts in Warsaw ----------
  const PRICES = 'pf-prices-v1';
  let lastTry = 0;
  async function prices() {
    let c = null, saved = null;
    try { c = await caches.open(PRICES); const m = await c.match('/api/prices'); if (m) saved = await m.json(); } catch (e) {}
    const today = new Date().toLocaleDateString('sv', { timeZone: 'Europe/Warsaw' });
    const forced = Date.now() - (+localStorage.getItem('pf-force') || 0) < 15 * 60e3;   // admin just pressed "Update prices now"
    if (saved && !forced) {
      if (saved.docs.meta.asOf === today) return saved;
      if (Date.now() - lastTry < 9 * 60e3) return saved;          // server not finished yet: ask again later
    }
    lastTry = Date.now();
    try {
      const r = await fetch('/api/prices', { cache: 'no-store', credentials: 'same-origin' });
      if (!r.ok) throw new Error(r.statusText);
      const d = await r.json();
      if (c && d.docs && d.docs.meta) await c.put('/api/prices', new Response(JSON.stringify(d))).catch(() => {});   // replaces the old copy
      return d;
    } catch (e) { if (saved) return saved; throw e; }
  }

  // ---------- pictures: download every sheet once and keep it on this device ----------
  const PICS = 'pf-pics-v1';
  async function pictureList() {
    const [cat, seal] = await Promise.all(['catalog.json', 'sealed.json'].map(f => fetch(f).then(r => r.json())));
    const urls = new Set();
    const add = (dir, v) => { const m = typeof v === 'string' && /^(\d+):\d+$/.exec(v); if (m) urls.add('/' + dir + '/' + m[1] + '.webp'); };
    cat.cards.forEach(k => k.forEach(v => add('s', v)));
    seal.items.forEach(x => add('p', x[8]));
    return [...urls];
  }
  async function savePictures() {
    if (!window.caches || (navigator.connection && navigator.connection.saveData)) return;
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    const c = await caches.open(PICS), have = new Set((await c.keys()).map(r => new URL(r.url).pathname));
    const all = await pictureList(), todo = all.filter(u => !have.has(u));
    if (!todo.length) return;
    const box = document.createElement('div');
    box.style.cssText = 'position:fixed;left:12px;bottom:12px;z-index:60;background:#161b24;border:1px solid #283142;border-radius:10px;padding:8px 12px;font:13px ui-sans-serif,system-ui,sans-serif;color:#8a96a8;pointer-events:none';
    document.body.append(box);
    let next = 0, done = all.length - todo.length, fails = 0;
    const show = () => { box.textContent = 'Saving pictures on this device: ' + done + ' of ' + all.length; };
    show();
    await Promise.all([0, 1, 2].map(async () => {
      while (next < todo.length && fails < 5) {
        const u = todo[next++];
        try { const r = await fetch(u); if (r.status !== 200) throw new Error(r.status); await c.put(u, r); done++; fails = 0; show(); }
        catch (e) { fails++; }
      }
    }));
    box.textContent = done === all.length ? 'All pictures are saved on this device' : 'Saved ' + done + ' of ' + all.length + ' pictures — the rest next time';
    setTimeout(() => box.remove(), 6000);
  }
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});

  async function fetchColl(path) {
    if (path === 'prices') { const r = await prices(); return Object.entries(r.docs || {}).map(([id, data]) => ({ id, data })); }
    return (await api('db?kind=coll&path=' + encodeURIComponent(path))).docs;
  }
  function docRef(path) {
    return {
      id: path.split('/').pop(), path,
      async get() { const r = await api('db?kind=doc&path=' + encodeURIComponent(path)); return { id: path.split('/').pop(), exists: r.exists, data: () => r.data || undefined, metadata: { fromCache: false } }; },
      async set(data) { await api('db', { method: 'PUT', body: { path, data } }); notify(path); },
      async update(data) { await api('db', { method: 'PATCH', body: { path, data } }); notify(path); },
      async delete() { await api('db', { method: 'DELETE', body: { path } }); notify(path); },
      onSnapshot(cb, err) { let alive = true; const run = async () => { try { const s = await this.get(); if (alive) cb(s); } catch (e) { if (alive && err) err({ code: e.code, message: e.message }); } }; run(); const t = setInterval(run, 60000); return () => { alive = false; clearInterval(t); }; },
      collection(name) { return collRef(path + '/' + name); },
    };
  }
  function collRef(path) {
    return {
      path,
      doc(id) { return docRef(path + '/' + (id || rid())); },
      async add(data) { const r = this.doc(); await r.set(data); return r; },
      async get() { return snapDocs(await fetchColl(path)); },
      onSnapshot(cb, err) {
        let alive = true;
        const run = async () => { try { const d = await fetchColl(path); if (alive) cb(snapDocs(d)); } catch (e) { if (alive && err) err({ code: e.code, message: e.message }); } };
        (subs[path] || (subs[path] = new Set())).add(run); run();
        const t = setInterval(run, 30000);
        return () => { alive = false; clearInterval(t); subs[path].delete(run); };
      },
    };
  }
  const DB = { doc: docRef, collection: collRef };

  window.claude = {
    use: async function (name) {
      if (name === 'sample') return null;                 // Claude-powered features are not part of this site
      const u = await me();
      if (!u) { showLogin(); return new Promise(function () {}); }   // wait for login (page reloads after it)
      if (name === 'user') return { id: async () => u.username, isOwner: async () => false, canEdit: async () => false, can: async () => null };
      if (name === 'db') return DB;
      return null;
    },
  };
  window.PF_READY = me().then(u => { if (u) { document.documentElement.classList.add('pf-in'); window.PF_USER = u; setTimeout(() => savePictures().catch(() => {}), 3000); } return u; });
})();

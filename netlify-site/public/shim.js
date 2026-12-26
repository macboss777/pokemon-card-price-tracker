// Makes the Pokéfolio page work on its own server: replaces Claude's sign-in / storage with this site's accounts.
(function () {
  const rid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
  async function api(path, opts) {
    opts = opts || {};
    const r = await fetch('/api/' + path, { method: opts.method || 'GET', credentials: 'same-origin', headers: { 'content-type': 'application/json', 'x-pf': '1' }, body: opts.body ? JSON.stringify(opts.body) : undefined, cache: opts.cache || 'default' });
    let d = null; try { d = await r.json(); } catch (e) {}
    if (!r.ok) { const e = new Error((d && d.error) || r.statusText); e.code = (d && d.code) || 'http_' + r.status; e.status = r.status; throw e; }
    return d;
  }
  let ME;
  const GUEST = 'pf-guest';
  const isGuest = () => { try { return localStorage.getItem(GUEST) === '1'; } catch (e) { return false; } };
  async function me() { if (ME !== undefined) return ME; try { ME = await api('me'); } catch (e) { ME = null; } return ME; }
  window.PF = { api, me: () => ME, logout: async () => { if (window.PF.guest) { localStorage.removeItem(GUEST); location.reload(); return; } try { await api('logout', { method: 'POST', body: {} }); } catch (e) {} location.reload(); } };

  // ---------- login / register screen ----------
  function showLogin() {
    const css = document.createElement('style');
    css.textContent = '#pfl{position:fixed;inset:0;background:#0e1117;z-index:100;display:flex;align-items:center;justify-content:center;padding:16px;font:15px/1.45 ui-sans-serif,system-ui,sans-serif;color:#e8ecf3}#pfl form{background:#161b24;border:1px solid #283142;border-radius:18px;padding:28px;width:100%;max-width:380px}#pfl h1{margin:0 0 4px;font-size:26px}#pfl p{margin:0 0 16px;color:#8a96a8}#pfl label{display:block;font-size:12px;color:#8a96a8;margin:10px 0 4px}#pfl input{width:100%;background:#0e1117;border:1px solid #283142;border-radius:10px;padding:11px 12px;color:#e8ecf3;font:inherit}#pfl input:focus{outline:2px solid #f5c451}#pfl .row{display:flex;gap:8px;margin:16px 0 0}#pfl button{flex:1;padding:11px;border-radius:10px;border:1px solid #283142;background:#1d2430;color:#e8ecf3;font:inherit;cursor:pointer}#pfl button.pri{background:#f5c451;border-color:#f5c451;color:#1a1300;font-weight:700}#pfl .guest{width:100%;margin-top:8px}#pfl .err{color:#ff6b6b;min-height:20px;margin-top:10px;font-size:13px}#pfl .note{font-size:12px;color:#8a96a8;margin-top:12px}';
    document.head.append(css);
    const d = document.createElement('div'); d.id = 'pfl';
    d.innerHTML = '<form id="pff"><h1>Pokéfolio</h1><p id="pft">Log in to your collection</p><label for="pfu">Username</label><input id="pfu" autocomplete="username" autocapitalize="none" spellcheck="false" required><label for="pfp">Password</label><input id="pfp" type="password" autocomplete="current-password" required><div id="pfc" hidden><label for="pfp2">Repeat password</label><input id="pfp2" type="password" autocomplete="new-password"></div><div class="err" id="pfe"></div><div class="row"><button type="button" id="pfs">Create account</button><button class="pri" id="pfg">Log in</button></div><button type="button" class="guest" id="pfgu">Continue as guest</button><div class="note">Guest: no account needed. Your cards and trades are saved only on this device.</div><div class="note" id="pfn">New here? Press “Create account”. Pick a password you can remember — there is no password reset.</div></form>';
    document.body.append(d);
    let reg = false; const $ = id => document.getElementById(id);
    function mode(r) { reg = r; $('pfc').hidden = !r; $('pft').textContent = r ? 'Create your account' : 'Log in to your collection'; $('pfg').textContent = r ? 'Create account' : 'Log in'; $('pfs').textContent = r ? 'I already have an account' : 'Create account'; $('pfp').autocomplete = r ? 'new-password' : 'current-password'; $('pfn').textContent = r ? 'Username: 3–24 letters, numbers . - _  ·  Password: at least 8 characters. There is no password reset, so remember it.' : 'New here? Press “Create account”. Pick a password you can remember — there is no password reset.'; $('pfe').textContent = ''; }
    $('pfs').onclick = () => mode(!reg);
    $('pfgu').onclick = () => {
      try { localStorage.setItem(GUEST, '1'); } catch (e) { $('pfe').textContent = 'This browser does not allow saving on the device (private mode?).'; return; }
      location.reload();
    };
    $('pff').onsubmit = async e => {
      e.preventDefault(); $('pfe').textContent = '';
      const u = $('pfu').value.trim().toLowerCase(), p = $('pfp').value;
      if (reg && p !== $('pfp2').value) { $('pfe').textContent = 'The two passwords do not match.'; return; }
      $('pfg').disabled = true;
      try { await api(reg ? 'register' : 'login', { method: 'POST', body: { username: u, password: p } }); try { localStorage.removeItem(GUEST); } catch (e) {} location.reload(); }
      catch (err) { $('pfe').textContent = err.message; $('pfg').disabled = false; }
    };
    $('pfu').focus();
  }

  // ---------- document store, same shape as the claude db API the page uses ----------
  const subs = {};                                   // collection path -> Set of refresh functions
  const parent = p => p.slice(0, p.lastIndexOf('/'));
  const timers = {};
  const notify = path => { const k = parent(path); clearTimeout(timers[k]); timers[k] = setTimeout(() => (subs[k] || []).forEach(f => f()), 300); };
  const snapDocs = docs => ({ docs: docs.map(d => ({ id: d.id, exists: true, data: () => d.data, metadata: { fromCache: false } })), size: docs.length, empty: !docs.length, metadata: { fromCache: false } });
  async function fetchColl(path) {
    if (path === 'prices') { const r = await api('prices', { cache: window.PF.fresh ? 'reload' : 'default' }); window.PF.fresh = false; return Object.entries(r.docs || {}).map(([id, data]) => ({ id, data })); }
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

  // ---------- guest: the same document store, kept in this browser only ----------
  const GUEST_DATA = 'pf-guest-data';
  const readAll = () => { try { return JSON.parse(localStorage.getItem(GUEST_DATA)) || {}; } catch (e) { return {}; } };
  function writeAll(all) {
    try { localStorage.setItem(GUEST_DATA, JSON.stringify(all)); }
    catch (e) { alert('Could not save: the storage on this device is full.'); const x = new Error('storage full'); x.code = 'storage_full'; throw x; }
  }
  const watchers = new Set();                          // [path, refresh]
  const changed = path => watchers.forEach(w => { if (w[0] === path || w[0] === parent(path)) { try { w[1](); } catch (e) { console.error(e); } } });
  window.addEventListener('storage', e => { if (e.key === GUEST_DATA) watchers.forEach(w => w[1]()); });   // another tab saved something
  function watch(path, run) { const w = [path, run]; watchers.add(w); setTimeout(run, 0); return () => watchers.delete(w); }
  const localDoc = path => ({
    id: path.split('/').pop(), path,
    snap() { const all = readAll(), has = Object.prototype.hasOwnProperty.call(all, path); return { id: this.id, exists: has, data: () => has ? all[path] : undefined, metadata: { fromCache: false } }; },
    async get() { return this.snap(); },
    async set(data) { const all = readAll(); all[path] = data; writeAll(all); changed(path); },
    async update(data) { const all = readAll(); if (!all[path]) { const e = new Error('document does not exist'); e.code = 'invalid_argument'; throw e; } all[path] = { ...all[path], ...data }; writeAll(all); changed(path); },
    async delete() { const all = readAll(); delete all[path]; writeAll(all); changed(path); },
    onSnapshot(cb) { return watch(path, () => cb(this.snap())); },
    collection(name) { return localColl(path + '/' + name); },
  });
  const localColl = path => ({
    path,
    doc(id) { return localDoc(path + '/' + (id || rid())); },
    async add(data) { const r = this.doc(); await r.set(data); return r; },
    snap() { const all = readAll(); return snapDocs(Object.keys(all).filter(k => parent(k) === path).map(k => ({ id: k.slice(path.length + 1), data: all[k] }))); },
    async get() { return this.snap(); },
    onSnapshot(cb) { return watch(path, () => cb(this.snap())); },
  });
  // prices are public and still come from the server
  const GUEST_DB = { doc: localDoc, collection: path => path === 'prices' ? collRef(path) : localColl(path) };

  window.claude = {
    use: async function (name) {
      if (name === 'sample') return null;                 // Claude-powered features are not part of this site
      const u = await me();
      if (!u && isGuest()) {
        window.PF.guest = true;
        if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
        if (name === 'user') return { id: async () => 'guest', isOwner: async () => false, canEdit: async () => false, can: async () => null };
        return name === 'db' ? GUEST_DB : null;
      }
      if (!u) { showLogin(); return new Promise(function () {}); }   // wait for login (page reloads after it)
      if (name === 'user') return { id: async () => u.username, isOwner: async () => false, canEdit: async () => false, can: async () => null };
      if (name === 'db') return DB;
      return null;
    },
  };
  window.PF_READY = me().then(u => { if (u) { document.documentElement.classList.add('pf-in'); window.PF_USER = u; } return u; });
})();

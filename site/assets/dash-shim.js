// dash-shim.js — runs the dashboard outside claude.ai.
// Implements the small `dash` runtime the page scripts use (data, calc, draw, params, onData)
// and a `claude.use('db'|'user')` stand-in: business settings go to /api/settings (admin only),
// saved scenarios stay in this browser.
(function () {
  'use strict';
  const DATA = {}, STATUS = {}, calcs = {}, draws = {}, made = new WeakMap(), ods = [];
  let params = {}, version = 0, calcCache = {}, ready = false, pending = false;
  let ROLE = 'user';
  const LS_PARAMS = 'pmi.params', LS_SCEN = 'pmi.scenarios';
  try { params = JSON.parse(localStorage.getItem(LS_PARAMS) || '{}') || {}; } catch (e) { params = {}; }

  const visible = (el) => !el.closest('[hidden]');
  function run(name) {
    const fn = draws[name]; if (!fn || !ready) return;
    document.querySelectorAll('[data-draw="' + name + '"]').forEach((el) => {
      if (!visible(el)) { el.dataset.dirty = '1'; return; }
      delete el.dataset.dirty;
      try {
        if (typeof fn === 'function') fn(el);
        else { if (!made.has(el)) made.set(el, fn.mount(el)); fn.update(el, made.get(el)); }
      } catch (e) { console.error('draw ' + name, e); }
    });
  }
  function redrawAll() {
    pending = false; if (!ready) return;
    ods.forEach((f) => { try { f(); } catch (e) { console.error('onData', e); } });
    Object.keys(draws).forEach(run);
  }
  function schedule() { if (pending) return; pending = true; requestAnimationFrame(redrawAll); }
  function bump() { version++; calcCache = {}; schedule(); }

  function calcData(id) {
    const c = calcs[id];
    for (const i of c.inputs) { const d = window.dash.data(i); if (d.status !== 'ok') return { status: d.status, data: null }; }
    if (calcCache[id] && calcCache[id].v === version) return calcCache[id].r;
    let r;
    try { r = { status: 'ok', data: c.fn(...c.inputs.map((i) => window.dash.data(i).data)) }; }
    catch (e) { console.error('calc ' + id, e); r = { status: 'error', data: null }; }
    calcCache[id] = { v: version, r };
    return r;
  }

  window.dash = {
    colors: ['var(--c1)', 'var(--c2)', 'var(--c3)', 'var(--c4)', 'var(--c5)', 'var(--c6)', 'var(--c7)', 'var(--c8)'],
    calc(id, o) { calcs[id] = o; },
    onData(fn) { ods.push(fn); },
    loader() {},
    refresh() { load(); },
    setLink(tab) { try { if (location.hash !== '#' + tab) history.replaceState(null, '', '#' + tab); } catch (e) { /* ignore */ } schedule(); },
    params() { return params; },
    setParams(p) {
      Object.keys(p || {}).forEach((k) => { if (p[k] == null || p[k] === '') delete params[k]; else params[k] = p[k]; });
      try { localStorage.setItem(LS_PARAMS, JSON.stringify(params)); } catch (e) { /* ignore */ }
      bump();
    },
    resetParams() { params = {}; try { localStorage.removeItem(LS_PARAMS); } catch (e) { /* ignore */ } bump(); },
    data(id) {
      if (calcs[id]) return calcData(id);
      if (STATUS[id] === 'ok') return { status: 'ok', data: DATA[id], columns: DATA[id].columns || [] };
      return { status: STATUS[id] || 'loading', data: null };
    },
    draw(name, fn) { if (fn === undefined) { run(name); return; } draws[name] = fn; if (ready) run(name); }
  };

  // ---------- stand-in for claude.use ----------
  const scenarios = () => { try { return JSON.parse(localStorage.getItem(LS_SCEN) || '[]'); } catch (e) { return []; } };
  const saveScen = (list) => { localStorage.setItem(LS_SCEN, JSON.stringify(list)); DATA.my_scenarios = list; STATUS.my_scenarios = 'ok'; bump(); };
  async function saveSetting(collection, id, row) {
    if (ROLE !== 'admin') throw new Error('not_admin');
    const res = await fetch('api/settings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ collection, id, row }) });
    if (!res.ok) throw new Error('save_failed ' + res.status);
    const ds = collection === 'species_interest' ? 'interest' : 'zones';
    DATA[ds] = (DATA[ds] || []).filter((r) => r.id !== id).concat([{ ...row, id }]);
    bump();
  }
  const db = {
    doc(path) {
      const m = path.match(/^data\/team\/(species_interest|active_zones)\/(.+)$/);
      const s = path.match(/^data\/users\/[^/]+\/tools\/scenarios\/(.+)$/);
      return {
        async set(row) { if (m) return saveSetting(m[1], m[2], row); if (s) return saveScen(scenarios().filter((x) => x.id !== s[1]).concat([{ ...row, id: s[1] }])); throw new Error('unsupported'); },
        async update(row) { return this.set(row); },
        async delete() { if (s) return saveScen(scenarios().filter((x) => x.id !== s[1])); throw new Error('unsupported'); }
      };
    },
    collection(path) {
      return { async add(row) { if (/tools\/scenarios$/.test(path)) { const id = 's' + Date.now().toString(36); saveScen(scenarios().concat([{ ...row, id }])); return { id }; } throw new Error('unsupported'); } };
    }
  };
  const user = { id: async () => 'local', isOwner: async () => ROLE === 'admin', canEdit: async () => ROLE === 'admin', can: async () => ROLE === 'admin' };
  window.claude = { use: async (name) => (name === 'db' ? db : name === 'user' ? user : null) };
  window.pmiRole = () => ROLE;

  // ---------- loading ----------
  async function getJSON(u) { const r = await fetch(u, { cache: 'no-cache' }); if (r.status === 401) { location.href = 'login.html'; throw new Error('401'); } if (!r.ok) throw new Error(u + ' ' + r.status); return r.json(); }
  async function getText(u) { const r = await fetch(u, { cache: 'no-cache' }); if (r.status === 401) { location.href = 'login.html'; throw new Error('401'); } if (!r.ok) throw new Error(u + ' ' + r.status); return r.text(); }
  async function load() {
    try { const me = await getJSON('api/me'); ROLE = me.role === 'admin' ? 'admin' : 'user'; } catch (e) { ROLE = 'user'; }
    document.body.classList.toggle('role-admin', ROLE === 'admin');
    document.body.classList.toggle('role-user', ROLE !== 'admin');
    document.querySelectorAll('[data-role-label]').forEach((n) => { n.textContent = ROLE === 'admin' ? 'Admin' : 'Viewer'; });
    const man = await getJSON('data/manifest.json');
    const sets = await getJSON('data/settings.json');
    const toRows = (obj) => Object.entries(obj || {}).map(([id, r]) => ({ ...r, id }));
    DATA.interest = toRows(sets.species_interest); STATUS.interest = 'ok';
    DATA.zones = toRows(sets.active_zones); STATUS.zones = 'ok';
    DATA.my_scenarios = scenarios(); STATUS.my_scenarios = 'ok';
    await Promise.all(man.datasets.map(async (d) => {
      try {
        if (d.format === 'csv') DATA[d.id] = d3.csvParse(await getText('data/' + d.file));
        else DATA[d.id] = await getJSON('data/' + d.file);
        STATUS[d.id] = 'ok';
      } catch (e) { console.error('dataset ' + d.id, e); STATUS[d.id] = 'error'; }
    }));
    document.querySelectorAll('[data-updated]').forEach((n) => { n.textContent = man.updated ? 'Data updated ' + man.updated.replace('T', ' ').slice(0, 16) + ' UTC' : ''; });
    ready = true; document.body.classList.remove('is-loading');
    bump();
    // the #tab in the URL names a section: don't let the browser jump down to it
    const h = location.hash.slice(1); if (h && document.getElementById(h)?.matches('[data-view]')) requestAnimationFrame(() => window.scrollTo(0, 0));
  }

  // redraw when a hidden view becomes visible, and on resize
  const mo = new MutationObserver((list) => { if (list.some((m) => m.attributeName === 'hidden')) schedule(); });
  let rt = null;
  window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(schedule, 150); });
  document.addEventListener('DOMContentLoaded', () => {
    mo.observe(document.body, { attributes: true, subtree: true, attributeFilter: ['hidden'] });
    load();
  });
})();

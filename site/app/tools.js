// ===== Buyer tools: landed-cost calculator, saved scenarios, sourcing matrix =====
(function () {
  const P = window.pmi;
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = window.pmi && pmi.fx ? pmi.fx(text) : text; return n; };
  const get = (id) => { const d = dash.data(id); return d.status === 'ok' ? d.data : []; };
  const val = (id) => { const n = document.getElementById(id); const v = n ? parseFloat(n.value) : NaN; return Number.isFinite(v) ? v : null; };
  const f0 = d3.format(',.0f'), f2 = d3.format(',.2f');

  // ---------- selects from data ----------
  dash.draw('lc-origin', (sel) => {
    const cur = sel.value;
    const lanes = P.lanes ? P.lanes() : [];
    sel.replaceChildren(new Option('Choose origin', ''), ...lanes.map((l) => new Option(l.origin_label, l.origin_key)));
    sel.value = lanes.some((l) => l.origin_key === cur) ? cur : '';
  });
  dash.draw('lc-species', (sel) => {
    const cur = sel.value;
    const sp = P.species ? P.species().slice().sort((a, b) => b.interest - a.interest) : [];
    sel.replaceChildren(new Option('Choose species', ''), ...sp.map((s) => new Option(`${s.label} (interest ${s.interest})`, s.id)));
    sel.value = sp.some((s) => s.id === cur) ? cur : '';
  });

  const species = () => (P.species ? P.species() : []).find((s) => s.id === document.getElementById('lc-species')?.value);
  const latestPrice = () => {
    const s = species(); if (!s || !s.re) return null;
    const u = new Map(get('prices_usd').map((x) => [x.id, x]));
    const rows = get('prices').filter((r) => s.re.test(P.rowText(r)) && (u.get(r.id)?.usd_per_t > 0)).sort((a, b) => (a.date < b.date ? 1 : -1));
    return rows[0] ? { ...rows[0], usd_per_t: u.get(rows[0].id).usd_per_t, conv: u.get(rows[0].id) } : null;
  };
  const fxRow = () => get('logistics').filter((r) => r.series_id === 'fx_usdmyr').sort((a, b) => (a.date < b.date ? 1 : -1))[0] || null;
  const wciRow = () => get('logistics').filter((r) => r.series_id === 'wci_composite').sort((a, b) => (a.date < b.date ? 1 : -1))[0] || null;

  dash.draw('lc-pref', (box) => {
    box.replaceChildren();
    const r = latestPrice();
    if (!species()) { box.append(el('span', null, 'Pick a species to see its latest published price.')); return; }
    if (!r) { box.append(el('span', null, 'No published USD/t price for this species yet.')); return; }
    const v = el('span', null, f0(+r.usd_per_t)); v.dataset.source = 'prices_usd'; v.dataset.field = 'usd_per_t'; v.dataset.where = 'id=' + encodeURIComponent(r.id);
    const b = el('button', 'pmi-linkbtn', 'Use it'); b.type = 'button';
    b.addEventListener('click', () => { const i = document.getElementById('lc-fob'); if (i) { i.value = String(+r.usd_per_t); recalc(); } });
    box.append(el('span', null, `Latest: ${r.market}, ${r.product} (${r.date}) USD `), v, el('span', null, '/t' + (r.conv && r.conv.basis === 'converted' ? ` (from ${r.value} ${r.currency}/${r.unit} at ${r.conv.fx_rate}/USD)` : '') + ' · '), b);
  });
  dash.draw('lc-fxref', (box) => {
    box.replaceChildren();
    const r = fxRow(); if (!r) return;
    const v = el('span', null, String(+r.value)); v.dataset.source = 'logistics'; v.dataset.field = 'value'; v.dataset.where = 'series_id=fx_usdmyr&date=' + r.date;
    const b = el('button', 'pmi-linkbtn', 'Use it'); b.type = 'button';
    b.addEventListener('click', () => { const i = document.getElementById('lc-fx'); if (i) { i.value = String(+r.value); recalc(); } });
    box.append(el('span', null, `Latest ${r.date}: `), v, el('span', null, ' · '), b);
    const i = document.getElementById('lc-fx'); if (i && !i.value && document.activeElement !== i) i.value = String(+r.value);
  });
  dash.draw('lc-wciref', (box) => {
    box.replaceChildren();
    const r = wciRow(); if (!r) return;
    const v = el('span', null, f0(+r.value)); v.dataset.source = 'logistics'; v.dataset.field = 'value'; v.dataset.where = 'series_id=wci_composite&date=' + r.date;
    box.append(el('span', null, `Dry-box benchmark (Drewry WCI, ${r.date}): USD `), v, el('span', null, '/FEU. Reefer rates are usually higher; use your forwarder quote.'));
  });

  function compute() {
    const fob = val('lc-fob'), fr = val('lc-freight') || 0, sur = val('lc-sur') || 0, tons = val('lc-tons'), ins = val('lc-ins') || 0, duty = val('lc-duty') || 0, port = val('lc-port') || 0, fx = val('lc-fx');
    if (fob == null || !tons) return null;
    const freight_t = (fr + sur) / tons;
    const ins_t = (fob + freight_t) * ins / 100;
    const cif = fob + freight_t + ins_t;
    const duty_t = cif * duty / 100;
    const port_t = port / tons;
    const landed = cif + duty_t + port_t;
    return { fob, freight_t, ins_t, duty_t, port_t, cif, landed, fx, myr_kg: fx ? landed * fx / 1000 : null, freight_share: landed ? freight_t / landed * 100 : null, tons };
  }
  P.lcCompute = compute;
  const PARTS = [['fob', 'FOB price'], ['freight_t', 'Freight + surcharges'], ['ins_t', 'Insurance'], ['duty_t', 'Import duty'], ['port_t', 'Port & clearance']];
  function recalc() { dash.draw('lc-out'); }
  document.querySelectorAll('.lc-in').forEach((i) => i.addEventListener('input', recalc));
  document.querySelectorAll('#lc-origin, #lc-species').forEach((s) => s.addEventListener('change', () => { dash.draw('lc-pref'); dash.draw('lc-out'); }));

  dash.draw('lc-out', (box) => {
    box.replaceChildren();
    const c = compute();
    if (!c) { box.append(el('p', 'pmi-empty', 'Enter an FOB price and tonnes per container to see the landed cost.')); return; }
    const big = el('div', 'lc-big');
    const a = el('div'); a.append(el('p', 'pmi-kpi-label', 'Landed cost at ' + (lane0() ? lane0().dest.label : 'destination')), el('p', 'pmi-kpi-value', `USD ${f0(c.landed)}/t`));
    const b = el('div'); b.append(el('p', 'pmi-kpi-label', 'In ringgit'), el('p', 'pmi-kpi-value', c.myr_kg != null ? `RM ${f2(c.myr_kg)}/kg` : '—'));
    const d = el('div'); d.append(el('p', 'pmi-kpi-label', 'Freight share'), el('p', 'pmi-kpi-value', c.freight_share != null ? d3.format('.0f')(c.freight_share) + '%' : '—'));
    big.append(a, b, d); box.append(big);
    // stacked bar
    const W = box.clientWidth || 500, H = 34;
    const parts = PARTS.map(([k, l], i) => ({ k, l, v: Math.max(0, c[k] || 0), col: dash.colors[i % dash.colors.length] })).filter((p) => p.v > 0);
    const x = d3.scaleLinear().domain([0, c.landed || 1]).range([0, W]);
    let acc = 0; parts.forEach((p) => { p.x = acc; acc += p.v; });
    const svg = d3.select(box).append('svg').attr('viewBox', `0 0 ${W} ${H}`).attr('role', 'img').attr('aria-label', 'Landed cost breakdown per tonne');
    const tip = d3.select(box).append('div').attr('class', 'pmi-tip').style('display', 'none');
    svg.selectAll('rect').data(parts).join('rect').attr('x', (p) => x(p.x)).attr('y', 4).attr('height', H - 8).attr('width', (p) => Math.max(1, x(p.v))).style('fill', (p) => p.col)
      .on('mousemove', (e, p) => { const [px, py] = d3.pointer(e, box); tip.style('display', null).style('left', Math.min(px + 12, box.clientWidth - 220) + 'px').style('top', (py - 10) + 'px').text(`${p.l}: USD ${f0(p.v)}/t (${d3.format('.0f')(p.v / c.landed * 100)}%)`); })
      .on('mouseleave', () => tip.style('display', 'none'));
    const lg = el('div', 'pmi-legend'); parts.forEach((p) => { const s = el('span', null, `${p.l} ${f0(p.v)}`); s.style.setProperty('--sw', p.col); lg.appendChild(s); }); box.append(lg);
    // route risk
    const o = document.getElementById('lc-origin')?.value;
    const lane = (P.lanes ? P.lanes() : []).find((l) => l.origin_key === o);
    if (lane) {
      const p = el('p', 'pmi-kpi-sub');
      const badge = el('span', 'pmi-badge', 'route ' + lane.worst); badge.style.color = P.logi.SC(lane.worst); badge.style.borderColor = P.logi.SC(lane.worst);
      const risky = [...lane.ports, ...lane.main.chokes, lane.dest].filter((n) => (P.logi.RANK[n.status] ?? -1) >= 1);
      p.append(badge, el('span', null, ' ' + (risky.length ? 'Constraints: ' + risky.map((n) => `${n.label} (${n.status})`).join(', ') : 'No congestion or chokepoint issue reported on this route.')));
      box.append(p);
    }
  });

  function lane0() { const o = document.getElementById('lc-origin')?.value; return (P.lanes ? P.lanes() : []).find((l) => l.origin_key === o) || null; }
  // ---------- saved scenarios (each reader's own) ----------
  async function saveScenario() {
    const c = compute();
    const msg = document.getElementById('lc-msg');
    if (!c) { if (msg) { msg.hidden = false; msg.textContent = 'Nothing to save yet: enter an FOB price and tonnes.'; } return; }
    const o = document.getElementById('lc-origin'), s = document.getElementById('lc-species'), n = document.getElementById('lc-name');
    const row = {
      name: (n && n.value.trim()) || `${o?.selectedOptions[0]?.text || 'Origin'} ${new Date().toISOString().slice(0, 10)}`,
      origin: o?.value ? o.selectedOptions[0].text : '', destination: P.destObj ? (P.destObj()?.label || '') : '', species: s?.value ? (species()?.label || '') : '',
      fob: c.fob, freight_t: Math.round(c.freight_t * 100) / 100, ins_t: Math.round(c.ins_t * 100) / 100, duty_t: Math.round(c.duty_t * 100) / 100, port_t: Math.round(c.port_t * 100) / 100,
      landed_usd_t: Math.round(c.landed * 100) / 100, landed_myr_kg: c.myr_kg != null ? Math.round(c.myr_kg * 1000) / 1000 : null,
      freight_usd_feu: val('lc-freight') || 0, surcharges_usd: val('lc-sur') || 0, tonnes: c.tons, fx: c.fx, saved_at: new Date().toISOString()
    };
    let ok = true;
    try {
      const [db, user] = await Promise.all([claude.use('db'), claude.use('user')]);
      await db.collection(`data/users/${await user.id()}/tools/scenarios`).add(row);
    } catch (e) { ok = false; }
    if (msg) { msg.hidden = ok; msg.textContent = ok ? '' : 'That scenario was not saved.'; }
  }
  async function deleteScenario(id) {
    try { const [db, user] = await Promise.all([claude.use('db'), claude.use('user')]); await db.doc(`data/users/${await user.id()}/tools/scenarios/${id}`).delete(); }
    catch (e) { const msg = document.getElementById('lc-msg'); if (msg) { msg.hidden = false; msg.textContent = 'That scenario was not deleted.'; } }
  }
  document.querySelectorAll('#lc-save').forEach((b) => b.addEventListener('click', saveScenario));

  dash.draw('sc-rows', (tb) => {
    tb.replaceChildren();
    const d = dash.data('my_scenarios');
    const msg = (t) => { const tr = el('tr'); const td = el('td', 'pmi-empty', t); td.colSpan = 8; tr.appendChild(td); tb.appendChild(tr); };
    if (d.status === 'error') return msg('Your saved scenarios failed to load.');
    if (d.status !== 'ok') return;
    if (!d.data.length) return msg('No saved scenario yet. Fill in the calculator and press "Save scenario".');
    d.data.slice().sort((a, b) => (+a.landed_usd_t) - (+b.landed_usd_t)).forEach((r) => {
      const tr = el('tr'); tr.dataset.key = r.id;
      const del = el('td'); const b = el('button', 'pmi-linkbtn', 'Delete'); b.type = 'button'; b.addEventListener('click', () => deleteScenario(r.id)); del.appendChild(b);
      tr.append(el('td', null, r.name), el('td', null, r.origin), el('td', null, r.species), el('td', 'num', f0(+r.fob)), el('td', 'num', f0(+r.freight_t)), el('td', 'num', f0(+r.landed_usd_t)), el('td', 'num', r.landed_myr_kg != null ? f2(+r.landed_myr_kg) : ''), del);
      tb.appendChild(tr);
    });
  });
  dash.draw('sc-chart', (box) => {
    box.replaceChildren();
    const d = dash.data('my_scenarios');
    if (d.status !== 'ok' || d.data.length < 2) return;
    const rows = d.data.slice().sort((a, b) => (+a.landed_usd_t) - (+b.landed_usd_t));
    const W = box.clientWidth || 500, rowH = 28, m = { t: 4, r: 70, b: 4, l: 150 };
    const H = m.t + m.b + rows.length * rowH;
    const x = d3.scaleLinear().domain([0, d3.max(rows, (r) => +r.landed_usd_t) || 1]).range([0, W - m.l - m.r]);
    const svg = d3.select(box).append('svg').attr('viewBox', `0 0 ${W} ${H}`).attr('role', 'img').attr('aria-label', 'Saved scenarios compared by landed cost per tonne');
    const tip = d3.select(box).append('div').attr('class', 'pmi-tip').style('display', 'none');
    rows.forEach((r, i) => {
      const g = svg.append('g').attr('transform', `translate(0,${m.t + i * rowH})`);
      g.append('text').attr('class', 'fl-lab').attr('x', m.l - 8).attr('y', rowH / 2 + 4).attr('text-anchor', 'end').text(r.name.length > 22 ? r.name.slice(0, 21) + '…' : r.name);
      let acc = 0;
      PARTS.forEach(([k, l], j) => {
        const v = Math.max(0, +r[k] || 0); if (!v) return;
        g.append('rect').attr('x', m.l + x(acc)).attr('y', 5).attr('height', rowH - 10).attr('width', Math.max(1, x(v))).style('fill', dash.colors[j % dash.colors.length])
          .on('mousemove', (e) => { const [px, py] = d3.pointer(e, box); tip.style('display', null).style('left', Math.min(px + 12, box.clientWidth - 220) + 'px').style('top', (py - 10) + 'px').text(`${r.name} · ${l}: USD ${f0(v)}/t`); })
          .on('mouseleave', () => tip.style('display', 'none'));
        acc += v;
      });
      g.append('text').attr('class', 'fl-val').attr('x', m.l + x(acc) + 6).attr('y', rowH / 2 + 4).text(f0(+r.landed_usd_t));
    });
  });

  // ---------- sourcing matrix ----------
  const DOWN = /down|ban|closure|closed|cancel|moratorium|prohibit|sanction/i, UP = /\bup\b|increase|raised|reopen/i;
  P.mxSel = null;
  function matrix() {
    if (!P.mapModel || !P.species) return null;
    const places = P.mapModel().filter((p) => p.kind !== 'home');
    const sp = P.species().filter((s) => s.interest >= P.minInterest() && s.re).sort((a, b) => b.interest - a.interest);
    const lanes = P.lanes ? P.lanes() : [];
    const cells = [];
    sp.forEach((s) => places.forEach((p) => {
      const m = (r) => s.re.test(P.rowText(r));
      const ev = p.events.filter(m), st = p.stocks.filter(m), op = p.opps.filter(m), ld = p.landings.filter(m), pr = p.prices.filter(m);
      const n = ev.length + st.length + op.length + ld.length + pr.length;
      if (!n) return;
      let down = 0, up = 0;
      ev.forEach((e) => { if (DOWN.test(e.type + ' ' + e.supply_effect)) down++; else if (UP.test(e.supply_effect)) up++; });
      st.forEach((x) => { if (x.chg != null) { if (x.chg < -5) down++; else if (x.chg > 5) up++; } });
      op.forEach((o) => { if (o.action === 'Avoid') down++; else if (o.action === 'Buy' || o.action === 'Sell') up++; });
      const best = op.find((o) => o.action === 'Buy') || op.find((o) => o.action === 'Explore') || op[0] || null;
      cells.push({ s, p, ev, st, op, ld, pr, n, sig: down > up ? 'down' : up > down ? 'up' : 'watch', best });
    }));
    const cols = places.filter((p) => cells.some((c) => c.p.key === p.key)).map((p) => ({ ...p, lane: lanes.find((l) => l.origin_key === p.key) }));
    const rows = sp.filter((s) => cells.some((c) => c.s.id === s.id));
    return { cells, cols, rows };
  }
  const SIG = { down: 'var(--color-bad)', up: 'var(--color-ok)', watch: 'var(--color-warn)' };
  dash.draw('mx-grid', (box) => {
    box.replaceChildren();
    const ready = ['events', 'quotas', 'opportunities', 'interest', 'places'].every((id) => dash.data(id).status === 'ok');
    if (!ready) { box.textContent = '—'; return; }
    const M = matrix(); if (!M || !M.cells.length) { box.append(el('p', 'pmi-empty', 'Nothing to show at this interest level.')); return; }
    const t = el('table', 'mx-table');
    const thead = el('thead'), hr = el('tr'); hr.append(el('th', 'mx-corner', 'Species ↓ / origin →'));
    M.cols.forEach((c) => { const th = el('th', 'mx-col'); const sp = el('span', null, c.label); th.append(sp); if (c.lane) { const dot = el('span', 'pmi-dot'); dot.style.background = P.logi.SC(c.lane.worst); dot.title = 'Route ' + c.lane.worst; th.append(dot); } hr.appendChild(th); });
    thead.appendChild(hr); t.appendChild(thead);
    const tb = el('tbody');
    M.rows.forEach((s) => {
      const tr = el('tr'); const th = el('th', 'mx-row'); th.append(el('span', null, s.label), el('span', 'mx-int', String(s.interest))); tr.appendChild(th);
      M.cols.forEach((p) => {
        const c = M.cells.find((x) => x.s.id === s.id && x.p.key === p.key);
        const td = el('td', 'mx-cell');
        if (c) {
          const b = el('button', 'mx-btn' + (P.mxSel === s.id + '|' + p.key ? ' is-sel' : '')); b.type = 'button';
          b.style.background = `color-mix(in srgb, ${SIG[c.sig]} ${Math.min(85, 25 + c.n * 8)}%, transparent)`;
          b.textContent = c.best ? c.best.action : String(c.n);
          b.setAttribute('aria-label', `${s.label} from ${p.label}: ${c.sig}, ${c.n} items`);
          b.addEventListener('click', () => { P.mxSel = s.id + '|' + p.key; dash.draw('mx-grid'); dash.draw('mx-detail'); });
          td.appendChild(b);
        }
        tr.appendChild(td);
      });
      tb.appendChild(tr);
    });
    t.appendChild(tb);
    const wrap = el('div', 'pmi-tablewrap'); wrap.appendChild(t); box.appendChild(wrap);
  });
  dash.draw('mx-detail', (box) => {
    box.replaceChildren();
    if (!P.mxSel) { box.append(el('p', 'pmi-d-sub', 'Click a cell to see the quotas, events, opportunities, landings and prices behind it.')); return; }
    const M = matrix(); if (!M) return;
    const [sid, pk] = P.mxSel.split('|');
    const c = M.cells.find((x) => x.s.id === sid && x.p.key === pk); if (!c) return;
    box.append(el('h3', 'pmi-d-title', `${c.s.label} — ${c.p.label}`));
    const sec = (title, items, fmt) => { if (!items.length) return; box.append(el('p', 'pmi-d-h', title)); items.forEach((r) => { const it = el('div', 'pmi-d-item'); const [a, b, url, src] = fmt(r); it.append(el('p', null, pmi.fx(a, r))); if (b) it.append(el('p', 'pmi-d-sub', pmi.fx(b, r))); if (src) { const s = el('span', 'pmi-d-src'); P.link(s, src, url); it.append(s); } box.append(it); }); };
    sec('Opportunities', c.op, (o) => [`${o.action}: ${o.signal}`, o.rationale, null, null]);
    sec('Quotas', c.st, (q) => [`${q.stock}: ${f0(q.value)} t in ${q.year}` + (q.chg != null ? ` (${P.pct(q.chg)} vs ${q.prevYear})` : ''), null, q.url, q.source]);
    sec('Events', c.ev, (e) => [`${e.date} · ${e.headline}`, e.supply_effect, e.url, e.source]);
    sec('Landings', c.ld, (l) => [`${l.period}: ${f0(+l.value_t)} t (${l.scope})`, l.note, l.url, l.source]);
    sec('Prices', c.pr, (r) => [`${r.date} · ${r.market}: ${r.value} ${r.currency}/${r.unit}${P.usdText ? P.usdText(r) : ''}`, r.note, r.url, r.source]);
  });
})();

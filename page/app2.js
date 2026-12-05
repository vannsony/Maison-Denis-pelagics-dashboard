// ===== Species interest, world map, tabs (loaded after the main script) =====
(function () {
  const P = window.pmi;
  const baseInRegion = P.inRegion;
  P.inRegionOnly = baseInRegion;

  // ---------- species interest ----------
  P.species = () => {
    const d = dash.data('interest');
    if (d.status !== 'ok') return [];
    return d.data.map((r) => {
      let re = null;
      try { re = new RegExp(r.keywords, 'i'); } catch (e) { re = null; }
      return { ...r, interest: Math.max(1, Math.min(10, +r.interest || 5)), re };
    }).sort((a, b) => (+a.order || 0) - (+b.order || 0));
  };
  P.rowText = (r) => [r.species, r.stock, r.headline, r.product, r.signal, r.series].filter(Boolean).join(' ');
  P.interestOf = (r) => {
    const t = P.rowText(r);
    const m = P.species().filter((s) => s.re && s.re.test(t));
    return m.length ? Math.max(...m.map((s) => s.interest)) : 5;
  };
  P.minInterest = () => +(dash.params().minInterest || 1);
  P.inRegion = (r) => baseInRegion(r) && P.interestOf(r) >= P.minInterest();
  P.usdOf = (r) => { const u = dash.data('prices_usd'); return u.status === 'ok' ? u.data.find((x) => x.id === r.id) : null; };
  P.usdText = (r) => {
    const x = P.usdOf(r); if (!x || x.usd_value == null) return '';
    if ((r.currency || '').toUpperCase() === 'USD') return x.usd_per_t != null && r.unit !== 't' ? ` (USD ${d3.format(',.0f')(x.usd_per_t)}/t)` : '';
    const per = x.usd_per_t != null ? `USD ${d3.format(',.0f')(x.usd_per_t)}/t` : `USD ${d3.format(',.2~f')(x.usd_value)}/${r.unit}`;
    return ` ≈ ${per}` + (x.fx_date ? ` at ${x.fx_rate} ${r.currency}/USD (${x.fx_date})` : ' (as published)');
  };

  // ---------- tabs ----------
  const tabs = ['cockpit', 'map', 'history', 'dash', 'prices', 'logistics', 'fleets', 'demand', 'sustain', 'manage', 'tools', 'interest'];
  function showTab(t) {
    if (!tabs.includes(t)) t = 'cockpit';
    document.querySelectorAll('[data-view]').forEach((s) => { s.hidden = s.getAttribute('data-view') !== t; });
    document.querySelectorAll('.pmi-tab').forEach((b) => b.setAttribute('aria-selected', String(b.getAttribute('data-tab') === t)));
    dash.setLink(t);
  }
  document.querySelectorAll('.pmi-tab').forEach((b) => b.addEventListener('click', () => showTab(b.getAttribute('data-tab'))));
  showTab((location.hash || '').replace('#', '') || 'cockpit');
  window.addEventListener('beforeprint', () => document.querySelectorAll('[data-view]').forEach((s) => { s.hidden = false; }));
  window.addEventListener('afterprint', () => showTab((location.hash || '').replace('#', '') || 'cockpit'));

  // ---------- min interest control (static options) ----------
  document.querySelectorAll('#pmi-mininterest').forEach((sel) => {
    sel.value = String(P.minInterest());
    sel.addEventListener('change', () => { dash.setParams({ minInterest: sel.value === '1' ? null : Number(sel.value) }); P.redrawAll(); });
  });

  // ---------- map model ----------
  const DOWN = /down|ban|closure|closed|cancel|moratorium|prohibit/i;
  const UP = /\bup\b|increase|raised|reopen/i;
  P.mapSel = null;

  P.places = () => {
    const d = dash.data('places');
    if (d.status !== 'ok') return [];
    const sp = (v) => (v || '').split(';').map((x) => x.trim()).filter(Boolean);
    return d.data.map((r) => ({ ...r, lat: +r.lat, lon: +r.lon, stocks: sp(r.stock_ids), match: sp(r.match), kw: sp(r.keywords) }));
  };
  const starts = (txt, list) => !!txt && list.some((m) => txt.toLowerCase().startsWith(m.toLowerCase()));

  P.placeForOpp = (o, places) => {
    const t = (o.species + ' ' + o.signal + ' ' + o.product).toLowerCase();
    const hit = places.find((p) => p.kind !== 'home' && p.kw.some((k) => t.includes(k.toLowerCase())));
    if (hit) return hit;
    return places.find((p) => p.anchor_for === o.region) || places.find((p) => p.kind === 'home');
  };

  P.mapModel = () => {
    const places = P.places();
    const get = (id) => { const d = dash.data(id); return d.status === 'ok' ? d.data : []; };
    const T = P.asOfKey && P.asOfKey(); const Y = T ? P.asOfYear() : null;
    const ev = get('events').filter((e) => (T ? P.inWindow(e.date, 12) : e.status === 'active') && P.interestOf(e) >= P.minInterest());
    const qs = get('quotas').filter((q) => (!T || +q.year <= Y) && P.interestOf(q) >= P.minInterest());
    const ld = get('landings').filter((r) => (!T || +r.year <= Y) && P.interestOf(r) >= P.minInterest());
    const pr = get('prices').filter((r) => (!T || P.inWindow(r.date, 12)) && P.interestOf(r) >= P.minInterest());
    const op = T ? [] : get('opportunities').filter((o) => P.interestOf(o) >= P.minInterest());
    const out = places.map((p) => {
      const isHome = p.kind === 'home';
      const events = isHome ? [] : ev.filter((e) => starts(e.country, p.match)).sort((a, b) => (a.date < b.date ? 1 : -1));
      const landings = isHome ? [] : ld.filter((r) => starts(r.country, p.match)).sort((a, b) => (+b.year - +a.year));
      const prices = isHome ? [] : pr.filter((r) => starts(r.market, p.match)).sort((a, b) => (a.date < b.date ? 1 : -1));
      const stocks = p.stocks.map((sid) => {
        const rows = qs.filter((q) => q.stock_id === sid && /Agreed TAC|Season quota/.test(q.kind));
        if (!rows.length) return null;
        const byYear = d3.rollups(rows, (v) => d3.sum(v, (q) => +q.value_t || 0), (q) => +q.year).sort((a, b) => a[0] - b[0]);
        const last = byYear[byYear.length - 1], prev = byYear[byYear.length - 2];
        const chg = prev && prev[1] ? (last[1] / prev[1] - 1) * 100 : null;
        const any = qs.find((q) => q.stock_id === sid);
        return { stock_id: sid, stock: any.stock, species: any.species, year: last[0], value: last[1], prevYear: prev ? prev[0] : null, prev: prev ? prev[1] : null, chg, url: any.url, source: any.source };
      }).filter(Boolean);
      return { ...p, events, landings, prices, stocks, opps: [] };
    });
    op.forEach((o) => { const p = P.placeForOpp(o, out); if (p) p.opps.push(o); });
    out.forEach((p) => {
      let down = 0, up = 0, ban = false;
      p.events.forEach((e) => { const t = e.type + ' ' + e.supply_effect; if (DOWN.test(t)) down++; else if (UP.test(e.supply_effect)) up++; if (/ban|closure|closed|cancel|moratorium/i.test(e.type)) ban = true; });
      p.stocks.forEach((s) => { if (s.chg != null) { if (s.chg < -5) down++; else if (s.chg > 5) up++; } if (s.value === 0) ban = true; });
      p.opps.forEach((o) => { if (o.action === 'Avoid') down++; else if (o.action === 'Buy' || o.action === 'Sell') up++; });
      p.down = down; p.up = up; p.ban = ban;
      p.signal = p.kind === 'home' ? 'home' : down > up ? 'down' : up > down ? 'up' : 'watch';
      p.count = p.events.length + p.stocks.length + p.opps.length + p.landings.length + p.prices.length;
      const all = [...p.events, ...p.stocks, ...p.opps, ...p.landings];
      p.interest = all.length ? Math.max(...all.map(P.interestOf)) : 0;
      p.visible = p.kind === 'home' || (p.count > 0 && P.inRegionOnly(p));
    });
    return out;
  };
  const SIGCOL = { down: 'var(--color-bad)', up: 'var(--color-ok)', watch: 'var(--color-warn)' };
  const SIGTXT = { down: 'Supply risk', up: 'Supply opening', watch: 'Mixed / watch', home: 'Your cannery' };

  // ---------- world map ----------
  dash.draw('worldmap', {
    mount(el) {
      el.replaceChildren();
      const svg = d3.select(el).append('svg').attr('role', 'img').attr('aria-label', 'World map of small pelagic supply signals, quotas and opportunities by country');
      const g = svg.append('g');
      const layers = {};
      ['sphere', 'grat', 'land', 'arcs', 'fleet', 'pulses', 'marks', 'logi', 'labels'].forEach((k) => { layers[k] = g.append('g').attr('class', 'pmi-l-' + k); });
      const tip = d3.select(el).append('div').attr('class', 'pmi-tip').style('display', 'none');
      const made = { svg, g, layers, tip, k: 1, region: null, W: 0 };
      made.zoom = d3.zoom().scaleExtent([1, 14]).on('zoom', (e) => { g.attr('transform', e.transform); made.k = e.transform.k; rescale(made); });
      svg.call(made.zoom).on('dblclick.zoom', null);
      svg.on('click', (e) => { if (e.target === svg.node() || e.target.classList.contains('pmi-ocean')) { P.mapSel = null; dash.draw('mapdetail'); dash.draw('worldmap'); } });
      P.mapZoom = (f) => svg.transition().duration(350).call(made.zoom.scaleBy, f);
      P.mapReset = () => svg.transition().duration(500).call(made.zoom.transform, d3.zoomIdentity);
      return made;
    },
    update(el, made) {
      const w = dash.data('world');
      if (w.status !== 'ok' || !w.data || !w.data.features) { made.svg.attr('viewBox', '0 0 10 10'); return; }
      const W = el.clientWidth || 900, H = Math.round(Math.max(340, Math.min(W * 0.52, 620)));
      made.W = W; made.H = H;
      made.svg.attr('viewBox', `0 0 ${W} ${H}`);
      const proj = d3.geoNaturalEarth1().rotate([-130, 0]).fitExtent([[6, 6], [W - 6, H - 6]], { type: 'Sphere' });
      const path = d3.geoPath(proj);
      made.proj = proj;
      const model = P.mapModel();
      const tracked = new Set(model.filter((p) => p.visible && p.iso_name).map((p) => p.iso_name));
      const L = made.layers;
      L.sphere.selectAll('path').data([1]).join('path').attr('class', 'pmi-ocean').attr('d', path({ type: 'Sphere' }));
      L.grat.selectAll('path').data([d3.geoGraticule10()]).join('path').attr('class', 'pmi-grat').attr('d', path);
      L.land.selectAll('path').data(w.data.features, (f) => f.id).join('path')
        .attr('class', (f) => 'pmi-country' + (tracked.has(f.properties.name) ? ' is-tracked' : '') + (P.mapSel && model.find((p) => p.key === P.mapSel && p.iso_name === f.properties.name) ? ' is-sel' : ''))
        .attr('d', path)
        .on('click', (e, f) => { const p = model.find((x) => x.visible && x.iso_name === f.properties.name); if (p) { e.stopPropagation(); select(p.key); } })
        .on('mousemove', (e, f) => { if (!tracked.has(f.properties.name)) return showTip(made, el, e, f.properties.name); const p = model.find((x) => x.iso_name === f.properties.name); tipFor(made, el, e, p); })
        .on('mouseleave', () => made.tip.style('display', 'none'));
      const vis = model.filter((p) => p.visible);
      const home = model.find((p) => p.kind === 'home');
      // shipping routes: origin loading ports -> chokepoints -> chosen receiving port (drawn by logistics.js)
      if (P.drawRoutes) P.drawRoutes(made, proj, el, vis, { tip: (e, t) => showTip(made, el, e, t), hide: () => made.tip.style('display', 'none'), select, interest: (k) => { const p = model.find((x) => x.key === k); return p ? p.interest : 0; } });
      const showEv = document.querySelector('#pmi-layer-signals')?.checked !== false;
      const pts = vis.filter((p) => p.kind === 'home' || showEv);
      const r = (p) => p.kind === 'home' ? 7 : 4 + Math.sqrt(p.count) * 2.2 + p.interest * 0.35;
      L.pulses.selectAll('circle').data(pts.filter((p) => p.ban), (p) => p.key).join('circle')
        .attr('class', 'pmi-pulse').attr('cx', (p) => proj([p.lon, p.lat])[0]).attr('cy', (p) => proj([p.lon, p.lat])[1])
        .attr('data-r', r).style('stroke', 'var(--color-bad)');
      L.marks.selectAll('g.pmi-mk').data(pts, (p) => p.key).join((enter) => { const gg = enter.append('g').attr('class', 'pmi-mk'); gg.append('circle'); return gg; })
        .attr('transform', (p) => `translate(${proj([p.lon, p.lat])})`)
        .classed('is-sel', (p) => p.key === P.mapSel)
        .each(function (p) {
          d3.select(this).select('circle').attr('data-r', r(p))
            .style('fill', p.kind === 'home' ? dash.colors[0] : SIGCOL[p.signal])
            .attr('class', p.kind === 'home' ? 'pmi-home' : '');
        })
        .on('mousemove', (e, p) => tipFor(made, el, e, p))
        .on('mouseleave', () => made.tip.style('display', 'none'))
        .on('click', (e, p) => { e.stopPropagation(); select(p.key); });
      L.labels.selectAll('text').data(pts, (p) => p.key).join('text')
        .attr('class', 'pmi-maplabel').attr('x', (p) => proj([p.lon, p.lat])[0]).attr('y', (p) => proj([p.lon, p.lat])[1])
        .attr('data-r', r).text((p) => p.label);
      if (P.drawLogiLayer) P.drawLogiLayer(made, proj, el);
      if (P.drawFleetLayer) P.drawFleetLayer(made, proj, el);
      rescale(made);
      // zoom to region when the region filter changes
      const reg = P.region();
      if (made.region !== reg) {
        made.region = reg;
        const inReg = model.filter((p) => p.visible && p.kind !== 'home' && (!reg || p.region === reg));
        if (reg && inReg.length) {
          const xy = inReg.map((p) => proj([p.lon, p.lat]));
          const [x0, x1] = d3.extent(xy, (d) => d[0]), [y0, y1] = d3.extent(xy, (d) => d[1]);
          const k = Math.max(1, Math.min(6, 0.6 / Math.max((x1 - x0 + 80) / W, (y1 - y0 + 80) / H)));
          made.svg.transition().duration(750).call(made.zoom.transform, d3.zoomIdentity.translate(W / 2, H / 2).scale(k).translate(-(x0 + x1) / 2, -(y0 + y1) / 2));
        } else if (!reg) made.svg.transition().duration(600).call(made.zoom.transform, d3.zoomIdentity);
      }
    }
  });

  function rescale(made) {
    const k = made.k || 1;
    made.layers.marks.selectAll('circle').attr('r', function () { return (+this.getAttribute('data-r') || 5) / Math.sqrt(k); }).attr('stroke-width', 1.5 / k);
    made.layers.pulses.selectAll('circle').attr('r', function () { return (+this.getAttribute('data-r') || 5) / Math.sqrt(k); }).attr('stroke-width', 2 / k);
    made.layers.arcs.selectAll('path').attr('stroke-width', function () { return (+this.getAttribute('data-w') || 1.5) / k; });
    made.layers.labels.selectAll('text').style('font-size', `${11 / k}px`)
      .attr('dx', function () { return ((+this.getAttribute('data-r') || 5) / Math.sqrt(k)) + 3 / k; }).attr('dy', `${4 / k}`)
      .style('display', k >= 1.8 ? null : 'none');
    made.layers.grat.selectAll('path').attr('stroke-width', 0.5 / k);
    made.layers.land.selectAll('path').attr('stroke-width', 0.5 / k);
    if (P.logiRescale) P.logiRescale(made);
    if (P.fleetRescale) P.fleetRescale(made);
  }
  function showTip(made, el, e, text) {
    const [x, y] = d3.pointer(e, el);
    made.tip.style('display', null).style('left', Math.max(4, Math.min(x + 14, el.clientWidth - 280)) + 'px').style('top', (y + 14) + 'px').text(window.pmi && pmi.fx ? pmi.fx(text) : text);
  }
  function tipFor(made, el, e, p) {
    if (!p) return;
    const top = p.events[0] ? ' · ' + p.events[0].headline : (p.opps[0] ? ' · ' + p.opps[0].signal : '');
    showTip(made, el, e, p.kind === 'home' ? `${p.label} — your cannery` : `${p.label}: ${SIGTXT[p.signal]} · ${p.events.length} events, ${p.stocks.length} quotas, ${p.opps.length} opportunities${top}`);
  }
  function select(key) { P.mapSel = key; dash.draw('mapdetail'); dash.draw('worldmap'); }
  P.mapSelect = select;

  document.querySelectorAll('[data-mapzoom]').forEach((b) => b.addEventListener('click', () => {
    const v = b.getAttribute('data-mapzoom');
    if (v === 'reset') { P.mapReset && P.mapReset(); } else { P.mapZoom && P.mapZoom(+v); }
  }));
  document.querySelectorAll('.pmi-layer').forEach((c) => c.addEventListener('change', () => dash.draw('worldmap')));

  // ---------- detail panel ----------
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = window.pmi && pmi.fx ? pmi.fx(text) : text; return n; };
  const mark = (n, src, field, id) => { n.dataset.source = src; n.dataset.field = field; n.dataset.where = 'id=' + encodeURIComponent(id); return n; };
  const fmtT = (v) => d3.format(',.0f')(v);

  dash.draw('mapdetail', (box) => {
    box.replaceChildren();
    const model = P.mapModel();
    if (!model.length) { box.textContent = '—'; return; }
    const sel = model.find((p) => p.key === P.mapSel);
    if (!sel) {
      box.append(el('h3', 'pmi-d-title', 'Hotspots'), el('p', 'pmi-d-sub', 'Click a point on the map or a row below. Sorted by your interest, then by number of signals.'));
      const list = el('div', 'pmi-d-list');
      model.filter((p) => p.visible && p.kind !== 'home').sort((a, b) => (b.interest - a.interest) || (b.count - a.count)).forEach((p) => {
        const row = el('button', 'pmi-d-row'); row.type = 'button';
        const dot = el('span', 'pmi-dot'); dot.style.background = SIGCOL[p.signal];
        row.append(dot, el('span', 'pmi-d-name', p.label), el('span', 'pmi-d-meta', `${SIGTXT[p.signal]} · ${p.count} signals · interest ${p.interest || '—'}`));
        row.addEventListener('click', () => select(p.key));
        list.appendChild(row);
      });
      if (!list.children.length) list.appendChild(el('p', 'pmi-d-sub', 'No active hotspot for this region at your interest level. Choose "All regions" or lower the interest filter.'));
      box.appendChild(list);
      return;
    }
    const head = el('div', 'pmi-d-head');
    const back = el('button', 'pmi-d-back', '← All hotspots'); back.type = 'button'; back.addEventListener('click', () => select(null));
    const badge = el('span', 'pmi-badge', SIGTXT[sel.signal]); badge.style.borderColor = SIGCOL[sel.signal] || dash.colors[0]; badge.style.color = SIGCOL[sel.signal] || dash.colors[0];
    head.append(back, el('h3', 'pmi-d-title', sel.label), badge);
    box.appendChild(head);
    const section = (title, items, render) => {
      if (!items.length) return;
      box.appendChild(el('h4', 'pmi-d-h', `${title} (${items.length})`));
      items.forEach((it) => box.appendChild(render(it)));
    };
    const link = (parent, text, url) => { const s = el('span', 'pmi-d-src'); P.link(s, text, url); parent.appendChild(s); };
    section('Opportunities', sel.opps.sort((a, b) => P.interestOf(b) - P.interestOf(a)), (o) => {
      const c = el('div', 'pmi-d-item');
      const t = el('span', 'pmi-tag', o.action); t.dataset.a = o.action; mark(t, 'opportunities', 'action', o.id);
      c.append(t, mark(el('b', null, pmi.fx(`${o.species}: ${o.signal}`, o)), 'opportunities', 'signal', o.id), mark(el('p', null, pmi.fx(o.rationale, o)), 'opportunities', 'rationale', o.id), el('p', 'pmi-d-sub', `${o.horizon} · confidence ${o.confidence} · interest ${P.interestOf(o)}`));
      return c;
    });
    if (sel.kind === 'home') {
      const glob = (dash.data('opportunities').data || []).filter((o) => o.region === 'Global');
      section('By-product / global calls', glob, (o) => { const c = el('div', 'pmi-d-item'); c.append(el('b', null, pmi.fx(`${o.action} · ${o.species}: ${o.signal}`, o)), el('p', null, pmi.fx(o.rationale, o))); return c; });
    }
    section('Quotas (latest vs previous)', sel.stocks, (s) => {
      const c = el('div', 'pmi-d-item');
      const chg = s.chg == null ? '' : ` (${s.chg > 0 ? '+' : ''}${d3.format('.0f')(s.chg)}% vs ${s.prevYear}: ${fmtT(s.prev)} t)`;
      c.append(el('b', null, s.stock), el('p', null, `${s.year}: ${fmtT(s.value)} t${chg}`));
      link(c, s.source, s.url);
      return c;
    });
    section('Active events', sel.events, (e) => {
      const c = el('div', 'pmi-d-item');
      c.append(el('span', 'pmi-d-sub', `${e.date} · ${e.type} · ${e.supply_effect}`), mark(el('p', null, pmi.fx(e.headline, e)), 'events', 'headline', e.id));
      link(c, e.source, e.url);
      return c;
    });
    section('Landings', sel.landings, (r) => {
      const c = el('div', 'pmi-d-item');
      c.append(el('b', null, `${r.period} · ${r.species}`), mark(el('p', null, pmi.fx(`${fmtT(+r.value_t)} t — ${r.note || r.scope}`, r)), 'landings', 'value_t', r.id));
      link(c, r.source, r.url);
      return c;
    });
    section('Prices', sel.prices, (r) => {
      const c = el('div', 'pmi-d-item');
      c.append(el('b', null, `${r.date} · ${r.species} ${r.product} ${r.size_grade || ''}`), mark(el('p', null, `${r.value} ${r.currency}/${r.unit}${P.usdText ? P.usdText(r) : ''}`), 'prices', 'value', r.id));
      link(c, r.source, r.url);
      return c;
    });
    if (sel.count === 0 && sel.kind !== 'home') box.appendChild(el('p', 'pmi-d-sub', 'Nothing active here at your interest level.'));
  });

  // ---------- ticker of latest events ----------
  dash.draw('mapticker', (box) => {
    box.replaceChildren();
    const d = dash.data('events');
    if (d.status !== 'ok') { box.textContent = '—'; return; }
    const places = P.places();
    d.data.filter((e) => P.inRegion(e)).sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 6).forEach((e) => {
      const b = el('button', 'pmi-chip'); b.type = 'button';
      const dot = el('span', 'pmi-dot'); dot.style.background = DOWN.test(e.type + ' ' + e.supply_effect) ? 'var(--color-bad)' : UP.test(e.supply_effect) ? 'var(--color-ok)' : 'var(--color-warn)';
      b.append(dot, el('span', 'pmi-chip-date', d3.utcFormat('%-d %b')(new Date(e.date))), el('span', null, pmi.fx(`${e.country}: ${e.headline}`, e)));
      const p = places.find((x) => starts(e.country, x.match));
      b.addEventListener('click', () => { if (p) select(p.key); });
      box.appendChild(b);
    });
  });

  // ---------- species interest settings ----------
  dash.draw('interestrows', (tb) => {
    tb.replaceChildren();
    const d = dash.data('interest');
    if (d.status === 'error') { const tr = el('tr'); const td = el('td', 'pmi-empty', 'Failed to load.'); td.colSpan = 5; tr.appendChild(td); tb.appendChild(tr); return; }
    if (d.status !== 'ok') return;
    P.species().forEach((s) => {
      const tr = el('tr'); tr.dataset.key = s.id;
      const tdL = el('td', null, s.label), tdS = el('td', 'pmi-sci', s.scientific || ''), tdG = el('td', null, s.group || '');
      const tdR = el('td', 'pmi-range');
      const inp = document.createElement('input'); inp.type = 'range'; inp.min = '1'; inp.max = '10'; inp.step = '1'; inp.value = String(s.interest);
      inp.setAttribute('aria-label', `Interest in ${s.label}`);
      const out = el('output', 'pmi-int', String(s.interest));
      out.style.background = `color-mix(in srgb, ${dash.colors[0]} ${s.interest * 9}%, transparent)`;
      inp.addEventListener('input', () => { out.textContent = inp.value; });
      inp.addEventListener('change', () => saveInterest(s, +inp.value));
      tdR.append(inp);
      const tdV = el('td', 'num'); tdV.appendChild(out);
      tr.append(tdL, tdS, tdG, tdR, tdV);
      tb.appendChild(tr);
    });
  });
  async function saveInterest(s, v) {
    let ok = true;
    try {
      const db = await claude.use('db');
      const row = { key: s.key || s.id, label: s.label, scientific: s.scientific || '', group: s.group || '', keywords: s.keywords || '', order: +s.order || 0, interest: v };
      await db.doc(`data/team/species_interest/${s.id}`).set(row);
    } catch (e) { ok = false; }
    document.querySelectorAll('#pmi-unsaved').forEach((p) => { p.hidden = ok; });
  }
})();

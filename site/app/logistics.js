// ===== Ocean logistics stress: calcs, cards, route map, trends, tables =====
dash.calc('logi_stress', {
  title: 'Logistics stress by indicator',
  description: 'For each logistics series: latest value, value about a year earlier, change, and where the latest value sits between the lowest and highest values held (0 = calmest, 100 = most stressed). Falling transits through Suez, Bab el-Mandeb, Hormuz, Panama and Malacca count as stress. Composite = average of WCI, GSCPI and the six chokepoints.',
  inputs: ['logistics'],
  fn: (logistics) => {
    const inverted = ['transits_suez', 'transits_babelmandeb', 'transits_hormuz', 'transits_panama', 'transits_malacca'];
    const noStress = ['fx_usdmyr'];
    const composite = ['wci_composite', 'gscpi', 'transits_suez', 'transits_babelmandeb', 'transits_hormuz', 'transits_panama', 'transits_cape', 'transits_malacca'];
    const bySeries = {};
    logistics.forEach((r) => { const v = parseFloat(r.value); if (Number.isFinite(v)) (bySeries[r.series_id] = bySeries[r.series_id] || []).push({ ...r, v, t: Date.parse(r.date) }); });
    const out = [];
    Object.entries(bySeries).forEach(([sid, rows]) => {
      rows.sort((a, b) => a.t - b.t);
      const last = rows[rows.length - 1];
      const target = last.t - 365 * 86400000;
      const cand = rows.filter((r) => Math.abs(r.t - target) <= 45 * 86400000);
      const ago = cand.length ? cand.reduce((a, b) => (Math.abs(a.t - target) <= Math.abs(b.t - target) ? a : b)) : null;
      const vs = rows.map((r) => r.v), lo = Math.min(...vs), hi = Math.max(...vs);
      let stress = null;
      if (!noStress.includes(sid) && rows.length >= 3 && hi > lo) {
        let p = (last.v - lo) / (hi - lo);
        if (inverted.includes(sid)) p = 1 - p;
        stress = Math.round(p * 100);
      }
      out.push({ series_id: sid, label: last.label, family: last.family, unit: last.unit, latest: last.v, latest_date: last.date, year_ago: ago ? ago.v : null, yoy_pct: ago && ago.v > 0 && last.unit !== 'std dev' ? Math.round((last.v / ago.v - 1) * 1000) / 10 : null, low: lo, high: hi, points: rows.length, stress, inverted: inverted.includes(sid) });
    });
    const parts = out.filter((r) => composite.includes(r.series_id) && r.stress != null);
    out.push({ series_id: 'composite', label: 'Composite logistics stress', family: 'Composite', unit: 'score', latest: null, latest_date: null, year_ago: null, yoy_pct: null, low: 0, high: 100, points: parts.length, stress: parts.length ? Math.round(parts.reduce((s, r) => s + r.stress, 0) / parts.length) : null, inverted: false });
    return out;
  }
});

(function () {
  const P = window.pmi;
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = window.pmi && pmi.fx ? pmi.fx(text) : text; return n; };
  const mark = (n, src, field, where) => { n.dataset.source = src; n.dataset.field = field; n.dataset.where = where; return n; };
  const STC = { disrupted: 'var(--color-bad)', congested: 'var(--color-bad)', watch: 'var(--color-warn)', strained: 'var(--color-warn)', normal: 'var(--color-ok)', 'no report': 'var(--cds-chart-muted)' };
  const RANK = { 'no report': -1, normal: 0, watch: 1, strained: 1, disrupted: 2, congested: 2 };
  const stressCol = (s) => s == null ? 'var(--cds-chart-muted)' : s >= 60 ? 'var(--color-bad)' : s >= 35 ? 'var(--color-warn)' : 'var(--color-ok)';
  const fmtV = (v, unit) => v == null ? '—' : unit === 'std dev' ? d3.format('+.2f')(v) : unit === 'MYR per USD' ? d3.format('.3f')(v) : Math.abs(v) < 100 ? d3.format(',.1f')(v) : d3.format(',.0f')(v);
  const get = (id) => { const d = dash.data(id); return d.status === 'ok' ? d.data : []; };
  const stressRow = (sid) => get('logi_stress').find((r) => r.series_id === sid);
  P.logi = { STC, RANK, stressRow, SC: (s) => STC[s] || 'var(--cds-chart-muted)' };

  // ---------- headline ----------
  const comp = () => { const d = dash.data('logi_stress'); return d.status === 'ok' ? d.data.find((r) => r.series_id === 'composite') : null; };
  dash.draw('lg-score', (n) => { const c = comp(); n.textContent = c && c.stress != null ? String(c.stress) : '—'; n.style.color = c ? stressCol(c.stress) : ''; if (dash.data('logi_stress').status !== 'loading') n.classList.remove('dash-skeleton'); });
  dash.draw('lg-level', (n) => { const c = comp(); n.textContent = !c || c.stress == null ? '—' : c.stress >= 60 ? 'high' : c.stress >= 35 ? 'elevated' : 'low'; });

  // ---------- indicator cards with sparklines ----------
  const CARDS = ['wci_composite', 'scfi', 'gscpi', 'transits_suez', 'transits_babelmandeb', 'transits_hormuz', 'transits_cape', 'transits_panama', 'klang_wait_h', 'vlsfo_sin', 'fx_usdmyr'];
  dash.draw('lg-cards', (box) => {
    box.replaceChildren();
    const s = dash.data('logi_stress');
    if (s.status === 'error' || dash.data('logistics').status === 'error') { box.appendChild(el('p', 'pmi-empty', 'Logistics data failed to load.')); return; }
    if (s.status !== 'ok') { box.textContent = '—'; return; }
    const series = d3.group(get('logistics'), (r) => r.series_id);
    CARDS.forEach((sid) => {
      const r = s.data.find((x) => x.series_id === sid); if (!r) return;
      const c = el('div', 'pmi-card lg-card'); c.id = 'lg-card-' + sid;
      const w = 'series_id=' + encodeURIComponent(sid);
      const lab = el('p', 'pmi-kpi-label', r.label);
      const val = el('p', 'pmi-kpi-value');
      val.append(mark(el('span', null, fmtV(r.latest, r.unit)), 'logi_stress', 'latest', w), el('span', 'lg-unit', ' ' + r.unit));
      const sub = el('p', 'pmi-kpi-sub');
      if (r.yoy_pct != null) {
        const y = mark(el('span', null, P.pct(r.yoy_pct)), 'logi_stress', 'yoy_pct', w);
        sub.append(y, el('span', null, ' vs a year earlier · '));
      }
      sub.append(el('span', null, d3.utcFormat('%-d %b %Y')(new Date(r.latest_date))));
      c.append(lab, val, sub);
      // sparkline
      const pts = (series.get(sid) || []).map((x) => ({ t: new Date(x.date), v: +x.value })).filter((x) => Number.isFinite(x.v)).sort((a, b) => a.t - b.t);
      if (pts.length > 2) {
        const W = 200, H = 36;
        const xs = d3.scaleUtc().domain(d3.extent(pts, (p) => p.t)).range([2, W - 2]);
        const ys = d3.scaleLinear().domain(d3.extent(pts, (p) => p.v)).range([H - 3, 3]);
        const svg = d3.select(c).append('svg').attr('class', 'lg-spark').attr('viewBox', `0 0 ${W} ${H}`).attr('preserveAspectRatio', 'none').attr('role', 'img').attr('aria-label', `${r.label} trend`).attr('data-source', 'logistics');
        svg.append('path').datum(pts).attr('fill', 'none').style('stroke', stressCol(r.stress)).attr('stroke-width', 1.5).attr('vector-effect', 'non-scaling-stroke').attr('d', d3.line().x((p) => xs(p.t)).y((p) => ys(p.v)));
      }
      if (r.stress != null) {
        const bar = el('div', 'lg-meter'); bar.setAttribute('role', 'img'); bar.setAttribute('aria-label', `Stress ${r.stress} of 100`);
        const fill = el('span'); fill.style.width = r.stress + '%'; fill.style.background = stressCol(r.stress); bar.appendChild(fill);
        const st = el('p', 'pmi-kpi-sub'); st.append(el('span', null, 'Stress '), mark(el('span', null, String(r.stress)), 'logi_stress', 'stress', w), el('span', null, '/100'));
        c.append(bar, st);
      }
      c.addEventListener('click', () => { P.lgSel = new Set([...(P.lgSel || []), sid]); dash.draw('lg-chips'); dash.draw('lg-chart'); });
      box.appendChild(c);
    });
  });

  // ---------- routes: origin loading ports -> chokepoints -> your receiving port ----------
  const SC = (s) => STC[s] || 'var(--cds-chart-muted)';
  const RK = (s) => (s in RANK ? RANK[s] : -1);
  const worstOf = (ns) => ns.reduce((w, n) => (RK(n.status) > RK(w) ? n.status : w), 'normal');
  P.dest = P.dest || 'port-klang';
  const atTime = (n) => { const x = n.kind === 'chokepoint' ? (P.chokeAt ? P.chokeAt(n) : null) : (P.portAt ? P.portAt(n) : null); return x ? { ...n, ...x } : n; };
  P.dests = () => get('destinations').map((d) => atTime({ ...d, lat: +d.lat, lon: +d.lon }));
  P.destObj = () => P.dests().find((d) => d.key === P.dest) || P.dests()[0] || null;
  const split = (v) => (v || '').split(';').map((x) => x.trim()).filter(Boolean);
  P.nodesAll = () => get('logistics_nodes').map((n) => (n.kind === 'waypoint' ? { ...n, lat: +n.lat, lon: +n.lon } : atTime({ ...n, lat: +n.lat, lon: +n.lon })));
  P.lanes = (destKey) => {
    const places = P.places ? P.places() : [];
    const nodeBy = new Map(P.nodesAll().map((n) => [n.key, n]));
    const dest = P.dests().find((d) => d.key === (destKey || P.dest)) || P.destObj();
    if (!dest) return [];
    const mk = (side, route) => {
      const leg = side === 'east' ? dest.east_leg : dest.west_leg;
      const path = [...split(route), ...split(leg)].map((k) => nodeBy.get(k)).filter(Boolean);
      const chokes = path.filter((n) => n.kind === 'chokepoint');
      return { path, chokes, worst: worstOf(chokes) };
    };
    return get('lanes').map((l) => {
      const o = places.find((p) => p.key === l.origin_key);
      const ports = split(l.origin_ports).map((k) => nodeBy.get(k)).filter(Boolean);
      const main = mk(l.side, l.route);
      const alt = l.alt_route ? mk(l.alt_side || l.side, l.alt_route) : null;
      const reported = ports.filter((p) => RK(p.status) >= 0);
      const portWorst = reported.length ? worstOf(reported) : 'no report';
      const worst = RK(portWorst) > RK(main.worst) ? portWorst : main.worst;
      if (alt) alt.worst = RK(portWorst) > RK(alt.worst) ? portWorst : alt.worst;
      return { ...l, o, dest, ports, portWorst, main, alt, worst };
    }).filter((l) => l.o);
  };
  P.activeSet = () => { const d = dash.data('zones'); return new Set(d.status === 'ok' ? d.data.filter((z) => z.active === true || z.active === 'true').map((z) => z.id) : []); };
  P.activeLanes = (destKey) => { const a = P.activeSet(); return P.lanes(destKey).filter((l) => a.has(l.origin_key)); };
  P.relevantNodes = (lanes) => { const s = new Set(); lanes.forEach((l) => { l.ports.forEach((p) => s.add(p.key)); l.main.chokes.forEach((c) => s.add(c.key)); }); return s; };
  const showAll = () => !!document.querySelector('#lg-all')?.checked;
  P.laneCoords = (l, r) => { const o = l.ports && l.ports[0] ? l.ports[0] : l.o; return [[o.lon, o.lat], ...r.path.map((n) => [n.lon, n.lat]), [l.dest.lon, l.dest.lat]]; }; // starts at the loading port
  const lineOf = (l, r) => ({ type: 'LineString', coordinates: P.laneCoords(l, r) });
  P.laneText = (l, r) => {
    const ch = r.chokes.length ? r.chokes.map((n) => `${n.label} (${n.status})`).join(', ') : 'no chokepoint';
    const pt = l.ports.length ? l.ports.map((n) => `${n.label} (${n.status})`).join(', ') : 'no loading port listed';
    return `${l.origin_label} → ${l.dest.label}: loading ${pt}; via ${ch}; arrival ${l.dest.label} (${l.dest.status})`;
  };
  const setDest = (k) => { P.dest = k; ['dest', 'lg-map', 'lg-node', 'lg-lanerows', 'worldmap', 'lc-out', 'mx-grid', 'lg-portrows'].forEach((x) => dash.draw(x)); };
  dash.draw('dest', (sel) => {
    const ds = P.dests();
    sel.replaceChildren(...ds.map((d) => new Option(`${d.label} (${d.country})`, d.key)));
    sel.value = P.dest;
    sel.onchange = () => setDest(sel.value);
  });

  dash.draw('lg-origin', (sel) => {
    const lanes = P.lanes();
    sel.replaceChildren(new Option('All origins', ''), ...lanes.map((l) => new Option(l.origin_label, l.origin_key)));
    sel.value = P.lgOrigin || '';
    sel.onchange = () => { P.lgOrigin = sel.value || null; P.lgNode = null; dash.draw('lg-map'); dash.draw('lg-node'); };
  });
  document.querySelectorAll('#lg-alt').forEach((c) => c.addEventListener('change', () => dash.draw('lg-map')));

  // shared drawing of ports / chokepoints / destinations into a d3 layer
  P.drawNodeMarks = (layer, proj, opts) => {
    const nodes = P.nodesAll().filter((n) => n.kind !== 'waypoint' && (!opts.only || opts.only.has(n.key)) && (opts.all || n.kind === 'chokepoint' || RK(n.status) >= 1));
    const dests = (opts.destOnly ? P.dests().filter((d) => d.key === P.dest) : P.dests()).map((d) => ({ ...d, kind: 'destination' }));
    const items = [...nodes, ...dests];
    const sym = (n) => d3.symbol().type(n.kind === 'chokepoint' ? d3.symbolDiamond : n.kind === 'destination' ? d3.symbolCircle : d3.symbolSquare).size(n.kind === 'destination' ? (n.key === P.dest ? 70 : 40) : n.kind === 'port' ? 90 : 130)();
    const hot = items.filter((n) => n.kind !== 'chokepoint' && RK(n.status) >= 1);
    layer.selectAll('circle.lg-ring').data(hot, (n) => n.key).join('circle').attr('class', (n) => 'lg-ring' + (RK(n.status) >= 2 ? ' is-red' : ''))
      .attr('data-x', (n) => proj([n.lon, n.lat])[0]).attr('data-y', (n) => proj([n.lon, n.lat])[1]).style('stroke', (n) => SC(n.status));
    layer.selectAll('path.lg-node').data(items, (n) => n.key).join('path')
      .attr('class', (n) => 'lg-node k-' + n.kind + (n.key === P.lgNode || (n.kind === 'destination' && n.key === P.dest) ? ' is-sel' : '') + (RK(n.status) >= 2 ? ' is-hot' : ''))
      .attr('d', sym).attr('data-x', (n) => proj([n.lon, n.lat])[0]).attr('data-y', (n) => proj([n.lon, n.lat])[1])
      .style('fill', (n) => SC(n.status))
      .on('mousemove', (e, n) => opts.tip(e, `${n.label}${n.kind === 'destination' ? ' (your receiving port)' : ''}: ${n.status} — ${n.headline}${n.date ? ' (' + n.date + ')' : ''}`))
      .on('mouseleave', opts.hide)
      .on('click', (e, n) => { e.stopPropagation(); opts.click(n); });
    const labelled = items.filter((n) => (n.kind === 'destination' && n.key === P.dest) || (n.kind === 'port' && RK(n.status) >= 2));
    layer.selectAll('text.lg-hotlabel').data(labelled, (n) => n.key).join('text').attr('class', 'pmi-maplabel lg-hotlabel')
      .attr('data-x', (n) => proj([n.lon, n.lat])[0]).attr('data-y', (n) => proj([n.lon, n.lat])[1])
      .text((n) => n.label);
  };
  P.scaleNodeMarks = (layer, k) => {
    const s = 1 / Math.sqrt(k);
    layer.selectAll('path.lg-node').attr('transform', function () { return `translate(${this.getAttribute('data-x')},${this.getAttribute('data-y')}) scale(${s})`; }).attr('stroke-width', 1.2);
    layer.selectAll('circle.lg-ring').attr('cx', function () { return this.getAttribute('data-x'); }).attr('cy', function () { return this.getAttribute('data-y'); }).attr('r', 9 * s).attr('stroke-width', 1.5 * s);
    layer.selectAll('text.lg-hotlabel').attr('x', function () { return +this.getAttribute('data-x') + 9 * s; }).attr('y', function () { return +this.getAttribute('data-y') + 4 * s; }).style('font-size', `${11 * s}px`);
  };

  // ---------- route map (Logistics tab) ----------
  dash.draw('lg-map', {
    mount(box) {
      box.replaceChildren();
      const svg = d3.select(box).append('svg').attr('role', 'img').attr('aria-label', 'Shipping routes from supply origins to your receiving port, coloured by port congestion and chokepoint status');
      const g = svg.append('g');
      const L = {}; ['sphere', 'land', 'lanes', 'origins', 'nodes'].forEach((k) => { L[k] = g.append('g'); });
      const tip = d3.select(box).append('div').attr('class', 'pmi-tip').style('display', 'none');
      const made = { svg, g, L, tip, k: 1 };
      made.zoom = d3.zoom().scaleExtent([1, 12]).on('zoom', (e) => { g.attr('transform', e.transform); made.k = e.transform.k; scale(made); });
      svg.call(made.zoom).on('dblclick.zoom', null);
      return made;
    },
    update(box, made) {
      const w = dash.data('world');
      if (w.status !== 'ok' || !w.data || !w.data.features) { made.svg.attr('viewBox', '0 0 10 10'); return; }
      const W = box.clientWidth || 800, H = Math.round(Math.max(300, Math.min(W * 0.5, 560)));
      made.svg.attr('viewBox', `0 0 ${W} ${H}`);
      const proj = d3.geoNaturalEarth1().rotate([-130, 0]).fitExtent([[6, 6], [W - 6, H - 6]], { type: 'Sphere' });
      const path = d3.geoPath(proj);
      const { L, tip } = made;
      const show = (e, t) => { const [x, y] = d3.pointer(e, box); tip.style('display', null).style('left', Math.max(4, Math.min(x + 14, box.clientWidth - 320)) + 'px').style('top', (y + 14) + 'px').text(window.pmi && pmi.fx ? pmi.fx(t) : t); };
      const hide = () => tip.style('display', 'none');
      L.sphere.selectAll('path').data([1]).join('path').attr('class', 'pmi-ocean').attr('d', path({ type: 'Sphere' }));
      L.land.selectAll('path').data(w.data.features, (f) => f.id).join('path').attr('class', 'pmi-country').attr('d', path);
      const lanes = showAll() ? P.lanes() : P.activeLanes();
      const sel = P.lgOrigin;
      const showAlt = document.querySelector('#lg-alt')?.checked;
      const segs = [];
      lanes.forEach((l) => { segs.push({ l, r: l.main, alt: false }); if (showAlt && l.alt) segs.push({ l, r: l.alt, alt: true }); });
      L.lanes.selectAll('path').data(segs, (d) => d.l.origin_key + (d.alt ? '-alt' : '')).join('path')
        .attr('class', (d) => 'lg-lane' + (d.alt ? ' is-alt' : ''))
        .attr('d', (d) => path(lineOf(d.l, d.r)))
        .style('stroke', (d) => SC(d.alt ? d.r.worst : d.l.worst))
        .style('opacity', (d) => !sel || d.l.origin_key === sel ? 0.9 : 0.1)
        .attr('data-w', (d) => d.l.origin_key === sel ? 3.2 : 1.8)
        .on('mousemove', (e, d) => show(e, (d.alt ? '(alternative) ' : '') + P.laneText(d.l, d.r)))
        .on('mouseleave', hide)
        .on('click', (e, d) => { e.stopPropagation(); P.lgOrigin = d.l.origin_key; P.lgNode = null; dash.draw('lg-origin'); dash.draw('lg-map'); dash.draw('lg-node'); });
      L.origins.selectAll('circle').data(lanes.map((l) => l.o), (p) => p.key).join('circle').attr('class', 'lg-origin')
        .attr('cx', (p) => proj([p.lon, p.lat])[0]).attr('cy', (p) => proj([p.lon, p.lat])[1])
        .style('fill', 'var(--color-fg)').style('opacity', (p) => !sel || p.key === sel ? 1 : 0.3);
      P.drawNodeMarks(L.nodes, proj, { all: true, only: showAll() ? null : P.relevantNodes(lanes), tip: show, hide, click: (n) => { if (n.kind === 'destination') { setDest(n.key); } else { P.lgNode = n.key; dash.draw('lg-map'); dash.draw('lg-node'); } } });
      made.svg.on('click', () => { P.lgNode = null; P.lgOrigin = null; dash.draw('lg-origin'); dash.draw('lg-map'); dash.draw('lg-node'); });
      scale(made);
    }
  });
  function scale(made) {
    const k = made.k || 1;
    made.L.lanes.selectAll('path').attr('stroke-width', function () { return (+this.getAttribute('data-w') || 1.8) / k; });
    made.L.origins.selectAll('circle').attr('r', 3.2 / Math.sqrt(k));
    made.L.land.selectAll('path').attr('stroke-width', 0.5 / k);
    P.scaleNodeMarks(made.L.nodes, k);
  }

  // ---------- node / lane detail ----------
  dash.draw('lg-node', (box) => {
    box.replaceChildren();
    const nodes = P.nodesAll();
    const n = nodes.find((x) => x.key === P.lgNode);
    const lanes = P.lanes();
    const badge = (s, t) => { const b = el('span', 'pmi-badge', t || s); b.style.color = SC(s); b.style.borderColor = SC(s); return b; };
    if (n) {
      const w = 'key=' + encodeURIComponent(n.key);
      box.append(mark(el('h3', 'pmi-d-title', n.label), 'logistics_nodes', 'label', w));
      box.append(mark(badge(n.status), 'logistics_nodes', 'status', w), mark(el('p', null, n.headline), 'logistics_nodes', 'headline', w));
      const src = el('p', 'pmi-d-src'); src.append(el('span', null, (n.date || '') + ' · ')); const sp = el('span'); P.link(sp, n.source || '—', n.url); src.append(sp); box.append(src);
      const r = n.series_id ? stressRow(n.series_id) : null;
      if (r) {
        const p = el('p', 'pmi-kpi-sub'); const ws = 'series_id=' + encodeURIComponent(r.series_id);
        p.append(el('span', null, `${r.label}: `), mark(el('span', null, fmtV(r.latest, r.unit)), 'logi_stress', 'latest', ws), el('span', null, ` ${r.unit} (${r.latest_date})` + (r.stress != null ? ' · stress ' : '')));
        if (r.stress != null) p.append(mark(el('span', null, String(r.stress)), 'logi_stress', 'stress', ws), el('span', null, '/100'));
        box.append(p);
      }
      const using = lanes.filter((l) => l.ports.some((x) => x.key === n.key) || l.main.path.some((x) => x.key === n.key) || (l.alt && l.alt.path.some((x) => x.key === n.key)));
      if (using.length) { box.append(el('p', 'pmi-d-h', n.kind === 'port' ? 'Loading port for' : 'Routes through here')); box.append(el('p', null, using.map((l) => l.origin_label).join(', '))); }
      return;
    }
    const l = lanes.find((x) => x.origin_key === P.lgOrigin);
    if (l) {
      box.append(el('h3', 'pmi-d-title', `${l.origin_label} → ${l.dest.label}`));
      box.append(badge(l.worst, 'route ' + l.worst));
      const item = (x, extra) => { const it = el('div', 'pmi-d-item'); it.style.borderLeftColor = SC(x.status); it.append(el('p', null, `${x.label} — ${x.status}`), el('p', 'pmi-d-src', x.headline + (x.date ? ` (${x.date})` : ''))); if (extra) it.append(extra); box.append(it); };
      box.append(el('p', 'pmi-d-h', 'Loading ports'));
      if (!l.ports.length) box.append(el('p', 'pmi-d-sub', 'None listed'));
      l.ports.forEach((x) => item(x));
      [['Usual route', l.main], ['Alternative', l.alt]].forEach(([t, r]) => {
        if (!r) return;
        box.append(el('p', 'pmi-d-h', t));
        if (!r.chokes.length) box.append(el('p', 'pmi-d-sub', 'Open sea, no chokepoint'));
        r.chokes.forEach((x) => item(x));
      });
      box.append(el('p', 'pmi-d-h', 'Arrival'));
      item(l.dest);
      if (l.note) box.append(el('p', 'pmi-d-sub', l.note));
      return;
    }
    box.append(el('h3', 'pmi-d-title', 'Congested ports and chokepoints'));
    box.append(el('p', 'pmi-d-sub', 'Click a route, port or chokepoint for details. Grey = no recent report found.'));
    const list = el('div', 'pmi-d-list');
    [...P.dests().map((d) => ({ ...d, kind: 'destination' })), ...nodes.filter((x) => x.kind !== 'waypoint')].filter((x) => RK(x.status) >= 1).sort((a, b) => RK(b.status) - RK(a.status)).forEach((x) => {
      const row = el('button', 'pmi-d-row'); row.type = 'button';
      const dot = el('span', 'pmi-dot'); dot.style.background = SC(x.status);
      row.append(dot, el('span', 'pmi-d-name', x.label + (x.kind === 'destination' ? ' (your port)' : '')), el('span', 'pmi-d-meta', `${x.status} · ${x.headline}`));
      row.addEventListener('click', () => { if (x.kind === 'destination') setDest(x.key); else { P.lgNode = x.key; dash.draw('lg-map'); dash.draw('lg-node'); } });
      list.appendChild(row);
    });
    box.append(list);
  });

  // ---------- port congestion watchlist ----------
  dash.draw('lg-portrows', (tb) => {
    tb.replaceChildren();
    if (dash.data('logistics_nodes').status !== 'ok' || dash.data('destinations').status !== 'ok') return;
    const lanes = P.lanes();
    const rel = showAll() ? null : P.relevantNodes(P.activeLanes());
    const zone = (k) => lanes.filter((l) => l.ports.some((p) => p.key === k)).map((l) => l.origin_label).join(', ');
    const rows = [...P.dests().map((d) => ({ ...d, kind: 'destination', src: 'destinations' })), ...P.nodesAll().filter((n) => n.kind === 'port' && (!rel || rel.has(n.key))).map((n) => ({ ...n, src: 'logistics_nodes' }))]
      .sort((a, b) => RK(b.status) - RK(a.status) || a.label.localeCompare(b.label));
    rows.forEach((n) => {
      const tr = el('tr'); tr.dataset.key = n.key; if (RK(n.status) >= 2) tr.className = 'lg-hotrow';
      const st = el('td'); const b = el('span', 'pmi-badge', n.status); b.style.color = SC(n.status); b.style.borderColor = SC(n.status); st.appendChild(b);
      const src = el('td'); P.link(src, n.source || '', n.url);
      tr.append(el('td', null, n.label), el('td', null, n.kind === 'destination' ? 'Your receiving port' : (zone(n.key) || 'Hub / transshipment')), st, el('td', null, n.headline), el('td', null, n.date || ''), src);
      tr.style.cursor = 'pointer';
      tr.addEventListener('click', () => { if (n.kind === 'destination') setDest(n.key); else { P.lgNode = n.key; P.lgOrigin = null; dash.draw('lg-map'); dash.draw('lg-node'); } document.getElementById('lg-mapcard')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
      tb.appendChild(tr);
    });
  });

  // ---------- trend chart ----------
  P.lgSel = null; P.lgRange = 2; P.lgMode = 'index';
  const DEFAULT = ['wci_composite', 'scfi', 'transits_suez', 'transits_cape', 'transits_babelmandeb'];
  const selected = () => P.lgSel || new Set(DEFAULT);
  dash.draw('lg-chips', (box) => {
    box.replaceChildren();
    const s = dash.data('logi_stress'); if (s.status !== 'ok') { box.textContent = '—'; return; }
    const sel = selected();
    s.data.filter((r) => r.series_id !== 'composite' && r.points >= 3).sort((a, b) => a.family.localeCompare(b.family) || a.label.localeCompare(b.label)).forEach((r) => {
      const b = el('button', 'lg-chip'); b.type = 'button'; b.setAttribute('aria-pressed', String(sel.has(r.series_id))); b.textContent = r.label;
      b.addEventListener('click', () => { const ns = new Set(selected()); if (ns.has(r.series_id)) ns.delete(r.series_id); else ns.add(r.series_id); P.lgSel = ns; dash.draw('lg-chips'); dash.draw('lg-chart'); });
      box.appendChild(b);
    });
  });
  document.querySelectorAll('[data-lgrange]').forEach((b) => b.addEventListener('click', () => { P.lgRange = +b.getAttribute('data-lgrange'); document.querySelectorAll('[data-lgrange]').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); dash.draw('lg-chart'); }));
  document.querySelectorAll('[data-lgmode]').forEach((b) => b.addEventListener('click', () => { P.lgMode = b.getAttribute('data-lgmode'); document.querySelectorAll('[data-lgmode]').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); dash.draw('lg-chart'); }));

  dash.draw('lg-chart', (box) => {
    box.replaceChildren();
    const d = dash.data('logistics');
    if (d.status === 'error') { box.textContent = 'Logistics data failed to load.'; return; }
    if (d.status !== 'ok') { box.textContent = '—'; return; }
    const sel = [...selected()];
    const maxT = d3.max(d.data, (r) => Date.parse(r.date));
    const minT = P.lgRange ? maxT - P.lgRange * 365 * 86400000 : -Infinity;
    const groups = sel.map((sid, i) => {
      const rows = d.data.filter((r) => r.series_id === sid).map((r) => ({ t: new Date(r.date), v: +r.value, label: r.label, unit: r.unit, note: r.note })).filter((r) => Number.isFinite(r.v) && +r.t >= minT).sort((a, b) => a.t - b.t);
      const base = rows.length ? rows[0].v : null;
      rows.forEach((r) => { r.i = base ? (r.v / base) * 100 : null; });
      return { sid, rows, color: dash.colors[i % dash.colors.length], label: rows[0] ? rows[0].label : sid };
    }).filter((g) => g.rows.length);
    if (!groups.length) { box.appendChild(el('p', 'pmi-empty', 'Pick at least one indicator above.')); return; }
    const W = box.clientWidth || 700;
    const tip = d3.select(box).append('div').attr('class', 'pmi-tip').style('display', 'none');
    const fmtT = d3.utcFormat('%b %y');
    if (P.lgMode === 'multiples') {
      const grid = d3.select(box).append('div').attr('class', 'lg-multi');
      groups.forEach((g) => {
        const cell = grid.append('div').attr('class', 'lg-mcell');
        cell.append('p').attr('class', 'pmi-kpi-label').text(`${g.label} (${g.rows[0].unit})`);
        const w = Math.max(220, Math.min(W, 340)), h = 120, m = { t: 6, r: 8, b: 20, l: 44 };
        const x = d3.scaleUtc().domain(d3.extent(g.rows, (r) => r.t)).range([m.l, w - m.r]);
        const y = d3.scaleLinear().domain(d3.extent(g.rows, (r) => r.v)).nice().range([h - m.b, m.t]);
        const svg = cell.append('svg').attr('viewBox', `0 0 ${w} ${h}`).attr('role', 'img').attr('aria-label', `${g.label} over time`);
        svg.append('g').attr('class', 'axis').attr('transform', `translate(0,${h - m.b})`).call(d3.axisBottom(x).ticks(3).tickFormat(fmtT));
        svg.append('g').attr('class', 'axis').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(3).tickFormat(d3.format('~s')));
        svg.append('path').datum(g.rows).attr('fill', 'none').style('stroke', g.color).attr('stroke-width', 1.8).attr('d', d3.line().x((r) => x(r.t)).y((r) => y(r.v)));
        svg.append('g').selectAll('circle').data(g.rows).join('circle').attr('cx', (r) => x(r.t)).attr('cy', (r) => y(r.v)).attr('r', 2.2).style('fill', g.color)
          .on('mousemove', (e, r) => { const [px, py] = d3.pointer(e, box); tip.style('display', null).style('left', Math.min(px + 12, box.clientWidth - 260) + 'px').style('top', (py - 10) + 'px').text(`${d3.utcFormat('%-d %b %Y')(r.t)} · ${fmtV(r.v, r.unit)} ${r.unit}${r.note ? ' — ' + r.note : ''}`); })
          .on('mouseleave', () => tip.style('display', 'none'));
      });
      return;
    }
    const H = 300, m = { t: 12, r: 14, b: 26, l: 46 };
    const all = groups.flatMap((g) => g.rows);
    const x = d3.scaleUtc().domain(d3.extent(all, (r) => r.t)).range([m.l, W - m.r]);
    const y = d3.scaleLinear().domain(d3.extent(all, (r) => r.i)).nice().range([H - m.b, m.t]);
    const svg = d3.select(box).append('svg').attr('viewBox', `0 0 ${W} ${H}`).attr('role', 'img').attr('aria-label', 'Selected logistics indicators, each rebased to 100 at the first point in the chosen period');
    svg.append('g').attr('class', 'grid').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(5).tickSize(-(W - m.l - m.r)).tickFormat('')).call((s) => s.select('.domain').remove());
    svg.append('line').attr('x1', m.l).attr('x2', W - m.r).attr('y1', y(100)).attr('y2', y(100)).style('stroke', 'var(--cds-chart-reference)').attr('stroke-dasharray', '4 3');
    svg.append('g').attr('class', 'axis').attr('transform', `translate(0,${H - m.b})`).call(d3.axisBottom(x).ticks(Math.max(2, Math.floor(W / 110))).tickFormat(fmtT));
    svg.append('g').attr('class', 'axis').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(5));
    groups.forEach((g) => {
      svg.append('path').datum(g.rows).attr('fill', 'none').style('stroke', g.color).attr('stroke-width', 2).attr('d', d3.line().x((r) => x(r.t)).y((r) => y(r.i)));
      svg.append('g').selectAll('circle').data(g.rows).join('circle').attr('cx', (r) => x(r.t)).attr('cy', (r) => y(r.i)).attr('r', g.rows.length < 20 ? 3 : 1.8).style('fill', g.color);
    });
    const vline = svg.append('line').attr('y1', m.t).attr('y2', H - m.b).style('stroke', 'var(--cds-chart-axis)').style('display', 'none');
    svg.append('rect').attr('x', m.l).attr('y', m.t).attr('width', W - m.l - m.r).attr('height', H - m.t - m.b).attr('fill', 'transparent')
      .on('mousemove', (e) => {
        const [px] = d3.pointer(e, svg.node()); const t = x.invert(px);
        const lines = groups.map((g) => { const r = d3.least(g.rows, (q) => Math.abs(q.t - t)); return r ? `${g.label}: ${fmtV(r.v, r.unit)} ${r.unit} (${d3.utcFormat('%-d %b %y')(r.t)}, index ${d3.format('.0f')(r.i)})` : ''; }).filter(Boolean);
        vline.style('display', null).attr('x1', px).attr('x2', px);
        const [ex, ey] = d3.pointer(e, box);
        tip.style('display', null).style('white-space', 'pre').style('left', Math.max(4, Math.min(ex + 12, box.clientWidth - 360)) + 'px').style('top', (ey - 10) + 'px').text(lines.join('\n'));
      })
      .on('mouseleave', () => { tip.style('display', 'none'); vline.style('display', 'none'); });
    const lg = d3.select(box).append('div').attr('class', 'pmi-legend');
    groups.forEach((g) => lg.append('span').style('--sw', g.color).text(g.label));
  });

  // ---------- tables ----------
  dash.draw('lg-stressrows', (tb) => {
    tb.replaceChildren();
    const s = dash.data('logi_stress');
    if (s.status !== 'ok') return;
    s.data.filter((r) => r.series_id !== 'composite').sort((a, b) => (b.stress ?? -1) - (a.stress ?? -1)).forEach((r) => {
      const tr = el('tr'); tr.dataset.key = r.series_id;
      const st = el('td', 'num'); if (r.stress != null) { const sp = el('span', 'lg-pill', String(r.stress)); sp.style.background = `color-mix(in srgb, ${stressCol(r.stress)} 25%, transparent)`; st.appendChild(sp); }
      tr.append(el('td', null, r.label), el('td', null, r.family), el('td', 'num', fmtV(r.latest, r.unit)), el('td', null, r.unit), el('td', null, r.latest_date), el('td', 'num', r.yoy_pct == null ? '' : P.pct(r.yoy_pct)), st);
      tb.appendChild(tr);
    });
  });
  dash.draw('lg-events', (tb) => {
    tb.replaceChildren();
    const d = dash.data('events');
    if (d.status === 'error') { const tr = el('tr'); const td = el('td', 'pmi-empty', 'Failed to load.'); td.colSpan = 5; tr.appendChild(td); tb.appendChild(tr); return; }
    if (d.status !== 'ok') return;
    d.data.filter((e) => e.type === 'Logistics').sort((a, b) => (a.date < b.date ? 1 : -1)).forEach((e) => {
      const tr = el('tr'); tr.dataset.key = e.id;
      const src = el('td'); P.link(src, e.source, e.url);
      tr.append(el('td', null, e.date), el('td', null, e.country), el('td', null, e.headline), el('td', null, e.supply_effect), src);
      tb.appendChild(tr);
    });
  });
  dash.draw('lg-lanerows', (tb) => {
    tb.replaceChildren();
    if (dash.data('lanes').status !== 'ok') return;
    (showAll() ? P.lanes() : P.activeLanes()).sort((a, b) => RK(b.worst) - RK(a.worst) || a.origin_label.localeCompare(b.origin_label)).forEach((l) => {
      const tr = el('tr'); tr.dataset.key = l.origin_key;
      const st = el('td'); const sp = el('span', 'pmi-badge', l.worst); sp.style.color = SC(l.worst); sp.style.borderColor = SC(l.worst); st.appendChild(sp);
      const pts = el('td');
      l.ports.forEach((p, i) => { const s = el('span', 'lg-portchip', p.label); s.style.borderColor = SC(p.status); s.style.color = RK(p.status) >= 1 ? SC(p.status) : ''; s.title = `${p.status}: ${p.headline}`; pts.appendChild(s); });
      const via = l.main.chokes.map((n) => n.label).join(' → ') || 'open sea';
      tr.append(el('td', null, l.origin_label), pts, el('td', null, via), st, el('td', null, l.note || ''));
      tr.style.cursor = 'pointer';
      tr.addEventListener('click', () => { P.lgOrigin = l.origin_key; P.lgNode = null; dash.draw('lg-origin'); dash.draw('lg-map'); dash.draw('lg-node'); document.getElementById('lg-mapcard')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
      tb.appendChild(tr);
    });
  });

  // ---------- main world map: shipping routes replace opportunity arcs ----------
  P.drawRoutes = (made, proj, box, vis, opts) => {
    const on = document.querySelector('#pmi-layer-arcs')?.checked !== false;
    const path = d3.geoPath(proj);
    const lanes = on ? P.activeLanes() : [];
    made.layers.arcs.selectAll('path').data(lanes, (l) => l.origin_key).join('path')
      .attr('class', (l) => 'lg-lane r-' + l.worst.replace(' ', '-'))
      .attr('d', (l) => path(lineOf(l, l.main)))
      .style('stroke', (l) => SC(l.worst))
      .attr('data-w', (l) => 1 + (opts.interest(l.o.key) || 0) / 5)
      .on('mousemove', (e, l) => opts.tip(e, P.laneText(l, l.main)))
      .on('mouseleave', opts.hide)
      .on('click', (e, l) => { e.stopPropagation(); opts.select(l.origin_key); });
  };
  P.drawLogiLayer = (made, proj, box) => {
    const on = document.querySelector('#pmi-layer-logi')?.checked !== false;
    const tip = (e, t) => { const [x, y] = d3.pointer(e, box); made.tip.style('display', null).style('left', Math.max(4, Math.min(x + 14, box.clientWidth - 300)) + 'px').style('top', (y + 14) + 'px').text(window.pmi && pmi.fx ? pmi.fx(t) : t); };
    if (!on) { made.layers.logi.selectAll('*').remove(); return; }
    P.drawNodeMarks(made.layers.logi, proj, { all: false, destOnly: true, only: P.relevantNodes(P.activeLanes()), tip, hide: () => made.tip.style('display', 'none'), click: (n) => { if (n.kind === 'destination') setDest(n.key); else { P.lgNode = n.key; P.lgOrigin = null; document.querySelector('.pmi-tab[data-tab="logistics"]')?.click(); dash.draw('lg-map'); dash.draw('lg-node'); } } });
  };
  document.querySelectorAll('#lg-all').forEach((c) => c.addEventListener('change', () => ['lg-origin', 'lg-map', 'lg-node', 'lg-lanerows', 'lg-portrows'].forEach((x) => dash.draw(x))));
  document.querySelectorAll('[data-goto]').forEach((b) => b.addEventListener('click', () => document.querySelector(`.pmi-tab[data-tab="${b.getAttribute('data-goto')}"]`)?.click()));
  dash.onData(() => { const n = P.activeSet().size; document.querySelectorAll('.pmi-zonenote').forEach((p) => { p.hidden = dash.data('zones').status !== 'ok' || n > 0; }); });

  // ---------- business settings: active operational zones ----------
  async function saveZone(l, on) {
    let ok = true;
    try { const db = await claude.use('db'); await db.doc(`data/team/active_zones/${l.origin_key}`).set({ label: l.origin_label, active: on }); }
    catch (e) { ok = false; }
    document.querySelectorAll('#pmi-zunsaved').forEach((p) => { p.hidden = ok; });
  }
  dash.draw('zonerows', (box) => {
    box.replaceChildren();
    if (dash.data('zones').status === 'error') { box.append(el('p', 'pmi-empty', 'Zone settings failed to load.')); return; }
    if (dash.data('lanes').status !== 'ok' || dash.data('zones').status !== 'ok') { box.textContent = '—'; return; }
    const act = P.activeSet();
    const places = P.places ? P.places() : [];
    const groups = d3.groups(P.lanes(), (l) => (places.find((p) => p.key === l.origin_key) || {}).region || 'Other').sort((a, b) => a[0].localeCompare(b[0]));
    groups.forEach(([region, ls]) => {
      const g = el('fieldset', 'pmi-zgroup'); g.append(el('legend', null, region));
      ls.forEach((l) => {
        const lab = el('label', 'pmi-zone'); const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = act.has(l.origin_key);
        cb.addEventListener('change', () => saveZone(l, cb.checked));
        const sw = el('span', 'pmi-dot'); sw.style.background = SC(l.worst);
        lab.append(cb, el('span', null, l.origin_label), sw);
        lab.title = `Route to ${l.dest.label}: ${l.worst}`;
        g.append(lab);
      });
      box.append(g);
    });
  });
  P.logiRescale = (made) => P.scaleNodeMarks(made.layers.logi, made.k || 1);
})();

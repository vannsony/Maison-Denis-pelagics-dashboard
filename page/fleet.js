// ===== Distant-water pelagic fleets =====
dash.calc('fleet_summary', {
  title: 'Fleet summary by group',
  description: 'Number of vessels tracked and their summed tonnage (as reported by the source) for each fleet group.',
  inputs: ['fleet'],
  fn: (fleet) => {
    const groups = {};
    fleet.forEach((v) => {
      const g = groups[v.group] || (groups[v.group] = { group: v.group, vessels: 0, tonnage: 0, with_tonnage: 0 });
      g.vessels += 1;
      const t = parseFloat(v.tonnage);
      if (Number.isFinite(t)) { g.tonnage += t; g.with_tonnage += 1; }
    });
    return Object.values(groups);
  }
});

(function () {
  const P = window.pmi;
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = window.pmi && pmi.fx ? pmi.fx(text) : text; return n; };
  const get = (id) => { const d = dash.data(id); return d.status === 'ok' ? d.data : []; };
  P.flGroup = ''; P.flCompany = ''; P.flQuery = ''; P.flVessel = null;
  const parent = (c) => (c || '').replace(/\s*\(.*\)$/, '').split(' / ')[0].trim() || (c || 'Unknown');
  const filtered = () => get('fleet').filter((v) => (!P.flGroup || v.group === P.flGroup) && (!P.flCompany || parent(v.company) === P.flCompany) &&
    (!P.flQuery || [v.vessel, v.company, v.flag, v.imo, v.last_known_area].join(' ').toLowerCase().includes(P.flQuery.toLowerCase())));
  const colorOf = (() => { const m = new Map(); return (c) => { if (!m.has(c)) m.set(c, dash.colors[m.size % dash.colors.length]); return m.get(c); }; })();

  const sumRow = (g) => get('fleet_summary').find((r) => r.group === g);
  [['fl-eu-n', 'EU PFA', 'vessels'], ['fl-eu-t', 'EU PFA', 'tonnage'], ['fl-ru-n', 'Russia', 'vessels']].forEach(([name, g, f]) => {
    dash.draw(name, (n) => { const r = sumRow(g); n.textContent = r ? d3.format(',.0f')(r[f]) : '—'; if (dash.data('fleet_summary').status !== 'loading') n.classList.remove('dash-skeleton'); });
  });
  const q = (sid, yr) => get('quotas').find((r) => r.stock_id === sid && r.year === yr);
  dash.draw('fl-ru-ma', (n) => { const r = q('ru-ma', '2026'); n.textContent = r ? d3.format(',.0f')(+r.value_t) : '—'; if (dash.data('quotas').status !== 'loading') n.classList.remove('dash-skeleton'); });
  dash.draw('fl-eu-mr', (n) => { const r = q('eu-mr-pel', '2026'); n.textContent = r ? d3.format(',.0f')(+r.value_t) : '—'; if (dash.data('quotas').status !== 'loading') n.classList.remove('dash-skeleton'); });

  document.querySelectorAll('[data-flgroup]').forEach((b) => b.addEventListener('click', () => {
    P.flGroup = b.getAttribute('data-flgroup'); P.flCompany = '';
    document.querySelectorAll('[data-flgroup]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    ['fl-bars', 'fl-scatter', 'fl-rows', 'fl-filter', 'fl-map', 'fl-detail', 'fl-posrows'].forEach((d) => dash.draw(d));
  }));
  document.querySelectorAll('#fl-search').forEach((i) => i.addEventListener('input', () => { P.flQuery = i.value.trim(); ['fl-scatter', 'fl-rows', 'fl-map', 'fl-detail', 'fl-posrows'].forEach((d) => dash.draw(d)); }));

  dash.draw('fl-filter', (n) => {
    n.replaceChildren();
    if (!P.flCompany) return;
    const b = el('button', 'lg-chip', `Company: ${P.flCompany} ✕`); b.type = 'button'; b.setAttribute('aria-pressed', 'true');
    b.addEventListener('click', () => { P.flCompany = ''; ['fl-bars', 'fl-scatter', 'fl-rows', 'fl-filter', 'fl-map', 'fl-detail', 'fl-posrows'].forEach((d) => dash.draw(d)); });
    n.appendChild(b);
  });

  // tonnage by company
  dash.draw('fl-bars', (box) => {
    box.replaceChildren();
    const d = dash.data('fleet');
    if (d.status === 'error') { box.textContent = 'Fleet data failed to load.'; return; }
    if (d.status !== 'ok') { box.textContent = '—'; return; }
    const rows = d.data.filter((v) => !P.flGroup || v.group === P.flGroup);
    const agg = d3.rollups(rows, (v) => ({ n: v.length, t: d3.sum(v, (x) => +x.tonnage || 0), group: v[0].group }), (v) => parent(v.company)).map(([c, a]) => ({ c, ...a })).sort((a, b) => b.t - a.t || b.n - a.n);
    const W = box.clientWidth || 500, rowH = 30, m = { t: 4, r: 160, b: 4, l: 140 };
    const H = m.t + m.b + agg.length * rowH;
    const x = d3.scaleLinear().domain([0, d3.max(agg, (a) => a.t) || 1]).range([m.l, W - m.r]);
    const svg = d3.select(box).append('svg').attr('viewBox', `0 0 ${W} ${H}`).attr('role', 'img').attr('aria-label', 'Reported tonnage of tracked pelagic trawlers by company');
    const g = svg.selectAll('g').data(agg).join('g').attr('transform', (a, i) => `translate(0,${m.t + i * rowH})`).style('cursor', 'pointer')
      .style('opacity', (a) => !P.flCompany || a.c === P.flCompany ? 1 : 0.35)
      .on('click', (e, a) => { P.flCompany = P.flCompany === a.c ? '' : a.c; ['fl-bars', 'fl-scatter', 'fl-rows', 'fl-filter', 'fl-map', 'fl-detail', 'fl-posrows'].forEach((dd) => dash.draw(dd)); });
    g.append('text').attr('class', 'fl-lab').attr('x', m.l - 8).attr('y', rowH / 2 + 4).attr('text-anchor', 'end').text((a) => a.c);
    g.append('rect').attr('x', m.l).attr('y', 6).attr('height', rowH - 12).attr('width', (a) => Math.max(2, x(a.t) - m.l)).style('fill', (a) => colorOf(a.c)).attr('rx', 3);
    g.append('text').attr('class', 'fl-val').attr('x', (a) => Math.max(x(a.t), m.l + 2) + 6).attr('y', rowH / 2 + 4).text((a) => a.t ? `${d3.format(',.0f')(a.t)} t · ${a.n} vessels` : `${a.n} vessel${a.n > 1 ? 's' : ''}`);
  });

  // age vs size scatter
  dash.draw('fl-scatter', (box) => {
    box.replaceChildren();
    const d = dash.data('fleet');
    if (d.status !== 'ok') { box.textContent = d.status === 'error' ? 'Fleet data failed to load.' : '—'; return; }
    const rows = filtered().map((v) => ({ ...v, y: +v.tonnage, x: +v.year_built, l: +v.length_m })).filter((v) => v.y && v.x);
    if (!rows.length) { box.appendChild(el('p', 'pmi-empty', 'No vessel with both build year and tonnage in this selection.')); return; }
    const W = box.clientWidth || 500, H = 280, m = { t: 12, r: 16, b: 28, l: 52 };
    const x = d3.scaleLinear().domain(d3.extent(rows, (r) => r.x)).nice().range([m.l, W - m.r]);
    const y = d3.scaleLinear().domain([0, d3.max(rows, (r) => r.y)]).nice().range([H - m.b, m.t]);
    const r = d3.scaleSqrt().domain([0, d3.max(rows, (v) => v.l || 0) || 1]).range([3, 13]);
    const svg = d3.select(box).append('svg').attr('viewBox', `0 0 ${W} ${H}`).attr('role', 'img').attr('aria-label', 'Tracked trawlers by build year and reported tonnage; circle size = length');
    svg.append('g').attr('class', 'grid').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(5).tickSize(-(W - m.l - m.r)).tickFormat('')).call((s) => s.select('.domain').remove());
    svg.append('g').attr('class', 'axis').attr('transform', `translate(0,${H - m.b})`).call(d3.axisBottom(x).ticks(6).tickFormat(d3.format('d')));
    svg.append('g').attr('class', 'axis').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(5).tickFormat(d3.format('~s')));
    const tip = d3.select(box).append('div').attr('class', 'pmi-tip').style('display', 'none');
    svg.append('g').selectAll('circle').data(rows, (v) => v.id).join('circle')
      .attr('cx', (v) => x(v.x)).attr('cy', (v) => y(v.y)).attr('r', (v) => r(v.l || 0))
      .style('fill', (v) => colorOf(parent(v.company))).style('fill-opacity', 0.8).style('stroke', (v) => v.id === P.flVessel ? 'var(--color-fg)' : 'var(--color-bg)').style('cursor', 'pointer')
      .on('mousemove', (e, v) => { const [px, py] = d3.pointer(e, box); tip.style('display', null).style('left', Math.min(px + 12, box.clientWidth - 280) + 'px').style('top', (py - 10) + 'px').text(`${v.vessel} (${v.flag}) · ${v.company} · built ${v.x} · ${d3.format(',')(v.y)} t${v.l ? ' · ' + v.l + ' m' : ''}`); })
      .on('mouseleave', () => tip.style('display', 'none'))
      .on('click', (e, v) => { P.flVessel = v.id; dash.draw('fl-scatter'); dash.draw('fl-rows'); document.querySelector(`#fl-table tr[data-key="${CSS.escape(v.id)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }); });
  });

  // vessel table
  dash.draw('fl-rows', (tb) => {
    tb.replaceChildren();
    const d = dash.data('fleet');
    if (d.status === 'error') { const tr = el('tr'); const td = el('td', 'pmi-empty', 'Failed to load.'); td.colSpan = 11; tr.appendChild(td); tb.appendChild(tr); return; }
    if (d.status !== 'ok') return;
    const rows = filtered().sort((a, b) => (+b.tonnage || 0) - (+a.tonnage || 0));
    if (!rows.length) { const tr = el('tr'); const td = el('td', 'pmi-empty', 'No vessel matches.'); td.colSpan = 11; tr.appendChild(td); tb.appendChild(tr); return; }
    rows.forEach((v) => {
      const tr = el('tr'); tr.dataset.key = v.id; if (v.id === P.flVessel) tr.className = 'is-sel';
      const num = (x, f) => el('td', 'num', x === '' || x == null ? '' : d3.format(f)(+x));
      const src = el('td'); P.link(src, v.source, v.url);
      const trk = el('td');
      if (/^\d{7}$/.test(v.imo)) { const a = document.createElement('a'); a.href = `https://www.marinetraffic.com/en/ais/details/ships/imo:${v.imo}`; a.target = '_blank'; a.rel = 'noopener'; a.textContent = 'Position ↗'; trk.appendChild(a); }
      const area = [v.last_known_area, v.last_known_date].filter(Boolean).join(' · ');
      tr.append(el('td', null, v.vessel), el('td', null, v.company), el('td', null, v.flag), el('td', null, v.imo), num(v.length_m, ',.1~f'), num(v.tonnage, ',.0f'), num(v.freeze_t_day, ',.0f'), el('td', null, v.year_built), el('td', null, area), trk, src);
      tb.appendChild(tr);
    });
  });

  dash.draw('fl-events', (tb) => {
    tb.replaceChildren();
    const d = dash.data('events');
    if (d.status !== 'ok') return;
    d.data.filter((e) => /Fleet|Sanction/.test(e.type) || /fleet|trawler/i.test(e.country + ' ' + e.headline)).sort((a, b) => (a.date < b.date ? 1 : -1)).forEach((e) => {
      const tr = el('tr'); tr.dataset.key = e.id;
      const src = el('td'); P.link(src, e.source, e.url);
      tr.append(el('td', null, e.date), el('td', null, e.country), el('td', null, e.type), el('td', null, e.headline), el('td', null, e.supply_effect), src);
      tb.appendChild(tr);
    });
  });
})();

// ===== AIS positions and history of the tracked trawlers =====
(function () {
  const P = window.pmi;
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = window.pmi && pmi.fx ? pmi.fx(text) : text; return n; };
  const get = (id) => { const d = dash.data(id); return d.status === 'ok' ? d.data : []; };
  const parent = (c) => (c || '').replace(/\s*\(.*\)$/, '').split(' / ')[0].trim() || (c || 'Unknown');
  const cmap = new Map(); const colorOf = (c) => { if (!cmap.has(c)) cmap.set(c, dash.colors[cmap.size % dash.colors.length]); return cmap.get(c); };
  P.fleetTracks = () => {
    const fleet = get('fleet');
    const q = (P.flQuery || '').toLowerCase();
    const obs = get('fleet_positions');
    return fleet.filter((v) => (!P.flGroup || v.group === P.flGroup) && (!P.flCompany || parent(v.company) === P.flCompany) && (!q || [v.vessel, v.company, v.flag, v.imo].join(' ').toLowerCase().includes(q)))
      .map((v) => {
        const o = obs.filter((x) => x.vessel_id === v.id && (!P.notAfter || P.notAfter(x.position_date || x.checked))).sort((a, b) => (a.checked + a.position_date < b.checked + b.position_date ? -1 : 1));
        if (!o.length) return null;
        const last = o[o.length - 1];
        const pts = [];
        if (o[0].last_port_lat && o[0].last_port_lon && o[0].last_port_lat !== o[0].lat) pts.push([+o[0].last_port_lon, +o[0].last_port_lat]);
        o.forEach((x) => pts.push([+x.lon, +x.lat]));
        return { v, obs: o, last, pts, color: colorOf(parent(v.company)) };
      }).filter(Boolean);
  };
  const tipText = (t) => `${t.v.vessel}${t.last.ais_name && t.last.ais_name.toUpperCase() !== t.v.vessel.toUpperCase() ? ' (AIS name ' + t.last.ais_name + ')' : ''} · ${t.v.company} · ${t.last.area}, reported ${t.last.reported} on ${t.last.checked}${t.last.nav_status ? ' · ' + t.last.nav_status : ''}${t.last.speed_kn ? ' · ' + t.last.speed_kn + ' kn' : ''}${t.last.last_port ? ' · last port ' + t.last.last_port + ' (' + t.last.last_port_event + ')' : ''}`;
  // offset vessels that share a position so each stays clickable
  const spread = (tracks, proj) => {
    const groups = d3.group(tracks, (t) => t.last.lat + ',' + t.last.lon);
    tracks.forEach((t) => { const g = groups.get(t.last.lat + ',' + t.last.lon); const i = g.indexOf(t), n = g.length; const [x, y] = proj([+t.last.lon, +t.last.lat]); const r = n > 1 ? 7 + n * 1.2 : 0; t.xy = [x + r * Math.cos(2 * Math.PI * i / n), y + r * Math.sin(2 * Math.PI * i / n)]; t.base = [x, y]; });
  };
  const drawTracks = (layer, proj, tracks, opts) => {
    const path = d3.geoPath(proj);
    spread(tracks, proj);
    layer.selectAll('path.fl-trail').data(tracks.filter((t) => t.pts.length > 1), (t) => t.v.id).join('path').attr('class', 'fl-trail')
      .attr('d', (t) => path({ type: 'LineString', coordinates: t.pts })).style('stroke', (t) => t.color).style('opacity', (t) => !P.flVessel || t.v.id === P.flVessel ? 0.85 : 0.15);
    layer.selectAll('circle.fl-port').data(tracks.filter((t) => t.pts.length > 1), (t) => t.v.id).join('circle').attr('class', 'fl-port')
      .attr('data-x', (t) => proj(t.pts[0])[0]).attr('data-y', (t) => proj(t.pts[0])[1]).style('stroke', (t) => t.color).style('opacity', (t) => !P.flVessel || t.v.id === P.flVessel ? 1 : 0.2);
    layer.selectAll('path.fl-boat').data(tracks, (t) => t.v.id).join('path').attr('class', (t) => 'fl-boat' + (t.v.id === P.flVessel ? ' is-sel' : ''))
      .attr('d', d3.symbol().type(d3.symbolTriangle).size(95)()).attr('data-x', (t) => t.xy[0]).attr('data-y', (t) => t.xy[1])
      .style('fill', (t) => t.color).style('opacity', (t) => !P.flVessel || t.v.id === P.flVessel ? 1 : 0.35)
      .on('mousemove', (e, t) => opts.tip(e, tipText(t))).on('mouseleave', opts.hide)
      .on('click', (e, t) => { e.stopPropagation(); opts.click(t); });
  };
  const scaleTracks = (layer, k) => {
    const s = 1 / Math.sqrt(k);
    layer.selectAll('path.fl-trail').attr('stroke-width', 1.4 / k);
    layer.selectAll('circle.fl-port').attr('cx', function () { return this.getAttribute('data-x'); }).attr('cy', function () { return this.getAttribute('data-y'); }).attr('r', 3 * s).attr('stroke-width', 1.2 * s);
    layer.selectAll('path.fl-boat').attr('transform', function () { return `translate(${this.getAttribute('data-x')},${this.getAttribute('data-y')}) scale(${s})`; }).attr('stroke-width', 1);
  };
  const pick = (t) => { P.flVessel = P.flVessel === t.v.id ? null : t.v.id; ['fl-map', 'fl-detail', 'fl-rows', 'fl-scatter', 'fl-posrows'].forEach((d) => dash.draw(d)); };

  dash.draw('fl-map', {
    mount(box) {
      box.replaceChildren();
      const svg = d3.select(box).append('svg').attr('role', 'img').attr('aria-label', 'Last AIS positions of the tracked pelagic freezer trawlers, with the track from their last port');
      const g = svg.append('g'); const L = {}; ['sphere', 'land', 'tracks'].forEach((k) => { L[k] = g.append('g'); });
      const tip = d3.select(box).append('div').attr('class', 'pmi-tip').style('display', 'none');
      const made = { svg, g, L, tip, k: 1 };
      made.zoom = d3.zoom().scaleExtent([1, 14]).on('zoom', (e) => { g.attr('transform', e.transform); made.k = e.transform.k; L.land.selectAll('path').attr('stroke-width', 0.5 / made.k); scaleTracks(L.tracks, made.k); });
      svg.call(made.zoom).on('dblclick.zoom', null);
      svg.on('click', () => { if (P.flVessel) { P.flVessel = null; ['fl-map', 'fl-detail', 'fl-rows', 'fl-scatter', 'fl-posrows'].forEach((d) => dash.draw(d)); } });
      return made;
    },
    update(box, made) {
      const w = dash.data('world');
      if (w.status !== 'ok' || !w.data || !w.data.features) { made.svg.attr('viewBox', '0 0 10 10'); return; }
      const W = box.clientWidth || 800, H = Math.round(Math.max(280, Math.min(W * 0.5, 520)));
      made.svg.attr('viewBox', `0 0 ${W} ${H}`);
      const proj = d3.geoNaturalEarth1().rotate([-40, 0]).fitExtent([[6, 6], [W - 6, H - 6]], { type: 'Sphere' });
      const path = d3.geoPath(proj);
      made.L.sphere.selectAll('path').data([1]).join('path').attr('class', 'pmi-ocean').attr('d', path({ type: 'Sphere' }));
      made.L.land.selectAll('path').data(w.data.features, (f) => f.id).join('path').attr('class', 'pmi-country').attr('d', path);
      const show = (e, t) => { const [x, y] = d3.pointer(e, box); made.tip.style('display', null).style('left', Math.max(4, Math.min(x + 14, box.clientWidth - 340)) + 'px').style('top', (y + 14) + 'px').text(window.pmi && pmi.fx ? pmi.fx(t) : t); };
      drawTracks(made.L.tracks, proj, P.fleetTracks(), { tip: show, hide: () => made.tip.style('display', 'none'), click: pick });
      scaleTracks(made.L.tracks, made.k);
    }
  });

  dash.draw('fl-detail', (box) => {
    box.replaceChildren();
    const t = P.fleetTracks().find((x) => x.v.id === P.flVessel);
    if (!t) {
      box.append(el('h3', 'pmi-d-title', 'Where the fleet is'));
      const tr = P.fleetTracks();
      const by = d3.rollups(tr, (v) => v.length, (x) => x.last.area).sort((a, b) => b[1] - a[1]);
      box.append(el('p', 'pmi-d-sub', 'Latest AIS area of each tracked trawler. Click a vessel on the map for its log.'));
      by.forEach(([a, n]) => { const r = el('div', 'pmi-d-item'); r.append(el('p', null, `${a}: ${n} vessel${n > 1 ? 's' : ''}`), el('p', 'pmi-d-src', tr.filter((x) => x.last.area === a).map((x) => x.v.vessel).join(', '))); box.append(r); });
      return;
    }
    box.append(el('h3', 'pmi-d-title', t.v.vessel));
    box.append(el('p', 'pmi-d-sub', `${t.v.company} · ${t.v.flag} · IMO ${t.v.imo}${t.last.ais_name.toUpperCase() !== t.v.vessel.toUpperCase() ? ' · broadcasting as ' + t.last.ais_name : ''}`));
    box.append(el('p', 'pmi-d-h', 'AIS log, newest first'));
    t.obs.slice().reverse().forEach((o) => {
      const it = el('div', 'pmi-d-item'); it.style.borderLeftColor = t.color;
      const p1 = el('p', null, `${o.area} · ${o.nav_status || 'status not shown'}${o.speed_kn ? ' · ' + o.speed_kn + ' kn' : ''}`); p1.dataset.source = 'fleet_positions'; p1.dataset.field = 'area'; p1.dataset.where = 'obs_id=' + encodeURIComponent(o.obs_id);
      it.append(p1, el('p', 'pmi-d-src', `Checked ${o.checked}, reported ${o.reported}${o.destination ? ' · destination ' + o.destination : ''}${o.last_port ? ' · last port ' + o.last_port + ', ' + o.last_port_country + ' (' + o.last_port_event + ')' : ''}`));
      const s = el('span', 'pmi-d-src'); P.link(s, o.source, o.url); it.append(s);
      box.append(it);
    });
    box.append(el('p', 'pmi-d-sub', 'Map positions are the AIS area (approximate centre) or the port when moored; exact coordinates need a paid AIS feed.'));
  });

  dash.draw('fl-posrows', (tb) => {
    tb.replaceChildren();
    const d = dash.data('fleet_positions');
    if (d.status === 'error') { const tr = el('tr'); const td = el('td', 'pmi-empty', 'Failed to load.'); td.colSpan = 9; tr.appendChild(td); tb.appendChild(tr); return; }
    if (d.status !== 'ok') return;
    const ids = new Set(P.fleetTracks().map((t) => t.v.id));
    d.data.filter((o) => ids.has(o.vessel_id) && (!P.flVessel || o.vessel_id === P.flVessel)).sort((a, b) => (a.checked + a.position_date < b.checked + b.position_date ? 1 : -1)).forEach((o) => {
      const tr = el('tr'); tr.dataset.key = o.obs_id;
      const src = el('td'); P.link(src, o.source, o.url);
      tr.append(el('td', null, o.checked), el('td', null, o.ais_name), el('td', null, o.area), el('td', null, o.reported), el('td', null, o.nav_status), el('td', 'num', o.speed_kn), el('td', null, o.last_port ? `${o.last_port} (${o.last_port_event})` : ''), el('td', null, o.destination), src);
      tb.appendChild(tr);
    });
  });

  // optional layer on the main world map
  P.drawFleetLayer = (made, proj, box) => {
    const on = document.querySelector('#pmi-layer-fleet')?.checked === true;
    const tracks = on ? P.fleetTracks() : [];
    const tip = (e, t) => { const [x, y] = d3.pointer(e, box); made.tip.style('display', null).style('left', Math.max(4, Math.min(x + 14, box.clientWidth - 320)) + 'px').style('top', (y + 14) + 'px').text(window.pmi && pmi.fx ? pmi.fx(t) : t); };
    drawTracks(made.layers.fleet, proj, tracks, { tip, hide: () => made.tip.style('display', 'none'), click: (t) => { P.flVessel = t.v.id; document.querySelector('.pmi-tab[data-tab="fleets"]')?.click(); ['fl-map', 'fl-detail', 'fl-rows', 'fl-scatter', 'fl-posrows'].forEach((d) => dash.draw(d)); } });
  };
  P.fleetRescale = (made) => scaleTracks(made.layers.fleet, made.k || 1);
})();

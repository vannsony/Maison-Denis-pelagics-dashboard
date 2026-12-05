// ===== Sustainability (eco-labels, FIPs, ratings) and resource management regimes =====
(function () {
  const CLS = (scheme, status) => {
    const s = (status || '').toLowerCase();
    if (/withdrawn|not certified|expired|removed|completed/.test(s)) return 'Lapsed';
    if (/avoid|not recommended|inactive/.test(s)) return 'Negative';
    if (/in assessment|pre-assessment|improver|fip |fip$|application|good alternative|in development/.test(s)) return 'Improving';
    if (/certified|best choice|recommended|approved/.test(s)) return 'Positive';
    return 'Improving';
  };
  window.pmiSustClass = CLS;
  dash.calc('sust_summary', {
    title: 'Sustainability status counts',
    description: 'Fishery records per status class: Positive (certified MSC / Friend of the Sea / MEL, MarinTrust approved, Seafood Watch Best Choice, Ocean Wise Recommended), Improving (MSC in assessment, active FIPs, MarinTrust improver programmes, Good Alternative), Negative (Avoid, Not recommended, inactive FIPs), Lapsed (withdrawn certificates, ended FIPs).',
    inputs: ['sustainability'],
    fn: (rows) => ['Positive', 'Improving', 'Negative', 'Lapsed'].map((c) => {
      const r = rows.filter((x) => CLS(x.scheme, x.scheme_status) === c);
      return { status_class: c, records: r.length, msc: r.filter((x) => x.scheme === 'MSC').length, countries: new Set(r.map((x) => x.country)).size };
    })
  });
  dash.calc('mgmt_summary', {
    title: 'Management stability counts',
    description: 'Number of country / stock management regimes judged Stable, Watch, Unstable or Closed (judgement recorded with its evidence in the management table).',
    inputs: ['management'],
    fn: (rows) => ['Stable', 'Watch', 'Unstable', 'Closed'].map((s) => ({ stability: s, regimes: rows.filter((r) => r.stability === s).length, with_tac: rows.filter((r) => r.stability === s && r.tac_latest_t).length }))
  });
})();

(function () {
  const P = window.pmi;
  const CLS = window.pmiSustClass;
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = window.pmi && pmi.fx ? pmi.fx(String(text)) : text; return n; };
  const get = (id) => { const d = dash.data(id); return d.status === 'ok' ? d.data : []; };
  const SARD = /Sardine|Sardinella|Thread herring|Sprat/;
  const groupOk = (g, sel) => !sel || (sel === 'sardine' ? SARD.test(g) : sel === 'mackerel' ? /ackerel/.test(g) : true);
  const SCOL = { Positive: 'var(--color-ok)', Improving: 'var(--sust-improve)', Negative: 'var(--color-bad)', Lapsed: 'var(--color-fg-muted)' };
  const STAB = { Stable: 'var(--color-ok)', Watch: 'var(--color-warn)', Unstable: 'var(--color-bad)', Closed: 'var(--color-fg)' };
  const RANKC = { Positive: 3, Improving: 2, Negative: 1, Lapsed: 0 };
  const RANKS = { Closed: 3, Unstable: 2, Watch: 1, Stable: 0 };
  const fmtT = (v) => { const n = parseFloat(String(v).replace(/,/g, '')); return Number.isFinite(n) && /^[\d.,\s]+$/.test(String(v)) ? d3.format(',.0f')(n) + ' t' : (v || ''); };
  const proj0 = (W, H) => d3.geoNaturalEarth1().rotate([-20, 0]).fitExtent([[6, 6], [W - 6, H - 6]], { type: 'Sphere' });
  const keyOf = (r) => `${Math.round(+r.lat * 2) / 2},${Math.round(+r.lon * 2) / 2}`;

  // generic world point map with zoom, used by both views
  function pointMap(id, label, opts) {
    dash.draw(id, {
      mount(box) {
        box.replaceChildren();
        const svg = d3.select(box).append('svg').attr('role', 'img').attr('aria-label', label);
        const g = svg.append('g'); const L = {}; ['sphere', 'land', 'marks', 'labels'].forEach((k) => { L[k] = g.append('g'); });
        const tip = d3.select(box).append('div').attr('class', 'pmi-tip').style('display', 'none');
        const made = { svg, g, L, tip, k: 1 };
        made.zoom = d3.zoom().scaleExtent([1, 14]).on('zoom', (e) => { g.attr('transform', e.transform); made.k = e.transform.k; rescale(made); });
        svg.call(made.zoom).on('dblclick.zoom', null);
        svg.on('click', () => opts.select(null));
        return made;
      },
      update(box, made) {
        const w = dash.data('world');
        if (w.status !== 'ok' || !w.data || !w.data.features) { made.svg.attr('viewBox', '0 0 10 10'); return; }
        const W = box.clientWidth || 800, H = Math.round(Math.max(280, Math.min(W * 0.5, 520)));
        made.svg.attr('viewBox', `0 0 ${W} ${H}`);
        const proj = proj0(W, H); const path = d3.geoPath(proj);
        made.L.sphere.selectAll('path').data([1]).join('path').attr('class', 'pmi-ocean').attr('d', path({ type: 'Sphere' }));
        made.L.land.selectAll('path').data(w.data.features, (f) => f.id).join('path').attr('class', 'pmi-country').attr('d', path);
        const groups = d3.groups(opts.rows().filter((r) => r.lat !== '' && r.lon !== '' && Number.isFinite(+r.lat)), keyOf).map(([k, rs]) => ({ k, rs, xy: proj([+rs[0].lon, +rs[0].lat]), ...opts.summarise(rs) }));
        const show = (e, t) => { const [x, y] = d3.pointer(e, box); made.tip.style('display', null).style('left', Math.max(4, Math.min(x + 14, box.clientWidth - 340)) + 'px').style('top', (y + 14) + 'px').text(t); };
        made.L.marks.selectAll('circle').data(groups, (g) => g.k).join('circle')
          .attr('class', (g) => 'dm-mark' + (opts.isSel(g) ? ' is-sel' : ''))
          .attr('data-x', (g) => g.xy[0]).attr('data-y', (g) => g.xy[1]).attr('data-r', (g) => 4 + Math.sqrt(g.rs.length) * 2.6)
          .style('fill', (g) => g.color).style('stroke', (g) => g.stroke || 'var(--color-bg)')
          .on('mousemove', (e, g) => show(e, g.tip))
          .on('mouseleave', () => made.tip.style('display', 'none'))
          .on('click', (e, g) => { e.stopPropagation(); opts.select(g); });
        made.L.labels.selectAll('text').data(groups.filter((g) => g.rs.length >= 4 || opts.isSel(g)), (g) => g.k).join('text').attr('class', 'pmi-maplabel')
          .attr('data-x', (g) => g.xy[0]).attr('data-y', (g) => g.xy[1]).text((g) => g.label);
        rescale(made);
      }
    });
  }
  function rescale(made) {
    const s = 1 / Math.sqrt(made.k || 1);
    made.L.land.selectAll('path').attr('stroke-width', 0.5 / (made.k || 1));
    made.L.marks.selectAll('circle').attr('cx', function () { return this.getAttribute('data-x'); }).attr('cy', function () { return this.getAttribute('data-y'); }).attr('r', function () { return +this.getAttribute('data-r') * s; }).attr('stroke-width', 1.6 * s);
    made.L.labels.selectAll('text').attr('x', function () { return +this.getAttribute('data-x') + 9 * s; }).attr('y', function () { return +this.getAttribute('data-y') + 4 * s; }).style('font-size', `${11 * s}px`);
  }
  const chips = (attr, fn) => document.querySelectorAll(`[${attr}]`).forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll(`[${attr}]`).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    fn(b.getAttribute(attr));
  }));
  const badge = (txt, col) => { const b = el('span', 'pmi-badge', txt); b.style.color = col; b.style.borderColor = col; return b; };

  // ---------------- Sustainability ----------------
  const S = { cls: 'current', scheme: '', grp: '', q: '', sel: null };
  // class of a record at the cursor date (null = not yet existing / unknown then)
  const clsAt = (r) => {
    const c = CLS(r.scheme, r.scheme_status); const e = P.asOfEnd && P.asOfEnd();
    if (!e) return c;
    if (!r.since || r.since.slice(0, 10) > e) return null;
    if (c === 'Lapsed' && r.last_update && r.last_update.slice(0, 10) > e) return /FIP|IP$/.test(r.scheme) ? 'Improving' : 'Positive';
    return c;
  };
  P.suClsAt = clsAt;
  const stText = (r) => { const now = CLS(r.scheme, r.scheme_status), then = clsAt(r); return then && then !== now ? `${then === 'Positive' ? 'Certified' : 'In progress'} then (now: ${r.scheme_status})` : r.scheme_status; };
  const sRows = () => get('sustainability').filter((r) => {
    const c = clsAt(r); if (!c) return false;
    if (S.cls === 'current' ? c === 'Lapsed' : S.cls && c !== S.cls) return false;
    if (S.scheme && !(r.scheme === S.scheme || (S.scheme === 'MarinTrust' && /^MarinTrust/.test(r.scheme)))) return false;
    if (!groupOk(r.group, S.grp)) return false;
    if (S.q && ![r.fishery, r.country, r.species_common, r.species_sci, r.client_or_lead, r.area].join(' ').toLowerCase().includes(S.q)) return false;
    return true;
  });
  const sRedraw = () => ['su-map', 'su-detail', 'su-rows'].forEach((x) => dash.draw(x));
  chips('data-sucls', (v) => { S.cls = v; S.sel = null; sRedraw(); });
  chips('data-sugrp', (v) => { S.grp = v; S.sel = null; sRedraw(); });
  document.querySelectorAll('#su-scheme').forEach((s) => s.addEventListener('change', () => { S.scheme = s.value; S.sel = null; sRedraw(); }));
  document.querySelectorAll('#su-search').forEach((i) => i.addEventListener('input', () => { S.q = i.value.trim().toLowerCase(); sRedraw(); }));

  ['Positive', 'Improving', 'Negative', 'Lapsed'].forEach((c) => {
    const row = () => get('sust_summary').find((r) => r.status_class === c);
    dash.draw('su-n-' + c.toLowerCase(), (n) => { const r = row(); n.textContent = r ? String(r.records) : '—'; if (dash.data('sust_summary').status !== 'loading') n.classList.remove('dash-skeleton'); });
    dash.draw('su-c-' + c.toLowerCase(), (n) => { const r = row(); n.textContent = r ? String(r.countries) : '—'; });
  });
  document.querySelectorAll('.su-card').forEach((c) => c.addEventListener('click', () => document.querySelector(`[data-sucls="${c.getAttribute('data-cls')}"]`)?.click()));

  pointMap('su-map', 'Map of sardine and mackerel fisheries by sustainability status: certified, improving, negative rating or lapsed', {
    rows: sRows,
    isSel: (g) => S.sel === g.k,
    select: (g) => { const k = g ? g.k : null; if (k === S.sel) return; S.sel = k; sRedraw(); },
    summarise: (rs) => {
      const cs = rs.map((r) => clsAt(r));
      const best = cs.slice().sort((a, b) => RANKC[b] - RANKC[a])[0];
      const neg = cs.includes('Negative');
      const cnt = d3.rollups(cs, (v) => v.length, (c) => c).map(([c, n]) => `${n} ${c.toLowerCase()}`).join(', ');
      const ctry = [...new Set(rs.map((r) => r.country).filter(Boolean))].slice(0, 3).join(', ');
      return { color: SCOL[best], stroke: neg && best !== 'Negative' ? 'var(--color-bad)' : null, label: ctry, tip: `${ctry}: ${rs.length} record${rs.length > 1 ? 's' : ''} (${cnt}). ${rs[0].fishery}${rs.length > 1 ? ' …' : ''}` };
    }
  });

  dash.draw('su-detail', (box) => {
    box.replaceChildren();
    const all = sRows();
    const rs = S.sel ? all.filter((r) => r.lat !== '' && keyOf(r) === S.sel) : all;
    box.append(el('h3', 'pmi-d-title', S.sel ? [...new Set(rs.map((r) => r.country))].join(', ') : 'Sustainability records'));
    box.append(el('p', 'pmi-d-sub', S.sel ? 'Click the map background to see all.' : `${all.length} records shown. Click a point on the map. Green = certified or best rating; blue = improving (assessment, FIP, improver programme, good alternative); red = Avoid / not recommended / inactive FIP; grey = lapsed. A red ring means a negative rating sits next to a positive one.`));
    rs.slice().sort((a, b) => RANKC[clsAt(b)] - RANKC[clsAt(a)]).slice(0, S.sel ? 60 : 14).forEach((r) => {
      const c = clsAt(r);
      const it = el('div', 'pmi-d-item'); it.style.borderLeftColor = SCOL[c];
      const h = el('p'); h.append(badge(r.scheme, SCOL[c]), el('span', null, ` ${stText(r)} · ${r.fishery}`));
      h.dataset.source = 'sustainability'; h.dataset.field = 'scheme_status'; h.dataset.where = 'id=' + encodeURIComponent(r.id);
      const meta = [r.species_common, r.area, r.gear, r.client_or_lead && `client/lead: ${r.client_or_lead}`, r.since && `since ${r.since}`, r.expires && `expires/target ${r.expires}`, r.catch_t && `catch ${fmtT(r.catch_t)}`].filter(Boolean).join(' · ');
      it.append(h, el('p', 'pmi-d-src', meta));
      if (r.notes) it.append(el('p', 'pmi-d-src', r.notes));
      const s = el('span', 'pmi-d-src'); P.link(s, r.source, r.url); it.append(s);
      box.append(it);
    });
  });

  dash.draw('su-rows', (tb) => {
    tb.replaceChildren();
    const d = dash.data('sustainability');
    if (d.status === 'error') { const tr = el('tr'); const td = el('td', 'pmi-empty', 'Failed to load.'); td.colSpan = 9; tr.appendChild(td); tb.appendChild(tr); return; }
    if (d.status !== 'ok') return;
    sRows().filter((r) => !S.sel || (r.lat !== '' && keyOf(r) === S.sel))
      .sort((a, b) => a.country.localeCompare(b.country) || RANKC[clsAt(b)] - RANKC[clsAt(a)])
      .forEach((r) => {
        const c = clsAt(r);
        const tr = el('tr'); tr.dataset.key = r.id;
        const st = el('td'); st.append(badge(stText(r), SCOL[c]));
        const src = el('td'); P.link(src, r.source, r.url);
        tr.append(el('td', null, r.country), el('td', null, r.fishery), el('td', null, r.species_common || r.species_sci), el('td', null, r.scheme), st,
          el('td', null, [r.since, r.expires].filter(Boolean).join(' → ')), el('td', 'num', r.catch_t ? fmtT(r.catch_t) : ''), el('td', null, r.notes), src);
        tb.appendChild(tr);
      });
  });
  dash.draw('su-legend', (box) => {
    box.replaceChildren();
    [['Certified / best rating', 'Positive'], ['Improving (assessment, FIP, good alternative)', 'Improving'], ['Avoid / not recommended / inactive FIP', 'Negative'], ['Lapsed (withdrawn, ended)', 'Lapsed']].forEach(([t, c]) => { const sp = document.createElement('span'); sp.textContent = t; sp.style.setProperty('--sw', SCOL[c]); box.appendChild(sp); });
  });

  // ---------------- Management ----------------
  const M = { stab: '', region: '', grp: '', q: '', sel: null };
  const mRows = () => get('management').filter((r) => (!M.stab || r.stability === M.stab) && (!M.region || r.region === M.region) && groupOk(r.group, M.grp)
    && (!M.q || [r.country, r.stock, r.species, r.quota_type, r.management_body].join(' ').toLowerCase().includes(M.q)));
  const mRedraw = () => ['mg-map', 'mg-detail', 'mg-rows'].forEach((x) => dash.draw(x));
  chips('data-mgstab', (v) => { M.stab = v; M.sel = null; mRedraw(); });
  chips('data-mggrp', (v) => { M.grp = v; M.sel = null; mRedraw(); });
  document.querySelectorAll('#mg-search').forEach((i) => i.addEventListener('input', () => { M.q = i.value.trim().toLowerCase(); mRedraw(); }));
  dash.draw('mg-region', (sel) => {
    const regs = [...new Set(get('management').map((r) => r.region).filter(Boolean))].sort();
    sel.replaceChildren(new Option('All regions', ''), ...regs.map((r) => new Option(r, r)));
    sel.value = M.region;
    sel.onchange = () => { M.region = sel.value; M.sel = null; mRedraw(); };
  });
  ['Stable', 'Watch', 'Unstable', 'Closed'].forEach((s) => {
    const row = () => get('mgmt_summary').find((r) => r.stability === s);
    dash.draw('mg-n-' + s.toLowerCase(), (n) => { const r = row(); n.textContent = r ? String(r.regimes) : '—'; if (dash.data('mgmt_summary').status !== 'loading') n.classList.remove('dash-skeleton'); });
  });
  document.querySelectorAll('.mg-card').forEach((c) => c.addEventListener('click', () => document.querySelector(`[data-mgstab="${c.getAttribute('data-stab')}"]`)?.click()));

  pointMap('mg-map', 'Map of sardine and mackerel management regimes by stability: stable, watch, unstable or closed', {
    rows: mRows,
    isSel: (g) => M.sel === g.k,
    select: (g) => { const k = g ? g.k : null; if (k === M.sel) return; M.sel = k; mRedraw(); },
    summarise: (rs) => {
      const worst = rs.map((r) => r.stability).sort((a, b) => (RANKS[b] ?? -1) - (RANKS[a] ?? -1))[0];
      const ctry = [...new Set(rs.map((r) => r.country))].slice(0, 2).join(', ');
      return { color: STAB[worst] || 'var(--color-fg-muted)', label: ctry, tip: `${ctry}: ${rs.map((r) => `${r.stock} (${r.stability})`).join('; ')}` };
    }
  });

  const FIELDS = [['management_body', 'Management body'], ['tac_latest_t', 'Latest TAC / limit'], ['tac_trend', 'TAC trend'], ['quota_type', 'Quota type'], ['allocation', 'Allocation'], ['effort_controls', 'Effort controls'], ['closed_seasons', 'Closed seasons'], ['closed_areas', 'Closed / restricted areas'], ['size_limits', 'Minimum size'], ['other_measures', 'Other measures'], ['scientific_basis', 'Scientific basis'], ['stock_status', 'Stock status'], ['stability_notes', 'Why this stability rating']];
  dash.draw('mg-detail', (box) => {
    box.replaceChildren();
    const all = mRows();
    const rs = M.sel ? all.filter((r) => keyOf(r) === M.sel) : [];
    if (!M.sel) {
      box.append(el('h3', 'pmi-d-title', 'Management regimes'), el('p', 'pmi-d-sub', `${all.length} country / stock regimes shown. Click a point on the map or a row in the table for the full record: TAC history, quota type, closed seasons and areas, effort limits and the evidence behind the stability rating.`));
      const top = all.filter((r) => r.stability === 'Unstable' || r.stability === 'Closed').slice(0, 10);
      if (top.length) { box.append(el('p', 'pmi-d-h', 'Least stable')); top.forEach((r) => { const b = el('button', 'pmi-d-row'); b.type = 'button'; const dot = el('span', 'pmi-dot'); dot.style.background = STAB[r.stability]; b.append(dot, el('span', 'pmi-d-name', `${r.country}: ${r.stock}`)); b.addEventListener('click', () => { M.sel = keyOf(r); mRedraw(); }); box.append(b); }); }
      return;
    }
    rs.forEach((r) => {
      const it = el('div', 'pmi-d-item'); it.style.borderLeftColor = STAB[r.stability];
      const h = el('p'); h.append(badge(r.stability, STAB[r.stability]), el('b', null, ` ${r.country}: ${r.stock}`));
      h.dataset.source = 'management'; h.dataset.field = 'stability'; h.dataset.where = 'id=' + encodeURIComponent(r.id);
      it.append(h, el('p', 'pmi-d-src', [r.species, r.group, r.tac_year && `TAC year ${r.tac_year}`, r.last_update && `updated ${r.last_update}`].filter(Boolean).join(' · ')));
      const dl = el('dl', 'mg-dl');
      FIELDS.forEach(([k, lab]) => { if (!r[k]) return; dl.append(el('dt', null, lab), el('dd', null, k === 'tac_latest_t' ? fmtT(r[k]) : r[k])); });
      it.append(dl);
      const s = el('span', 'pmi-d-src'); P.link(s, r.source, r.url); it.append(s);
      box.append(it);
    });
    box.append(el('p', 'pmi-d-sub', 'Click the map background to go back.'));
  });

  dash.draw('mg-rows', (tb) => {
    tb.replaceChildren();
    const d = dash.data('management');
    if (d.status === 'error') { const tr = el('tr'); const td = el('td', 'pmi-empty', 'Failed to load.'); td.colSpan = 9; tr.appendChild(td); tb.appendChild(tr); return; }
    if (d.status !== 'ok') return;
    mRows().filter((r) => !M.sel || keyOf(r) === M.sel)
      .sort((a, b) => (RANKS[b.stability] ?? -1) - (RANKS[a.stability] ?? -1) || a.country.localeCompare(b.country))
      .forEach((r) => {
        const tr = el('tr'); tr.dataset.key = r.id; tr.style.cursor = 'pointer';
        const st = el('td'); st.append(badge(r.stability, STAB[r.stability]));
        const src = el('td'); P.link(src, r.source.split(' ; ')[0], r.url);
        tr.append(el('td', null, r.country), el('td', null, r.stock), el('td', null, r.group), el('td', 'num', r.tac_latest_t ? fmtT(r.tac_latest_t) : '—'), el('td', null, r.tac_year),
          el('td', null, r.quota_type), el('td', null, r.closed_seasons), st, el('td', null, r.last_update), src);
        tr.addEventListener('click', () => { M.sel = keyOf(r); mRedraw(); document.getElementById('mg-mapcard')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
        tb.appendChild(tr);
      });
  });
  dash.draw('mg-legend', (box) => {
    box.replaceChildren();
    Object.entries(STAB).forEach(([t, c]) => { const sp = document.createElement('span'); sp.textContent = t; sp.style.setProperty('--sw', c); box.appendChild(sp); });
    const t = document.createElement('span'); t.className = 'dm-shapes'; t.textContent = 'A point takes the colour of its least stable regime.'; box.appendChild(t);
  });
})();

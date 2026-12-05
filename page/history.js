// ===== History explorer: FAO catches 1950-2024 + quota overlay =====
(function () {
  const P = window.pmi;
  const S = { mode: 'stack', top: 8, y0: 1990, y1: null, year: null, playing: null, quotas: true, search: '' };
  P.hist = S;

  // ---------- data access (cached per load) ----------
  let cacheRef = null, cache = null;
  function H() {
    const d = dash.data('fao');
    if (d.status !== 'ok' || !d.data || !d.data.s) return null;
    if (d.data === cacheRef) return cache;
    const D = d.data;
    const bySp = new Map();
    for (let i = 0; i < D.s.length; i++) { const k = D.s[i]; if (!bySp.has(k)) bySp.set(k, []); bySp.get(k).push(i); }
    cacheRef = D;
    cache = { D, bySp, first: D.meta.first, last: D.meta.last, spIdx: new Map(D.species.map((s, i) => [s.code, i])), cIdx: new Map(D.countries.map((c, i) => [c.code, i])) };
    if (S.y1 == null) S.y1 = cache.last;
    if (S.year == null) S.year = cache.last;
    return cache;
  }
  const interestMap = () => { const m = new Map(); (P.species ? P.species() : []).forEach((s) => m.set(s.key || s.id, s.interest)); return m; };
  function defaultSel(h) {
    const im = interestMap();
    const sel = h.D.species.filter((s) => s.ikey && (im.get(s.ikey) || 0) >= 7).map((s) => s.code);
    return sel.length ? sel : ['PIL', 'SAA', 'SAE', 'MAC', 'MAS', 'VMA'];
  }
  P.histSel = (h) => { const p = dash.params().hsp; return Array.isArray(p) && p.length ? p : defaultSel(h); };
  const focus = () => { const f = dash.params().hfocus; return f == null || f === '' ? null : +f; };
  // every view that depends on the species / country selection is redrawn explicitly after a change
  const HDRAWS = ['histsel', 'histspecies', 'histmain', 'histbrush', 'histmap', 'histyear', 'histrank', 'hk-year', 'hk-latest', 'hk-prev', 'hk-avg', 'hk-avgv', 'hk-peak', 'hk-peaky', 'hk-vspeak'];
  const redrawHist = () => HDRAWS.forEach((id) => { try { dash.draw(id); } catch (e) { /* not mounted */ } });
  const setParamsH = (p) => { dash.setParams(p); redrawHist(); };
  const setSel = (codes) => setParamsH({ hsp: codes.length ? codes : null });

  // aggregate selected species into series by country (or by species when a country is focused)
  function aggregate(h, y0, y1) {
    const sel = P.histSel(h), f = focus();
    const n = y1 - y0 + 1, byKey = new Map();
    sel.forEach((code) => {
      const si = h.spIdx.get(code); if (si == null) return;
      (h.bySp.get(si) || []).forEach((i) => {
        const y = h.D.y[i] + 1950; if (y < y0 || y > y1) return;
        const ci = h.D.c[i];
        if (f != null && h.D.countries[ci].code !== f) return;
        const key = f != null ? 's' + si : 'c' + ci;
        if (!byKey.has(key)) byKey.set(key, new Float64Array(n));
        byKey.get(key)[y - y0] += h.D.t[i];
      });
    });
    const rank = [...byKey.entries()].map(([k, v]) => ({ k, v, w: d3.sum(v.slice(Math.max(0, n - 10))) })).sort((a, b) => b.w - a.w);
    const top = rank.slice(0, S.top), rest = rank.slice(S.top);
    const label = (k) => k[0] === 's' ? h.D.species[+k.slice(1)].name : h.D.countries[+k.slice(1)].name;
    const series = top.map((r) => ({ key: r.k, label: label(r.k), values: Array.from(r.v) }));
    if (rest.length) { const o = new Float64Array(n); rest.forEach((r) => r.v.forEach((x, j) => { o[j] += x; })); series.push({ key: 'other', label: `Other (${rest.length})`, values: Array.from(o), other: true }); }
    const years = d3.range(y0, y1 + 1);
    const total = years.map((_, j) => d3.sum(series, (s) => s.values[j]));
    return { years, series, total, byFocus: f != null };
  }
  function transform(agg) {
    const { series, total, years } = agg;
    if (S.mode === 'share') return series.map((s) => ({ ...s, values: s.values.map((v, j) => total[j] ? (v / total[j]) * 100 : 0) }));
    if (S.mode === 'index') {
      const n = years.length, from = Math.max(0, n - 10);
      return series.map((s) => { const base = d3.mean(s.values.slice(from)) || 0; return { ...s, values: s.values.map((v) => base ? (v / base) * 100 : null) }; });
    }
    return series;
  }
  const fmtT = (v) => v == null ? '—' : v >= 1e6 ? d3.format('.2f')(v / 1e6) + ' Mt' : v >= 1e3 ? d3.format(',.0f')(v / 1e3) + ' kt' : d3.format(',.0f')(v) + ' t';
  const unit = () => S.mode === 'share' ? '% of selection' : S.mode === 'index' ? 'index, last-10-yr avg = 100' : 'tonnes';

  // ---------- KPI calc (re-runs with species/country filters) ----------
  dash.calc('hist_kpis', {
    title: 'Catch history indicators',
    description: 'Total catch of the selected species (and country, if one is picked) in the latest FAO year, vs the previous year, the 10-year average and the peak year.',
    inputs: ['fao', 'interest'],
    fn: (fao, interest) => {
      if (!fao || !fao.s) return [];
      const p = dash.params();
      let sel = Array.isArray(p.hsp) && p.hsp.length ? p.hsp : null;
      if (!sel) {
        const im = new Map((interest || []).map((r) => [r.key || r.id, +r.interest || 0]));
        sel = fao.species.filter((s) => s.ikey && (im.get(s.ikey) || 0) >= 7).map((s) => s.code);
        if (!sel.length) sel = ['PIL', 'SAA', 'SAE', 'MAC', 'MAS', 'VMA'];
      }
      const want = new Set(sel.map((c) => fao.species.findIndex((s) => s.code === c)));
      const f = p.hfocus == null || p.hfocus === '' ? null : +p.hfocus;
      const byYear = new Map();
      for (let i = 0; i < fao.s.length; i++) {
        if (!want.has(fao.s[i])) continue;
        if (f != null && fao.countries[fao.c[i]].code !== f) continue;
        const y = fao.y[i] + 1950; byYear.set(y, (byYear.get(y) || 0) + fao.t[i]);
      }
      const last = fao.meta.last, v = (y) => byYear.get(y) || 0;
      let peakY = last, peak = 0; byYear.forEach((x, y) => { if (x > peak) { peak = x; peakY = y; } });
      const avg10 = [...Array(10).keys()].reduce((s, k) => s + v(last - k), 0) / 10;
      const pct = (a, b) => b ? Math.round((a / b - 1) * 1000) / 10 : null;
      return [{ year: last, latest: Math.round(v(last)), prev: Math.round(v(last - 1)), vs_prev_pct: pct(v(last), v(last - 1)), avg10: Math.round(avg10), vs_avg10_pct: pct(v(last), avg10), peak: Math.round(peak), peak_year: peakY, vs_peak_pct: pct(v(last), peak) }];
    }
  });
  const kpi = () => { const k = dash.data('hist_kpis'); return k.status === 'ok' && k.data && k.data[0] ? k.data[0] : null; };
  const PCT = { 'hk-prev': 'vs_prev_pct', 'hk-avg': 'vs_avg10_pct', 'hk-vspeak': 'vs_peak_pct' };
  const kdraw = (name, fn) => dash.draw(name, (el) => {
    const r = kpi(); el.textContent = r ? fn(r) : '—';
    if (dash.data('hist_kpis').status !== 'loading') el.classList.remove('dash-skeleton');
    if (PCT[name]) { const v = r ? r[PCT[name]] : null; el.classList.toggle('pmi-up', v != null && v >= 0); el.classList.toggle('pmi-down', v != null && v < 0); }
  });
  kdraw('hk-year', (r) => String(r.year));
  kdraw('hk-latest', (r) => fmtT(r.latest));
  kdraw('hk-prev', (r) => (r.vs_prev_pct > 0 ? '+' : '') + r.vs_prev_pct + '%');
  kdraw('hk-avg', (r) => (r.vs_avg10_pct > 0 ? '+' : '') + r.vs_avg10_pct + '%');
  kdraw('hk-avgv', (r) => fmtT(r.avg10));
  kdraw('hk-peak', (r) => fmtT(r.peak));
  kdraw('hk-peaky', (r) => String(r.peak_year));
  kdraw('hk-vspeak', (r) => (r.vs_peak_pct > 0 ? '+' : '') + r.vs_peak_pct + '%');

  // ---------- selection summary ----------
  dash.draw('histsel', (el) => {
    const h = H(); el.replaceChildren(); if (!h) { el.textContent = '—'; return; }
    const sel = P.histSel(h), f = focus();
    const names = sel.map((c) => h.D.species[h.spIdx.get(c)]?.name).filter(Boolean);
    const span = document.createElement('span');
    span.textContent = `${names.length} species: ${names.slice(0, 6).join(', ')}${names.length > 6 ? ` +${names.length - 6}` : ''}` + (f != null ? ` · country: ${h.D.countries[h.cIdx.get(f)]?.name || f}` : ' · all countries');
    el.appendChild(span);
    if (f != null) { const b = document.createElement('button'); b.type = 'button'; b.className = 'pmi-linkbtn'; b.textContent = '× clear country'; b.addEventListener('click', () => setParamsH({ hfocus: null })); el.appendChild(b); }
  });

  // ---------- species picker ----------
  const FAM = {
    sardine: /sardin|pilchard/i, mackerel: /mackerel/i, jack: /jack|horse mackerel|scad/i, anchovy: /anchov/i, herring: /herring|sprat|menhaden|capelin/i
  };
  dash.draw('histspecies', (el) => {
    const h = H(); el.replaceChildren(); if (!h) { el.textContent = '—'; return; }
    const sel = new Set(P.histSel(h)); const im = interestMap();
    const q = S.search.trim().toLowerCase();
    const list = h.D.species.filter((s) => !q || (s.name + ' ' + s.sci + ' ' + s.code).toLowerCase().includes(q));
    list.slice(0, q ? 60 : 36).forEach((s) => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'pmi-spchip' + (sel.has(s.code) ? ' on' : '');
      b.setAttribute('aria-pressed', String(sel.has(s.code)));
      const n = document.createElement('span'); n.textContent = s.name;
      const m = document.createElement('small'); m.textContent = `${fmtT(s.latest)}${s.ikey ? ' · ★' + (im.get(s.ikey) || '') : ''}`;
      b.title = `${s.sci} (${s.code}) · ${s.group}`;
      b.append(n, m);
      b.addEventListener('click', () => { const cur = new Set(P.histSel(h)); cur.has(s.code) ? cur.delete(s.code) : cur.add(s.code); setSel([...cur]); });
      el.appendChild(b);
    });
    if (!list.length) { const p = document.createElement('p'); p.className = 'pmi-empty'; p.textContent = 'No species matches.'; el.appendChild(p); }
  });
  document.querySelectorAll('#hist-search').forEach((inp) => inp.addEventListener('input', () => { S.search = inp.value; dash.draw('histspecies'); }));
  document.querySelectorAll('[data-hpreset]').forEach((b) => b.addEventListener('click', () => {
    const h = H(); if (!h) return; const v = b.getAttribute('data-hpreset');
    if (v === 'interest') return setSel(defaultSel(h));
    if (v === 'clear') return setSel([h.D.species[0].code]);
    if (v === 'all') return setSel(h.D.species.map((s) => s.code));
    const re = FAM[v]; let codes = h.D.species.filter((s) => re.test(s.name)).map((s) => s.code);
    if (v === 'mackerel') codes = h.D.species.filter((s) => /mackerel/i.test(s.name) && !/jack|horse/i.test(s.name)).map((s) => s.code);
    setSel(codes);
  }));
  document.querySelectorAll('[data-hmode]').forEach((b) => b.addEventListener('click', () => {
    S.mode = b.getAttribute('data-hmode');
    document.querySelectorAll('[data-hmode]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    dash.draw('histmain');
  }));
  document.querySelectorAll('#hist-top').forEach((sel) => sel.addEventListener('change', () => { S.top = +sel.value; dash.draw('histmain'); dash.draw('histbrush'); }));
  document.querySelectorAll('#hist-quotas').forEach((c) => c.addEventListener('change', () => { S.quotas = c.checked; dash.draw('histmain'); }));

  // ---------- quota overlay ----------
  function quotaSeries(h) {
    if (!S.quotas || S.mode === 'share' || S.mode === 'index') return [];
    const q = dash.data('quotas'); if (q.status !== 'ok') return [];
    const sel = P.histSel(h);
    const keys = new Set(sel.map((c) => h.D.species[h.spIdx.get(c)]?.ikey).filter(Boolean));
    const sp = (P.species ? P.species() : []).filter((s) => keys.has(s.key || s.id) && s.re);
    const rows = q.data.filter((r) => /Agreed TAC|Season quota|advice/.test(r.kind) && sp.some((s) => s.re.test(P.rowText(r))));
    const byStock = d3.groups(rows, (r) => r.stock_id + '|' + (/advice/.test(r.kind) ? 'Advice' : 'TAC'));
    return byStock.map(([k, rs]) => {
      const pts = d3.rollups(rs, (v) => d3.sum(v, (r) => +r.value_t || 0), (r) => +r.year).sort((a, b) => a[0] - b[0]);
      return { key: k, stock: rs[0].stock, kind: k.split('|')[1], pts, region: rs[0].region };
    });
  }

  // ---------- main chart ----------
  dash.draw('histmain', (el) => {
    el.replaceChildren();
    const h = H();
    const st = dash.data('fao').status;
    if (st === 'error') { el.textContent = 'Catch history failed to load.'; return; }
    if (!h) { el.textContent = '—'; return; }
    const y0 = Math.max(h.first, S.y0), y1 = Math.min(h.last, S.y1 || h.last);
    const agg = aggregate(h, y0, y1);
    if (!agg.series.length) { el.textContent = 'No catches recorded for this selection.'; return; }
    const series = transform(agg);
    const qs = quotaSeries(h).filter((s) => s.pts.some(([y]) => y >= y0 && y <= y1));
    const W = el.clientWidth || 800, H0 = Math.max(300, Math.min(460, W * 0.45));
    const svg = d3.select(el).append('svg').attr('viewBox', `0 0 ${W} ${H0}`).attr('role', 'img').attr('aria-label', `Catch of selected species by ${agg.byFocus ? 'species' : 'country'}, ${y0}-${y1}, ${unit()}`);
    const color = (s, i) => s.other ? 'var(--cds-chart-muted)' : dash.colors[i % dash.colors.length];
    const stacked = S.mode === 'stack' || S.mode === 'share';
    let ymax;
    let stackData = null;
    if (stacked) {
      const rows = agg.years.map((y, j) => { const o = { year: y }; series.forEach((s) => { o[s.key] = s.values[j] || 0; }); return o; });
      stackData = d3.stack().keys(series.map((s) => s.key))(rows);
      ymax = S.mode === 'share' ? 100 : d3.max(stackData[stackData.length - 1], (d) => d[1]);
    } else ymax = d3.max(series, (s) => d3.max(s.values));
    if (qs.length) ymax = Math.max(ymax, d3.max(qs, (s) => d3.max(s.pts, (p) => p[1])));
    const yfmt = S.mode === 'stack' || S.mode === 'lines' ? (v) => fmtT(v).replace(' ', '') : (v) => d3.format('.0f')(v);
    const tmp = svg.append('text').attr('class', 'axis').style('font-size', '12px').text(yfmt(ymax)); const lw = (tmp.node().getComputedTextLength() || 40) + 14; tmp.remove();
    const m = { t: 14, r: 14, b: 26, l: lw };
    const x = d3.scaleLinear().domain([y0, y1]).range([m.l, W - m.r]);
    const y = d3.scaleLinear().domain([0, ymax || 1]).nice().range([H0 - m.b, m.t]);
    svg.append('g').attr('class', 'grid').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(5).tickSize(-(W - m.l - m.r)).tickFormat('')).call((g) => g.select('.domain').remove());
    svg.append('g').attr('class', 'axis').attr('transform', `translate(0,${H0 - m.b})`).call(d3.axisBottom(x).ticks(Math.min(y1 - y0, Math.floor(W / 70))).tickFormat(d3.format('d')));
    svg.append('g').attr('class', 'axis').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(5).tickFormat(yfmt));
    const gSeries = svg.append('g');
    if (stacked) {
      const area = d3.area().x((d) => x(d.data.year)).y0((d) => y(d[0])).y1((d) => y(d[1]));
      gSeries.selectAll('path').data(stackData).join('path').attr('class', 'pmi-hs').attr('d', area)
        .style('fill', (d, i) => color(series[i], i)).attr('data-k', (d) => d.key);
    } else {
      const line = d3.line().defined((v) => v != null).x((v, j) => x(agg.years[j])).y((v) => y(v));
      gSeries.selectAll('path').data(series).join('path').attr('class', 'pmi-hs pmi-hl').attr('d', (s) => line(s.values))
        .style('stroke', (s, i) => color(s, i)).attr('data-k', (s) => s.key);
    }
    // quota overlay
    const gq = svg.append('g');
    qs.forEach((s) => {
      const pts = s.pts.filter(([yy]) => yy >= y0 && yy <= y1);
      const ln = d3.line().curve(d3.curveStepAfter).x((p) => x(p[0])).y((p) => y(p[1]));
      gq.append('path').attr('class', 'pmi-qline' + (s.kind === 'Advice' ? ' adv' : '')).attr('d', ln(pts.length === 1 ? [pts[0], [Math.min(y1, pts[0][0] + 1), pts[0][1]]] : pts));
      gq.selectAll(null).data(pts).join('circle').attr('class', 'pmi-qpt' + (s.kind === 'Advice' ? ' adv' : '')).attr('cx', (p) => x(p[0])).attr('cy', (p) => y(p[1])).attr('r', 3.5);
    });
    // crosshair + tooltip
    const tip = d3.select(el).append('div').attr('class', 'pmi-tip pmi-tip-wide').style('display', 'none');
    const vline = svg.append('line').attr('class', 'pmi-vline').attr('y1', m.t).attr('y2', H0 - m.b).style('display', 'none');
    svg.append('rect').attr('x', m.l).attr('y', m.t).attr('width', W - m.l - m.r).attr('height', H0 - m.t - m.b).attr('fill', 'transparent')
      .on('mousemove touchmove', (ev) => {
        const [px] = d3.pointer(ev, svg.node()); const yr = Math.round(x.invert(px)); const j = yr - y0; if (j < 0 || j >= agg.years.length) return;
        vline.attr('x1', x(yr)).attr('x2', x(yr)).style('display', null);
        const items = series.map((s, i) => ({ s, i, v: s.values[j] })).filter((d) => d.v).sort((a, b) => b.v - a.v);
        tip.selectAll('*').remove();
        tip.append('div').attr('class', 'pmi-tip-h').text(`${yr} · total ${fmtT(agg.total[j])}`);
        items.slice(0, 12).forEach((d) => { const r = tip.append('div').attr('class', 'pmi-tip-r'); r.append('span').attr('class', 'pmi-sw').style('background', color(d.s, d.i)); r.append('span').text(d.s.label); r.append('b').text(S.mode === 'stack' || S.mode === 'lines' ? fmtT(d.v) : d3.format('.1f')(d.v) + (S.mode === 'share' ? '%' : '')); });
        qs.forEach((q) => { const p = q.pts.find(([yy]) => yy === yr); if (p) { const r = tip.append('div').attr('class', 'pmi-tip-r'); r.append('span').attr('class', 'pmi-sw q'); r.append('span').text(`${q.kind}: ${q.stock}`); r.append('b').text(fmtT(p[1])); } });
        const [ex, ey] = d3.pointer(ev, el);
        tip.style('display', null).style('left', (ex > el.clientWidth / 2 ? ex - 300 : ex + 16) + 'px').style('top', Math.max(0, ey - 40) + 'px');
      })
      .on('mouseleave', () => { tip.style('display', 'none'); vline.style('display', 'none'); })
      .on('click', (ev) => { const [px] = d3.pointer(ev, svg.node()); S.year = Math.round(x.invert(px)); document.querySelectorAll('#hist-year').forEach((r) => { r.value = String(S.year); }); dash.draw('histyear'); dash.draw('histmap'); dash.draw('histrank'); dash.draw('histmain'); });
    // year marker for map/ranking
    if (S.year >= y0 && S.year <= y1) svg.append('line').attr('class', 'pmi-yearline').attr('x1', x(S.year)).attr('x2', x(S.year)).attr('y1', m.t).attr('y2', H0 - m.b);
    // legend (click = isolate / drill down)
    const lg = d3.select(el).append('div').attr('class', 'pmi-hlegend');
    series.forEach((s, i) => {
      const b = lg.append('button').attr('type', 'button').attr('class', 'pmi-lgb');
      b.append('span').attr('class', 'pmi-sw').style('background', color(s, i)); b.append('span').text(s.label);
      b.on('mouseenter', () => gSeries.selectAll('.pmi-hs').classed('dim', function () { return this.getAttribute('data-k') !== s.key; }))
        .on('mouseleave', () => gSeries.selectAll('.pmi-hs').classed('dim', false))
        .on('click', () => {
          if (s.other) return;
          if (s.key[0] === 'c') setParamsH({ hfocus: h.D.countries[+s.key.slice(1)].code });
          else setSel([h.D.species[+s.key.slice(1)].code]);
        });
    });
    qs.forEach((q) => { const b = lg.append('span').attr('class', 'pmi-lgb'); b.append('span').attr('class', 'pmi-sw q' + (q.kind === 'Advice' ? ' adv' : '')); b.append('span').text(`${q.kind}: ${q.stock}`); });
  });

  // ---------- range brush ----------
  dash.draw('histbrush', (el) => {
    el.replaceChildren();
    const h = H(); if (!h) return;
    const agg = aggregate(h, h.first, h.last);
    const W = el.clientWidth || 800, Hb = 56, m = { l: 10, r: 10, t: 4, b: 18 };
    const x = d3.scaleLinear().domain([h.first, h.last]).range([m.l, W - m.r]);
    const y = d3.scaleLinear().domain([0, d3.max(agg.total) || 1]).range([Hb - m.b, m.t]);
    const svg = d3.select(el).append('svg').attr('viewBox', `0 0 ${W} ${Hb}`).attr('role', 'img').attr('aria-label', 'Total catch of the selection 1950 onwards; drag to choose the years shown above');
    svg.append('path').attr('class', 'pmi-ctx').attr('d', d3.area().x((v, j) => x(agg.years[j])).y0(y(0)).y1((v) => y(v))(agg.total));
    svg.append('g').attr('class', 'axis').attr('transform', `translate(0,${Hb - m.b})`).call(d3.axisBottom(x).ticks(Math.floor(W / 80)).tickFormat(d3.format('d')));
    const brush = d3.brushX().extent([[m.l, m.t], [W - m.r, Hb - m.b]]).on('end', (ev) => {
      if (!ev.sourceEvent) return;
      if (!ev.selection) { S.y0 = h.first; S.y1 = h.last; } else { S.y0 = Math.round(x.invert(ev.selection[0])); S.y1 = Math.max(S.y0 + 2, Math.round(x.invert(ev.selection[1]))); }
      dash.draw('histmain');
    });
    const gb = svg.append('g').attr('class', 'pmi-brush').call(brush);
    gb.call(brush.move, [x(Math.max(h.first, S.y0)), x(Math.min(h.last, S.y1 || h.last))]);
  });
  document.querySelectorAll('[data-hrange]').forEach((b) => b.addEventListener('click', () => {
    const h = H(); if (!h) return; const n = +b.getAttribute('data-hrange');
    S.y1 = h.last; S.y0 = n ? h.last - n + 1 : h.first; dash.draw('histbrush'); dash.draw('histmain');
  }));

  // ---------- time-lapse choropleth ----------
  function yearByCountry(h, year) {
    const sel = P.histSel(h), m = new Map();
    sel.forEach((code) => { const si = h.spIdx.get(code); (h.bySp.get(si) || []).forEach((i) => { if (h.D.y[i] + 1950 === year) { const c = h.D.countries[h.D.c[i]].code; m.set(c, (m.get(c) || 0) + h.D.t[i]); } }); });
    return m;
  }
  dash.draw('histmap', {
    mount(el) {
      el.replaceChildren();
      const svg = d3.select(el).append('svg').attr('role', 'img').attr('aria-label', 'World map of catches of the selected species in the chosen year');
      const g = svg.append('g');
      const tip = d3.select(el).append('div').attr('class', 'pmi-tip').style('display', 'none');
      const zoom = d3.zoom().scaleExtent([1, 10]).on('zoom', (e) => { g.attr('transform', e.transform); g.selectAll('path').attr('stroke-width', 0.5 / e.transform.k); });
      svg.call(zoom).on('dblclick.zoom', null);
      return { svg, g, tip };
    },
    update(el, made) {
      const h = H(); const w = dash.data('world');
      if (!h || w.status !== 'ok' || !w.data?.features) return;
      const W = el.clientWidth || 700, Hm = Math.round(Math.max(260, Math.min(W * 0.5, 440)));
      made.svg.attr('viewBox', `0 0 ${W} ${Hm}`);
      const proj = d3.geoNaturalEarth1().fitExtent([[4, 4], [W - 4, Hm - 4]], { type: 'Sphere' });
      const path = d3.geoPath(proj);
      const vals = yearByCountry(h, S.year);
      const max = d3.max([...vals.values()]) || 1;
      const op = d3.scaleSqrt().domain([0, max]).range([0.08, 1]);
      const f = focus();
      made.g.selectAll('path.pmi-ocean').data([1]).join('path').attr('class', 'pmi-ocean').attr('d', path({ type: 'Sphere' }));
      made.g.selectAll('path.pmi-hc').data(w.data.features, (d) => d.id).join('path').attr('class', (d) => 'pmi-hc' + (+d.id === f ? ' is-sel' : ''))
        .attr('d', path)
        .style('fill', (d) => vals.get(+d.id) ? dash.colors[0] : null)
        .style('fill-opacity', (d) => vals.get(+d.id) ? op(vals.get(+d.id)) : null)
        .on('mousemove', (e, d) => { const [px, py] = d3.pointer(e, el); const v = vals.get(+d.id); const ci = h.cIdx.get(+d.id); const nm = ci != null ? h.D.countries[ci].name : d.properties.name; made.tip.style('display', null).style('left', Math.min(px + 12, W - 240) + 'px').style('top', (py + 12) + 'px').text(`${nm} ${S.year}: ${v ? fmtT(v) : 'no catch reported'}`); })
        .on('mouseleave', () => made.tip.style('display', 'none'))
        .on('click', (e, d) => { if (vals.get(+d.id) || h.cIdx.has(+d.id)) setParamsH({ hfocus: +d.id === f ? null : +d.id }); });
    }
  });
  dash.draw('histyear', (el) => { const h = H(); el.textContent = h ? String(S.year) : '—'; });
  document.querySelectorAll('#hist-year').forEach((r) => {
    r.addEventListener('input', () => { S.year = +r.value; dash.draw('histyear'); dash.draw('histmap'); dash.draw('histrank'); dash.draw('histmain'); });
  });
  dash.onData(() => { const h = H(); if (!h) return; document.querySelectorAll('#hist-year').forEach((r) => { if (document.activeElement !== r) r.value = String(S.year); }); });
  function stopPlay() { if (S.playing) { clearInterval(S.playing); S.playing = null; } document.querySelectorAll('#hist-play').forEach((b) => b.setAttribute('aria-pressed', 'false')); }
  document.querySelectorAll('#hist-play').forEach((b) => b.addEventListener('click', () => {
    const h = H(); if (!h) return;
    if (S.playing) return stopPlay();
    b.setAttribute('aria-pressed', 'true');
    if (S.year >= h.last) S.year = Math.max(h.first, S.y0);
    S.playing = setInterval(() => {
      S.year += 1;
      if (S.year >= h.last) { S.year = h.last; stopPlay(); }
      document.querySelectorAll('#hist-year').forEach((r) => { r.value = String(S.year); });
      dash.draw('histyear'); dash.draw('histmap'); dash.draw('histrank');
    }, 420);
  }));

  // ---------- ranking ----------
  dash.draw('histrank', (el) => {
    el.replaceChildren();
    const h = H(); if (!h) { el.textContent = '—'; return; }
    const now = yearByCountry(h, S.year), then = yearByCountry(h, S.year - 10);
    const rows = [...now.entries()].map(([c, v]) => ({ c, v, p: then.get(c) || 0 })).sort((a, b) => b.v - a.v).slice(0, 15);
    if (!rows.length) { el.textContent = 'No catches recorded in this year.'; return; }
    const max = rows[0].v, f = focus();
    rows.forEach((r, i) => {
      const ci = h.cIdx.get(r.c);
      const b = document.createElement('button'); b.type = 'button'; b.className = 'pmi-rank' + (r.c === f ? ' on' : '');
      const n = document.createElement('span'); n.className = 'pmi-rank-n'; n.textContent = `${i + 1}. ${h.D.countries[ci].name}`;
      const bar = document.createElement('span'); bar.className = 'pmi-rank-bar'; bar.style.width = `${(r.v / max) * 100}%`; bar.style.background = dash.colors[0];
      const v = document.createElement('span'); v.className = 'pmi-rank-v'; v.textContent = fmtT(r.v);
      const ch = document.createElement('span'); const pc = r.p ? (r.v / r.p - 1) * 100 : null;
      ch.className = 'pmi-rank-c ' + (pc == null ? '' : pc >= 0 ? 'pmi-up' : 'pmi-down'); ch.textContent = pc == null ? 'new' : `${pc > 0 ? '+' : ''}${d3.format('.0f')(pc)}% vs ${S.year - 10}`;
      const track = document.createElement('span'); track.className = 'pmi-rank-track'; track.appendChild(bar);
      b.append(n, track, v, ch);
      b.addEventListener('click', () => setParamsH({ hfocus: r.c === f ? null : r.c }));
      el.appendChild(b);
    });
  });
})();

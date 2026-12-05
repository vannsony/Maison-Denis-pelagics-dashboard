// ===== Price intelligence: every published 2026 price level, with context, in USD =====
(function () {
  const UNITKG = { kg: 1, t: 0.001, lb: 1 / 0.45359237, jin: 2 }; // multiply a per-unit price by this to get per kg
  dash.calc('price_obs_usd', {
    title: 'Price observations in USD',
    description: 'For each price observation: the price (the midpoint when only a low-high range is published), its USD equivalent at the ECB / central-bank reference rate closest to the observation date (fx_rates), and USD per kg where the unit allows (t, lb, jin = 0.5 kg; Norwegian minimum prices in øre/g = NOK x10 per kg).',
    inputs: ['price_obs', 'fx_rates'],
    fn: (rows, fx) => {
      const num = (v) => { const x = parseFloat(String(v).replace(/,/g, '')); return Number.isFinite(x) ? x : null; };
      const by = {};
      fx.forEach((r) => { const v = num(r.per_usd); if (v > 0) (by[r.currency] = by[r.currency] || []).push({ t: Date.parse(r.date), d: r.date, v }); });
      Object.values(by).forEach((a) => a.sort((x, y) => x.t - y.t));
      const rate = (cur, date) => {
        if (cur === 'USD') return { v: 1, d: date, gap: 0 };
        const a = by[cur]; if (!a) return null;
        const t = Date.parse(date) || Date.now(); let best = null, bd = Infinity;
        for (const r of a) { const dist = r.t <= t + 43200000 ? t - r.t : (r.t - t) * 1.5; if (dist < bd) { bd = dist; best = r; } }
        return best ? { v: best.v, d: best.d, gap: Math.round(Math.abs(t - best.t) / 864e5) } : null;
      };
      return rows.map((r) => {
        const lo = num(r.value_low), hi = num(r.value_high), v = num(r.value);
        const mid = v != null ? v : lo != null && hi != null ? (lo + hi) / 2 : lo != null ? lo : hi;
        let cur = (r.currency || '').toUpperCase(), unit = (r.unit || '').toLowerCase(), f = 1;
        if (unit === 'øre/g' && cur === 'NOK') { unit = 'kg'; f = 10; }
        const x = cur ? rate(cur, r.date) : null;
        const k = UNITKG[unit];
        const usd = (p) => (p == null || !x ? null : (p * f) / x.v);
        const perKg = (p) => (k == null || usd(p) == null ? null : Math.round(usd(p) * k * 1000) / 1000);
        return { id: r.id, mid, is_range: v == null && lo != null && hi != null, usd_per_unit: usd(mid) == null ? null : Math.round(usd(mid) * 1000) / 1000, usd_per_kg: perKg(mid), usd_low_kg: perKg(lo), usd_high_kg: perKg(hi), fx_rate: x ? x.v : null, fx_date: x ? x.d : null, fx_gap_days: x ? x.gap : null };
      });
    }
  });
})();

(function () {
  const P = window.pmi;
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const get = (id) => { const d = dash.data(id); return d.status === 'ok' ? d.data : []; };
  const f2 = d3.format(',.2f'), f0 = d3.format(',.0f');
  const usdFmt = (v) => (v == null ? '—' : v >= 100 ? f0(v) : v >= 10 ? d3.format(',.1f')(v) : f2(v));
  // supply chain stage of a price, in chain order
  const CATS = ['Landing', 'Export (FOB / unit value)', 'Import (CFR / CIF / unit value)', 'Wholesale', 'Retail', 'Index / other'];
  const catOf = (r) => {
    const i = (r.incoterm || '').toLowerCase();
    if (/ex-vessel|first sale|auction|minimum/.test(i)) return CATS[0];
    if (/fob|export|exw/.test(i)) return CATS[1];
    if (/cfr|cif|import|ddp|cnf/.test(i)) return CATS[2];
    if (/wholesale/.test(i)) return CATS[3];
    if (/retail/.test(i)) return CATS[4];
    return CATS[5];
  };
  const colOf = (c) => dash.colors[CATS.indexOf(c) % dash.colors.length];
  const GROUPS = { fish: 'All fish (fresh & frozen)', sardine: 'Sardine-type (sardine, sardinella, sprat)', mackerel: 'Mackerel-type (mackerel, chub, Indian)', jack: 'Jack / horse mackerel, scad', herring: 'Herring', canned: 'Canned sardine & mackerel', meal: 'Fishmeal', oil: 'Fish oil', all: 'Everything' };
  const inGroup = (g, k) => k === 'all' ? true : k === 'fish' ? !/Canned|Fishmeal|Fish oil/.test(g) : k === 'sardine' ? /^(Sardine|Sardinella|Sprat|Thread herring)$/.test(g) : k === 'mackerel' ? /^(Mackerel|Chub mackerel|Indian mackerel)$/.test(g) : k === 'jack' ? g === 'Jack/horse mackerel' : k === 'herring' ? g === 'Herring' : k === 'canned' ? /^Canned/.test(g) : k === 'meal' ? g === 'Fishmeal' : k === 'oil' ? g === 'Fish oil' : true;
  const S = { grp: 'mackerel', cat: '', origin: '', market: '', conf: '', q: '', sel: null, more: false };

  const pdateOf = (r) => { if (r.period_start && r.period_end) { const a = Date.parse(r.period_start), b = Date.parse(r.period_end); if (a && b) return new Date((a + b) / 2).toISOString().slice(0, 10); } return r.period_start || r.date; };
  const when = (r) => (r.period_start ? (r.period_end && r.period_end !== r.period_start ? `${r.period_start} to ${r.period_end}` : r.period_start) : r.date);
  const usdMap = () => new Map(get('price_obs_usd').map((x) => [x.id, x]));
  const rows = () => {
    const u = usdMap();
    return get('price_obs').map((r) => ({ ...r, pdate: pdateOf(r), cat: catOf(r), u: u.get(r.id) || {} })).filter((r) => inGroup(r.group, S.grp)
      && (!S.cat || r.cat === S.cat) && (!S.origin || r.origin_country === S.origin) && (!S.market || r.market_country === S.market)
      && (!S.conf || (S.conf === 'High' ? r.confidence === 'High' : r.confidence !== 'Low'))
      && (!S.q || [r.species_common, r.species_sci, r.product, r.presentation, r.size_grade, r.origin_country, r.origin_area, r.market_country, r.market_place, r.source, r.counterparty].join(' ').toLowerCase().includes(S.q)));
  };
  const redraw = () => ['px-kpis', 'px-chart', 'px-ladder', 'px-detail', 'px-rows', 'px-origin', 'px-market'].forEach((x) => dash.draw(x));
  document.querySelectorAll('#px-group').forEach((s) => { s.replaceChildren(...Object.entries(GROUPS).map(([k, v]) => new Option(v, k))); s.value = S.grp; s.addEventListener('change', () => { S.grp = s.value; S.sel = null; S.origin = ''; S.market = ''; redraw(); }); });
  document.querySelectorAll('#px-cat').forEach((s) => { s.replaceChildren(new Option('All stages', ''), ...CATS.map((c) => new Option(c, c))); s.addEventListener('change', () => { S.cat = s.value; S.sel = null; redraw(); }); });
  document.querySelectorAll('#px-conf').forEach((s) => s.addEventListener('change', () => { S.conf = s.value; redraw(); }));
  document.querySelectorAll('#px-search').forEach((i) => i.addEventListener('input', () => { S.q = i.value.trim().toLowerCase(); redraw(); }));
  const listSel = (id, field, key) => dash.draw(id, (sel) => {
    const base = get('price_obs').filter((r) => inGroup(r.group, S.grp));
    const vals = d3.rollups(base, (v) => v.length, (r) => r[field]).filter(([v]) => v).sort((a, b) => b[1] - a[1]);
    sel.replaceChildren(new Option(key === 'origin' ? 'All origins' : 'All markets', ''), ...vals.map(([v, n]) => new Option(`${v} (${n})`, v)));
    sel.value = S[key]; sel.onchange = () => { S[key] = sel.value; S.sel = null; redraw(); };
  });
  listSel('px-origin', 'origin_country', 'origin'); listSel('px-market', 'market_country', 'market');

  dash.draw('px-kpis', (box) => {
    box.replaceChildren();
    const all = get('price_obs'); const rs = rows();
    const withKg = rs.filter((r) => r.u.usd_per_kg != null);
    const latest = rs.map((r) => r.pdate).sort().pop();
    const k = (lab, val, sub) => { const c = el('div', 'pmi-card'); c.append(el('p', 'pmi-kpi-label', lab), el('p', 'pmi-kpi-value', val), el('p', 'pmi-kpi-sub', sub)); box.append(c); };
    k('Price observations', f0(rs.length), `of ${f0(all.length)} in the database · ${withKg.length} convertible to USD/kg`);
    k('Sources', f0(new Set(rs.map((r) => r.source)).size), `${rs.filter((r) => r.confidence === 'High').length} high-confidence (official / auction)`);
    k('Origins · markets', `${new Set(rs.map((r) => r.origin_country).filter(Boolean)).size} · ${new Set(rs.map((r) => r.market_country).filter(Boolean)).size}`, 'countries');
    const med = d3.median(withKg.filter((r) => r.pdate >= new Date(Date.now() - 90 * 864e5).toISOString().slice(0, 10)), (r) => r.u.usd_per_kg);
    k('Median, last 90 days', med == null ? '—' : `USD ${usdFmt(med)}/kg`, `all stages mixed · latest ${latest || '—'}`);
  });

  // dot plot over time, one colour per supply-chain stage, monthly median line
  dash.draw('px-chart', (box) => {
    box.replaceChildren();
    const rs = rows().filter((r) => r.u.usd_per_kg != null && r.pdate);
    if (!rs.length) { box.append(el('p', 'pmi-empty', 'No price convertible to USD per kg for these filters.')); return; }
    const W = Math.max(320, box.clientWidth || 700), H = 340, m = { t: 12, r: 16, b: 26, l: 52 };
    const svg = d3.select(box).append('svg').attr('viewBox', `0 0 ${W} ${H}`).attr('role', 'img').attr('aria-label', 'Price observations over time in USD per kg, coloured by supply-chain stage');
    const t0 = new Date('2026-01-01'), t1 = new Date(Math.max(Date.now(), d3.max(rs, (r) => Date.parse(r.pdate))));
    const x = d3.scaleUtc().domain([d3.min(rs, (r) => new Date(r.pdate)) < t0 ? new Date('2025-12-01') : t0, t1]).range([m.l, W - m.r]).clamp(true);
    const vals = rs.map((r) => r.u.usd_high_kg ?? r.u.usd_per_kg).sort(d3.ascending);
    const cap = d3.quantile(vals, 0.98) * 1.15;
    const y = d3.scaleLinear().domain([0, cap]).nice().range([H - m.b, m.t]);
    svg.append('g').attr('class', 'grid').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(5).tickSize(-(W - m.l - m.r)).tickFormat('')).call((g) => g.select('.domain').remove());
    svg.append('g').attr('class', 'axis').attr('transform', `translate(0,${H - m.b})`).call(d3.axisBottom(x).ticks(d3.utcMonth.every(1)).tickFormat(d3.utcFormat('%b')).tickSizeOuter(0));
    svg.append('g').attr('class', 'axis').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(5).tickFormat((d) => '$' + d)).call((g) => g.select('.domain').remove());
    svg.append('text').attr('class', 'px-ylab').attr('x', m.l).attr('y', m.t - 2).text('USD per kg');
    // monthly median (context line)
    const months = d3.rollups(rs, (v) => d3.median(v, (r) => r.u.usd_per_kg), (r) => r.pdate.slice(0, 7)).sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([mo, v]) => ({ t: new Date(mo + '-15'), v }));
    if (months.length > 1) svg.append('path').attr('class', 'px-med').attr('d', d3.line().x((d) => x(d.t)).y((d) => y(Math.min(d.v, cap))).curve(d3.curveMonotoneX)(months));
    const tip = d3.select(box).append('div').attr('class', 'pmi-tip').style('display', 'none');
    const jitter = (id) => ((parseInt(id.replace(/\D/g, ''), 10) * 2654435761) % 1000) / 1000 - 0.5;
    const g = svg.append('g');
    const pts = rs.map((r) => ({ r, cx: x(new Date(r.pdate)) + jitter(r.id) * 14, v: r.u.usd_per_kg }));
    g.selectAll('line.px-rng').data(pts.filter((p) => p.r.u.usd_low_kg != null && p.r.u.usd_high_kg != null)).join('line').attr('class', 'px-rng')
      .attr('x1', (p) => p.cx).attr('x2', (p) => p.cx).attr('y1', (p) => y(Math.min(p.r.u.usd_low_kg, cap))).attr('y2', (p) => y(Math.min(p.r.u.usd_high_kg, cap))).style('stroke', (p) => colOf(p.r.cat));
    g.selectAll('path.px-dot').data(pts, (p) => p.r.id).join('path')
      .attr('class', (p) => 'px-dot' + (p.r.id === S.sel ? ' is-sel' : ''))
      .attr('d', (p) => d3.symbol().type(p.v > cap ? d3.symbolTriangle : d3.symbolCircle).size(p.r.id === S.sel ? 110 : 52)())
      .attr('transform', (p) => `translate(${p.cx},${y(Math.min(p.v, cap))})`)
      .style('fill', (p) => colOf(p.r.cat))
      .on('mousemove', (e, p) => { const [px, py] = d3.pointer(e, box); tip.style('display', null).style('left', Math.min(px + 12, box.clientWidth - 330) + 'px').style('top', (py - 10) + 'px').text(`${when(p.r)} · ${p.r.species_common}${p.r.size_grade ? ' ' + p.r.size_grade : ''} · ${p.r.origin_country || '?'} → ${p.r.market_country || p.r.market_place || '?'} · ${p.r.incoterm || p.r.cat}: USD ${usdFmt(p.v)}/kg (${p.r.value || p.r.value_low + '–' + p.r.value_high} ${p.r.currency}/${p.r.unit})`); })
      .on('mouseleave', () => tip.style('display', 'none'))
      .on('click', (e, p) => { S.sel = p.r.id; dash.draw('px-detail'); dash.draw('px-chart'); });
    const note = document.getElementById('px-chart-note');
    if (note) note.textContent = `${rs.length} observations. Vertical bars are published ranges (dot = midpoint). Grey line: monthly median. ${pts.some((p) => p.v > cap) ? 'Triangles at the top are above the scale (' + pts.filter((p) => p.v > cap).length + ').' : ''}`;
  });
  dash.draw('px-legend', (box) => {
    box.replaceChildren();
    CATS.forEach((c) => { const s = el('span', null, c); s.style.setProperty('--sw', colOf(c)); box.append(s); });
    const t = el('span', 'dm-shapes', '— monthly median'); box.append(t);
  });

  // price ladder: median USD/kg by supply-chain stage
  dash.draw('px-ladder', (box) => {
    box.replaceChildren();
    const rs = rows().filter((r) => r.u.usd_per_kg != null);
    const data = CATS.map((c) => { const v = rs.filter((r) => r.cat === c).map((r) => r.u.usd_per_kg); return { c, n: v.length, med: d3.median(v), q1: d3.quantile(v.sort(d3.ascending), 0.25), q3: d3.quantile(v, 0.75) }; }).filter((d) => d.n);
    if (!data.length) { box.append(el('p', 'pmi-empty', '—')); return; }
    const W = Math.max(260, box.clientWidth || 340), rh = 34, m = { t: 6, r: 70, b: 22, l: 8 }, H = m.t + m.b + data.length * rh;
    const svg = d3.select(box).append('svg').attr('viewBox', `0 0 ${W} ${H}`).attr('role', 'img').attr('aria-label', 'Median price in USD per kg by supply-chain stage');
    const x = d3.scaleLinear().domain([0, d3.max(data, (d) => d.q3 ?? d.med) * 1.1]).nice().range([m.l, W - m.r]);
    svg.append('g').attr('class', 'axis').attr('transform', `translate(0,${H - m.b})`).call(d3.axisBottom(x).ticks(4).tickFormat((d) => '$' + d).tickSizeOuter(0));
    const tip = d3.select(box).append('div').attr('class', 'pmi-tip').style('display', 'none');
    const g = svg.selectAll('g.px-lad').data(data).join('g').attr('class', 'px-lad').attr('transform', (d, i) => `translate(0,${m.t + i * rh})`).style('cursor', 'pointer')
      .on('click', (e, d) => { S.cat = S.cat === d.c ? '' : d.c; document.querySelectorAll('#px-cat').forEach((s) => { s.value = S.cat; }); redraw(); })
      .on('mousemove', (e, d) => { const [px, py] = d3.pointer(e, box); tip.style('display', null).style('left', Math.min(px + 12, box.clientWidth - 260) + 'px').style('top', (py - 10) + 'px').text(`${d.c}: median USD ${usdFmt(d.med)}/kg, middle half ${usdFmt(d.q1)}–${usdFmt(d.q3)} (n = ${d.n})`); })
      .on('mouseleave', () => tip.style('display', 'none'));
    g.append('text').attr('class', 'px-ltxt').attr('x', m.l).attr('y', 11).text((d) => `${d.c} · n ${d.n}`);
    g.append('rect').attr('x', x(0)).attr('y', 15).attr('height', 10).attr('rx', 2).attr('width', (d) => Math.max(2, x(d.med) - x(0))).style('fill', (d) => colOf(d.c));
    g.filter((d) => d.q1 != null && d.n >= 4).append('line').attr('class', 'px-iqr').attr('x1', (d) => x(d.q1)).attr('x2', (d) => x(d.q3)).attr('y1', 20).attr('y2', 20);
    g.append('text').attr('class', 'px-lval').attr('x', (d) => x(Math.max(d.med, d.q3 ?? 0)) + 6).attr('y', 24).text((d) => `$${usdFmt(d.med)}`);
  });

  const FIELDS = [['species_sci', 'Scientific name'], ['product', 'Product'], ['presentation', 'Presentation'], ['size_grade', 'Size / grade'], ['origin_area', 'Origin area'], ['market_place', 'Market / place'], ['incoterm', 'Incoterm / basis'], ['price_type', 'Price type'], ['period_start', 'Period from'], ['period_end', 'Period to'], ['volume', 'Volume'], ['counterparty', 'Buyer / seller'], ['source_type', 'Source type'], ['confidence', 'Confidence'], ['excerpt', 'Source excerpt'], ['notes', 'Notes']];
  dash.draw('px-detail', (box) => {
    box.replaceChildren();
    const r = S.sel ? rows().find((x) => x.id === S.sel) || get('price_obs').map((x) => ({ ...x, pdate: pdateOf(x), cat: catOf(x), u: usdMap().get(x.id) || {} })).find((x) => x.id === S.sel) : null;
    if (!r) { box.append(el('h3', 'pmi-d-title', 'Price detail'), el('p', 'pmi-d-sub', 'Click a dot on the chart or a row in the table to see the full context of a price: incoterm, size, origin and market, the source excerpt and the exchange rate used.')); return; }
    const h = el('h3', 'pmi-d-title', `${r.species_common}${r.size_grade ? ' · ' + r.size_grade : ''}`); h.dataset.source = 'price_obs'; h.dataset.field = 'species_common'; h.dataset.where = 'id=' + encodeURIComponent(r.id);
    const price = el('p', 'px-big', `${r.value || (r.value_low + '–' + r.value_high)} ${r.currency}/${r.unit}`);
    price.dataset.source = 'price_obs'; price.dataset.field = r.value ? 'value' : 'value_low'; price.dataset.where = 'id=' + encodeURIComponent(r.id);
    const usd = r.u.usd_per_kg != null ? `≈ USD ${usdFmt(r.u.usd_per_kg)}/kg` : r.u.usd_per_unit != null ? `≈ USD ${usdFmt(r.u.usd_per_unit)}/${r.unit}` : 'no USD reference rate';
    box.append(h, el('p', 'pmi-d-sub', `${when(r)}${r.period_start ? ' (published ' + r.date + ')' : ''} · ${r.origin_country || 'origin not stated'} → ${r.market_country || r.market_place || 'market not stated'} · ${r.cat}`), price,
      el('p', 'pmi-d-sub', `${usd}${r.u.is_range ? ' (midpoint of range)' : ''}${r.u.fx_rate && r.currency !== 'USD' ? ` at ${r.u.fx_rate} ${r.currency}/USD (${r.u.fx_date}${r.u.fx_gap_days > 31 ? ', ' + r.u.fx_gap_days + ' days from the price date' : ''})` : ''}`));
    const dl = el('dl', 'mg-dl'); FIELDS.forEach(([k, lab]) => { if (r[k]) dl.append(el('dt', null, lab), el('dd', null, r[k])); }); box.append(dl);
    const s = el('p', 'pmi-d-src'); P.link(s, r.source, r.url); box.append(s);
  });

  dash.draw('px-rows', (tb) => {
    tb.replaceChildren();
    const d = dash.data('price_obs');
    if (d.status === 'error') { const tr = el('tr'); const td = el('td', 'pmi-empty', 'Failed to load.'); td.colSpan = 10; tr.append(td); tb.append(tr); return; }
    if (d.status !== 'ok') return;
    const rs = rows().sort((a, b) => (a.pdate < b.pdate ? 1 : a.pdate > b.pdate ? -1 : 0));
    rs.slice(0, S.more ? rs.length : 150).forEach((r) => {
      const tr = el('tr'); tr.dataset.key = r.id; tr.style.cursor = 'pointer'; if (r.id === S.sel) tr.classList.add('is-sel');
      const st = el('td'); const sw = el('span', 'pmi-dot'); sw.style.background = colOf(r.cat); st.append(sw, el('span', null, ' ' + (r.incoterm || r.cat)));
      const src = el('td'); P.link(src, r.source, r.url);
      tr.append(el('td', null, when(r)), el('td', null, r.species_common), el('td', null, [r.product, r.presentation].filter(Boolean).join(' · ')), el('td', null, r.size_grade),
        el('td', null, `${r.origin_country || '—'} → ${r.market_country || r.market_place || '—'}`), st,
        el('td', 'num', `${r.value || (r.value_low + '–' + r.value_high)} ${r.currency}/${r.unit}`), el('td', 'num', r.u.usd_per_kg != null ? usdFmt(r.u.usd_per_kg) : r.u.usd_per_unit != null ? `${usdFmt(r.u.usd_per_unit)}/${r.unit}` : '—'),
        el('td', null, r.confidence), src);
      tr.addEventListener('click', () => { S.sel = r.id; dash.draw('px-detail'); dash.draw('px-chart'); document.getElementById('px-chartcard')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
      tb.append(tr);
    });
    const more = document.getElementById('px-more');
    if (more) { more.hidden = rs.length <= 150; more.textContent = S.more ? 'Show the latest 150 only' : `Show all ${rs.length}`; more.onclick = () => { S.more = !S.more; dash.draw('px-rows'); }; }
  });
})();

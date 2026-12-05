// ===== Decision cockpit: KPIs with comparisons, anomaly alerts, next actions, purposeful charts =====
(function () {
  const P = window.pmi;
  const get = (id) => { const d = dash.data(id); return d.status === 'ok' ? d.data : []; };
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = window.pmi && pmi.fx ? pmi.fx(String(text)) : text; return n; };
  const num = (v) => { const x = parseFloat(String(v).replace(/,/g, '')); return Number.isFinite(x) ? x : null; };
  const f0 = d3.format(',.0f'), pct = (v) => (v > 0 ? '+' : '') + d3.format('.0f')(v) + '%';
  const today = () => new Date().toISOString().slice(0, 10);
  const daysAgo = (d) => Math.round((Date.parse(today()) - Date.parse(d)) / 86400000);
  const starts = (txt, list) => !!txt && list.some((m) => txt.toLowerCase().startsWith(m.toLowerCase()));
  const SEV = { critical: { lab: 'Critical', icon: '▲', col: 'var(--color-bad)', r: 3 }, warning: { lab: 'Warning', icon: '◆', col: 'var(--color-warn)', r: 2 }, info: { lab: 'Opportunity', icon: '●', col: 'var(--color-ok)', r: 1 } };
  const go = (tab, before) => { if (before) before(); document.querySelector(`.pmi-tab[data-tab="${tab}"]`)?.click(); window.scrollTo({ top: 0, behavior: 'smooth' }); };
  const placeKey = (country) => { const p = (P.places ? P.places() : []).find((x) => x.kind !== 'home' && starts(country, x.match)); return p ? p.key : null; };
  const goStock = (sid) => go('map', () => { const p = (P.places ? P.places() : []).find((x) => (x.stocks || []).includes(sid)); if (p) { P.mapSel = p.key; dash.draw('mapdetail'); dash.draw('worldmap'); } });
  const goMap = (country) => go('map', () => { const k = placeKey(country); if (k) { P.mapSel = k; dash.draw('mapdetail'); dash.draw('worldmap'); } });

  // countries of YV's active sourcing zones (from the lanes' labels and their places)
  const activeCountries = () => {
    if (!P.activeSet) return [];
    const a = P.activeSet(); const places = P.places ? P.places() : [];
    const out = new Set();
    get('lanes').filter((l) => a.has(l.origin_key)).forEach((l) => {
      out.add(l.origin_label.split(/[ (-]/)[0]);
      const p = places.find((x) => x.key === l.origin_key); if (p) p.match.forEach((m) => out.add(m.split(/[ (]/)[0]));
    });
    return [...out].filter((x) => x.length > 2);
  };

  // ---------- anomaly / alert engine ----------
  P.cockpitAlerts = () => {
    const A = [];
    const act = activeCountries();
    const inActive = (c) => !!c && act.some((x) => c.toLowerCase().startsWith(x.toLowerCase()));
    const intOf = (r) => (P.interestOf ? P.interestOf(r) : 5);
    const regionOk = (r) => !P.inRegionOnly || P.inRegionOnly(r);
    // 1. quota decisions: latest vs previous agreed TAC, per stock
    const qs = get('quotas').filter((q) => /Agreed TAC|Season quota/.test(q.kind) && regionOk(q));
    d3.groups(qs, (q) => q.stock_id).forEach(([sid, rows]) => {
      const by = d3.rollups(rows, (v) => d3.sum(v, (q) => num(q.value_t) || 0), (q) => +q.year).sort((a, b) => a[0] - b[0]);
      if (by.length < 2) return;
      const [y1, v1] = by[by.length - 1], [y0, v0] = by[by.length - 2];
      if (y1 < new Date().getUTCFullYear() - 1 || !v0) return;
      const ch = (v1 / v0 - 1) * 100; const q = rows.find((x) => +x.year === y1); const it = intOf(q);
      if (it < 6 || Math.abs(ch) < 15) return;
      A.push({ sev: ch <= -30 ? 'critical' : ch < 0 ? 'warning' : 'info', score: Math.abs(ch) / 10 + it, kind: 'Quota', date: `${y1}`,
        text: `${q.stock}: ${y1} TAC ${f0(v1)} t, ${pct(ch)} vs ${y0} (${f0(v0)} t)`, src: q.source, url: q.url, open: () => goStock(sid), openLab: 'Map' });
    });
    // 2. bans, closures, moratoria and export restrictions in the last 45 days
    get('events').filter((e) => e.status === 'active' && daysAgo(e.date) <= 45 && daysAgo(e.date) >= -1 && regionOk(e) && /ban|closure|closed|moratorium|cancel|suspend|restrict/i.test(e.type + ' ' + e.headline)).forEach((e) => {
      const it = intOf(e); if (it < 5) return;
      A.push({ sev: inActive(e.country) && it >= 7 ? 'critical' : 'warning', score: it + (inActive(e.country) ? 3 : 0) + (45 - daysAgo(e.date)) / 15, kind: e.type, date: e.date,
        text: `${e.country}: ${e.headline}`, src: e.source, url: e.url, open: () => goMap(e.country), openLab: 'Map' });
    });
    // 3. price moves >= 10% between the last two observations of the same series
    const pu = new Map(get('prices_usd').map((x) => [x.id, x]));
    d3.groups(get('prices').filter(regionOk), (r) => [r.market, r.species, r.product, r.size_grade, r.unit, r.currency].join('|')).forEach(([, rows]) => {
      const s = rows.filter((r) => num(r.value) != null).sort((a, b) => (a.date < b.date ? -1 : 1)); if (s.length < 2) return;
      const a = s[s.length - 2], b = s[s.length - 1]; const ch = (num(b.value) / num(a.value) - 1) * 100;
      if (Math.abs(ch) < 10 || daysAgo(b.date) > 120) return;
      const u = pu.get(b.id); const usd = u && u.usd_value != null && b.currency !== 'USD' ? ` (≈ USD ${d3.format(',.2~f')(u.usd_value)}/${b.unit})` : '';
      A.push({ sev: 'warning', score: Math.abs(ch) / 10 + intOf(b), kind: 'Price move', date: b.date,
        text: `${b.market} ${b.species} ${b.product}: ${b.value} ${b.currency}/${b.unit}${usd}, ${pct(ch)} vs ${a.date}`, src: b.source, url: b.url, open: () => go('dash'), openLab: 'Prices' });
    });
    // 4. routes: disrupted chokepoints and congested ports on active lanes, congested receiving ports
    if (P.activeLanes) {
      const lanes = P.activeLanes(); const seen = new Set();
      lanes.forEach((l) => {
        [...l.main.chokes, ...l.ports].forEach((n) => {
          if (seen.has(n.key)) return; seen.add(n.key);
          const bad = n.kind === 'chokepoint' ? n.status === 'disrupted' : n.status === 'congested';
          if (!bad) return;
          const users = lanes.filter((x) => x.main.chokes.some((c) => c.key === n.key) || x.ports.some((p) => p.key === n.key)).map((x) => x.origin_label);
          A.push({ sev: 'critical', score: 8 + users.length, kind: n.kind === 'chokepoint' ? 'Chokepoint' : 'Port congestion', date: n.date || '',
            text: `${n.label} ${n.status} — on your route from ${users.slice(0, 4).join(', ')}${users.length > 4 ? '…' : ''}. ${n.headline || ''}`, src: n.source, url: n.url, open: () => go('logistics', () => { P.lgNode = n.key; P.lgOrigin = null; }), openLab: 'Logistics' });
        });
      });
      (P.dests ? P.dests() : []).filter((d) => d.status === 'congested' || d.status === 'strained').forEach((d) => A.push({ sev: d.status === 'congested' ? 'critical' : 'warning', score: 9, kind: 'Receiving port', date: d.date || '', text: `${d.label} (your receiving port) ${d.status}: ${d.headline}`, src: d.source, url: d.url, open: () => go('logistics'), openLab: 'Logistics' }));
    }
    // 5. freight jump
    const w = get('logistics').filter((r) => r.series_id === 'wci_composite' && num(r.value) != null).sort((a, b) => (a.date < b.date ? -1 : 1));
    if (w.length >= 2) { const a = w[w.length - 2], b = w[w.length - 1]; const ch = (num(b.value) / num(a.value) - 1) * 100; if (ch >= 10 && daysAgo(a.date) <= 21) A.push({ sev: 'warning', score: 7 + ch / 10, kind: 'Freight', date: b.date, text: `Drewry WCI ${f0(num(b.value))} USD/FEU, ${pct(ch)} vs ${a.date}`, src: b.source, url: b.url, open: () => go('logistics'), openLab: 'Logistics' }); }
    // 6. unstable / closed management in active zones
    get('management').filter((m) => (m.stability === 'Unstable' || m.stability === 'Closed') && inActive(m.country) && regionOk(m)).forEach((m) => A.push({ sev: 'warning', score: 6, kind: 'Management', date: m.last_update, text: `${m.country}: ${m.stock} — ${m.stability}. ${m.stability_notes.split('. ')[0]}`, src: (m.source || '').split(' ; ')[0], url: m.url, open: () => go('manage'), openLab: 'Management' }));
    // 7. certificates expiring within 12 months or withdrawn in the last 12 months (MSC)
    get('sustainability').filter((s) => s.scheme === 'MSC').forEach((s) => {
      if (/^Certified/.test(s.scheme_status) && s.expires && daysAgo(s.expires) > -365 && daysAgo(s.expires) <= 0) A.push({ sev: 'info', score: 4, kind: 'Certificate', date: s.expires, text: `MSC certificate of ${s.fishery} expires ${s.expires}`, src: s.source, url: s.url, open: () => go('sustain'), openLab: 'Sustainability' });
      if (/Withdrawn/.test(s.scheme_status) && s.last_update && daysAgo(s.last_update) <= 365 && daysAgo(s.last_update) >= 0) A.push({ sev: 'warning', score: 5, kind: 'Certificate', date: s.last_update, text: `MSC: ${s.fishery} withdrawn ${s.last_update}`, src: s.source, url: s.url, open: () => go('sustain'), openLab: 'Sustainability' });
    });
    return A.sort((a, b) => SEV[b.sev].r - SEV[a.sev].r || b.score - a.score);
  };

  // ---------- freshness strip ----------
  dash.draw('cp-fresh', (box) => {
    box.replaceChildren();
    const maxOf = (id, f) => get(id).map((r) => (typeof f === 'function' ? f(r) : r[f])).filter((d) => d && d <= today()).sort().pop();
    const items = [['Events', maxOf('events', 'date')], ['Prices', maxOf('prices', 'date')], ['Freight', maxOf('logistics', (r) => (r.series_id === 'wci_composite' ? r.date : ''))], ['Ports', maxOf('logistics_nodes', (r) => (r.status !== 'no report' ? r.date : ''))], ['AIS fleet', maxOf('fleet_positions', 'checked')], ['Demand', maxOf('demand', 'date')]];
    box.append(el('span', 'cp-fresh-lab', 'Data freshness'));
    items.forEach(([lab, d]) => {
      const age = d ? daysAgo(d) : null; const st = age == null ? ['○', 'no data'] : age <= 7 ? ['●', 'fresh'] : age <= 30 ? ['◐', 'aging'] : ['○', 'stale'];
      const s = el('span', 'cp-chip is-' + st[1].replace(' ', '-'), `${st[0]} ${lab} · ${d || '—'}`); s.title = `${lab}: latest dated record ${d || 'none'} (${st[1]})`; box.append(s);
    });
  });

  // ---------- KPI tiles ----------
  const spark = (box, vals, kind) => {
    const v = vals.filter((x) => x != null); if (v.length < 2) return;
    const W = 120, H = 30; const svg = d3.select(box).append('svg').attr('class', 'cp-spark').attr('viewBox', `0 0 ${W} ${H}`).attr('aria-hidden', 'true');
    const x = d3.scaleLinear().domain([0, vals.length - 1]).range([2, W - 2]); const y = d3.scaleLinear().domain(d3.extent(v)).nice().range([H - 3, 3]);
    if (kind === 'bar') { const bw = Math.max(2, (W - 4) / vals.length - 2); svg.selectAll('rect').data(vals).join('rect').attr('x', (d, i) => x(i) - bw / 2).attr('width', bw).attr('y', (d) => y(d || 0)).attr('height', (d) => H - 3 - y(d || 0)).attr('rx', 1.5); }
    else { svg.append('path').attr('d', d3.line().defined((d) => d != null).x((d, i) => x(i)).y((d) => y(d))(vals)); svg.append('circle').attr('cx', x(vals.length - 1)).attr('cy', y(v[v.length - 1])).attr('r', 2.6); }
  };
  const tile = (box, o) => {
    const c = el('button', 'cp-kpi'); c.type = 'button'; c.addEventListener('click', o.open);
    c.append(el('span', 'cp-kpi-lab', o.label));
    const val = el('span', 'cp-kpi-val', o.value); if (o.mark) { val.dataset.source = o.mark[0]; val.dataset.field = o.mark[1]; if (o.mark[2]) val.dataset.where = o.mark[2]; }
    c.append(val);
    const cmp = el('span', 'cp-kpi-cmp'); if (o.state) { const s = el('span', 'cp-state is-' + o.state[0], `${o.state[1]} ${o.state[2]}`); cmp.append(s, el('span', null, ' ' + (o.cmp || ''))); } else cmp.textContent = o.cmp || '';
    c.append(cmp);
    if (o.spark) spark(c, o.spark, o.sparkKind);
    c.append(el('span', 'cp-kpi-go', o.go + ' →'));
    box.append(c);
  };
  dash.draw('cp-kpis', (box) => {
    box.replaceChildren();
    const alerts = P.cockpitAlerts(); const crit = alerts.filter((a) => a.sev === 'critical').length, warn = alerts.filter((a) => a.sev === 'warning').length;
    tile(box, { label: 'Alerts needing attention', value: String(crit + warn), cmp: `${crit} critical · ${warn} warning`, state: crit ? ['bad', '▲', 'act now'] : warn ? ['warn', '◆', 'review'] : ['ok', '●', 'calm'], go: 'See alerts', open: () => document.getElementById('cp-alerts')?.scrollIntoView({ behavior: 'smooth' }) });
    // supply-down signals, last 30 days vs the 30 before; monthly bars over 12 months
    const ev = get('events').filter((e) => (!P.inRegionOnly || P.inRegionOnly(e)) && /Supply down|ban|closure|moratorium/i.test(e.type + ' ' + e.supply_effect));
    const n30 = ev.filter((e) => daysAgo(e.date) >= 0 && daysAgo(e.date) < 30).length, p30 = ev.filter((e) => daysAgo(e.date) >= 30 && daysAgo(e.date) < 60).length;
    const months = d3.range(11, -1, -1).map((i) => { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - i); return d.toISOString().slice(0, 7); });
    tile(box, { label: 'Supply-risk signals, last 30 days', value: String(n30), cmp: `vs ${p30} in the 30 days before`, state: n30 > p30 ? ['bad', '▲', 'rising'] : n30 < p30 ? ['ok', '▼', 'easing'] : ['warn', '◆', 'flat'], spark: months.map((m) => ev.filter((e) => e.date.startsWith(m)).length), sparkKind: 'bar', go: 'World map', open: () => go('map') });
    // quotas: tracked stocks cut vs raised in their latest year
    let cut = 0, up = 0;
    d3.groups(get('quotas').filter((q) => /Agreed TAC|Season quota/.test(q.kind) && (!P.inRegion || P.inRegion(q)) && (!P.interestOf || P.interestOf(q) >= 6)), (q) => q.stock_id).forEach(([, rows]) => { const by = d3.rollups(rows, (v) => d3.sum(v, (q) => num(q.value_t) || 0), (q) => +q.year).sort((a, b) => a[0] - b[0]); if (by.length < 2 || by[by.length - 1][0] < new Date().getUTCFullYear() - 1 || !by[by.length - 2][1]) return; const ch = by[by.length - 1][1] / by[by.length - 2][1] - 1; if (ch < -0.05) cut++; else if (ch > 0.05) up++; });
    tile(box, { label: 'Quota decisions (latest year)', value: `${cut} cut · ${up} up`, cmp: 'stocks (interest 6+) with a TAC change above 5%', state: cut > up ? ['bad', '▼', 'tighter'] : up > cut ? ['ok', '▲', 'looser'] : ['warn', '◆', 'mixed'], go: 'Quota chart', open: () => document.getElementById('cp-quota')?.scrollIntoView({ behavior: 'smooth' }) });
    // freight
    const w = get('logistics').filter((r) => r.series_id === 'wci_composite' && num(r.value) != null).sort((a, b) => (a.date < b.date ? -1 : 1));
    const wl = w[w.length - 1], wp = w[w.length - 2];
    if (wl) { const ch = wp ? (num(wl.value) / num(wp.value) - 1) * 100 : null; tile(box, { label: 'Container freight (Drewry WCI)', value: `${f0(num(wl.value))} USD/FEU`, mark: ['logistics', 'value', `series_id=wci_composite&date=${wl.date}`], cmp: ch == null ? wl.date : `${pct(ch)} vs ${wp.date}`, state: ch == null ? null : ch > 5 ? ['bad', '▲', 'up'] : ch < -5 ? ['ok', '▼', 'down'] : ['warn', '◆', 'flat'], spark: w.slice(-12).map((r) => num(r.value)), go: 'Logistics', open: () => go('logistics') }); }
    // logistics stress composite
    const ls = get('logi_stress').find((r) => r.series_id === 'composite'); const dis = (P.nodesAll ? P.nodesAll() : []).filter((n) => n.kind === 'chokepoint' && n.status === 'disrupted').length;
    if (ls) tile(box, { label: 'Logistics stress (0–100)', value: ls.stress == null ? '—' : String(ls.stress), mark: ['logi_stress', 'stress', 'series_id=composite'], cmp: `${dis} chokepoint${dis === 1 ? '' : 's'} disrupted`, state: ls.stress >= 60 ? ['bad', '▲', 'high'] : ls.stress >= 35 ? ['warn', '◆', 'elevated'] : ['ok', '●', 'normal'], go: 'Logistics', open: () => go('logistics') });
    // fishmeal (by-product value)
    const fm = get('fishmeal'); const ser = fm.length ? d3.greatest(d3.rollups(fm, (v) => v.length, (r) => r.series), (x) => x[1])[0] : null;
    const fs = fm.filter((r) => r.series === ser).sort((a, b) => (a.month < b.month ? -1 : 1));
    if (fs.length) { const l = fs[fs.length - 1]; const y0 = fs.find((r) => r.month === `${+l.month.slice(0, 4) - 1}${l.month.slice(4)}`); const ch = y0 ? (num(l.usd_per_t) / num(y0.usd_per_t) - 1) * 100 : null;
      tile(box, { label: 'Fishmeal (by-product value)', value: `${f0(num(l.usd_per_t))} USD/t`, cmp: `${l.month.slice(0, 7)}${ch == null ? '' : ', ' + pct(ch) + ' y/y'} · ${ser}`, state: ch == null ? null : ch > 5 ? ['ok', '▲', 'up'] : ch < -5 ? ['bad', '▼', 'down'] : ['warn', '◆', 'flat'], spark: fs.slice(-24).map((r) => num(r.usd_per_t)), go: 'Fishmeal chart', open: () => go('dash') }); }
    // management stability in active zones
    const act = activeCountries(); const mg = get('management').filter((m) => act.some((x) => (m.country || '').toLowerCase().startsWith(x.toLowerCase())));
    const bad = mg.filter((m) => m.stability === 'Unstable' || m.stability === 'Closed').length;
    tile(box, { label: 'Unstable management, your zones', value: `${bad} of ${mg.length}`, cmp: 'regimes rated Unstable or Closed', state: mg.length && bad / mg.length > 0.4 ? ['bad', '▲', 'fragile'] : bad ? ['warn', '◆', 'watch'] : ['ok', '●', 'stable'], go: 'Management', open: () => go('manage') });
  });

  // ---------- alerts list ----------
  let showAll = false;
  dash.draw('cp-alerts', (box) => {
    box.replaceChildren();
    const A = P.cockpitAlerts();
    if (!A.length) { box.append(el('p', 'pmi-empty', 'No alert: nothing crossed a threshold for your region and interest settings.')); return; }
    const list = el('ol', 'cp-alist');
    A.slice(0, showAll ? 100 : 8).forEach((a) => {
      const s = SEV[a.sev]; const li = el('li', 'cp-alert');
      li.style.borderLeftColor = s.col;
      const badge = el('span', 'cp-sev', `${s.icon} ${s.lab}`); badge.style.color = s.col;
      const body = el('div', 'cp-abody');
      body.append(el('span', 'cp-akind', `${a.kind}${a.date ? ' · ' + a.date : ''}`), el('p', 'cp-atext', a.text));
      const src = el('span', 'pmi-d-src'); if (a.src) P.link(src, a.src, a.url); body.append(src);
      const b = el('button', 'cp-open', `${a.openLab} →`); b.type = 'button'; b.addEventListener('click', a.open);
      li.append(badge, body, b); list.append(li);
    });
    box.append(list);
    if (A.length > 8) { const t = el('button', 'pmi-linkbtn', showAll ? 'Show fewer' : `Show all ${A.length} alerts`); t.type = 'button'; t.addEventListener('click', () => { showAll = !showAll; dash.draw('cp-alerts'); }); box.append(t); }
  });

  // ---------- next actions (from the daily review's opportunities) ----------
  const ACOL = { Buy: 'var(--color-ok)', Sell: 'var(--color-ok)', Avoid: 'var(--color-bad)', Wait: 'var(--color-warn)', Watch: 'var(--color-warn)', Explore: 'var(--sust-improve)' };
  dash.draw('cp-actions', (box) => {
    box.replaceChildren();
    const ord = { Buy: 0, Sell: 0, Avoid: 1, Explore: 2, Wait: 3, Watch: 4 }; const conf = { High: 0, Medium: 1, Low: 2 };
    const ops = get('opportunities').filter((o) => !P.inRegion || P.inRegion(o)).sort((a, b) => (ord[a.action] ?? 9) - (ord[b.action] ?? 9) || (P.interestOf ? P.interestOf(b) - P.interestOf(a) : 0) || (conf[a.confidence] ?? 3) - (conf[b.confidence] ?? 3)).slice(0, 6);
    if (!ops.length) { box.append(el('p', 'pmi-empty', 'No open opportunity for this region.')); return; }
    ops.forEach((o) => {
      const it = el('div', 'cp-act'); const tag = el('span', 'pmi-tag', o.action); tag.dataset.a = o.action;
      const h = el('p', 'cp-act-h'); h.append(tag, el('span', null, ` ${o.species}`), el('span', 'cp-act-meta', ` · ${o.horizon} · ${o.confidence} confidence`));
      const sentences = (o.rationale || '').split(/(?<=\.)\s+/); const next = sentences.find((s) => /^(Ask|Request|Check|Book|Plan|Contact|Lock|Recheck|Keep|Hold|Avoid|Buy|Sell|Watch|Consider|Secure|Compare|Track|Monitor|Prepare)/.test(s)) || sentences[sentences.length - 1];
      it.append(h, el('p', 'cp-act-sig', pmi.fx(o.signal, o)), el('p', 'cp-act-next', '→ ' + pmi.fx(next || '', o)));
      it.dataset.source = 'opportunities'; it.dataset.field = 'signal'; it.dataset.where = 'id=' + encodeURIComponent(o.id);
      it.addEventListener('click', () => go('map', () => { const p = P.placeForOpp ? P.placeForOpp(o, P.mapModel()) : null; if (p) { P.mapSel = p.key; dash.draw('mapdetail'); dash.draw('worldmap'); } }));
      box.append(it);
    });
    const all = el('button', 'pmi-linkbtn', 'All opportunities and evidence →'); all.type = 'button'; all.addEventListener('click', () => go('dash')); box.append(all);
  });

  // ---------- purposeful charts ----------
  // line chart with crosshair tooltip (one series, one axis)
  function lineChart(box, pts, o) {
    box.replaceChildren();
    if (pts.length < 2) { box.append(el('p', 'pmi-empty', 'Not enough data yet.')); return; }
    const W = Math.max(280, box.clientWidth || 420), H = 170, m = { t: 10, r: 14, b: 22, l: 46 };
    const svg = d3.select(box).append('svg').attr('viewBox', `0 0 ${W} ${H}`).attr('role', 'img').attr('aria-label', o.aria);
    const x = d3.scaleUtc().domain(d3.extent(pts, (d) => d.t)).range([m.l, W - m.r]);
    const y = d3.scaleLinear().domain([d3.min(pts, (d) => d.v) * 0.9, d3.max(pts, (d) => d.v) * 1.05]).nice().range([H - m.b, m.t]);
    svg.append('g').attr('class', 'grid').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(4).tickSize(-(W - m.l - m.r)).tickFormat('')).call((g) => g.select('.domain').remove());
    svg.append('g').attr('class', 'axis').attr('transform', `translate(0,${H - m.b})`).call(d3.axisBottom(x).ticks(5).tickSizeOuter(0));
    svg.append('g').attr('class', 'axis').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(4).tickFormat(d3.format('~s'))).call((g) => g.select('.domain').remove());
    svg.append('path').attr('class', 'cp-line').attr('d', d3.line().x((d) => x(d.t)).y((d) => y(d.v))(pts));
    const last = pts[pts.length - 1];
    svg.append('circle').attr('class', 'cp-dot').attr('cx', x(last.t)).attr('cy', y(last.v)).attr('r', 4);
    svg.append('text').attr('class', 'cp-lastlab').attr('x', x(last.t) - 6).attr('y', y(last.v) - 8).attr('text-anchor', 'end').text(d3.format(',.0f')(last.v));
    const tip = d3.select(box).append('div').attr('class', 'pmi-tip').style('display', 'none');
    const cross = svg.append('line').attr('class', 'cp-cross').attr('y1', m.t).attr('y2', H - m.b).style('display', 'none');
    svg.append('rect').attr('x', m.l).attr('y', m.t).attr('width', W - m.l - m.r).attr('height', H - m.t - m.b).attr('fill', 'transparent')
      .on('mousemove', (e) => { const [mx] = d3.pointer(e); const t = x.invert(mx); const i = d3.minIndex(pts, (d) => Math.abs(d.t - t)); const d = pts[i]; cross.attr('x1', x(d.t)).attr('x2', x(d.t)).style('display', null); const [px, py] = d3.pointer(e, box); tip.style('display', null).style('left', Math.min(px + 12, box.clientWidth - 200) + 'px').style('top', (py - 10) + 'px').text(`${d.label}: ${d3.format(',.0f')(d.v)} ${o.unit}`); })
      .on('mouseleave', () => { cross.style('display', 'none'); tip.style('display', 'none'); });
  }
  dash.draw('cp-freight', (box) => {
    const pts = get('logistics').filter((r) => r.series_id === 'wci_composite' && num(r.value) != null).map((r) => ({ t: new Date(r.date), v: num(r.value), label: r.date })).sort((a, b) => a.t - b.t).filter((d) => d.t >= new Date(Date.now() - 3 * 365 * 864e5));
    lineChart(box, pts, { unit: 'USD/FEU', aria: 'Drewry World Container Index composite, USD per 40-foot container, last 3 years' });
  });
  dash.draw('cp-fishmeal', (box) => {
    const fm = get('fishmeal'); const ser = fm.length ? d3.greatest(d3.rollups(fm, (v) => v.length, (r) => r.series), (x) => x[1])[0] : null;
    const pts = fm.filter((r) => r.series === ser && num(r.usd_per_t) != null).map((r) => ({ t: new Date(r.month), v: num(r.usd_per_t), label: r.month.slice(0, 7) })).sort((a, b) => a.t - b.t);
    lineChart(box, pts, { unit: 'USD/t', aria: `Fishmeal price, ${ser || ''}, USD per tonne, monthly` });
    const cap = document.getElementById('cp-fm-series'); if (cap) cap.textContent = ser || '';
  });
  // diverging bars: TAC change latest vs previous year, by stock
  dash.draw('cp-quota', (box) => {
    box.replaceChildren();
    const rows = [];
    d3.groups(get('quotas').filter((q) => /Agreed TAC|Season quota/.test(q.kind) && (!P.inRegion || P.inRegion(q)) && (!P.interestOf || P.interestOf(q) >= 6)), (q) => q.stock_id).forEach(([sid, qs]) => {
      const by = d3.rollups(qs, (v) => d3.sum(v, (q) => num(q.value_t) || 0), (q) => +q.year).sort((a, b) => a[0] - b[0]);
      if (by.length < 2) return; const [y1, v1] = by[by.length - 1], [y0, v0] = by[by.length - 2];
      if (y1 < new Date().getUTCFullYear() - 1 || !v0) return;
      const q = qs.find((x) => +x.year === y1); rows.push({ name: q.stock, ch: (v1 / v0 - 1) * 100, y0, y1, v0, v1, sid });
    });
    rows.sort((a, b) => a.ch - b.ch);
    const top = rows.length > 16 ? [...rows.slice(0, 8), ...rows.slice(-8)] : rows;
    if (!top.length) { box.append(el('p', 'pmi-empty', 'No recent quota change for your interest settings.')); return; }
    const W = Math.max(320, box.clientWidth || 520), rh = 22, m = { t: 6, r: 56, b: 20, l: Math.min(270, W * 0.45) }, H = m.t + m.b + top.length * rh;
    const svg = d3.select(box).append('svg').attr('viewBox', `0 0 ${W} ${H}`).attr('role', 'img').attr('aria-label', 'Change in total allowable catch, latest year vs previous year, by stock');
    const lim = Math.min(150, Math.max(30, d3.max(top, (d) => Math.abs(d.ch))));
    const x = d3.scaleLinear().domain([-lim, lim]).range([m.l, W - m.r]).clamp(true);
    svg.append('g').attr('class', 'axis').attr('transform', `translate(0,${H - m.b})`).call(d3.axisBottom(x).ticks(5).tickFormat((d) => d + '%').tickSizeOuter(0));
    svg.append('line').attr('class', 'cp-zero').attr('x1', x(0)).attr('x2', x(0)).attr('y1', m.t).attr('y2', H - m.b);
    const tip = d3.select(box).append('div').attr('class', 'pmi-tip').style('display', 'none');
    const g = svg.selectAll('g.cp-bar').data(top).join('g').attr('class', 'cp-bar').attr('transform', (d, i) => `translate(0,${m.t + i * rh})`).style('cursor', 'pointer')
      .on('mousemove', (e, d) => { const [px, py] = d3.pointer(e, box); tip.style('display', null).style('left', Math.min(px + 12, box.clientWidth - 260) + 'px').style('top', (py - 10) + 'px').text(`${d.name}: ${d.y0} ${f0(d.v0)} t → ${d.y1} ${f0(d.v1)} t (${pct(d.ch)})`); })
      .on('mouseleave', () => tip.style('display', 'none')).on('click', (e, d) => goStock(d.sid));
    g.append('text').attr('class', 'cp-blab').attr('x', m.l - 8).attr('y', rh / 2 + 4).attr('text-anchor', 'end').text((d) => (d.name.length > 34 ? d.name.slice(0, 33) + '…' : d.name)).append('title').text((d) => d.name);
    g.append('rect').attr('class', (d) => (d.ch < 0 ? 'is-neg' : 'is-pos')).attr('x', (d) => Math.min(x(0), x(d.ch))).attr('width', (d) => Math.max(2, Math.abs(x(d.ch) - x(0)))).attr('y', 4).attr('height', rh - 8).attr('rx', 2);
    g.append('text').attr('class', 'cp-bval').attr('x', (d) => (d.ch < 0 ? x(d.ch) - 4 : x(d.ch) + 4)).attr('y', rh / 2 + 4).attr('text-anchor', (d) => (d.ch < 0 ? 'end' : 'start')).text((d) => pct(d.ch) + (Math.abs(d.ch) > lim ? ' ›' : ''));
    const note = document.getElementById('cp-quota-note'); if (note) note.textContent = rows.length > top.length ? `Showing the 8 largest cuts and 8 largest increases of ${rows.length} stocks (interest 6 and above).` : `${rows.length} stocks with interest 6 and above.`;
  });
})();

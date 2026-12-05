// ===== Demand intelligence: canneries, bait, aquaculture feed, fishmeal =====
dash.calc('demand_summary', {
  title: 'Demand signals by segment',
  description: 'Number of demand signals per segment and how many point to more, less or uncertain demand for small pelagics.',
  inputs: ['demand'],
  fn: (demand) => {
    const segs = ['Cannery', 'Bait', 'Aquaculture feed', 'Fishmeal demand'];
    return segs.map((s) => {
      const r = demand.filter((d) => d.segment === s);
      return { segment: s, signals: r.length, up: r.filter((d) => d.pressure === 'Demand up').length, down: r.filter((d) => d.pressure === 'Demand down').length, watch: r.filter((d) => d.pressure === 'Watch').length };
    });
  }
});

(function () {
  const P = window.pmi;
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = window.pmi && pmi.fx ? pmi.fx(text) : text; return n; };
  const get = (id) => { const d = dash.data(id); return d.status === 'ok' ? d.data : []; };
  const SEGS = ['Cannery', 'Bait', 'Aquaculture feed', 'Fishmeal demand'];
  const segColor = (s) => dash.colors[Math.max(0, SEGS.indexOf(s)) % dash.colors.length];
  const PCOL = { 'Demand up': 'var(--color-bad)', 'Demand down': 'var(--color-ok)', Watch: 'var(--color-warn)' };
  P.dmSeg = ''; P.dmMarket = null; P.dmQuery = '';
  const rows = () => get('demand').filter((d) => (!P.inWindow || P.inWindow(d.date, 12)) && (!P.dmSeg || d.segment === P.dmSeg) && (!P.dmQuery || [d.country, d.market, d.species, d.headline, d.indicator].join(' ').toLowerCase().includes(P.dmQuery.toLowerCase())));
  const redraw = () => ['dm-map', 'dm-detail', 'dm-rows'].forEach((x) => dash.draw(x));

  SEGS.forEach((s, i) => {
    const key = ['can', 'bait', 'aqua', 'fm'][i];
    const row = () => get('demand_summary').find((r) => r.segment === s);
    dash.draw('dm-n-' + key, (n) => { const r = row(); n.textContent = r ? String(r.signals) : '—'; if (dash.data('demand_summary').status !== 'loading') n.classList.remove('dash-skeleton'); });
    dash.draw('dm-up-' + key, (n) => { const r = row(); n.textContent = r ? String(r.up) : '—'; });
    dash.draw('dm-dn-' + key, (n) => { const r = row(); n.textContent = r ? String(r.down) : '—'; });
  });
  document.querySelectorAll('[data-dmseg]').forEach((b) => b.addEventListener('click', () => {
    P.dmSeg = b.getAttribute('data-dmseg'); P.dmMarket = null;
    document.querySelectorAll('[data-dmseg]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    redraw();
  }));
  document.querySelectorAll('#dm-search').forEach((i) => i.addEventListener('input', () => { P.dmQuery = i.value.trim(); redraw(); }));
  document.querySelectorAll('.dm-card').forEach((c) => c.addEventListener('click', () => { const s = c.getAttribute('data-seg'); document.querySelector(`[data-dmseg="${s}"]`)?.click(); }));

  dash.draw('dm-map', {
    mount(box) {
      box.replaceChildren();
      const svg = d3.select(box).append('svg').attr('role', 'img').attr('aria-label', 'Map of demand signals for small pelagics by market: canneries, bait, aquaculture feed and fishmeal');
      const g = svg.append('g'); const L = {}; ['sphere', 'land', 'marks', 'labels'].forEach((k) => { L[k] = g.append('g'); });
      const tip = d3.select(box).append('div').attr('class', 'pmi-tip').style('display', 'none');
      const made = { svg, g, L, tip, k: 1 };
      made.zoom = d3.zoom().scaleExtent([1, 12]).on('zoom', (e) => { g.attr('transform', e.transform); made.k = e.transform.k; sc(made); });
      svg.call(made.zoom).on('dblclick.zoom', null);
      svg.on('click', () => { if (P.dmMarket) { P.dmMarket = null; redraw(); } });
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
      const groups = d3.groups(rows().filter((d) => d.lat !== '' && d.lat != null), (d) => d.market).map(([m, rs]) => {
        const up = rs.filter((r) => r.pressure === 'Demand up').length, dn = rs.filter((r) => r.pressure === 'Demand down').length;
        const seg = d3.greatest(d3.rollups(rs, (v) => v.length, (r) => r.segment), (x) => x[1])[0];
        return { m, rs, xy: proj([+rs[0].lon, +rs[0].lat]), seg, dir: up > dn ? 'Demand up' : dn > up ? 'Demand down' : 'Watch', n: rs.length };
      });
      const sym = (g) => d3.symbol().type(g.dir === 'Demand up' ? d3.symbolTriangle : g.dir === 'Demand down' ? d3.symbolTriangle : d3.symbolCircle).size(60 + g.n * 45)();
      const show = (e, t) => { const [x, y] = d3.pointer(e, box); made.tip.style('display', null).style('left', Math.max(4, Math.min(x + 14, box.clientWidth - 340)) + 'px').style('top', (y + 14) + 'px').text(window.pmi && pmi.fx ? pmi.fx(t) : t); };
      made.L.marks.selectAll('path').data(groups, (g) => g.m).join('path').attr('class', (g) => 'dm-mark' + (g.m === P.dmMarket ? ' is-sel' : ''))
        .attr('d', sym).attr('data-x', (g) => g.xy[0]).attr('data-y', (g) => g.xy[1]).attr('data-rot', (g) => g.dir === 'Demand down' ? 180 : 0)
        .style('fill', (g) => segColor(g.seg)).style('stroke', (g) => PCOL[g.dir])
        .on('mousemove', (e, g) => show(e, `${g.m}: ${g.n} signal${g.n > 1 ? 's' : ''} (${g.dir}) — ${pmi.fx(g.rs[0].headline, g.rs[0])}`))
        .on('mouseleave', () => made.tip.style('display', 'none'))
        .on('click', (e, g) => { e.stopPropagation(); P.dmMarket = g.m; redraw(); });
      made.L.labels.selectAll('text').data(groups.filter((g) => g.n >= 3 || g.m === P.dmMarket), (g) => g.m).join('text').attr('class', 'pmi-maplabel')
        .attr('data-x', (g) => g.xy[0]).attr('data-y', (g) => g.xy[1]).text((g) => g.m);
      sc(made);
    }
  });
  function sc(made) {
    const s = 1 / Math.sqrt(made.k || 1);
    made.L.land.selectAll('path').attr('stroke-width', 0.5 / (made.k || 1));
    made.L.marks.selectAll('path').attr('transform', function () { return `translate(${this.getAttribute('data-x')},${this.getAttribute('data-y')}) rotate(${this.getAttribute('data-rot')}) scale(${s})`; }).attr('stroke-width', 2.2);
    made.L.labels.selectAll('text').attr('x', function () { return +this.getAttribute('data-x') + 10 * s; }).attr('y', function () { return +this.getAttribute('data-y') + 4 * s; }).style('font-size', `${11 * s}px`);
  }

  dash.draw('dm-detail', (box) => {
    box.replaceChildren();
    const rs = rows().filter((d) => !P.dmMarket || d.market === P.dmMarket).sort((a, b) => (a.date < b.date ? 1 : -1));
    box.append(el('h3', 'pmi-d-title', P.dmMarket || (P.dmSeg ? P.dmSeg : 'All demand signals')));
    box.append(el('p', 'pmi-d-sub', P.dmMarket ? 'Click the map background to see all markets.' : 'Click a market on the map. ▲ more demand (more competition for raw material, or stronger by-product demand), ▼ less, ● watch.'));
    rs.slice(0, P.dmMarket ? 50 : 12).forEach((d) => {
      const it = el('div', 'pmi-d-item'); it.style.borderLeftColor = PCOL[d.pressure] || 'var(--color-border-line)';
      const h = el('p', null, pmi.fx(`${d.segment} · ${d.headline}`, d)); h.dataset.source = 'demand'; h.dataset.field = 'headline'; h.dataset.where = 'id=' + encodeURIComponent(d.id);
      it.append(h, el('p', 'pmi-d-src', pmi.fx(`${d.date} · ${d.market} · ${d.indicator}: ${d.value}`, d)));
      const s = el('span', 'pmi-d-src'); P.link(s, d.source + (d.verified === 'yes' ? '' : ' (search result only)'), d.url); it.append(s);
      box.append(it);
    });
  });

  dash.draw('dm-rows', (tb) => {
    tb.replaceChildren();
    const d = dash.data('demand');
    if (d.status === 'error') { const tr = el('tr'); const td = el('td', 'pmi-empty', 'Failed to load.'); td.colSpan = 8; tr.appendChild(td); tb.appendChild(tr); return; }
    if (d.status !== 'ok') return;
    rows().filter((r) => !P.dmMarket || r.market === P.dmMarket).sort((a, b) => (a.date < b.date ? 1 : -1)).forEach((r) => {
      const tr = el('tr'); tr.dataset.key = r.id;
      const p = el('td'); const b = el('span', 'pmi-badge', r.pressure); b.style.color = PCOL[r.pressure]; b.style.borderColor = PCOL[r.pressure]; p.appendChild(b);
      const seg = el('td'); const sw = el('span', 'pmi-dot'); sw.style.background = segColor(r.segment); seg.append(sw, el('span', null, ' ' + r.segment));
      const src = el('td'); P.link(src, r.source, r.url);
      tr.append(el('td', null, r.date), seg, el('td', null, r.market), el('td', null, r.species), el('td', null, pmi.fx(`${r.indicator}: ${r.value}`, r)), p, el('td', null, pmi.fx(r.headline, r)), src);
      tb.appendChild(tr);
    });
  });
})();
dash.draw('dm-legend', (box) => {
  box.replaceChildren();
  ['Cannery', 'Bait', 'Aquaculture feed', 'Fishmeal demand'].forEach((s, i) => { const sp = document.createElement('span'); sp.textContent = s; sp.style.setProperty('--sw', dash.colors[i % dash.colors.length]); box.appendChild(sp); });
  const t = document.createElement('span'); t.className = 'dm-shapes'; t.textContent = '▲ demand up · ▼ demand down · ● watch; outline red = more competition for raw material'; box.appendChild(t);
});

// ===== Shared time cursor (last 5 years) for the maps =====
(function () {
  const P = window.pmi;
  const nowM = () => new Date().toISOString().slice(0, 7);
  const startM = () => `${new Date().getUTCFullYear() - 4}-01`; // five calendar years, this one included
  const months = () => { const out = []; let [y, m] = startM().split('-').map(Number); const end = nowM(); for (;;) { const k = `${y}-${String(m).padStart(2, '0')}`; out.push(k); if (k >= end) break; m++; if (m > 12) { m = 1; y++; } } return out; };
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const lab = (k) => `${MON[+k.slice(5, 7) - 1]} ${k.slice(0, 4)}`;

  // Selected month ('YYYY-MM') or null for "now"
  P.asOfKey = () => { const v = dash.params().asof; return typeof v === 'string' && /^\d{4}-\d{2}$/.test(v) && v < nowM() ? v : null; };
  P.asOfEnd = () => { const k = P.asOfKey(); if (!k) return null; const [y, m] = k.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); };
  P.asOfYear = () => { const k = P.asOfKey(); return k ? +k.slice(0, 4) : null; };
  P.asOfLabel = () => { const k = P.asOfKey(); return k ? lab(k) : 'now'; };
  const back = (end, days) => { const d = new Date(end + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - days); return d.toISOString().slice(0, 10); };
  // true when a dated record falls in the window of `months` months ending at the cursor (always true at "now")
  P.inWindow = (date, nMonths = 12) => { const e = P.asOfEnd(); if (!e) return true; if (!date) return false; const d = String(date).slice(0, 10); return d <= e && d > back(e, Math.round(nMonths * 30.44)); };
  P.notAfter = (date) => { const e = P.asOfEnd(); return !e || (!!date && String(date).slice(0, 10) <= e); };

  // Chokepoint status at the cursor month, computed from IMF PortWatch monthly transits
  // vs the Jan-Oct 2023 average (before the Red Sea crisis). Cape: more transits = diversions.
  P.chokeAt = (n) => {
    const e = P.asOfEnd(); if (!e || !n.series_id) return null;
    const d = dash.data('logistics'); if (d.status !== 'ok') return null;
    const s = d.data.filter((r) => r.series_id === n.series_id && r.value !== '').sort((a, b) => (a.date < b.date ? -1 : 1));
    const base = s.filter((r) => r.date >= '2023-01-01' && r.date <= '2023-10-31').map((r) => +r.value);
    const cur = s.filter((r) => r.date <= e && r.date > back(e, 62)).pop();
    if (!cur || !base.length) return { status: 'no report', headline: `No transit data for ${P.asOfLabel()} (PortWatch series starts Jan 2023)`, date: '' };
    const avg = base.reduce((a, b) => a + b, 0) / base.length; const ratio = +cur.value / avg;
    const status = n.key === 'cape' ? (ratio > 1.3 ? 'watch' : 'normal') : ratio < 0.5 ? 'disrupted' : ratio < 0.8 ? 'watch' : 'normal';
    return { status, headline: `${d3.format(',.1f')(+cur.value)} ${cur.unit || 'ships/day'} in ${lab(cur.date.slice(0, 7))} = ${Math.round(ratio * 100)}% of the Jan-Oct 2023 average (computed from IMF PortWatch)`, date: cur.date };
  };
  // Port / destination status at the cursor: only reports dated in the 60 days before it count
  P.portAt = (n) => {
    const e = P.asOfEnd(); if (!e) return null;
    if (n.date && n.date <= e && n.date > back(e, 60)) return null;
    return { status: 'no report', headline: `No congestion report dated in the 60 days to ${P.asOfLabel()}`, date: '' };
  };

  // ---- the cursor bar ----
  const NOTES = {
    world: () => `Events and prices dated in the 12 months to ${P.asOfLabel()}; quotas and landings up to ${P.asOfYear()}; shipping routes and ports as reported then. Opportunities are current analysis and only show at "Now".`,
    logistics: () => `Chokepoints coloured from PortWatch transits for ${P.asOfLabel()} (series from Jan 2023); ports only where a report is dated in the 60 days before.`,
    fleet: () => { const d = dash.data('fleet_positions'); const first = d.status === 'ok' ? d.data.map((o) => o.position_date).filter(Boolean).sort()[0] : ''; return `Vessel positions recorded up to ${P.asOfLabel()}. The AIS history starts ${first || 'with the first daily check'}, so earlier months are empty.`; },
    demand: () => `Demand signals dated in the 12 months to ${P.asOfLabel()}.`,
    sustain: () => `Status at the end of ${P.asOfLabel()} rebuilt from certificate, rating and FIP dates; records without a start date (most Friend of the Sea entries) only show at "Now".`
  };
  const DRAWS = ['worldmap', 'mapdetail', 'lg-map', 'lg-node', 'lg-lanerows', 'lg-portrows', 'fl-map', 'fl-detail', 'fl-posrows', 'dm-map', 'dm-detail', 'dm-rows', 'su-map', 'su-detail', 'su-rows'];
  let timer = null;
  const set = (k) => { dash.setParams({ asof: k && k < nowM() ? k : null }); sync(); DRAWS.forEach((id) => { try { dash.draw(id); } catch (e) { /* draw not on this page */ } }); };
  function sync() {
    const ms = months(); const k = P.asOfKey(); const i = k ? Math.max(0, ms.indexOf(k)) : ms.length - 1;
    document.querySelectorAll('.tc-bar').forEach((bar) => {
      const r = bar.querySelector('input'); if (r) { r.max = String(ms.length - 1); r.value = String(i); r.setAttribute('aria-valuetext', k ? lab(k) : 'Now'); }
      const l = bar.querySelector('.tc-val'); if (l) l.textContent = k ? lab(k) : 'Now';
      const n = bar.querySelector('.tc-note'); if (n) { n.textContent = k ? (NOTES[bar.dataset.map] || (() => ''))() : ''; n.hidden = !k; }
      const nb = bar.querySelector('.tc-now'); if (nb) nb.disabled = !k;
      const pb = bar.querySelector('.tc-play'); if (pb) { pb.textContent = timer ? '❚❚' : '▶'; pb.setAttribute('aria-label', timer ? 'Pause' : 'Play the last 5 years'); }
    });
  }
  function build(bar) {
    const ms = months();
    bar.replaceChildren();
    const row = document.createElement('div'); row.className = 'tc-row';
    const play = document.createElement('button'); play.type = 'button'; play.className = 'tc-play';
    const r = document.createElement('input'); r.type = 'range'; r.min = '0'; r.step = '1'; r.setAttribute('aria-label', 'Time cursor, last 5 years');
    const l = document.createElement('span'); l.className = 'tc-val';
    const now = document.createElement('button'); now.type = 'button'; now.className = 'tc-now'; now.textContent = 'Now';
    const ticks = document.createElement('div'); ticks.className = 'tc-ticks';
    const years = [...new Set(ms.map((m) => m.slice(0, 4)))];
    years.forEach((y) => { const t = document.createElement('span'); t.textContent = y; const i = ms.indexOf(ms.find((m) => m.startsWith(y))); t.style.left = `${(i / (ms.length - 1)) * 100}%`; ticks.appendChild(t); });
    const track = document.createElement('div'); track.className = 'tc-track'; track.append(r, ticks);
    row.append(play, track, l, now);
    const note = document.createElement('p'); note.className = 'tc-note'; note.hidden = true;
    bar.append(row, note);
    r.addEventListener('input', () => { const i = +r.value; const all = months(); set(i >= all.length - 1 ? null : all[i]); });
    now.addEventListener('click', () => { stop(); set(null); });
    play.addEventListener('click', () => {
      if (timer) { stop(); return; }
      const all = months(); let i = P.asOfKey() ? all.indexOf(P.asOfKey()) : 0; if (i < 0 || i >= all.length - 1) i = 0;
      set(all[i]);
      timer = setInterval(() => { i++; const a = months(); if (i >= a.length - 1) { stop(); set(null); return; } set(a[i]); }, 700);
      sync();
    });
  }
  function stop() { if (timer) { clearInterval(timer); timer = null; } sync(); }
  document.querySelectorAll('.tc-bar').forEach(build);
  sync();
})();

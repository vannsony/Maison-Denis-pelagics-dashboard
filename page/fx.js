// Shared FX text converter. window.pmiFx = { rate(cur, date), find(text, ctx), inline(text, ctx) }
(function (root) {
  const CODES = 'EUR|GBP|NOK|ISK|DKK|SEK|JPY|KRW|CNY|RMB|MYR|THB|VND|INR|IDR|PHP|PKR|PEN|CLP|MAD|OMR|RUB|NZD|AUD|ZAR|NGN|GHS|TRY|CAD|CHF|SGD|HKD|BDT|LKR|MRU|BRL|MXN|TWD|AED|SAR|EGP|XOF|XAF|KES|TZS|MZN|AOA|NAD|SLE|SLL|GMD|CNH';
  const WORDS = { yuan: 'CNY', renminbi: 'CNY', euro: 'EUR', euros: 'EUR', kroner: 'NOK', krone: 'NOK', baht: 'THB', dong: 'VND', 'đồng': 'VND', rupee: 'INR', rupees: 'INR', rupiah: 'IDR', ringgit: 'MYR', rouble: 'RUB', roubles: 'RUB', ruble: 'RUB', rubles: 'RUB', won: 'KRW', yen: 'JPY', soles: 'PEN', dirham: 'MAD', dirhams: 'MAD', pesos: 'PHP', peso: 'PHP', rial: 'OMR', rials: 'OMR', cedi: 'GHS', cedis: 'GHS', naira: 'NGN', rand: 'ZAR' };
  const SYM = { '€': 'EUR', '£': 'GBP', '₹': 'INR', '₩': 'KRW', '₱': 'PHP', '₽': 'RUB', '₫': 'VND', '¥': 'JPY', '元': 'CNY' };
  const NUM = '\\d[\\d,]*(?:\\.\\d+)?';
  const MULT = '(?:\\s?(?:bn|billion|mn|million|m|M|k|thousand|crore|lakh)(?![a-z]))?';
  const AMT = `${NUM}${MULT}(?:\\s?(?:-|–|to)\\s?\\+?${NUM}${MULT})?`;
  const CHAIN = `(?:\\s?(?:->|→)\\s?~?(?:[A-Z]{3}\\s?|RM\\s?|Rp\\s?|Rs\\.?\\s?)?${AMT})*`;
  const UNIT = '(?:\\s?(?:/|per\\s)(?:kg|t|tonne|ton|can|tin|fish|box|case|carton|MT|mt|lb|piece|pc)\\b)?';
  const PRE = `(?:\\b(?:${CODES})\\b|\\bRM|\\bRp\\.?|\\bRs\\.?|Rs|US\\$|\\$|[€£₹₩₱₽₫¥])`;
  const reText = `(?<pre>${PRE})\\s?[~>≈]?\\s?(?<amt>${AMT}${CHAIN})(?<unit>${UNIT})|(?<amt2>${AMT}${CHAIN})\\s?(?<post>\\b(?:${CODES})\\b|(?:${Object.keys(WORDS).join('|')})\\b|元)(?<unit2>${UNIT})`;
  const RE = () => new RegExp(reText, 'g');
  const mult = (s) => { if (!s) return 1; s = s.trim(); return /^(bn|billion)$/.test(s) ? 1e9 : /^(mn|million|m|M)$/.test(s) ? 1e6 : /^(k|thousand)$/.test(s) ? 1e3 : s === 'crore' ? 1e7 : s === 'lakh' ? 1e5 : 1; };
    const curOf = (g, ctx) => {
    const p = g.pre || g.post || '';
    if (/^RM$/.test(p)) return 'MYR'; if (/^Rp/.test(p)) return 'IDR';
    if (/^Rs/.test(p)) return /pakistan/i.test(ctx.country || '') ? 'PKR' : /sri lanka/i.test(ctx.country || '') ? 'LKR' : 'INR';
    if (p === '$' || p === 'US$') return 'USD';
    if (SYM[p]) return p === '¥' && /china/i.test(ctx.country || '') ? 'CNY' : SYM[p];
    const u = p.toUpperCase(); if (u === 'RMB' || u === 'CNH') return 'CNY';
    if (WORDS[p.toLowerCase()]) { const w = WORDS[p.toLowerCase()]; if (w === 'PHP' && !/philippin/i.test(ctx.country || '')) return null; if (w === 'OMR' && !/oman/i.test(ctx.country || '')) return null; return w; }
    return u;
  };
  const fmtUsd = (x) => { const a = Math.abs(x); if (a >= 9.995e8) return (x / 1e9).toFixed(a >= 1e10 ? 1 : 2).replace(/\.0+$/, '') + 'bn'; if (a >= 1e6) return (x / 1e6).toFixed(a >= 1e7 ? 0 : 1).replace(/\.0$/, '') + 'm'; if (a >= 1000) return Math.round(x).toLocaleString('en-US'); if (a >= 100) return Math.round(x).toString(); if (a >= 10) return x.toFixed(1).replace(/\.0$/, ''); if (a >= 0.1) return x.toFixed(2); return x.toPrecision(2); };
  const DAY = 86400000;
  function api(getRates) {
    const rate = (cur, date) => {
      const rows = getRates().filter((r) => r.currency === cur && +r.per_usd > 0);
      if (!rows.length) return null;
      const t = Date.parse(date || '') || Date.now();
      let best = null, bd = Infinity;
      rows.forEach((r) => { const d = Date.parse(r.date); const dist = d <= t + DAY / 2 ? t - d : (d - t) * 1.5; if (dist < bd) { bd = dist; best = r; } });
      return best ? { per_usd: +best.per_usd, date: best.date, source: best.source, gap_days: Math.round(Math.abs(t - Date.parse(best.date)) / DAY) } : null;
    };
    const find = (text, ctx = {}) => {
      if (!text || typeof text !== 'string') return [];
      const out = []; const re = RE(); let m;
      while ((m = re.exec(text))) {
        const g = m.groups; const amt = g.amt || g.amt2; const unit = (g.unit || g.unit2 || '').trim();
        const after = text.slice(m.index + m[0].length, m.index + m[0].length + 12);
        if (/^-\d{3,4}\b|^-PRODUCE|^-\d{4}-/.test(after) || /^\d{3,5}-\d{4}/.test(amt.replace(/\s/g, ''))) continue; // Peruvian resolutions "RM 302-2026"
        if (/^(?:RM|Rs)$/.test(g.pre || '') && /-\d{4}$/.test(amt)) continue;
        const cur = curOf(g, ctx); if (!cur || cur === 'USD') continue;
        const r = rate(cur, ctx.date); if (!r) { out.push({ index: m.index, end: m.index + m[0].length, match: m[0], cur, usd: null, rate: null }); continue; }
        const tok = []; const tre = new RegExp(`(${NUM})(${MULT})`, 'g'); let q;
        while ((q = tre.exec(amt))) tok.push({ i: q.index, len: q[0].length, v: parseFloat(q[1].replace(/,/g, '')), m: (q[2] || '').trim() });
        if (!tok.length || tok.some((k) => !Number.isFinite(k.v))) continue;
        tok.forEach((k, j) => { if (!k.m && tok[j + 1] && tok[j + 1].m && /^\s?(?:-|–|to)\s?$/.test(amt.slice(k.i + k.len, tok[j + 1].i))) k.m = tok[j + 1].m; });
        let usd = '', p0 = 0;
        tok.forEach((k) => { usd += amt.slice(p0, k.i).replace(/(?:[A-Z]{3}|RM|Rp|Rs\.?)\s?/g, '').replace(/\s?(->|→)\s?/g, ' → ').replace(/\s?(-|–)\s?/g, '–'); usd += fmtUsd(k.v * mult(k.m) / r.per_usd); p0 = k.i + k.len; });
        usd += unit ? unit.replace(/^\s*per\s/, '/').replace(/^\s+/, '') : '';
        out.push({ index: m.index, end: m.index + m[0].length, match: m[0], cur, usd, rate: r });
      }
      return out;
    };
    const inline = (text, ctx = {}) => {
      if (!text || typeof text !== 'string' || text.includes('≈ USD')) return text;
      const f = find(text, ctx); if (!f.length) return text;
      let s = '', i = 0;
      f.forEach((x) => { s += text.slice(i, x.end) + (x.usd == null ? ` (no USD reference rate for ${x.cur})` : ` (≈ USD ${x.usd}${x.rate.gap_days > 31 ? `, ${x.rate.date} rate` : ''})`); i = x.end; });
      return s + text.slice(i);
    };
    const note = (text, ctx = {}) => find(text, ctx).filter((x) => x.usd != null).map((x) => `${x.match.trim()} ≈ USD ${x.usd}`).join('; ');
    return { rate, find, inline, note };
  }
  root.pmiFxApi = api;
})(typeof window !== 'undefined' ? window : globalThis);

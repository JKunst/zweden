// Klimaat per bestemming voor juli en augustus, uit ERA5 (Open-Meteo), 2006–2025.
{
  const API = window.REISPLAN_API || '';
  const YEARS = Array.from({ length: 20 }, (_, i) => 2006 + i);
  const DAYS = 62; // 1 juli t/m 31 augustus
  const CACHE_KEY = 'reisplan_klimaat_v1';
  const VARS = 'temperature_2m_max,temperature_2m_min,precipitation_sum,sunshine_duration,wind_speed_10m_max';

  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const lsGet = k => { try { return JSON.parse(localStorage.getItem(k) || '{}'); } catch { return {}; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { } };
  const day = s => { const [y, m, d] = String(s).split('-').map(Number); return Date.UTC(y, m - 1, d); };
  const fmt = s => s ? new Date(day(s)).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : '–';
  const keyOf = s => `${s.lat.toFixed(2)},${s.lng.toFixed(2)}`;
  const mean = a => { const v = a.filter(x => x != null && !isNaN(x)); return v.length ? v.reduce((p, c) => p + c, 0) / v.length : null; };
  const one = x => x == null ? '–' : x.toFixed(1).replace('.', ',');
  const int = x => x == null ? '–' : Math.round(x).toString();

  // Seizoensindex (0 = 1 juli) van een datum; null als die buiten juli/augustus valt.
  function seasonIdx(iso) {
    const [, m, d] = iso.split('-').map(Number);
    if (m === 7) return d - 1;
    if (m === 8) return 30 + d;
    return null;
  }

  // ---------- data ophalen ----------
  async function loadStops() {
    if (!/^https:\/\/script\.google(usercontent)?\.com\//.test(API)) throw new Error('Zet eerst de Apps Script-URL in config.js');
    const r = await fetch(`${API}?t=${Date.now()}`, { cache: 'no-store' });
    const j = await r.json();
    if (!j.ok) throw new Error(j.error || 'Reisplan laden mislukt');
    return (j.stops || []).filter(s => typeof s.lat === 'number' && typeof s.lng === 'number');
  }

  async function fetchYear(year, locs) {
    const q = new URLSearchParams({
      latitude: locs.map(l => l.lat.toFixed(3)).join(','),
      longitude: locs.map(l => l.lng.toFixed(3)).join(','),
      start_date: `${year}-07-01`, end_date: `${year}-08-31`,
      daily: VARS, timezone: 'Europe/Stockholm', models: 'era5'
    });
    for (let attempt = 0; attempt < 3; attempt++) {
      const r = await fetch(`https://archive-api.open-meteo.com/v1/archive?${q}`);
      if (r.ok) { const j = await r.json(); return Array.isArray(j) ? j : [j]; }
      if (r.status === 429) { await new Promise(res => setTimeout(res, 1500 * (attempt + 1))); continue; }
      throw new Error(`Klimaatdata: ${r.status}`);
    }
    throw new Error('Klimaatdata: te veel verzoeken, probeer het straks opnieuw');
  }

  // Ruwe dagwaarden per locatie → samenvatting per seizoensdag.
  function summarize(perYear) {
    const v = { tx: [], tn: [], p: [], sun: [], wind: [] };
    for (let i = 0; i < DAYS; i++) for (const k in v) v[k][i] = [];
    for (const d of perYear) {
      d.time.forEach((t, j) => {
        const i = seasonIdx(t); if (i == null) return;
        v.tx[i].push(d.temperature_2m_max[j]);
        v.tn[i].push(d.temperature_2m_min[j]);
        v.p[i].push(d.precipitation_sum[j]);
        v.sun[i].push(d.sunshine_duration[j] == null ? null : d.sunshine_duration[j] / 3600);
        v.wind[i].push(d.wind_speed_10m_max[j]);
      });
    }
    const out = { tx: [], tn: [], p: [], wet: [], sun: [], wind: [] };
    for (let i = 0; i < DAYS; i++) {
      out.tx[i] = mean(v.tx[i]); out.tn[i] = mean(v.tn[i]); out.p[i] = mean(v.p[i]);
      out.sun[i] = mean(v.sun[i]); out.wind[i] = mean(v.wind[i]);
      const ps = v.p[i].filter(x => x != null);
      out.wet[i] = ps.length ? ps.filter(x => x >= 1).length / ps.length : null;
    }
    return out;
  }

  async function climate(stops, progress) {
    const cache = lsGet(CACHE_KEY);
    const need = [...new Map(stops.filter(s => !cache[keyOf(s)]).map(s => [keyOf(s), s])).values()];
    if (need.length) {
      const raw = need.map(() => []);
      let done = 0;
      const chunks = [];
      for (let i = 0; i < need.length; i += 25) chunks.push(need.slice(i, i + 25));
      const jobs = YEARS.flatMap(y => chunks.map((c, ci) => ({ y, c, off: ci * 25 })));
      const total = jobs.length;
      const worker = async () => {
        while (jobs.length) {
          const { y, c, off } = jobs.shift();
          const res = await fetchYear(y, c);
          res.forEach((d, i) => raw[off + i].push(d.daily));
          progress(++done, total);
        }
      };
      await Promise.all([worker(), worker(), worker()]);
      need.forEach((s, i) => { cache[keyOf(s)] = summarize(raw[i]); });
      lsSet(CACHE_KEY, cache);
    }
    return cache;
  }

  // ---------- berekeningen ----------
  function monthStats(c, from, to) {
    const r = { tx: [], tn: [], p: 0, wet: 0, sun: [], wind: [] };
    for (let i = from; i < to; i++) {
      r.tx.push(c.tx[i]); r.tn.push(c.tn[i]); r.sun.push(c.sun[i]); r.wind.push(c.wind[i]);
      r.p += c.p[i] || 0; r.wet += c.wet[i] || 0;
    }
    return { tx: mean(r.tx), tn: mean(r.tn), p: r.p, wet: r.wet, sun: mean(r.sun), wind: mean(r.wind) };
  }

  function stayRange(s) {
    if (!s.start || !s.end) return null;
    let a = seasonIdx(s.start), b = seasonIdx(s.end);
    const nights = Math.round((day(s.end) - day(s.start)) / 864e5);
    if (a == null && b == null) return null;
    if (a == null) a = 0;
    if (b == null) b = DAYS;
    return b > a ? { from: a, to: b, nights } : null;
  }

  // ---------- weergave ----------
  const wetColor = r => r < .25 ? '#e0a21b' : r < .35 ? '#7fb3c9' : '#1f4f8a';

  function chart(c, stay) {
    const W = 420, H = 140, L = 34, R = 28, T = 8, B = 20;
    const iw = W - L - R, ih = H - T - B, bw = iw / DAYS;
    const tMin = 8, tMax = 28;
    const ty = t => T + ih - ((t - tMin) / (tMax - tMin)) * ih;
    const smooth = (arr, i) => mean(arr.slice(Math.max(0, i - 3), i + 4));
    let s = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Regenkans en temperatuur per dag">`;
    if (stay) s += `<rect x="${L + stay.from * bw}" y="${T}" width="${(stay.to - stay.from) * bw}" height="${ih}" fill="#d6127e" opacity=".1"/>`;
    for (let i = 0; i < DAYS; i++) {
      const w = smooth(c.wet, i) || 0, h = w * ih;
      s += `<rect x="${L + i * bw + .5}" y="${T + ih - h}" width="${bw - 1}" height="${h}" fill="#1f78a8" opacity=".55"/>`;
    }
    const line = arr => c[arr].map((_, i) => `${i ? 'L' : 'M'}${(L + i * bw + bw / 2).toFixed(1)},${ty(smooth(c[arr], i)).toFixed(1)}`).join('');
    s += `<path d="${line('tx')}" fill="none" stroke="#d6127e" stroke-width="2.5"/>`;
    s += `<path d="${line('tn')}" fill="none" stroke="#a8551b" stroke-width="1.5" stroke-dasharray="4 3"/>`;
    s += `<line x1="${L + 31 * bw}" x2="${L + 31 * bw}" y1="${T}" y2="${T + ih}" stroke="currentColor" opacity=".2"/>`;
    s += `<text x="${L}" y="${H - 6}">1 jul</text><text x="${L + 31 * bw + 4}" y="${H - 6}">1 aug</text><text x="${W - R}" y="${H - 6}" text-anchor="end">31 aug</text>`;
    s += `<text x="${L - 4}" y="${T + 8}" text-anchor="end">100%</text><text x="${L - 4}" y="${T + ih}" text-anchor="end">0</text>`;
    s += `<text x="${W - R + 4}" y="${ty(25) + 4}">25°</text><text x="${W - R + 4}" y="${ty(15) + 4}">15°</text>`;
    return s + '</svg>';
  }

  function render(stops, cache) {
    const list = [...stops].sort((a, b) => (a.start || '9999').localeCompare(b.start || '9999'));
    const rows = list.map((s, n) => {
      const c = cache[keyOf(s)];
      const stay = stayRange(s);
      const st = stay ? monthStats(c, stay.from, stay.to) : null;
      const per10 = st ? st.wet / (stay.to - stay.from) * 10 : monthStats(c, 0, DAYS).wet / DAYS * 10;
      return { s, n: n + 1, c, stay, st, per10, jul: monthStats(c, 0, 31), aug: monthStats(c, 31, DAYS) };
    });

    // kaart
    const map = L.map('wmap').setView([57.2, 15.5], 5);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(map);
    const pts = [];
    rows.forEach(r => {
      const col = wetColor(r.per10 / 10);
      L.marker([r.s.lat, r.s.lng], {
        icon: L.divIcon({ className: 'pin', iconSize: [34, 34], iconAnchor: [17, 17], html: `<span style="background:${col};width:34px;height:34px">${one(r.per10)}</span>` }),
        title: r.s.name
      }).addTo(map).bindPopup(`<b>${esc(r.s.name)}</b><br>${one(r.per10)} regendagen per 10 dagen`);
      pts.push([r.s.lat, r.s.lng]);
    });
    if (pts.length) map.fitBounds(pts, { padding: [30, 30] });

    // ranglijst
    const maxv = Math.max(...rows.map(r => r.per10), 1);
    $('rank').innerHTML = [...rows].sort((a, b) => a.per10 - b.per10).map(r => `
      <div class="bar"><span>${esc(r.s.name)}</span>
        <span class="track"><span class="fill" style="display:block;width:${(r.per10 / maxv * 100).toFixed(0)}%;background:${wetColor(r.per10 / 10)}"></span></span>
        <b>${one(r.per10)}</b></div>`).join('');

    // kaartjes
    $('cards').innerHTML = rows.map(r => {
      const { s, st, stay } = r;
      const stayTxt = st ? `<div class="stay">Tijdens jullie verblijf (${stay.to - stay.from} ${stay.to - stay.from === 1 ? 'dag' : 'dagen'}):
          <strong>${one(st.wet)}</strong> regendagen · ${int(st.p)} mm · overdag ${one(st.tx)}° · ${one(st.sun)} uur zon per dag</div>`
        : '<div class="stay">Vul in het reisplan datums in juli of augustus in om het verblijf te zien.</div>';
      const m = (k, f) => `<td>${f(r.jul[k])}</td><td>${f(r.aug[k])}</td>`;
      return `<article class="card">
        <h3><span class="num" style="background:${wetColor(r.per10 / 10)}">${r.n}</span>${esc(s.name)}</h3>
        <p class="when">${esc(fmt(s.start))} – ${esc(fmt(s.end))}</p>
        ${stayTxt}
        ${chart(r.c, stay)}
        <div class="key"><span><i style="background:#1f78a8;opacity:.55"></i>kans op regendag</span><span><i style="background:#d6127e"></i>max. temperatuur</span><span><i style="background:#a8551b"></i>min.</span><span><i style="background:#d6127e;opacity:.15"></i>verblijf</span></div>
        <table class="months"><thead><tr><th></th><th>juli</th><th>augustus</th></tr></thead><tbody>
          <tr><td>Max. temperatuur</td>${m('tx', x => one(x) + '°')}</tr>
          <tr><td>Min. temperatuur</td>${m('tn', x => one(x) + '°')}</tr>
          <tr><td>Neerslag</td>${m('p', x => int(x) + ' mm')}</tr>
          <tr><td>Regendagen</td>${m('wet', x => one(x))}</tr>
          <tr><td>Zon per dag</td>${m('sun', x => one(x) + ' u')}</tr>
          <tr><td>Max. wind</td>${m('wind', x => int(x) + ' km/u')}</tr>
        </tbody></table>
      </article>`;
    }).join('');
  }

  (async () => {
    try {
      const stops = await loadStops();
      if (!stops.length) { $('status').textContent = 'Nog geen bestemmingen met een plek op de kaart.'; return; }
      $('status').textContent = 'Klimaatdata laden…';
      const cache = await climate(stops, (d, t) => { $('status').textContent = `Klimaatdata laden… ${d} van ${t} jaren`; });
      $('status').hidden = true;
      render(stops, cache);
    } catch (e) {
      $('status').textContent = e.message || 'Laden mislukt';
    }
  })();
}

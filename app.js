// Reisplan Zweden — statische app voor GitHub Pages.
// Data staat in data/reisplan.json in de repo. Lezen kan zonder token;
// bewerken gaat via de GitHub Contents API met een persoonlijk token.
{
  const CFG = { owner: 'JKunst', repo: 'zweden', path: 'data/reisplan.json', branch: 'main' };
  const API = `https://api.github.com/repos/${CFG.owner}/${CFG.repo}/contents/${CFG.path}`;
  const COLORS = { onderweg: '#6b7a83', binnenland: '#2f7d4f', kust: '#1f78a8', eiland: '#d6127e' };
  const KINDS = Object.keys(COLORS);

  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const lsGet = k => { try { return localStorage.getItem(k); } catch { return null; } };
  const lsSet = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { } };

  let state = { rev: 0, stops: [] };
  let sha = null;
  let token = lsGet('reisplan_token') || '';
  let pick = null;      // {mode:'new'} of {mode:'edit', id}
  let newLoc = null;    // {lat,lng} voor nieuwe bestemming
  let saving = false;
  let firstFit = true;

  // ---------- hulpfuncties ----------
  const day = s => { const [y, m, d] = String(s).split('-').map(Number); return Date.UTC(y, m - 1, d); };
  const nights = s => (s.start && s.end) ? Math.max(0, Math.round((day(s.end) - day(s.start)) / 864e5)) : null;
  const fmt = s => s ? new Date(day(s)).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : '–';
  const sorted = () => [...state.stops].sort((a, b) => (a.start || '9999').localeCompare(b.start || '9999') || a.name.localeCompare(b.name));
  const hasLoc = s => typeof s.lat === 'number' && typeof s.lng === 'number';

  function toast(msg, ms = 3500) {
    const t = $('toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, ms);
  }

  function b64decode(b64) {
    const bin = atob(b64.replace(/\s/g, ''));
    return new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0)));
  }
  function b64encode(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }
  const headers = () => ({ Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`, 'X-GitHub-Api-Version': '2022-11-28' });

  // ---------- opslag ----------
  async function fetchData() {
    if (token) {
      const r = await fetch(`${API}?ref=${CFG.branch}&t=${Date.now()}`, { headers: headers(), cache: 'no-store' });
      if (r.status === 401 || r.status === 403) throw Object.assign(new Error('token'), { code: 'token' });
      if (!r.ok) throw new Error(`GitHub gaf ${r.status}`);
      const j = await r.json();
      sha = j.sha;
      return JSON.parse(b64decode(j.content));
    }
    const r = await fetch(`data/reisplan.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!r.ok) throw new Error(`Kon data niet laden (${r.status})`);
    return r.json();
  }

  async function refresh(force = false) {
    try {
      const data = await fetchData();
      data.stops ||= [];
      if (force || (data.rev | 0) !== (state.rev | 0) || data.stops.length !== state.stops.length) {
        state = data;
        render();
      }
    } catch (e) {
      if (e.code === 'token') { toast('Token werkt niet (verlopen of geen schrijfrechten). Je bent uitgelogd.'); setToken(''); return refresh(true); }
      toast(e.message || 'Laden mislukt');
    }
  }

  // Past een wijziging toe op de nieuwste versie en commit die. Bij een conflict opnieuw.
  async function commit(mutate, message) {
    if (!token) { toast('Alleen lezen: vul eerst een GitHub-token in.'); return false; }
    saving = true; setMode('Opslaan…');
    try {
      for (let attempt = 0; attempt < 3; attempt++) {
        const data = await fetchData();
        data.stops ||= [];
        mutate(data);
        data.rev = (data.rev | 0) + 1;
        const r = await fetch(API, {
          method: 'PUT', headers: headers(),
          body: JSON.stringify({ message, branch: CFG.branch, sha, content: b64encode(JSON.stringify(data, null, 2) + '\n') })
        });
        if (r.ok) { sha = (await r.json()).content.sha; state = data; render(); return true; }
        if (r.status === 409 || r.status === 422) continue; // iemand anders schreef net, opnieuw
        if (r.status === 401 || r.status === 403) { toast('Geen schrijfrechten met dit token.'); return false; }
        toast(`Opslaan mislukt (${r.status})`); return false;
      }
      toast('Opslaan mislukt: te veel gelijktijdige wijzigingen. Probeer het nog eens.');
      return false;
    } catch (e) {
      toast(e.message || 'Opslaan mislukt'); return false;
    } finally {
      saving = false; setMode();
    }
  }

  const patchStop = (id, changes, label) => commit(d => {
    const s = d.stops.find(x => x.id === id);
    if (s) Object.assign(s, changes, { updated: Date.now() / 1000 });
  }, `Reisplan: ${label} bijgewerkt`);

  // ---------- kaart ----------
  const map = L.map('map', { zoomControl: true }).setView([57.2, 15.5], 5);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 18, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
  }).addTo(map);
  const layer = L.layerGroup().addTo(map);
  let route = null, temp = null;

  const icon = (n, kind) => L.divIcon({
    className: 'pin', iconSize: [28, 28], iconAnchor: [14, 14],
    html: `<span style="background:${COLORS[kind] || COLORS.kust}">${n}</span>`
  });

  function renderMap() {
    layer.clearLayers();
    const list = sorted().filter(hasLoc);
    list.forEach((s, i) => {
      const m = L.marker([s.lat, s.lng], { icon: icon(i + 1, s.kind), draggable: !!token, title: s.name }).addTo(layer);
      m.bindPopup(`<b>${esc(s.name)}</b><br>${esc(fmt(s.start))} – ${esc(fmt(s.end))}${s.camping ? '<br>' + esc(s.camping) : ''}`);
      m.on('dragend', e => {
        const p = e.target.getLatLng();
        patchStop(s.id, { lat: +p.lat.toFixed(5), lng: +p.lng.toFixed(5) }, s.name);
      });
      m.on('click', () => highlight(s.id));
    });
    route = L.polyline(list.map(s => [s.lat, s.lng]), { color: '#d6127e', weight: 3, opacity: .8, dashArray: '6 6' }).addTo(layer);
    if (firstFit && list.length) { map.fitBounds(route.getBounds(), { padding: [30, 30] }); firstFit = false; }
  }

  function highlight(id) {
    document.querySelectorAll('#table tbody tr').forEach(tr => tr.classList.toggle('sel', tr.dataset.id === id));
    const tr = document.querySelector(`#table tbody tr[data-id="${CSS.escape(id)}"]`);
    tr?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  map.on('click', e => {
    if (!pick) return;
    const p = { lat: +e.latlng.lat.toFixed(5), lng: +e.latlng.lng.toFixed(5) };
    if (pick.mode === 'new') setNewLoc(p, null);
    else {
      const s = state.stops.find(x => x.id === pick.id);
      if (s) patchStop(s.id, p, s.name);
    }
    setPick(null);
  });

  function setPick(p) {
    pick = p;
    const h = $('pickHint');
    h.hidden = !p;
    if (p) h.textContent = p.mode === 'new' ? 'Tik op de kaart om de locatie te kiezen' : `Tik op de nieuwe plek voor ${state.stops.find(x => x.id === p.id)?.name || 'deze bestemming'}`;
    map.getContainer().classList.toggle('picking', !!p);
  }

  function setNewLoc(p, label) {
    newLoc = p;
    if (temp) temp.remove();
    temp = L.circleMarker([p.lat, p.lng], { radius: 9, color: '#d6127e', weight: 3, fillOpacity: .3 }).addTo(map);
    map.panTo([p.lat, p.lng]);
    $('fLoc').textContent = `Locatie: ${label ? label + ' · ' : ''}${p.lat.toFixed(3)}, ${p.lng.toFixed(3)}`;
  }

  // ---------- tabel ----------
  function renderTable() {
    const ro = token ? '' : ' disabled';
    const rows = sorted().map((s, i) => `
      <tr data-id="${esc(s.id)}">
        <td><span class="num" style="background:${COLORS[s.kind] || COLORS.kust}">${i + 1}</span></td>
        <td><input data-f="name" value="${esc(s.name)}" aria-label="Naam"${ro}></td>
        <td><input data-f="start" type="date" value="${esc(s.start || '')}" aria-label="Van"${ro}></td>
        <td><input data-f="end" type="date" value="${esc(s.end || '')}" aria-label="Tot"${ro}></td>
        <td class="n">${nights(s) ?? '–'}</td>
        <td><select data-f="kind" aria-label="Soort"${ro}>${KINDS.map(k => `<option${k === s.kind ? ' selected' : ''}>${k}</option>`).join('')}</select></td>
        <td><input data-f="camping" value="${esc(s.camping || '')}" aria-label="Camping"${ro}></td>
        <td><textarea data-f="notes" rows="2" aria-label="Notities"${ro}>${esc(s.notes || '')}</textarea></td>
        <td class="acts">
          <button type="button" data-act="zoom" class="ghost"${hasLoc(s) ? '' : ' disabled'}>Toon</button>
          <button type="button" data-act="pick" class="ghost"${ro}>${hasLoc(s) ? 'Verplaats' : 'Plaats op kaart'}</button>
          <button type="button" data-act="del" class="danger"${ro}>Verwijder</button>
        </td>
      </tr>`).join('');
    $('table').tBodies[0].innerHTML = rows || '<tr><td colspan="9" class="muted">Nog geen bestemmingen.</td></tr>';
  }

  $('table').addEventListener('change', e => {
    const el = e.target.closest('[data-f]'); if (!el) return;
    const id = el.closest('tr').dataset.id;
    const s = state.stops.find(x => x.id === id); if (!s) return;
    const f = el.dataset.f;
    let v = el.value;
    if (f === 'name' && !v.trim()) { el.value = s.name; return toast('Naam mag niet leeg zijn'); }
    if (f === 'start' || f === 'end') v = v || null;
    if ((s[f] ?? '') === (v ?? '')) return;
    patchStop(id, { [f]: v }, s.name);
  });

  $('table').addEventListener('click', e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const id = b.closest('tr').dataset.id;
    const s = state.stops.find(x => x.id === id); if (!s) return;
    if (b.dataset.act === 'zoom') { map.setView([s.lat, s.lng], 9); document.querySelector('.mapwrap').scrollIntoView({ behavior: 'smooth' }); }
    if (b.dataset.act === 'pick') { setPick({ mode: 'edit', id }); document.querySelector('.mapwrap').scrollIntoView({ behavior: 'smooth' }); }
    if (b.dataset.act === 'del' && confirm(`${s.name} verwijderen?`)) {
      commit(d => { d.stops = d.stops.filter(x => x.id !== id); }, `Reisplan: ${s.name} verwijderd`);
    }
  });

  // ---------- samenvatting en waarschuwingen ----------
  function renderSummary() {
    const list = sorted();
    const dated = list.filter(s => s.start && s.end);
    const total = dated.reduce((a, s) => a + nights(s), 0);
    const range = dated.length ? `${fmt(dated[0].start)} – ${fmt(dated[dated.length - 1].end)}` : 'geen data';
    $('summary').textContent = `${list.length} bestemmingen · ${total} nachten · ${range}`;
    const w = [];
    for (let i = 0; i < dated.length - 1; i++) {
      const a = dated[i], b = dated[i + 1];
      const gap = Math.round((day(b.start) - day(a.end)) / 864e5);
      if (gap > 0) w.push(`${gap} ${gap === 1 ? 'nacht' : 'nachten'} niet ingepland tussen ${a.name} en ${b.name}`);
      if (gap < 0) w.push(`${a.name} en ${b.name} overlappen ${-gap} ${gap === -1 ? 'nacht' : 'nachten'}`);
    }
    const noLoc = list.filter(s => !hasLoc(s)).map(s => s.name);
    if (noLoc.length) w.push(`Nog geen plek op de kaart: ${noLoc.join(', ')}`);
    $('warnings').textContent = w.join(' · ');
    $('warnings').hidden = !w.length;
  }

  function render() { renderMap(); renderTable(); renderSummary(); }

  // ---------- toevoegen ----------
  $('btnPick').addEventListener('click', () => setPick({ mode: 'new' }));

  async function search() {
    const q = $('fSearch').value.trim(); if (!q) return;
    $('results').innerHTML = '<li class="muted">Zoeken…</li>';
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=5&accept-language=nl&countrycodes=se,dk,de,no,fi&q=${encodeURIComponent(q)}`);
      const res = await r.json();
      $('results').innerHTML = res.length
        ? res.map((p, i) => `<li><button type="button" data-i="${i}" class="ghost">${esc(p.display_name)}</button></li>`).join('')
        : '<li class="muted">Niets gevonden. Kies de plek op de kaart.</li>';
      search.last = res;
    } catch { $('results').innerHTML = '<li class="muted">Zoeken lukt nu niet. Kies de plek op de kaart.</li>'; }
  }
  $('btnSearch').addEventListener('click', search);
  $('fSearch').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); search(); } });
  $('results').addEventListener('click', e => {
    const b = e.target.closest('button[data-i]'); if (!b) return;
    const p = search.last[+b.dataset.i];
    const short = p.display_name.split(',')[0];
    if (!$('fName').value.trim()) $('fName').value = short;
    setNewLoc({ lat: +(+p.lat).toFixed(5), lng: +(+p.lon).toFixed(5) }, short);
    $('results').innerHTML = '';
  });

  $('addForm').addEventListener('submit', async e => {
    e.preventDefault();
    const name = $('fName').value.trim(); if (!name) return;
    const stop = {
      id: Math.random().toString(36).slice(2, 12), name,
      start: $('fStart').value || null, end: $('fEnd').value || null,
      kind: $('fKind').value, camping: '', notes: $('fNotes').value.trim(),
      lat: newLoc?.lat ?? null, lng: newLoc?.lng ?? null, updated: Date.now() / 1000
    };
    if (stop.start && stop.end && stop.end < stop.start) return toast('De einddatum ligt voor de begindatum');
    const ok = await commit(d => { d.stops.push(stop); }, `Reisplan: ${name} toegevoegd`);
    if (ok) {
      e.target.reset(); newLoc = null; temp?.remove(); temp = null;
      $('fLoc').textContent = 'Nog geen locatie gekozen.';
      toast(`${name} toegevoegd`);
    }
  });

  // ---------- token ----------
  function setMode(text) {
    $('mode').textContent = text || (token ? 'Bewerken aan' : 'Alleen lezen');
    $('mode').classList.toggle('on', !!token);
    $('token').hidden = $('btnToken').hidden = !!token;
    $('btnLogout').hidden = !token;
    $('addForm').classList.toggle('off', !token);
  }
  function setToken(t) {
    token = t; lsSet('reisplan_token', t || null);
    setMode(); render();
  }
  $('tokenBox').addEventListener('submit', async e => {
    e.preventDefault();
    const t = $('token').value.trim(); if (!t) return;
    token = t;
    try {
      await fetchData();
      setToken(t); $('token').value = '';
      toast('Bewerken staat aan');
      refresh(true);
    } catch (err) {
      token = ''; toast(err.code === 'token' ? 'Dit token heeft geen toegang tot de repo' : (err.message || 'Inloggen mislukt'));
    }
  });
  $('btnLogout').addEventListener('click', () => setToken(''));

  // ---------- start en verversen ----------
  setMode();
  refresh(true);
  const editing = () => document.activeElement?.closest?.('#table, #addForm');
  (function poll() {
    setTimeout(async () => {
      if (!document.hidden && !saving && !pick && !editing()) await refresh();
      poll();
    }, token ? 20000 : 60000);
  })();
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !saving && !editing()) refresh(); });

  // labels voor de gestapelde tabel op een telefoon
  new MutationObserver(() => {
    const head = [...document.querySelectorAll('#table thead th')].map(th => th.textContent);
    document.querySelectorAll('#table tbody td:not([data-l])').forEach(td => { td.dataset.l = head[td.cellIndex] || ''; });
  }).observe($('table').tBodies[0], { childList: true });
}

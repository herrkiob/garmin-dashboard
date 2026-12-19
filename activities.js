// Aktivitäten-Tab: Filter + Liste + Detailansicht (synchronisierte Diagramme, Karte, Splits, Zonen)
(() => {
'use strict';
const DATA = window.GARMIN_DATA, root = document.getElementById('acts');
if (!DATA || !root) return;
const ACTS = DATA.activities || [];
if (!ACTS.length) { root.innerHTML = '<div class="empty">Keine Aktivitäten gefunden. Erst <code>uv run garmin_sync.py</code> ausführen.</div>'; return; }

// ------------------------------------------------------------------ Helfer
const $ = (s, el = root) => el.querySelector(s);
const css = v => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const isNum = v => v != null && !Number.isNaN(v);
const fmt = (v, d = 0) => !isNum(v) ? '–' : v.toLocaleString('de-DE', { maximumFractionDigits: d, minimumFractionDigits: d });
const mean = a => { a = a.filter(isNum); return a.length ? a.reduce((s, v) => s + v, 0) / a.length : null; };
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const dur = s => { if (!isNum(s)) return '–'; s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${m}:${String(x).padStart(2, '0')}`; };
const paceStr = min => { if (!isNum(min) || !isFinite(min)) return '–'; let m = Math.floor(min), s = Math.round((min - m) * 60); if (s === 60) { m++; s = 0; } return `${m}:${String(s).padStart(2, '0')}`; };
const TYPE_DE = { running: 'Laufen', trail_running: 'Trail', treadmill_running: 'Laufband', cycling: 'Rad', road_biking: 'Rennrad',
  mountain_biking: 'MTB', indoor_cycling: 'Indoor-Rad', walking: 'Gehen', hiking: 'Wandern', strength_training: 'Kraft',
  lap_swimming: 'Schwimmen', open_water_swimming: 'Freiwasser', yoga: 'Yoga', cardio: 'Cardio', other: 'Sonstiges' };
const typeName = t => TYPE_DE[t] || (t || 'Sonstiges').replace(/_/g, ' ');
const isBike = t => /cycl|bik/.test(t || '');
const dateTime = iso => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)} ${iso.slice(11, 16)}`;
const speedStr = (mps, type) => !isNum(mps) || mps <= 0 ? '–' : isBike(type) ? `${fmt(mps * 3.6, 1)} km/h` : `${paceStr(1000 / mps / 60)} /km`;
const todayIso = () => new Date().toISOString().slice(0, 10);
const addDays = (iso, n) => { const d = new Date(iso + 'T12:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
const lsGet = (k, def) => { try { return JSON.parse(localStorage.getItem(k)) ?? def; } catch (e) { return def; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };

// ------------------------------------------------------------------ Filter-Zustand
const DEF = { types: [], preset: 'all', from: '', to: '', q: '', dmin: '', dmax: '', tmin: '', tmax: '', sort: 'start_local', dir: -1 };
let F = { ...DEF, ...lsGet('garmin-act-filter', {}) };
if (/^\d+$/.test(F.preset)) { F.from = addDays(todayIso(), -(+F.preset - 1)); F.to = ''; } // relative Zeiträume neu berechnen

const COLS = [
  { k: 'start_local', l: 'Datum', cls: 'l', get: a => a.start_local, show: a => dateTime(a.start_local) },
  { k: 'name', l: 'Name', cls: 'l name', get: a => (a.name || '').toLowerCase(), show: a => esc(a.name) },
  { k: 'type', l: 'Typ', cls: 'l', get: a => typeName(a.type), show: a => typeName(a.type) },
  { k: 'distance_m', l: 'Distanz', get: a => a.distance_m, show: a => a.distance_m ? fmt(a.distance_m / 1000, 2) + ' km' : '–' },
  { k: 'duration_s', l: 'Dauer', get: a => a.duration_s, show: a => dur(a.duration_s) },
  { k: 'avg_speed_mps', l: 'Tempo', get: a => a.avg_speed_mps, show: a => a.distance_m ? speedStr(a.avg_speed_mps, a.type) : '–' },
  { k: 'avg_hr', l: 'Ø HF', get: a => a.avg_hr, show: a => fmt(a.avg_hr) },
  { k: 'elevation_gain_m', l: 'Aufstieg', get: a => a.elevation_gain_m, show: a => isNum(a.elevation_gain_m) ? fmt(a.elevation_gain_m) + ' m' : '–' },
  { k: 'training_load', l: 'Load', get: a => a.training_load, show: a => fmt(a.training_load) },
  { k: 'te_aerobic', l: 'TE', get: a => a.te_aerobic, show: a => fmt(a.te_aerobic, 1) },
];

function filtered() {
  const q = F.q.trim().toLowerCase(), types = new Set(F.types);
  const out = ACTS.filter(a => matches(a, q, types));
  const col = COLS.find(c => c.k === F.sort) || COLS[0];
  return out.sort((a, b) => {
    const x = col.get(a), y = col.get(b);
    if (!isNum(x) && typeof x !== 'string') return 1;
    if (!isNum(y) && typeof y !== 'string') return -1;
    return (x > y ? 1 : x < y ? -1 : 0) * F.dir;
  });
}
function matches(a, q, types, ignoreType = false) {
  const d = a.start_local.slice(0, 10), km = (a.distance_m || 0) / 1000, min = (a.duration_s || 0) / 60;
  if (!ignoreType && types.size && !types.has(a.type)) return false;
  if (F.from && d < F.from) return false;
  if (F.to && d > F.to) return false;
  if (q && !`${a.name || ''} ${a.location || ''} ${typeName(a.type)}`.toLowerCase().includes(q)) return false;
  if (F.dmin !== '' && km < +F.dmin) return false;
  if (F.dmax !== '' && km > +F.dmax) return false;
  if (F.tmin !== '' && min < +F.tmin) return false;
  if (F.tmax !== '' && min > +F.tmax) return false;
  return true;
}

// ------------------------------------------------------------------ Detail-Zustand
const PANELS = [
  { id: 'hr', label: 'Puls', unit: 'bpm', key: 'hr', col: '--s8', def: true },
  { id: 'speed', label: 'Tempo', key: 'speed', col: '--s1', def: true },
  { id: 'elev', label: 'Höhe', unit: 'm', key: 'elev', col: '--s6', fill: true, def: true },
  { id: 'cad', label: 'Kadenz', unit: 'spm', key: 'cad', col: '--s3', def: true },
  { id: 'pow', label: 'Leistung', unit: 'W', key: 'pow', col: '--s7', def: true },
  { id: 'gct', label: 'Bodenkontaktzeit', unit: 'ms', key: 'gct', col: '--s2' },
  { id: 'vo', label: 'Vertikale Oszillation', unit: 'cm', key: 'vo', col: '--s4' },
  { id: 'stride', label: 'Schrittlänge', unit: 'cm', key: 'stride', col: '--s5' },
  { id: 'temp', label: 'Temperatur', unit: '°C', key: 'temp', col: '--muted' },
];
let sel = null;                       // aktuell gewählte activity_id
let V = { x: 't', panels: lsGet('garmin-act-panels', null), map: 'speed' };
let D = null;                         // geladene Detaildaten der gewählten Aktivität
let S = null, Xs = [];                // Serien, x-Werte (Zeit s oder Distanz km)
let cur = null, range = null, drag = null, zoom = null;
let charts = [], rafPending = false;
let nav = [];                         // gefilterte Reihenfolge für Vor/Zurück

// ------------------------------------------------------------------ Grundgerüst
root.innerHTML = `
<section class="card filters">
  <div class="frow">
    <input id="fq" type="search" placeholder="Suche: Name, Ort, Typ …" aria-label="Suche">
    <div class="seg" id="fpreset"><button data-p="7">7 T</button><button data-p="30">30 T</button><button data-p="90">90 T</button><button data-p="all">Alle</button></div>
    <label>Von <input type="date" id="ffrom"></label><label>Bis <input type="date" id="fto"></label>
  </div>
  <div class="frow" id="ftypes" role="group" aria-label="Aktivitätstyp"></div>
  <div class="frow">
    <label>Distanz <input type="number" id="fdmin" min="0" step="0.5" placeholder="min"> – <input type="number" id="fdmax" min="0" step="0.5" placeholder="max"> km</label>
    <label>Dauer <input type="number" id="ftmin" min="0" step="5" placeholder="min"> – <input type="number" id="ftmax" min="0" step="5" placeholder="max"> min</label>
    <button class="icon-btn" id="freset">Zurücksetzen</button>
    <span class="fsum" id="fsum"></span>
  </div>
</section>
<div class="table-wrap list" id="alist"></div>
<div id="adetail"></div>`;

// ------------------------------------------------------------------ Filter-UI
function syncInputs() {
  $('#fq').value = F.q; $('#ffrom').value = F.from; $('#fto').value = F.to;
  $('#fdmin').value = F.dmin; $('#fdmax').value = F.dmax; $('#ftmin').value = F.tmin; $('#ftmax').value = F.tmax;
  $('#fpreset').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.p === F.preset));
}
function renderTypes() {
  const q = F.q.trim().toLowerCase(), counts = {};
  ACTS.filter(a => matches(a, q, null, true)).forEach(a => { counts[a.type] = (counts[a.type] || 0) + 1; });
  const all = {}; ACTS.forEach(a => { all[a.type] = 1; });
  const types = Object.keys(all).sort((a, b) => (counts[b] || 0) - (counts[a] || 0));
  $('#ftypes').innerHTML = types.map(t => `<button class="chip ${F.types.includes(t) ? 'on' : ''}" data-t="${esc(t)}" aria-pressed="${F.types.includes(t)}" ${!counts[t] && !F.types.includes(t) ? 'disabled' : ''}>${typeName(t)}<small>${counts[t] || 0}</small></button>`).join('');
}
function renderList() {
  const list = filtered(); nav = list.map(a => a.activity_id);
  const km = list.reduce((s, a) => s + (a.distance_m || 0), 0) / 1000, sec = list.reduce((s, a) => s + (a.duration_s || 0), 0);
  $('#fsum').innerHTML = `<b>${list.length}</b> von ${ACTS.length} Aktivitäten · ${fmt(km, 1)} km · ${fmt(sec / 3600, 1)} h`;
  renderTypes();
  const el = $('#alist');
  if (!list.length) { el.innerHTML = '<div class="empty">Keine Aktivität passt zu den Filtern.</div>'; return; }
  el.innerHTML = `<table><thead><tr>${COLS.map(c => `<th class="${c.cls || ''}" data-k="${c.k}">${c.l}${c.k === F.sort ? (F.dir > 0 ? ' ▲' : ' ▼') : ''}</th>`).join('')}</tr></thead>
    <tbody>${list.map(a => `<tr data-id="${a.activity_id}" class="${a.activity_id === sel ? 'on' : ''}">${COLS.map(c => `<td class="${c.cls || ''}">${c.show(a)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  $('#alist').querySelector('tr.on')?.scrollIntoView({ block: 'nearest' });
  updateNav();
}
function onFilterChange() { lsSet('garmin-act-filter', F); syncInputs(); renderList(); }

$('#fq').addEventListener('input', e => { F.q = e.target.value; lsSet('garmin-act-filter', F); renderList(); });
for (const [id, key] of [['#fdmin', 'dmin'], ['#fdmax', 'dmax'], ['#ftmin', 'tmin'], ['#ftmax', 'tmax']])
  $(id).addEventListener('input', e => { F[key] = e.target.value; lsSet('garmin-act-filter', F); renderList(); });
for (const [id, key] of [['#ffrom', 'from'], ['#fto', 'to']])
  $(id).addEventListener('change', e => { F[key] = e.target.value; F.preset = 'custom'; onFilterChange(); });
$('#fpreset').addEventListener('click', e => {
  const p = e.target.dataset.p; if (!p) return;
  F.preset = p; F.to = ''; F.from = p === 'all' ? '' : addDays(todayIso(), -(+p - 1)); onFilterChange();
});
$('#ftypes').addEventListener('click', e => {
  const t = e.target.closest('.chip')?.dataset.t; if (!t) return;
  F.types = F.types.includes(t) ? F.types.filter(x => x !== t) : [...F.types, t]; onFilterChange();
});
$('#freset').addEventListener('click', () => { F = { ...DEF, sort: F.sort, dir: F.dir }; onFilterChange(); });
$('#alist').addEventListener('click', e => {
  const th = e.target.closest('th');
  if (th) { F.dir = F.sort === th.dataset.k ? -F.dir : (th.dataset.k === 'name' || th.dataset.k === 'type' ? 1 : -1); F.sort = th.dataset.k; onFilterChange(); return; }
  const tr = e.target.closest('tr[data-id]'); if (tr) select(+tr.dataset.id, true);
});

// ------------------------------------------------------------------ Auswahl & Laden
function setHash() { try { history.replaceState(null, '', sel ? `#acts=${sel}` : '#acts'); } catch (e) {} }
function loadDetail(id) {
  window.GARMIN_ACT = window.GARMIN_ACT || {};
  if (window.GARMIN_ACT[id]) return Promise.resolve(window.GARMIN_ACT[id]);
  if (window.GARMIN_SECURE) return window.GARMIN_SECURE.loadAct(id).then(() => window.GARMIN_ACT[id] || Promise.reject(new Error('leer')));   // veröffentlichte Variante: verschlüsselt
  return new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = `act/${id}.js`;
    s.onload = () => window.GARMIN_ACT[id] ? res(window.GARMIN_ACT[id]) : rej(new Error('leer'));
    s.onerror = () => rej(new Error('Datei fehlt'));
    document.head.appendChild(s);
  });
}
async function select(id, scroll) {
  sel = id; cur = null; range = null; drag = null; zoom = null;
  setHash();
  $('#alist').querySelectorAll('tr.on').forEach(r => r.classList.remove('on'));
  const row = $('#alist').querySelector(`tr[data-id="${id}"]`); row?.classList.add('on'); row?.scrollIntoView({ block: 'nearest' });
  const a = ACTS.find(x => x.activity_id === id);
  $('#adetail').innerHTML = `<div class="d-head"><div><h2>${esc(a?.name)}</h2><div class="meta">Lade Details …</div></div></div>`;
  try { D = await loadDetail(id); }
  catch (e) {
    D = null;
    $('#adetail').innerHTML = `<div class="empty">Für diese Aktivität liegen keine Detaildaten vor (${esc(e.message)}). <code>uv run export_dashboard.py</code> ausführen.</div>`;
    return;
  }
  if (sel !== id) return; // zwischenzeitlich andere Aktivität gewählt
  renderDetail();
  if (scroll) $('#adetail').scrollIntoView({ behavior: 'smooth', block: 'start' });
}
function updateNav() {
  const i = nav.indexOf(sel), el = $('#dnavpos');
  if (el) el.textContent = i < 0 ? '–' : `${i + 1} / ${nav.length}`;
  const p = $('#dprev'), n = $('#dnext');
  if (p) p.disabled = i <= 0; if (n) n.disabled = i < 0 || i >= nav.length - 1;
}

// ------------------------------------------------------------------ Detail rendern
function availablePanels() {
  const s = D.series;
  return PANELS.filter(p => s[p.key] && s[p.key].some(isNum));
}
function enabledPanels() {
  const av = availablePanels();
  const want = V.panels || av.filter(p => p.def).map(p => p.id);
  return av.filter(p => want.includes(p.id));
}
function tile(label, val, unit, sub) {
  return `<div class="tile"><div class="lbl">${label}</div><div class="val">${val}<small>${unit || ''}</small></div><div class="delta">${sub || '&nbsp;'}</div></div>`;
}
function summaryTiles(a) {
  const t = [], bike = isBike(a.type);
  if (a.distance_m) t.push(tile('Distanz', fmt(a.distance_m / 1000, 2), 'km'));
  t.push(tile('Dauer', dur(a.duration_s), '', a.moving_s && Math.abs(a.moving_s - a.duration_s) > 60 ? `in Bewegung ${dur(a.moving_s)}` : ''));
  if (a.distance_m) t.push(tile(bike ? 'Ø Geschwindigkeit' : 'Ø Tempo', bike ? fmt(a.avg_speed_mps * 3.6, 1) : paceStr(1000 / a.avg_speed_mps / 60), bike ? 'km/h' : '/km',
    a.avg_gap_mps && !bike ? `GAP ${paceStr(1000 / a.avg_gap_mps / 60)} /km` : (a.max_speed_mps ? `max ${speedStr(a.max_speed_mps, a.type)}` : '')));
  if (isNum(a.avg_hr)) t.push(tile('Ø Puls', fmt(a.avg_hr), 'bpm', `max ${fmt(a.max_hr)} bpm`));
  if (isNum(a.elevation_gain_m) && a.elevation_gain_m > 0) t.push(tile('Aufstieg', fmt(a.elevation_gain_m), 'm', `Abstieg ${fmt(a.elevation_loss_m)} m`));
  if (isNum(a.calories)) t.push(tile('Kalorien', fmt(a.calories), 'kcal'));
  if (isNum(a.avg_power)) t.push(tile('Ø Leistung', fmt(a.avg_power), 'W', `normalisiert ${fmt(a.norm_power)} W`));
  if (isNum(a.avg_cadence)) t.push(tile('Ø Kadenz', fmt(a.avg_cadence), 'spm', a.avg_stride_cm ? `Schrittlänge ${fmt(a.avg_stride_cm / 100, 2)} m` : ''));
  if (isNum(a.avg_gct_ms)) t.push(tile('Bodenkontakt', fmt(a.avg_gct_ms), 'ms', a.avg_vert_osc_cm ? `Vert. Oszillation ${fmt(a.avg_vert_osc_cm, 1)} cm` : ''));
  if (isNum(a.te_aerobic)) t.push(tile('Trainingseffekt', fmt(a.te_aerobic, 1), '', `${esc((a.te_label || '').toLowerCase().replace(/_/g, ' '))} · anaerob ${fmt(a.te_anaerobic, 1)}`));
  if (isNum(a.training_load)) t.push(tile('Trainingslast', fmt(a.training_load), ''));
  if (isNum(a.body_battery_delta)) t.push(tile('Body Battery', (a.body_battery_delta > 0 ? '+' : '') + fmt(a.body_battery_delta), ''));
  if (isNum(a.max_temp_c)) t.push(tile('Temperatur', `${fmt(a.min_temp_c)}–${fmt(a.max_temp_c)}`, '°C'));
  return t.join('');
}

function renderDetail() {
  if (!D || root.hidden) return;
  destroyCharts();
  const a = D.summary, s = D.series, hasD = s.d && s.d.some(isNum), hasGps = s.lat && s.lon;
  if (V.x === 'd' && !hasD) V.x = 't';
  S = s;
  Xs = V.x === 'd' ? ffill(s.d) : s.t;
  const ps = enabledPanels(), av = availablePanels();

  $('#adetail').innerHTML = `
  <div class="d-head">
    <div><h2>${esc(a.name)}</h2><div class="meta">${typeName(a.type)} · ${new Date(a.start_local.replace(' ', 'T')).toLocaleDateString('de-DE', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' })}, ${a.start_local.slice(11, 16)} Uhr${a.location ? ' · ' + esc(a.location) : ''}</div></div>
    <div class="d-nav"><button class="icon-btn" id="dprev" aria-label="Vorherige Aktivität">←</button><span id="dnavpos"></span><button class="icon-btn" id="dnext" aria-label="Nächste Aktivität">→</button></div>
  </div>
  <div class="tiles">${summaryTiles(a)}</div>
  <div class="d-controls">
    <span class="lbl">X-Achse</span>
    <div class="seg" id="xmode"><button data-x="t" class="${V.x === 't' ? 'on' : ''}">Zeit</button><button data-x="d" class="${V.x === 'd' ? 'on' : ''}" ${hasD ? '' : 'disabled'}>Distanz</button></div>
    <span class="lbl">Diagramme</span>
    <div class="frow" id="panelchips">${av.map(p => `<button class="chip ${ps.includes(p) ? 'on' : ''}" data-p="${p.id}" aria-pressed="${ps.includes(p)}">${p.label}</button>`).join('')}</div>
  </div>
  <div class="readout"><span class="cur" id="rocur">Mit der Maus über ein Diagramm fahren, ziehen zum Auswählen</span><span class="selbar" id="rosel"></span></div>
  <div class="d-grid">
    <div class="card" id="dcharts" style="padding:12px 12px 8px"></div>
    <div class="d-side">
      ${hasGps ? `<div class="card mapwrap"><h3>Route</h3><p class="sub">Farbe zeigt</p>
        <div class="seg" id="mapmetric" style="margin-bottom:8px">${[['speed', 'Tempo'], ['hr', 'Puls'], ['elev', 'Höhe']].filter(([k]) => s[k]).map(([k, l]) => `<button data-m="${k}" class="${V.map === k ? 'on' : ''}">${l}</button>`).join('')}</div>
        <canvas id="dmap" role="img" aria-label="Route der Aktivität"></canvas>
        <div class="maplegend" id="mlegend"></div>
        <div class="privacy">Die Route wird lokal gezeichnet, ohne Kartenkacheln. Es werden keine Standortdaten an Dritte gesendet.</div></div>`
        : `<div class="card"><h3>Route</h3><p class="sub" style="margin:0">Keine GPS-Daten (Indoor-Aktivität).</p></div>`}
      <div class="card"><h3>Herzfrequenz-Zonen</h3><p class="sub">Zeit in Zone</p><div id="dzones"></div></div>
    </div>
  </div>
  <div class="d-grid2">
    <div class="card"><h3>Kilometer-Splits <small>Zeile anklicken wählt den Abschnitt</small></h3><div class="table-wrap" style="border:0;max-height:420px" id="dkm"></div></div>
    ${D.laps.length > 1 ? `<div class="card"><h3>Runden <small>Zeile anklicken wählt den Abschnitt</small></h3><div class="table-wrap" style="border:0;max-height:420px" id="dlaps"></div></div>` : ''}
  </div>`;

  buildCharts(ps);
  if (hasGps) { layoutMap(); }
  renderZones(); renderSplits(); renderLaps(); renderSelBar(); updateNav();

  $('#dprev').onclick = () => step(-1); $('#dnext').onclick = () => step(1);
  $('#xmode').onclick = e => { const x = e.target.dataset.x; if (!x || x === V.x || e.target.disabled) return; V.x = x; zoom = null; renderDetail(); };
  $('#panelchips').onclick = e => {
    const id = e.target.dataset.p; if (!id) return;
    const on = enabledPanels().map(p => p.id);
    V.panels = on.includes(id) ? on.filter(x => x !== id) : [...on, id];
    lsSet('garmin-act-panels', V.panels); renderDetail();
  };
  $('#mapmetric')?.addEventListener('click', e => { const m = e.target.dataset.m; if (!m) return; V.map = m;
    $('#mapmetric').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.m === m)); baseDirty = true; drawMap(); });
  $('#rosel').onclick = e => {
    const act = e.target.dataset.act;
    if (act === 'clear') setRange(null);
    if (act === 'zoom') { zoom = range ? { ...range } : null; applyZoom(); renderSelBar(); }
    if (act === 'unzoom') { zoom = null; applyZoom(); renderSelBar(); }
  };
}
function step(dir) { const i = nav.indexOf(sel); const n = nav[i + dir]; if (n != null) select(n, false); }
function ffill(arr) { let last = 0; return arr.map(v => { if (isNum(v)) last = v; return last; }); }
function destroyCharts() { charts.forEach(c => c.chart.destroy()); charts = []; }

// ------------------------------------------------------------------ Diagramme
function seriesFor(p) {
  const s = S, bike = isBike(D.summary.type);
  if (p.id === 'speed') {
    const conv = v => !isNum(v) || v < 0.5 ? null : bike ? v * 3.6 : 1000 / v / 60; // Stillstand = Lücke statt Pace-Spitze
    return { y: s.speed.map(conv), gap: !bike && s.gap ? s.gap.map(conv) : null };
  }
  return { y: s[p.key], gap: null };
}
function fmtVal(p, v) {
  if (!isNum(v)) return '–';
  if (p.id === 'speed') return isBike(D.summary.type) ? `${fmt(v, 1)} km/h` : `${paceStr(v)} /km`;
  return `${fmt(v, p.id === 'vo' || p.id === 'temp' ? 1 : 0)} ${p.unit || ''}`;
}
const valueText = (p, i) => fmtVal(p, seriesFor(p).y[i]);
const xFmt = v => V.x === 'd' ? fmt(v, v % 1 ? 1 : 0) : dur(v).replace(/^(\d+):(\d\d):00$/, '$1:$2:00');

const xhPlugin = {
  id: 'xh',
  afterEvent(chart, args) {
    const e = args.event, a = chart.chartArea; if (!a) return;
    const inside = e.x >= a.left && e.x <= a.right && e.y >= a.top && e.y <= a.bottom;
    if (e.type === 'mouseout') { if (!drag) setCursor(null); return; }
    if (!inside) { if (e.type === 'mousemove' && !drag) setCursor(null); return; }
    const i = nearest(Xs, chart.scales.x.getValueForPixel(e.x));
    if (e.type === 'mousedown') { drag = { i0: i, i1: i }; }
    else if (e.type === 'mousemove') { setCursor(i); if (drag) { drag.i1 = i; renderSelBar(); } }
  },
  afterDraw(chart) {
    const { ctx, chartArea: a, scales: { x } } = chart; if (!a) return;
    const r = drag ? { i0: Math.min(drag.i0, drag.i1), i1: Math.max(drag.i0, drag.i1) } : range;
    ctx.save(); ctx.beginPath(); ctx.rect(a.left, a.top, a.right - a.left, a.bottom - a.top); ctx.clip();
    if (r && r.i1 > r.i0) {
      const x0 = x.getPixelForValue(Xs[r.i0]), x1 = x.getPixelForValue(Xs[r.i1]);
      ctx.fillStyle = css('--s1') + '26'; ctx.fillRect(x0, a.top, x1 - x0, a.bottom - a.top);
      ctx.strokeStyle = css('--s1'); ctx.lineWidth = 1; ctx.beginPath();
      ctx.moveTo(x0 + .5, a.top); ctx.lineTo(x0 + .5, a.bottom); ctx.moveTo(x1 - .5, a.top); ctx.lineTo(x1 - .5, a.bottom); ctx.stroke();
    }
    if (cur != null) {
      const px = x.getPixelForValue(Xs[cur]);
      ctx.strokeStyle = css('--text-2'); ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(px + .5, a.top); ctx.lineTo(px + .5, a.bottom); ctx.stroke();
    }
    ctx.restore();
  },
};
const zonePlugin = {
  id: 'zl',
  beforeDatasetsDraw(chart, _a, opts) {
    if (!opts || !opts.lines) return;
    const { ctx, chartArea: a, scales: { y } } = chart;
    ctx.save(); ctx.setLineDash([3, 4]); ctx.lineWidth = 1; ctx.strokeStyle = css('--grid'); ctx.fillStyle = css('--text-2'); ctx.font = '10px ' + getComputedStyle(document.body).fontFamily;
    let lastLabel = -99;
    for (const l of opts.lines) {
      if (l.v < y.min || l.v > y.max) continue;
      const py = y.getPixelForValue(l.v);
      ctx.beginPath(); ctx.moveTo(a.left, py); ctx.lineTo(a.right, py); ctx.stroke();
      if (Math.abs(py - lastLabel) >= 12) { ctx.fillText(l.label, a.right - 18, py - 3); lastLabel = py; } // Beschriftung nur ohne Überlappung
    }
    ctx.restore();
  },
};

function buildCharts(ps) {
  const host = $('#dcharts');
  host.innerHTML = ps.map((p, i) => `<div class="pn ${i === ps.length - 1 ? 'last' : ''}">
    <div class="pn-h"><span><i style="background:var(${p.col})"></i>${p.label}${p.unit ? ` <small>${p.unit}</small>` : ''}${p.id === 'speed' && seriesFor(p).gap ? ' <small>· gestrichelt: steigungsbereinigt</small>' : ''}</span><span class="pv" id="pv-${p.id}"></span></div>
    <div class="chart"><canvas id="cv-${p.id}"></canvas></div></div>`).join('') || '<div class="empty">Kein Diagramm ausgewählt.</div>';
  Chart.defaults.color = css('--text-2'); Chart.defaults.borderColor = css('--grid');
  Chart.defaults.font.family = getComputedStyle(document.body).fontFamily; Chart.defaults.font.size = 11;
  const xmax = Xs[Xs.length - 1];
  ps.forEach((p, idx) => {
    const { y, gap } = seriesFor(p), color = css(p.col), last = idx === ps.length - 1;
    const pts = a => a.map((v, i) => ({ x: Xs[i], y: v }));
    const ds = [{ data: pts(y), borderColor: color, backgroundColor: color + '33', fill: p.fill ? 'origin' : false, borderWidth: 1.5, pointRadius: 0, tension: 0, spanGaps: false }];
    if (gap) ds.push({ data: pts(gap), borderColor: color, borderDash: [4, 3], borderWidth: 1, pointRadius: 0, tension: 0, spanGaps: false });
    const yo = { border: { display: false }, afterFit: sc => { sc.width = 52; }, ticks: { maxTicksLimit: 4 }, grid: { color: css('--grid') } };
    if (p.id === 'speed') {
      const vals = y.filter(isNum).sort((a, b) => a - b);
      if (isBike(D.summary.type)) { yo.min = 0; }
      else if (vals.length) {
        yo.reverse = true;
        yo.min = Math.max(2, Math.floor(vals[Math.floor(vals.length * .02)] * 0.95 * 2) / 2);
        yo.max = Math.min(20, Math.ceil(vals[Math.floor(vals.length * .98)] * 1.05 * 2) / 2);
        ds.forEach(d => d.data.forEach(pt => { if (isNum(pt.y)) pt.y = Math.min(pt.y, yo.max); }));
      }
      yo.ticks.callback = v => isBike(D.summary.type) ? v : paceStr(v);
    } else if (p.fill) { yo.grace = '8%'; }
    else if (p.id === 'cad' || p.id === 'pow') { yo.min = 0; yo.grace = '5%'; }
    else if (p.id === 'hr') { yo.grace = '5%'; }
    const chart = new Chart($('#cv-' + p.id), {
      type: 'line', data: { datasets: ds },
      options: {
        animation: false, parsing: false, normalized: true, maintainAspectRatio: false,
        events: ['mousemove', 'mouseout', 'mousedown', 'touchstart', 'touchmove'],
        layout: { padding: { right: 6 } },
        scales: {
          x: { type: 'linear', min: zoom ? Xs[zoom.i0] : 0, max: zoom ? Xs[zoom.i1] : xmax, border: { display: false }, grid: { color: css('--grid') },
               ticks: { display: last, maxTicksLimit: 8, callback: xFmt, maxRotation: 0 },
               title: { display: last, text: V.x === 'd' ? 'Distanz (km)' : 'Zeit' } },
          y: yo,
        },
        plugins: { legend: { display: false }, tooltip: { enabled: false },
          zl: p.id === 'hr' && D.zones.length ? { lines: D.zones.filter(z => z.z > 1 && z.low).map(z => ({ v: z.low, label: 'Z' + z.z })) } : false },
      },
      plugins: [xhPlugin, zonePlugin],
    });
    charts.push({ p, chart });
  });
  updateValues();
}
function updateValues() {
  for (const { p } of charts) {
    const el = $('#pv-' + p.id); if (!el) continue;
    if (cur != null) { el.textContent = valueText(p, cur); continue; }
    const r = range || { i0: 0, i1: S.t.length - 1 };
    const m = mean(seriesFor(p).y.slice(r.i0, r.i1 + 1));
    el.textContent = isNum(m) ? 'Ø ' + fmtVal(p, m) : '–';
  }
}
function redraw() {
  if (rafPending) return; rafPending = true;
  requestAnimationFrame(() => {
    rafPending = false;
    charts.forEach(c => c.chart.draw());
    drawMap(); updateValues();
    const el = $('#rocur'); if (!el) return;
    el.textContent = cur == null ? 'Mit der Maus über ein Diagramm fahren, ziehen zum Auswählen'
      : `${dur(S.t[cur])}${S.d && isNum(S.d[cur]) ? ' · ' + fmt(S.d[cur], 2) + ' km' : ''}`;
  });
}
function setCursor(i) { if (cur === i) return; cur = i; redraw(); }
function setRange(r) { range = r; drag = null; baseDirty = true;
  $('#dkm')?.querySelectorAll('tr.on').forEach(t => t.classList.remove('on')); $('#dlaps')?.querySelectorAll('tr.on').forEach(t => t.classList.remove('on'));
  renderSelBar(); redraw(); }
function applyZoom() {
  charts.forEach(({ chart }) => { chart.options.scales.x.min = zoom ? Xs[zoom.i0] : 0; chart.options.scales.x.max = zoom ? Xs[zoom.i1] : Xs[Xs.length - 1]; chart.update('none'); });
}
window.addEventListener('mouseup', () => {
  if (!drag) return;
  const r = { i0: Math.min(drag.i0, drag.i1), i1: Math.max(drag.i0, drag.i1) };
  drag = null; setRange(r.i1 - r.i0 >= 3 ? r : null);
});
function nearest(arr, x) {
  let lo = 0, hi = arr.length - 1;
  while (lo < hi) { const m = (lo + hi) >> 1; if (arr[m] < x) lo = m + 1; else hi = m; }
  if (lo > 0 && Math.abs(arr[lo - 1] - x) <= Math.abs(arr[lo] - x)) lo--;
  return lo;
}

// ------------------------------------------------------------------ Auswahl-Statistik
function rangeStats(r) {
  const s = S, sl = k => s[k] ? s[k].slice(r.i0, r.i1 + 1) : [];
  const dt = s.t[r.i1] - s.t[r.i0], dd = s.d && isNum(s.d[r.i1]) && isNum(s.d[r.i0]) ? s.d[r.i1] - s.d[r.i0] : null;
  const hr = sl('hr').filter(isNum), spd = sl('speed').filter(v => isNum(v) && v > 0.3);
  let up = 0, down = 0; const el = sl('elev');
  for (let i = 1; i < el.length; i++) if (isNum(el[i]) && isNum(el[i - 1])) { const d = el[i] - el[i - 1]; if (d > 0) up += d; else down -= d; }
  return { dt, dd, hrAvg: mean(hr), hrMax: hr.length ? Math.max(...hr) : null, spd: mean(spd), up: el.some(isNum) ? up : null, down: el.some(isNum) ? down : null, pow: mean(sl('pow')), cad: mean(sl('cad')) };
}
function renderSelBar() {
  const el = $('#rosel'); if (!el) return;
  const r = drag ? { i0: Math.min(drag.i0, drag.i1), i1: Math.max(drag.i0, drag.i1) } : range;
  if (!r || r.i1 <= r.i0) { el.innerHTML = zoom ? '<button data-act="unzoom">Zoom zurücksetzen</button>' : ''; return; }
  const st = rangeStats(r), bike = isBike(D.summary.type), item = (k, v) => v == null ? '' : `<span><span class="k">${k}</span><b>${v}</b></span>`;
  el.innerHTML = `<b style="color:var(--s1)">Auswahl</b>`
    + item('Dauer', dur(st.dt)) + item('Distanz', st.dd != null ? fmt(st.dd, 2) + ' km' : null)
    + item(bike ? 'Ø km/h' : 'Ø Tempo', st.spd ? (bike ? fmt(st.spd * 3.6, 1) : paceStr(1000 / st.spd / 60) + ' /km') : null)
    + item('Ø Puls', st.hrAvg != null ? fmt(st.hrAvg) + ' bpm' : null) + item('max', st.hrMax != null ? fmt(st.hrMax) : null)
    + item('↑', st.up != null ? fmt(st.up) + ' m' : null) + item('↓', st.down != null ? fmt(st.down) + ' m' : null)
    + item('Ø Leistung', st.pow != null ? fmt(st.pow) + ' W' : null) + item('Ø Kadenz', st.cad != null ? fmt(st.cad) + ' spm' : null)
    + (drag ? '' : (zoom ? '<button data-act="unzoom">Zoom zurücksetzen</button>' : '<button data-act="zoom">Zoomen</button>') + '<button data-act="clear">Auswahl aufheben</button>');
}

// ------------------------------------------------------------------ Zonen, Splits, Runden
function renderZones() {
  const z = D.zones, tot = z.reduce((s, x) => s + x.secs, 0), el = $('#dzones');
  if (!z.length || !tot) { el.innerHTML = '<div class="meta">Keine Zonendaten.</div>'; return; }
  el.innerHTML = z.map(x => `<div class="zone-row"><span class="zl">Z${x.z}<small>≥${x.low}</small></span>
    <div class="zb"><i style="width:${x.secs / tot * 100}%;background:var(--z${x.z})"></i></div>
    <span class="zt">${dur(x.secs)} · ${fmt(x.secs / tot * 100)} %</span></div>`).join('');
}
function selectSpan(t0, t1, row) {
  const i0 = nearest(S.t, t0), i1 = nearest(S.t, t1);
  if (i1 - i0 < 1) return;
  setRange({ i0, i1 });
  row?.classList.add('on');
}
function renderSplits() {
  const km = D.km, el = $('#dkm'), bike = isBike(D.summary.type);
  if (!km.length) { el.innerHTML = '<div class="empty" style="padding:20px">Keine Distanzdaten.</div>'; return; }
  const sp = km.map(k => k.pace ? 1 / k.pace : 0), mx = Math.max(...sp), fastest = sp.indexOf(mx);
  const hasElev = km.some(k => isNum(k.elev_delta));
  el.innerHTML = `<table class="split-table"><thead><tr><th class="l">Km</th><th class="l"></th><th>${bike ? 'km/h' : 'Pace'}</th><th>Zeit</th><th>Ø HF</th>${hasElev ? '<th>Höhe</th>' : ''}</tr></thead><tbody>
    ${km.map((k, i) => `<tr data-i="${i}"><td class="l">${k.dist_m < 950 ? fmt(k.dist_m / 1000, 2) : k.n}</td>
      <td class="bar"><div class="sb" style="width:${mx ? sp[i] / mx * 100 : 0}%"></div></td>
      <td class="${i === fastest ? 'fast' : ''}">${k.pace ? (bike ? fmt(3600 / k.pace, 1) : paceStr(k.pace / 60)) : '–'}</td>
      <td>${dur(k.time_s)}</td><td>${fmt(k.hr)}</td>${hasElev ? `<td>${isNum(k.elev_delta) ? (k.elev_delta > 0 ? '+' : '') + fmt(k.elev_delta) + ' m' : '–'}</td>` : ''}</tr>`).join('')}</tbody></table>`;
  el.onclick = e => { const tr = e.target.closest('tr[data-i]'); if (!tr) return; const k = km[+tr.dataset.i]; selectSpan(k.t0, k.t1, null); tr.classList.add('on'); };
}
function renderLaps() {
  const el = $('#dlaps'); if (!el) return;
  const L = D.laps, bike = isBike(D.summary.type);
  el.innerHTML = `<table class="split-table"><thead><tr><th class="l">#</th><th>Dauer</th><th>Distanz</th><th>${bike ? 'km/h' : 'Tempo'}</th><th>Ø HF</th><th>max</th><th>Kad.</th><th>Watt</th><th>↑ m</th></tr></thead><tbody>
    ${L.map((l, i) => `<tr data-i="${i}"><td class="l">${l.n ?? i + 1}</td><td>${dur(l.time_s)}</td><td>${l.dist_m ? fmt(l.dist_m / 1000, 2) + ' km' : '–'}</td>
      <td>${l.speed ? speedStr(l.speed, D.summary.type).replace(/ \/km| km\/h/, '') : '–'}</td><td>${fmt(l.hr)}</td><td>${fmt(l.hr_max)}</td><td>${fmt(l.cad)}</td><td>${fmt(l.pow)}</td><td>${fmt(l.ascent)}</td></tr>`).join('')}</tbody></table>`;
  el.onclick = e => { const tr = e.target.closest('tr[data-i]'); if (!tr) return; const l = L[+tr.dataset.i]; selectSpan(l.t0, l.t1, null); tr.classList.add('on'); };
}

// ------------------------------------------------------------------ Karte (lokal gezeichnet)
let MP = null, baseDirty = true, baseCv = null, mcols = null, mrange = null;
function ramp(t) {
  const stops = [css('--r1'), css('--r2'), css('--r3'), css('--r4')].map(h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)));
  const p = Math.min(.9999, Math.max(0, t)) * (stops.length - 1), i = Math.floor(p), f = p - i;
  return `rgb(${stops[i].map((c, k) => Math.round(c + (stops[i + 1][k] - c) * f)).join(',')})`;
}
function layoutMap() {
  const cv = $('#dmap'); if (!cv) return;
  const W = cv.clientWidth || 300, H = Math.round(W * 0.82), dpr = window.devicePixelRatio || 1;
  cv.style.height = H + 'px'; cv.width = W * dpr; cv.height = H * dpr;
  const lat = S.lat, lon = S.lon, ok = lat.map((v, i) => isNum(v) && isNum(lon[i]));
  const lat0 = mean(lat), k = Math.cos(lat0 * Math.PI / 180);
  const xs = lon.map(v => isNum(v) ? v * k : null), ys = lat;
  const f = a => a.filter(isNum), minX = Math.min(...f(xs)), maxX = Math.max(...f(xs)), minY = Math.min(...f(ys)), maxY = Math.max(...f(ys));
  const pad = 22, sc = Math.min((W - 2 * pad) / ((maxX - minX) || 1e-6), (H - 2 * pad) / ((maxY - minY) || 1e-6));
  const ox = (W - (maxX - minX) * sc) / 2, oy = (H - (maxY - minY) * sc) / 2;
  MP = { W, H, dpr, ok, x: xs.map(v => isNum(v) ? ox + (v - minX) * sc : null), y: ys.map(v => isNum(v) ? H - oy - (v - minY) * sc : null) };
  baseDirty = true; computeMapColors(); drawMap();
  cv.onmousemove = e => {
    const r = cv.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top; let best = -1, bd = 26 * 26;
    for (let i = 0; i < MP.x.length; i++) if (MP.ok[i]) { const d = (MP.x[i] - mx) ** 2 + (MP.y[i] - my) ** 2; if (d < bd) { bd = d; best = i; } }
    setCursor(best >= 0 ? best : null);
  };
  cv.onmouseleave = () => setCursor(null);
}
function computeMapColors() {
  const arr = S[V.map] || S.speed; if (!arr) { mcols = null; return; }
  const vals = arr.filter(v => isNum(v) && (V.map !== 'speed' || v > 0.3)).sort((a, b) => a - b);
  if (!vals.length) { mcols = null; return; }
  const lo = vals[Math.floor(vals.length * .05)], hi = vals[Math.floor(vals.length * .95)];
  mrange = { lo, hi };
  mcols = arr.map(v => isNum(v) && (V.map !== 'speed' || v > 0.3) ? Math.min(1, Math.max(0, (v - lo) / ((hi - lo) || 1))) : null);
  const f = v => V.map === 'speed' ? (isBike(D.summary.type) ? `${fmt(v * 3.6, 1)} km/h` : `${paceStr(1000 / v / 60)} /km`) : V.map === 'hr' ? `${fmt(v)} bpm` : `${fmt(v)} m`;
  const lg = $('#mlegend');
  if (lg) {
    const grad = [0, .33, .66, 1].map(t => ramp(t)).join(',');
    lg.innerHTML = `<span>${V.map === 'speed' ? f(lo) : f(lo)}</span><div class="bar" style="background:linear-gradient(90deg,${grad})"></div><span>${f(hi)}</span>`;
  }
}
function drawMap() {
  const cv = $('#dmap'); if (!cv || !MP) return;
  if (baseDirty || !baseCv) {
    computeMapColors();
    baseCv = document.createElement('canvas'); baseCv.width = MP.W * MP.dpr; baseCv.height = MP.H * MP.dpr;
    const b = baseCv.getContext('2d'); b.scale(MP.dpr, MP.dpr); b.lineCap = 'round'; b.lineJoin = 'round';
    const inR = i => !range || (i >= range.i0 && i <= range.i1);
    b.lineWidth = 3.5;
    for (let i = 1; i < MP.x.length; i++) {
      if (!MP.ok[i] || !MP.ok[i - 1]) continue;
      b.globalAlpha = inR(i) ? 1 : .18;
      b.strokeStyle = mcols && mcols[i] != null ? ramp(mcols[i]) : css('--muted');
      b.beginPath(); b.moveTo(MP.x[i - 1], MP.y[i - 1]); b.lineTo(MP.x[i], MP.y[i]); b.stroke();
    }
    b.globalAlpha = 1;
    const first = MP.ok.indexOf(true), last = MP.ok.lastIndexOf(true), dot = (i, fill, label, left) => {
      b.fillStyle = fill; b.strokeStyle = css('--surface'); b.lineWidth = 2; b.beginPath(); b.arc(MP.x[i], MP.y[i], 5, 0, 7); b.fill(); b.stroke();
      b.fillStyle = css('--text-2'); b.font = '10px ' + getComputedStyle(document.body).fontFamily; b.textAlign = left ? 'right' : 'left'; b.fillText(label, MP.x[i] + (left ? -8 : 8), MP.y[i] + (left ? 14 : -7)); b.textAlign = 'left';
    };
    if (first >= 0) { dot(first, css('--s6'), 'Start'); if (last !== first) dot(last, css('--text'), 'Ziel', true); }
    baseDirty = false;
  }
  const c = cv.getContext('2d'); c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, cv.width, cv.height);
  c.drawImage(baseCv, 0, 0);
  if (cur != null && MP.ok[cur]) {
    c.scale(MP.dpr, MP.dpr);
    c.fillStyle = css('--s2'); c.strokeStyle = css('--surface'); c.lineWidth = 2.5; c.beginPath(); c.arc(MP.x[cur], MP.y[cur], 6.5, 0, 7); c.fill(); c.stroke();
  }
}

// ------------------------------------------------------------------ Events & Start
window.addEventListener('resize', () => { if (!root.hidden && D && MP) { layoutMap(); } });
window.addEventListener('garmin-theme', () => { baseDirty = true; if (!root.hidden && D) renderDetail(); });
window.addEventListener('garmin-tab', e => { if (e.detail === 'acts' && sel != null) { if (D && D.id === sel) renderDetail(); else select(sel, false); } });
document.addEventListener('keydown', e => {
  if (root.hidden || /INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName || '')) return;
  if (e.key === 'ArrowLeft') step(-1); else if (e.key === 'ArrowRight') step(1);
  else if (e.key === 'Escape' && (range || zoom)) { zoom = null; applyZoom(); setRange(null); }
});

syncInputs(); renderList();
const m = /^#acts=(\d+)/.exec(location.hash);
if (m && ACTS.some(a => a.activity_id === +m[1])) { sel = +m[1]; if (!root.hidden) select(sel, false); }
})();

// Fortschritt-Tab: Entwicklung über ~12 Monate (Prognose, Tempo bei gleichem Puls, Fitness, Garmin-Schätzwerte, Intensität)
(() => {
'use strict';
const DATA = window.GARMIN_DATA, root = document.getElementById('progress');
if (!DATA || !root) return;
const P = DATA.progress || { weekly: [], eff: [], efforts: {} };

// ------------------------------------------------------------------ Helfer
const css = v => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const isNum = v => v != null && !Number.isNaN(v) && isFinite(v);
const fmt = (v, d = 0) => !isNum(v) ? '–' : v.toLocaleString('de-DE', { maximumFractionDigits: d, minimumFractionDigits: d });
const sum = a => a.reduce((s, v) => s + (v || 0), 0);
const mean = a => { a = a.filter(isNum); return a.length ? sum(a) / a.length : null; };
const median = a => { a = a.filter(isNum).sort((x, y) => x - y); if (!a.length) return null; const m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };
const iso = d => d.toLocaleDateString('sv-SE');
const addDays = (s, n) => { const d = new Date(s + 'T12:00'); d.setDate(d.getDate() + n); return iso(d); };
const weekStart = s => addDays(s, -((new Date(s + 'T12:00').getDay() + 6) % 7));
const dm = s => `${s.slice(8, 10)}.${s.slice(5, 7)}.`;
const my = m => `${m.slice(5, 7)}/${m.slice(2, 4)}`;
const RUN = new Set(['running', 'trail_running', 'treadmill_running']);
const parseSec = t => { const p = String(t || '').trim().split(':').map(Number); if (p.length < 2 || p.length > 3 || p.some(x => !isFinite(x) || x < 0)) return null; return p.length === 2 ? p[0] * 60 + p[1] : p[0] * 3600 + p[1] * 60 + p[2]; };
const fmtT = sec => { if (!isNum(sec)) return '–'; sec = Math.round(sec); const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60; return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`; };
const vdotOf = (d, t) => { const m = t / 60, v = d / m, f = 0.8 + 0.1894393 * Math.exp(-0.012778 * m) + 0.2989558 * Math.exp(-0.1932605 * m); return (-4.6 + 0.182258 * v + 0.000104 * v * v) / f; };
const timeAt = (vdot, d) => { let lo = 4, hi = 600; for (let i = 0; i < 60; i++) { const mid = (lo + hi) / 2; vdotOf(d, mid * 60) > vdot ? lo = mid : hi = mid; } return (lo + hi) * 30; };
const LIM = [0.86, 0.95];

let charts = [];
const goals = () => {
  let s = {}; try { s = (JSON.parse(localStorage.getItem('garmin-plan-settings')) || {}).goals || {}; } catch (e) {}
  return { t5: parseSec(s.t5 || '23:18'), t10: parseSec(s.t10 || '50:00') };
};
const lastLE = (arr, d) => { let r = null; for (const x of arr) { if (x.date <= d) r = x; else break; } return r || arr[0] || null; };

// ------------------------------------------------------------------ Auswertung
function analyze() {
  const acts = DATA.activities, runs = acts.filter(a => RUN.has(a.type));
  const today = iso(new Date());
  const thr = [...(DATA.thresholds || [])].sort((a, b) => a.date < b.date ? -1 : 1);

  // Prognose: bester VDOT aus Abschnitten >= 3 km der letzten 90 Tage, gemessen am Monatsende (glättet einzelne schwache Monate)
  const all = []; Object.entries(P.efforts || {}).forEach(([d, list]) => list.forEach(e => all.push({ date: e.date, v: vdotOf(+d, e.t) })));
  const months = []; { let m = addDays(today, -365).slice(0, 7); const end = today.slice(0, 7); while (m <= end) { months.push(m); const y = +m.slice(0, 4), mo = +m.slice(5, 7); m = mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}`; } }
  const vdotM = months.map(m => { const end = m === today.slice(0, 7) ? today : addDays(m + '-28', 4).slice(0, 7) + '-01'; const e = m === today.slice(0, 7) ? today : addDays(end, -1);
    const v = all.filter(x => x.date <= e && x.date > addDays(e, -90)).map(x => x.v); return v.length ? Math.max(...v) : null; });

  // Tempo bei gleichem Puls (draußen / Laufband getrennt)
  const eff = [...(P.eff || [])].sort((a, b) => a.date < b.date ? -1 : 1);
  const out = eff.filter(e => e.type !== 'treadmill_running');
  const t0 = addDays(today, -365);
  const xOf = d => Math.round((new Date(d + 'T12:00') - new Date(t0 + 'T12:00')) / 864e5);
  const trend = out.map((e, i) => ({ x: xOf(e.date), y: median(out.slice(Math.max(0, i - 4), i + 1).map(q => q.pace_s)) }));
  const recent = out.filter(e => e.date > addDays(today, -42)).map(e => e.pace_s), before = out.filter(e => e.date <= addDays(today, -42) && e.date > addDays(today, -84)).map(e => e.pace_s);

  // Fitness (EWMA 28 T) und Wochenumfang
  const first = acts.length ? acts[0].start_local.slice(0, 10) : today;
  const start = first > t0 ? first : t0;
  const dates = []; for (let d = start; d <= today; d = addDays(d, 1)) dates.push(d);
  const loadBy = {}; acts.forEach(a => { const d = a.start_local.slice(0, 10); loadBy[d] = (loadBy[d] || 0) + (a.training_load || 0); });
  const load = dates.map(d => loadBy[d] || 0), seed = mean(load.slice(0, 28)) || 0, kc = 1 - Math.exp(-1 / 28);
  let ctl = seed; const CTL = load.map(v => (ctl += (v - ctl) * kc));
  const wk = {}; runs.filter(a => a.start_local.slice(0, 10) >= t0).forEach(a => { const w = weekStart(a.start_local.slice(0, 10)); (wk[w] ||= { min: 0, km: 0, n: 0 }); wk[w].min += a.duration_s / 60; wk[w].km += (a.distance_m || 0) / 1000; wk[w].n++; });
  const weeks = []; for (let w = weekStart(t0); w <= weekStart(today); w = addDays(w, 7)) weeks.push(w);
  const wmin = weeks.map(w => wk[w]?.min || 0);

  // Intensität je Monat (Grenzen = Anteile der Schwellen-HF zum Datum des Laufs)
  const dist = months.map(() => [0, 0, 0]);
  runs.forEach(a => {
    const d = a.start_local.slice(0, 10), i = months.indexOf(d.slice(0, 7)); if (i < 0 || !a.hrhist) return;
    const t = lastLE(thr, d), lthr = t ? t.hr : null; if (!lthr) return;
    a.hrhist.forEach((n, j) => { const hr = 60 + j; dist[i][hr < lthr * LIM[0] ? 0 : hr < lthr * LIM[1] ? 1 : 2] += n; });
  });

  const W = P.weekly || [], ago = (key, n) => { const v = W.map(w => w[key]).filter(isNum); return v.length > n ? v[v.length - 1 - n] : null; };
  const wkLT = k => W.map(w => { const t = lastLE(thr, addDays(w.week, 6)); return t ? (k === 'hr' ? t.hr : (t.speed_mps ? 1000 / t.speed_mps / 60 : null)) : null; });
  const best120 = (() => { let v = null; Object.entries(P.efforts || {}).forEach(([d, l]) => l.forEach(e => { if (e.date >= addDays(today, -120)) v = Math.max(v ?? 0, vdotOf(+d, e.t)); })); return v; })();
  return { today, months, vdotM, eff, out, trend, xOf, t0, recent, before, dates, CTL, weeks, wmin, wk, dist, W, ago, wkLT, best120 };
}

// ------------------------------------------------------------------ Darstellung
function tile(lbl, val, unit, delta) { return `<div class="tile"><div class="lbl">${lbl}</div><div class="val">${val}<small>${unit}</small></div><div class="delta">${delta}</div></div>`; }
const sgn = (v, d = 0, u = '') => !isNum(v) ? '–' : `${v > 0 ? '+' : v < 0 ? '−' : '±'}${fmt(Math.abs(v), d)}${u}`;
const card = (title, sub, id, legend = '') => `<div class="card"><h3>${title}</h3><p class="sub">${sub}</p>${legend ? `<div class="legend">${legend}</div>` : ''}<div class="chart"><canvas id="${id}"></canvas></div></div>`;

function render() {
  charts.forEach(c => c.destroy()); charts = [];
  const c = analyze(), g = goals();
  if (!c.dates.length) { root.innerHTML = '<div class="empty">Keine Daten.</div>'; return; }
  const s = n => css('--s' + n), grid = css('--grid'), txt = css('--text-2');
  Chart.defaults.color = txt; Chart.defaults.borderColor = grid;
  Chart.defaults.font.family = getComputedStyle(document.body).fontFamily; Chart.defaults.font.size = 11;
  Chart.defaults.plugins.legend.display = false;
  const base = { animation: false, maintainAspectRatio: false, interaction: { mode: 'index', intersect: false }, plugins: { legend: { display: false }, tooltip: { filter: it => it.raw != null } },
    scales: { x: { grid: { display: false }, ticks: { maxRotation: 0, autoSkipPadding: 18 } }, y: { border: { display: false }, grid: { color: grid } } } };
  const opts = (o = {}) => ({ ...base, ...o, plugins: { ...base.plugins, ...(o.plugins || {}) }, scales: { ...base.scales, ...(o.scales || {}) } });
  const goalLine = (val, label) => ({ id: 'goal' + label, afterDatasetsDraw(ch) {
    if (!isNum(val)) return; const { ctx: x, chartArea: a, scales: { y } } = ch, py = y.getPixelForValue(val); if (py < a.top || py > a.bottom) return;
    x.save(); x.strokeStyle = s(2); x.setLineDash([5, 4]); x.lineWidth = 1.5; x.beginPath(); x.moveTo(a.left, py); x.lineTo(a.right, py); x.stroke();
    x.setLineDash([]); x.fillStyle = txt; x.font = '11px ' + getComputedStyle(document.body).fontFamily; x.fillText('Ziel ' + label, a.left + 6, py - 5); x.restore(); } });
  const timeAxis = { reverse: true, ticks: { callback: v => fmtT(v) }, border: { display: false }, grid: { color: grid } };
  const paceAxis = { reverse: true, ticks: { callback: v => fmtT(v) }, border: { display: false }, grid: { color: grid } };

  const pred5 = c.best120 ? timeAt(c.best120, 5000) : null;
  const eRecent = median(c.recent), eBefore = median(c.before);
  const vo = c.ago('vo2max', 0), vo0 = c.ago('vo2max', 12), rh = c.ago('rhr', 0), rh0 = c.ago('rhr', 12);
  root.innerHTML = `
  <div class="tiles" style="margin-top:12px">
    ${tile('Tempo bei Puls 135–150', isNum(eRecent) ? fmtT(eRecent) : '–', ' /km', isNum(eRecent) && isNum(eBefore) ? `${sgn(eRecent - eBefore, 0, ' s/km')} gegenüber den 6 Wochen davor` : 'zu wenige Läufe')}
    ${tile('Prognose 5 km', fmtT(pred5), '', isNum(pred5) && g.t5 ? `Ziel ${fmtT(g.t5)} (${sgn(pred5 - g.t5, 0, ' s')})` : '–')}
    ${tile('VO2max (Garmin)', fmt(vo, 1), '', `${sgn(isNum(vo) && isNum(vo0) ? vo - vo0 : null, 1)} in 12 Wochen`)}
    ${tile('Ruhepuls', fmt(rh, 1), ' bpm', `${sgn(isNum(rh) && isNum(rh0) ? rh - rh0 : null, 1)} in 12 Wochen`)}
  </div>
  <div class="grid" style="margin-top:12px">
    ${card('Prognose 5 km', 'Aus dem besten Trainingsabschnitt ≥ 3 km der letzten 90 Tage, jeweils zum Monatsende (VDOT nach Daniels). Gestrichelt: dein Ziel. Oben = schneller.', 'pg-c1')}
    ${card('Prognose 10 km', 'Gleiche Berechnung, umgerechnet auf 10 km. Es gab noch keinen 10-km-Lauf – die Prognose ist daher unsicher.', 'pg-c2')}
    ${card('Tempo bei gleichem Puls', 'Median-Tempo je Lauf, solange der Puls zwischen 135 und 150 bpm lag. Schneller bei gleichem Puls = bessere Ausdauer. Linie: Median der letzten 5 Läufe draußen.', 'pg-c3', `<span><i style="background:${s(1)}"></i>draußen</span><span><i style="background:${s(3)}"></i>Laufband (andere Tempomessung)</span><span><i class="line" style="background:${s(6)}"></i>Trend</span>`)}
    ${card('Fitness (chronische Last)', 'Gleitendes Mittel der Garmin-Trainingslast über 28 Tage, alle Sportarten. Steigt bei regelmäßigem Training.', 'pg-c4')}
    ${card('Wochenumfang Laufen', 'Laufminuten pro Woche (Beginn Montag) mit 4-Wochen-Mittel.', 'pg-c5', `<span><i style="background:${s(1)}"></i>Minuten</span><span><i class="line" style="background:${s(2)}"></i>4-Wochen-Mittel</span>`)}
    ${card('Intensitätsverteilung je Monat', 'Anteil der Laufzeit je Pulsbereich, bezogen auf die Schwellen-HF zum jeweiligen Datum. Richtwert: etwa 80 % locker.', 'pg-c6', `<span><i style="background:${css('--z1')}"></i>locker &lt; 86 %</span><span><i style="background:${css('--z3')}"></i>moderat 86–95 %</span><span><i style="background:${css('--z5')}"></i>hart ≥ 95 %</span>`)}
  </div>
  <h3 style="margin:20px 0 0">Garmin-Schätzwerte</h3>
  <p class="sub">Von der Uhr geschätzt, keine Labormessung. Wochenmittel.</p>
  <div class="grid" style="margin-top:8px">
    ${card('VO2max', 'ml/kg/min', 'pg-g1')}
    ${card('Ruhepuls', 'bpm', 'pg-g2')}
    ${card('HRV (Nachtmittel)', 'ms', 'pg-g3')}
    ${card('Laktatschwelle: Herzfrequenz', 'bpm, gilt bis zur nächsten Änderung', 'pg-g4')}
    ${card('Laktatschwelle: Tempo', 'min/km, gilt bis zur nächsten Änderung; oben = schneller', 'pg-g5')}
  </div>
  <p class="sub" style="margin-top:16px">Grenzen: Abschnitte sind Trainingsleistungen, keine Wettkämpfe, daher meist langsamer als die echte Form. Hitze, Steigung und Tagesform verändern das Tempo bei gleichem Puls; Laufband und Außenlauf sind getrennt dargestellt. In Monaten mit wenigen Läufen (z. B. März) fehlen Punkte.</p>`;

  const el = id => document.getElementById(id);
  const lbl = c.months.map(my);
  const line = (data, color, extra = {}) => ({ data, borderColor: color, backgroundColor: color, borderWidth: 2, pointRadius: 3, tension: .2, spanGaps: true, ...extra });
  const tip = (f) => ({ tooltip: { filter: it => it.raw != null, callbacks: { label: f } } });

  // Prognosen
  const p5 = c.vdotM.map(v => v && timeAt(v, 5000)), p10 = c.vdotM.map(v => v && timeAt(v, 10000));
  charts.push(new Chart(el('pg-c1'), { type: 'line', data: { labels: lbl, datasets: [line(p5, s(1))] }, options: opts({ scales: { y: { ...timeAxis, suggestedMin: g.t5 - 90 } }, plugins: tip(i => 'Prognose ' + fmtT(i.raw)) }), plugins: [goalLine(g.t5, fmtT(g.t5))] }));
  charts.push(new Chart(el('pg-c2'), { type: 'line', data: { labels: lbl, datasets: [line(p10, s(1))] }, options: opts({ scales: { y: { ...timeAxis, suggestedMin: g.t10 - 180 } }, plugins: tip(i => 'Prognose ' + fmtT(i.raw)) }), plugins: [goalLine(g.t10, fmtT(g.t10))] }));

  // Tempo bei gleichem Puls
  const pts = (list, t) => list.filter(e => (e.type === 'treadmill_running') === t).map(e => ({ x: c.xOf(e.date), y: e.pace_s, d: e.date, min: e.min }));
  const xTick = v => dm(addDays(c.t0, Math.round(v)));
  charts.push(new Chart(el('pg-c3'), { type: 'scatter', data: { datasets: [
    { label: 'draußen', data: pts(c.eff, false), backgroundColor: s(1), pointRadius: 4 },
    { label: 'Laufband', data: pts(c.eff, true), backgroundColor: 'transparent', borderColor: s(3), borderWidth: 2, pointStyle: 'rectRot', pointRadius: 5 },
    { type: 'line', label: 'Trend', data: c.trend, borderColor: s(6), borderWidth: 2, pointRadius: 0, tension: 0 }] },
    options: opts({ interaction: { mode: 'nearest', intersect: true }, scales: { x: { type: 'linear', grid: { display: false }, ticks: { callback: xTick, maxRotation: 0, autoSkipPadding: 18, stepSize: 30 } }, y: paceAxis },
      plugins: { tooltip: { callbacks: { title: it => xTick(it[0].parsed.x), label: it => `${it.dataset.label}: ${fmtT(it.parsed.y)} /km${it.raw.min ? ` (${it.raw.min} min im Band)` : ''}` } } } }) }));

  // Fitness
  const step = Math.max(1, Math.floor(c.dates.length / 180));
  const idx = c.dates.map((_, i) => i).filter(i => i >= 28 && (i % step === 0 || i === c.dates.length - 1));
  charts.push(new Chart(el('pg-c4'), { type: 'line', data: { labels: idx.map(i => dm(c.dates[i])), datasets: [line(idx.map(i => c.CTL[i]), s(6), { pointRadius: 0, fill: true, backgroundColor: s(6) + '22' })] },
    options: opts({ plugins: tip(i => 'Chronische Last: ' + fmt(i.raw)) }) }));

  // Wochenumfang
  const m4 = c.wmin.map((_, i) => mean(c.wmin.slice(Math.max(0, i - 3), i + 1)));
  charts.push(new Chart(el('pg-c5'), { type: 'bar', data: { labels: c.weeks.map(dm), datasets: [
    { label: 'Minuten', data: c.wmin, backgroundColor: s(1), borderRadius: 3 },
    { type: 'line', label: '4-Wochen-Mittel', data: m4, borderColor: s(2), borderWidth: 2, pointRadius: 0, tension: .25 }] },
    options: opts({ plugins: { tooltip: { callbacks: { label: it => { if (it.dataset.type === 'line') return `4-Wochen-Mittel: ${fmt(it.raw)} min`; const w = c.wk[c.weeks[it.dataIndex]]; return `${fmt(it.raw)} min${w ? `, ${w.n} Läufe, ${fmt(w.km, 1)} km` : ''}`; } } } } }) }));

  // Intensität
  const share = k => c.dist.map(d => { const t = sum(d); return t ? d[k] / t * 100 : null; });
  const cols = [css('--z1'), css('--z3'), css('--z5')], names = ['locker', 'moderat', 'hart'];
  charts.push(new Chart(el('pg-c6'), { type: 'bar', data: { labels: lbl, datasets: [0, 1, 2].map(k => ({ label: names[k], data: share(k), backgroundColor: cols[k], borderColor: css('--surface'), borderWidth: 1, borderRadius: 2 })) },
    options: opts({ scales: { x: { stacked: true, grid: { display: false } }, y: { stacked: true, max: 100, border: { display: false }, grid: { color: grid }, ticks: { callback: v => v + ' %' } } },
      plugins: { tooltip: { filter: it => it.raw != null, callbacks: { label: it => `${it.dataset.label}: ${fmt(it.raw)} %` } } } }) }));

  // Garmin-Werte
  const wl = c.W.map(w => dm(w.week));
  const small = (id, data, color, f, axis = {}) => charts.push(new Chart(el(id), { type: 'line', data: { labels: wl, datasets: [line(data, color, { pointRadius: 0, stepped: false })] }, options: opts({ scales: { y: { border: { display: false }, grid: { color: grid }, ...axis } }, plugins: tip(i => f(i.raw)) }) }));
  small('pg-g1', c.W.map(w => w.vo2max), s(1), v => fmt(v, 1));
  small('pg-g2', c.W.map(w => w.rhr), s(1), v => fmt(v, 1) + ' bpm');
  small('pg-g3', c.W.map(w => w.hrv), s(1), v => fmt(v) + ' ms');
  charts.push(new Chart(el('pg-g4'), { type: 'line', data: { labels: wl, datasets: [line(c.wkLT('hr'), s(1), { pointRadius: 0, stepped: true })] }, options: opts({ plugins: tip(i => fmt(i.raw) + ' bpm') }) }));
  charts.push(new Chart(el('pg-g5'), { type: 'line', data: { labels: wl, datasets: [line(c.wkLT('pace').map(v => v && v * 60), s(1), { pointRadius: 0, stepped: true })] }, options: opts({ scales: { y: paceAxis }, plugins: tip(i => fmtT(i.raw) + ' /km') }) }));
}

const active = () => !root.hidden;
window.addEventListener('garmin-tab', e => { if (e.detail === 'progress') render(); });
window.addEventListener('garmin-theme', () => { if (active()) render(); });
if (active()) render();
})();

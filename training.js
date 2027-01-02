// Trainingsplan-Tab: Belastungsanalyse (90 Tage) + 2-Wochen-Plan mit je 2 Varianten pro Tag
(() => {
'use strict';
const DATA = window.GARMIN_DATA, root = document.getElementById('plan');
if (!DATA || !root) return;

// ------------------------------------------------------------------ Helfer
const $ = (s, el = root) => el.querySelector(s);
const css = v => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const isNum = v => v != null && !Number.isNaN(v) && isFinite(v);
const fmt = (v, d = 0) => !isNum(v) ? '–' : v.toLocaleString('de-DE', { maximumFractionDigits: d, minimumFractionDigits: d });
const sum = a => a.reduce((s, v) => s + (v || 0), 0);
const mean = a => { a = a.filter(isNum); return a.length ? sum(a) / a.length : null; };
const median = a => { a = a.filter(isNum).sort((x, y) => x - y); if (!a.length) return null; const m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };
const sd = a => { a = a.filter(isNum); const m = mean(a); return a.length > 1 ? Math.sqrt(sum(a.map(v => (v - m) ** 2)) / (a.length - 1)) : null; };
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const iso = d => d.toLocaleDateString('sv-SE');
const addDays = (s, n) => { const d = new Date(s + 'T12:00'); d.setDate(d.getDate() + n); return iso(d); };
const wdIdx = s => (new Date(s + 'T12:00').getDay() + 6) % 7;          // Mo = 0
const weekStart = s => addDays(s, -wdIdx(s));
const dm = s => `${s.slice(8, 10)}.${s.slice(5, 7)}.`;
const WD = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const pm = min => { if (!isNum(min)) return '–'; let m = Math.floor(min), s = Math.round((min - m) * 60); if (s === 60) { m++; s = 0; } return `${m}:${String(s).padStart(2, '0')}`; };
const lsGet = (k, def) => { try { return JSON.parse(localStorage.getItem(k)) ?? def; } catch (e) { return def; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
const RUN = new Set(['running', 'trail_running', 'treadmill_running']);
const LIM = [0.86, 0.95];   // Grenzen locker | moderat | hart in Anteilen der Schwellen-HF
const dayOf = a => a.start_local.slice(0, 10);

// Zustand
// Standard: Lauftage Di/Do/Sa/So, ab 4.1.2027 Di/Sa/So. Ziele bis Ende Mai 2027: 5 km in 23:18 (Priorität), 10 km in 50:00.
const DEFAULTS = () => ({ lthr: '', ltpace: '', sched: [{ from: '', days: [1, 3, 5, 6] }, { from: '2027-01-04', days: [1, 5, 6] }], goals: { t5: '23:18', t10: '50:00', date: '2027-05-31' }, tests: ['2027-02-21', '2027-04-03'] });
let SET = { ...DEFAULTS(), ...lsGet('garmin-plan-settings', {}) };
SET.goals = { ...DEFAULTS().goals, ...SET.goals };
let CHOSEN = lsGet('garmin-plan-chosen', {});   // { '2026-11-30': 'B' }
let FEEL = lsGet('garmin-plan-feel', {});       // { '2026-11-29': 'good'|'ok'|'bad' }
let charts = [];

// ------------------------------------------------------------------ Analyse
// Alle Zonen sind relativ zur Laktatschwelle: Puls als Anteil der Schwellen-HF (LTHR), Tempo als Anteil der Schwellengeschwindigkeit.
const parseSec = t => { const p = String(t || '').trim().split(':').map(Number); if (p.length < 2 || p.length > 3 || p.some(x => !isFinite(x) || x < 0)) return null; return p.length === 2 ? p[0] * 60 + p[1] : p[0] * 3600 + p[1] * 60 + p[2]; };
const fmtT = sec => { if (!isNum(sec)) return '–'; sec = Math.round(sec); const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60; return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`; };
// Daniels/Gilbert: VDOT aus Distanz (m) und Zeit (s) und umgekehrt. Nur zum Vergleichen von Leistungen, die Zonen laufen über die Schwelle.
const vdotOf = (d, t) => { const m = t / 60, v = d / m, f = 0.8 + 0.1894393 * Math.exp(-0.012778 * m) + 0.2989558 * Math.exp(-0.1932605 * m); return (-4.6 + 0.182258 * v + 0.000104 * v * v) / f; };
const timeAt = (vdot, d) => { let lo = 4, hi = 600; for (let i = 0; i < 60; i++) { const mid = (lo + hi) / 2; vdotOf(d, mid * 60) > vdot ? lo = mid : hi = mid; } return (lo + hi) * 30; };
const parsePace = t => { const m = /^\s*(\d{1,2})[:.](\d{2})\s*$/.exec(String(t || '')); return m ? 1000 / (+m[1] * 60 + +m[2]) : null; };   // "4:50" -> m/s

function estimateHrmax(acts) {
  // Garmin-Zonen sind in %HFmax (50/60/70/80/90 %). Aus den Outdoor-Läufen lässt sich die eingestellte HFmax zurückrechnen.
  const est = [];
  acts.forEach(a => { const z = a.zones; if (z && z.length === 5 && z[0][0] / z[4][0] > 0.52 && z[0][0] / z[4][0] < 0.6) est.push(z[4][0] / 0.9); });
  return est.length ? Math.round(median(est)) : Math.max(0, ...acts.map(a => a.max_hr || 0)) || 185;
}

function analyze() {
  const today = iso(new Date());
  const start = addDays(today, -89);
  const allActs = DATA.activities.filter(a => dayOf(a) <= today);
  const acts = allActs.filter(a => dayOf(a) >= start);
  const runs = acts.filter(a => RUN.has(a.type));
  const daily = DATA.daily.filter(d => d.date <= today && d.date >= start);
  const ctx = { today, start, acts, runs, daily };

  // --- Basiswerte
  ctx.hrmaxAuto = estimateHrmax(acts.filter(a => RUN.has(a.type)).length ? acts.filter(a => RUN.has(a.type)) : allActs.filter(a => RUN.has(a.type)));
  ctx.hrmax = +SET.hrmax > 100 ? +SET.hrmax : ctx.hrmaxAuto;
  ctx.restHr = median(daily.slice(-28).map(d => d.resting_hr)) || 45;

  // --- Laktatschwelle (Garmin liefert Änderungszeitpunkte; es gilt der letzte Wert bis heute)
  const th = (DATA.thresholds || []).filter(t => t.date <= today);
  const lastTh = col => { for (let i = th.length - 1; i >= 0; i--) if (isNum(th[i][col])) return th[i]; return null; };
  const thHr = lastTh('hr'), thSp = lastTh('speed_mps');
  ctx.lthrGarmin = thHr ? thHr.hr : null; ctx.lthrDate = thHr ? thHr.date : null;
  ctx.lthrAuto = ctx.lthrGarmin || Math.round(0.9 * ctx.hrmax);
  ctx.lthr = +SET.lthr > 100 ? +SET.lthr : ctx.lthrAuto;
  ctx.vltGarmin = thSp ? thSp.speed_mps : null; ctx.vltDate = thSp ? thSp.date : null;
  // Gegenprobe aus den eigenen Läufen (bis 365 Tage): Regression Ø-Tempo ~ Ø-Puls je Lauf, ausgewertet bei der Schwellen-HF
  const fitRuns = allActs.filter(a => RUN.has(a.type) && a.duration_s >= 900 && a.avg_hr >= 100 && a.avg_hr <= 190 && a.avg_speed_mps > 0);
  ctx.vltOwn = null; ctx.vltOwnN = fitRuns.length;
  if (fitRuns.length >= 8) {
    const xs = fitRuns.map(a => a.avg_hr), ys = fitRuns.map(a => a.avg_speed_mps), mx = mean(xs), my = mean(ys), sxx = sum(xs.map(x => (x - mx) ** 2)), sxy = sum(xs.map((x, i) => (x - mx) * (ys[i] - my))), syy = sum(ys.map(y => (y - my) ** 2));
    const b = sxy / sxx, r = sxy / Math.sqrt(sxx * syy);
    if (b > 0 && r > 0.5) { ctx.vltOwn = my + b * (ctx.lthr - mx); ctx.vltOwnR = r; }
  }
  // Standard: Mittel aus Garmin-Schätzung und eigener Regression (Garmins Tempo ist oft optimistisch), sonst der vorhandene Wert
  ctx.vltAuto = ctx.vltGarmin && ctx.vltOwn ? (ctx.vltGarmin + ctx.vltOwn) / 2 : ctx.vltGarmin || ctx.vltOwn || 3.0;
  ctx.vlt = parsePace(SET.ltpace) || ctx.vltAuto;
  // --- Ziele und bisherige Bestleistungen (schnellste Trainingsabschnitte aus den Sekundendaten, keine Wettkämpfe)
  ctx.bests = DATA.bests || {};
  const eff = d => (ctx.bests[d] || [])[0] || null;
  const vd = [3000, 5000, 10000].map(d => eff(d) ? vdotOf(d, eff(d).t) : null).filter(isNum);   // 1 km zählt nicht (Sprint)
  ctx.vdotNow = vd.length ? Math.max(...vd) : null;
  ctx.goalDate = SET.goals.date || null;
  ctx.goalWeeks = ctx.goalDate ? (new Date(ctx.goalDate + 'T12:00') - new Date(today + 'T12:00')) / (7 * 864e5) : null;
  const longest = Math.max(0, ...allActs.filter(a => RUN.has(a.type)).map(a => (a.distance_m || 0) / 1000));
  ctx.longestKm = longest;
  ctx.goalRows = [[5000, '5 km', SET.goals.t5, true], [10000, '10 km', SET.goals.t10, false]].map(([d, name, t, prio]) => {
    const tgt = parseSec(t); if (!tgt) return null;
    const pred = isNum(ctx.vdotNow) ? timeAt(ctx.vdotNow, d) : null, months = isNum(ctx.goalWeeks) ? ctx.goalWeeks / 4.345 : null;
    const gap = pred ? (pred - tgt) / pred : null, perMonth = gap != null && months > 0 ? gap * 100 / months : null;
    return { d, name, prio, tgt, vdot: vdotOf(d, tgt), best: eff(d), pred, gap, perMonth };
  }).filter(Boolean);
  ctx.goal5 = (ctx.goalRows.find(r => r.d === 5000) || {}).tgt || null;
  ctx.goalPace = ctx.goal5 ? ctx.goal5 / 5 / 60 : null;                 // min/km
  // Phase: bis 14 Wochen vor dem Ziel Grundlage/Aufbau, danach Aufbau, in den letzten 6 Wochen zielpace-spezifisch, letzte Woche Tapering
  const gw = ctx.goalWeeks; ctx.phase = !isNum(gw) || gw < 0 ? null : gw > 14 ? 'base' : gw > 6 ? 'build' : gw > 1 ? 'specific' : 'taper';
  ctx.velAt = f => f * ctx.vlt;               // f = Anteil der Schwellengeschwindigkeit
  ctx.paceAt = f => 1000 / ctx.velAt(f) / 60;   // min/km

  // --- tägliche Last (alle Aktivitäten) und gleitende Mittel (EWMA, Williams 2017): akut 7 T, chronisch 28 T
  const dates = []; for (let d = start; d <= today; d = addDays(d, 1)) dates.push(d);
  const loadBy = {}; acts.forEach(a => { loadBy[dayOf(a)] = (loadBy[dayOf(a)] || 0) + (a.training_load || 0); });
  const load = dates.map(d => loadBy[d] || 0);
  const seed = mean(load.slice(0, 28)) || 0;                  // Startwert: mittlere Last der ersten 4 Wochen
  const ka = 1 - Math.exp(-1 / 7), kc = 1 - Math.exp(-1 / 28);
  let atl = seed, ctl = seed; const ATL = [], CTL = [];
  load.forEach(v => { atl += (v - atl) * ka; ctl += (v - ctl) * kc; ATL.push(atl); CTL.push(ctl); });
  Object.assign(ctx, { dates, load, ATL, CTL, atl, ctl, acwr: ctl > 0 ? atl / ctl : null, fresh: ctl - atl, ka, kc });

  // --- Wochen (Mo–So)
  const W = {};
  const wk = k => (W[k] ||= { key: k, min: 0, km: 0, days: new Set(), load: 0, zone: 0 });
  runs.forEach(a => { const w = wk(weekStart(dayOf(a))); w.min += a.duration_s / 60; w.km += (a.distance_m || 0) / 1000; w.days.add(dayOf(a)); });
  dates.forEach((d, i) => { wk(weekStart(d)).load += load[i]; });
  ctx.weeks = Object.values(W).sort((a, b) => a.key < b.key ? -1 : 1)
    .map(w => ({ ...w, nDays: w.days.size, complete: addDays(w.key, 6) <= today, partial: w.key < start }));
  const cw = ctx.weeks.filter(w => w.complete && !w.partial);
  const last4 = cw.slice(-4);
  ctx.v4 = mean(last4.map(w => w.min)) || 0;
  ctx.days4 = mean(last4.map(w => w.nDays)) || 0;
  ctx.lastWeek = cw[cw.length - 1];
  const prev3 = cw.slice(-4, -1);
  ctx.spike = !!(ctx.lastWeek && prev3.length >= 2 && mean(prev3.map(w => w.min)) > 0 && ctx.lastWeek.min > 1.3 * mean(prev3.map(w => w.min)));
  ctx.spikePct = ctx.spike ? (ctx.lastWeek.min / mean(prev3.map(w => w.min)) - 1) * 100 : null;
  let streak = 0; for (let i = cw.length - 1; i > 0 && cw[i].min > cw[i - 1].min; i--) streak++;
  ctx.streak = streak;

  // --- Intensitätsverteilung der Läufe (Puls-Histogramm, Grenzen in %LTHR: locker < 86 %, hart ≥ 95 %)
  const lim = [LIM[0] * ctx.lthr, LIM[1] * ctx.lthr], dist = [0, 0, 0];
  runs.forEach(a => (a.hrhist || []).forEach((n, i) => { const hr = 60 + i; dist[hr < lim[0] ? 0 : hr < lim[1] ? 1 : 2] += n; }));
  const dsum = sum(dist); ctx.dist = dsum ? dist.map(x => x / dsum * 100) : null; ctx.distH = dsum / 3600;

  const gd = daily.map(d => d.vo2max).filter(isNum); ctx.vo2maxGarmin = gd.length ? gd[gd.length - 1] : null;

  // --- Last pro Minute in Abhängigkeit vom Puls (aus den eigenen Läufen, sonst Standard): ln(L/min) = a + b·(HF/LTHR)
  const pts = runs.filter(a => a.training_load > 0 && a.duration_s > 600 && a.avg_hr > 0).map(a => [a.avg_hr / ctx.lthr, Math.log(a.training_load / (a.duration_s / 60))]);
  const r0 = ctx.lthr / ctx.hrmax;                       // Standardwerte gelten für %HFmax -> auf %LTHR umrechnen
  let la = -4.74, lb = 7.45 * r0;
  if (pts.length >= 8) {
    const mx = mean(pts.map(p => p[0])), my = mean(pts.map(p => p[1])), sxx = sum(pts.map(p => (p[0] - mx) ** 2));
    if (sxx > 1e-4) { const b = sum(pts.map(p => (p[0] - mx) * (p[1] - my))) / sxx; if (b > 4 * r0 && b < 10 * r0) { lb = b; la = my - b * mx; } }
  }
  ctx.lpm = pct => clamp(Math.exp(la + lb * pct), 0.3, 9);

  ctx.form = formCheck(ctx);
  return ctx;
}

// ------------------------------------------------------------------ Tagesform (Ampel)
function formCheck(ctx) {
  const d = ctx.daily, last = d[d.length - 1] || {}, items = [];
  const add = (name, value, status, note, w = 1) => items.push({ name, value, status, note, w });

  // HRV: 7-Tage-Mittel gegen persönliche Normalspanne (60 Tage, ±0,75 SD, ln-transformiert), Plews 2013
  const hrv = d.map(x => x.hrv_last_night_avg).filter(isNum);
  if (hrv.length >= 21) {
    const base = hrv.slice(-60).map(Math.log), m = mean(base), s = sd(base);
    const lo = Math.exp(m - 0.75 * s), hi = Math.exp(m + 0.75 * s), r7 = mean(hrv.slice(-7)), lastN = hrv[hrv.length - 1];
    const lowSingle = lastN < Math.exp(m - 1.5 * s);
    const st = r7 < lo ? (lowSingle ? 2 : 1) : (lowSingle ? 1 : 0);
    add('HRV (7-Tage-Mittel)', `${fmt(r7)} ms · Normalbereich ${fmt(lo)}–${fmt(hi)}`, st,
      st === 0 ? (r7 > hi ? 'über dem Normalbereich, Erholung gut' : 'im Normalbereich') : r7 < lo ? 'unter dem Normalbereich, Erholung eingeschränkt' : `letzte Nacht auffällig niedrig (${fmt(lastN)} ms)`);
  }
  // Ruhepuls: Abweichung von der 28-Tage-Basis
  const rhr = d.map(x => x.resting_hr).filter(isNum);
  if (rhr.length >= 14) {
    const base = mean(rhr.slice(-29, -1)), now = rhr[rhr.length - 1], diff = now - base;
    add('Ruhepuls', `${fmt(now)} bpm · Basis ${fmt(base, 1)}`, diff >= 5 ? 2 : diff >= 3 ? 1 : 0, diff >= 3 ? `${fmt(diff, 1)} bpm über der Basis` : 'unauffällig');
  }
  // Schlaf der letzten Nacht
  if (isNum(last.sleep_score)) {
    const h = last.sleep_total_s / 3600, sc = last.sleep_score;
    add('Schlaf', `Score ${sc} · ${fmt(h, 1)} h`, sc < 55 || h < 5.5 ? 2 : sc < 70 ? 1 : 0, sc < 70 ? 'unterdurchschnittlich' : 'ausreichend');
  }
  // Garmin-Trainingsbereitschaft
  if (isNum(last.training_readiness)) {
    const r = last.training_readiness;
    add('Garmin-Bereitschaft', `${r} / 100`, r < 30 ? 2 : r < 50 ? 1 : 0, r < 50 ? 'niedrig' : 'ausreichend bis gut');
  }
  // Belastungsverhältnis
  if (isNum(ctx.acwr)) {
    const a = ctx.acwr;
    add('Belastungsverhältnis (ACWR)', fmt(a, 2), a > 1.5 ? 2 : a > 1.3 ? 1 : 0,
      a > 1.5 ? 'sehr hoch, Verletzungsrisiko' : a > 1.3 ? 'erhöht' : a < 0.8 ? 'niedrig, du bist ausgeruht (Aufbau möglich)' : 'im günstigen Bereich 0,8–1,3');
  }
  // Subjektives Empfinden (zählt doppelt: Saw et al. 2016 fanden subjektive Maße sensibler als objektive)
  const feel = FEEL[ctx.today];
  if (feel) add('Dein Gefühl heute', { good: 'gut', ok: 'mittel', bad: 'schlecht' }[feel], feel === 'bad' ? 2 : feel === 'ok' ? 1 : 0, 'zählt doppelt', 2);
  const score = sum(items.map(i => i.status * (i.w || 1)));
  const light = score >= 4 ? 'red' : score >= 2 ? 'yellow' : 'green';
  return { items, score, light, asOf: last.date };
}
const LIGHT = {
  green: { label: 'Grün', icon: '●', text: 'Frisch: Variante A ist passend.', pick: 'A' },
  yellow: { label: 'Gelb', icon: '▲', text: 'Leicht belastet: lieber Variante B.', pick: 'B' },
  red: { label: 'Rot', icon: '■', text: 'Erholung hat Vorrang: Ruhetag oder höchstens 20–30 min locker.', pick: null },
};

// ------------------------------------------------------------------ Sitzungs-Bausteine
function makeBuilder(ctx) {
  const { lthr, paceAt, velAt, lpm } = ctx;
  // Puls als Anteil der Schwellen-HF, Tempo als Anteil der Schwellengeschwindigkeit (1,00 = Schwellenpace)
  const hrR = (lo, hi) => `HF ${Math.round(lo * lthr)}–${Math.round(hi * lthr)} bpm`;
  const paceR = (fast, slow) => `${pm(paceAt(fast))}–${pm(paceAt(slow))} /km`;
  const BAND = f => f < LIM[0] ? 0 : f < LIM[1] ? 1 : 2;

  // seg(Text, Minuten, Tempo-Anteil, Puls-Anteil)
  const seg = (label, min, v, hr, extra = {}) => ({ label, min, v, hr, ...extra });
  const finish = s => {
    const run = s.segs.filter(x => !x.nonRun);
    s.minutes = Math.round(sum(run.map(x => x.min)));
    s.km = sum(run.map(x => x.min * 60 * velAt(x.v) / 1000));
    s.load = sum(run.map(x => x.min * lpm(x.hr)));
    s.bands = [0, 0, 0]; run.forEach(x => { s.bands[BAND(x.hr)] += x.min; });
    return s;
  };

  // Vorbereitende Segmente
  const warm = (min, strides) => seg(`${min}' Einlaufen locker${strides ? ' + 3 Steigerungen' : ''}`, min, 0.72, 0.80);
  const cool = min => seg(`${min}' Auslaufen locker`, min, 0.70, 0.78);

  return {
    hrR, paceR,
    // Dauerlauf locker, optional Steigerungsläufe am Ende (neuromuskulär, kaum Last)
    easy(min, { recovery = false, strides = !recovery } = {}) {
      const main = min - (strides ? 2 : 0), segs = [seg(`${main}' locker laufen`, main, recovery ? 0.70 : 0.80, recovery ? 0.74 : 0.82)];
      const lines = [`${main}' ${recovery ? 'sehr locker, Gehpausen sind erlaubt' : 'locker laufen, du kannst dich dabei unterhalten'}`];
      if (strides) { segs.push(seg('Steigerungen', 2, 1.0, 0.88)); lines.push(`4 × 20" Steigerung (flott, kein Sprint) mit 40" Gehen/Traben dazwischen`); }
      return finish({
        kind: recovery ? 'recovery' : 'easy', label: recovery ? 'Regeneration' : 'Dauerlauf', title: recovery ? 'Regenerationslauf' : 'Dauerlauf locker', segs, lines,
        targets: recovery ? [hrR(0.70, 0.78), paceR(0.74, 0.64)] : [hrR(0.78, 0.86), paceR(0.86, 0.74)],
        purpose: recovery ? 'Hält Routine und Durchblutung aufrecht, belastet aber kaum.' : 'Aerobe Basis aufbauen, ohne viel zu ermüden.',
        evidence: recovery ? 'Leichte Einheiten senken die Wochenlast bei gleichbleibender Frequenz. Anpassung entsteht in der Erholung (Banister-Modell). Puls unter ca. 80 % der Schwellen-HF.'
          : 'Bei Ausdauersportlern liegen etwa 80 % der Trainingszeit im lockeren Bereich (hier: unter ca. 86 % der Schwellen-HF) und etwa 20 % im harten (Seiler 2010; Stöggl & Sperlich 2014). Die Mitte („Grauzone“) soll klein bleiben.',
      });
    },
    long(min, { steady = false } = {}) {
      const main = steady ? min - 10 : min, segs = [seg(`${main}' locker`, main, 0.80, 0.83)];
      const lines = [`${main}' locker laufen, gleichmäßig und ohne Eile`];
      if (steady) { segs.push(seg(`10' steady`, 10, 0.92, 0.90)); lines.push(`Zum Schluss 10' im Steady-Bereich (etwas zügiger, aber noch kontrolliert)`); }
      return finish({
        kind: 'long', label: 'Langer Lauf', title: steady ? 'Langer Lauf mit Steady-Finish' : 'Langer Dauerlauf', segs, lines,
        targets: steady ? [hrR(0.80, 0.86) + ' · Finish ' + hrR(0.88, 0.93)] : [hrR(0.80, 0.86), paceR(0.86, 0.74)],
        purpose: 'Ausdauer, Fettstoffwechsel und Belastbarkeit von Sehnen und Muskeln.',
        evidence: 'Daniels empfiehlt den langen Lauf auf etwa 25–30 % der Wochenleistung und rund 150 min zu begrenzen. Bei nur 3 Läufen pro Woche liegt der Anteil zwangsläufig höher, daher bleibt das Tempo locker.',
      });
    },
    // VO2max-Intervalle: etwa 105–110 % des Schwellentempos, Puls erreicht 100–106 % der Schwellen-HF erst gegen Ende
    vo2(total, rep, rec) {
      const w = 12, c = 8, reps = clamp(Math.floor((total - w - c + rec) / (rep + rec)), 3, 6), segs = [warm(w, true)];
      for (let i = 0; i < reps; i++) { segs.push(seg(`Intervall ${i + 1}`, rep, 1.07, 1.03)); if (i < reps - 1) segs.push(seg('Trabpause', rec, 0.65, 0.76)); }
      segs.push(cool(c));
      const four = rep >= 4;
      return finish({
        kind: 'interval', label: 'Intervall', title: `${reps} × ${rep}' VO2max-Intervalle`, segs,
        lines: [`${w}' Einlaufen locker + 3 Steigerungen`, `${reps} × ${rep}' zügig (hart, aber kontrolliert) mit ${rec}' lockerem Trab`, `${c}' Auslaufen locker`],
        targets: [hrR(1.00, 1.06) + ' im letzten Drittel jedes Intervalls', paceR(1.10, 1.05)],
        purpose: 'Setzt den stärksten Reiz für die VO2max. Die ersten Intervalle sollen sich noch kontrollierbar anfühlen.',
        evidence: four ? 'Intervalle von 4 min bei 90–95 % HFmax (das entspricht etwa 100–106 % deiner Schwellen-HF) mit aktiver Pause steigerten die VO2max stärker als gleich lange moderate Dauerläufe (Helgerud et al. 2007).'
          : 'Intervalle von 3–5 min nahe der VO2max mit gleich langer lockerer Pause erhöhen die Zeit nahe VO2max (Billat 2001). Der Puls hinkt dem Tempo ca. 2 min hinterher, deshalb zuerst nach Gefühl und Pace laufen.',
      });
    },
    // Intervalle im 5-km-Zielpace (nur in den letzten Wochen vor dem Ziel): 1000-m-Wiederholungen
    goalpace(total) {
      const w = 12, c = 8, rec = 2, rep = ctx.goalPace, gf = (1000 / (rep * 60)) / ctx.vlt;
      const reps = clamp(Math.floor((total - w - c + rec) / (rep + rec)), 3, 6), segs = [warm(w, true)];
      for (let i = 0; i < reps; i++) { segs.push(seg(`1000 m ${i + 1}`, rep, gf, 1.03)); if (i < reps - 1) segs.push(seg('Trabpause', rec, 0.65, 0.76)); }
      segs.push(cool(c));
      return finish({
        kind: 'interval', label: 'Zielpace', title: `${reps} × 1000 m im 5-km-Zielpace`, segs,
        lines: [`${w}' Einlaufen locker + 3 Steigerungen`, `${reps} × 1000 m im Zielpace (${pm(rep)} /km) mit ${rec}' lockerem Trab`, `${c}' Auslaufen locker`],
        targets: [`Pace ${pm(rep)} /km`, hrR(1.00, 1.06) + ' gegen Ende'],
        purpose: 'Gewöhnt Körper und Kopf an das Wettkampftempo. Gleichmäßig laufen, das letzte Intervall nicht langsamer als das erste.',
        evidence: 'Renntempo-Intervalle in der spezifischen Phase vor dem Ziel (Daniels, Billat 2001): viel Zeit im Zieltempo bei kontrollierter Ermüdung.',
      });
    },
    // Schwellenintervalle (Cruise Intervals): 2–3 Blöcke an der Schwelle, kurze Pause
    cruise(total) {
      const w = 12, c = 8, work = clamp(Math.round((total - w - c) * 0.72), 12, 26), reps = work >= 20 ? 3 : 2, rep = Math.round(work / reps), rec = 2, segs = [warm(w, false)];
      for (let i = 0; i < reps; i++) { segs.push(seg(`Schwelle ${i + 1}`, rep, 0.99, 0.97)); if (i < reps - 1) segs.push(seg('Trabpause', rec, 0.65, 0.76)); }
      segs.push(cool(c));
      return finish({
        kind: 'tempo', label: 'Schwelle', title: `${reps} × ${rep}' Schwellenintervalle`, segs,
        lines: [`${w}' Einlaufen locker`, `${reps} × ${rep}' an der Schwelle („komfortabel hart“, Tempo für etwa 1 Stunde) mit ${rec}' Trabpause`, `${c}' Auslaufen locker`],
        targets: [hrR(0.95, 1.00), paceR(1.01, 0.96)],
        purpose: 'Verschiebt die Laktatschwelle, ist aber weniger belastend als VO2max-Intervalle.',
        evidence: 'Daniels: Schwellenintervalle mit kurzen Pausen erlauben mehr Zeit an der Schwelle als ein Dauerlauf bei geringerer Ermüdung. Ziel ist hier die von Garmin geschätzte Schwellen-HF und -Pace.',
      });
    },
    tempo(total) {
      const w = 12, c = 8, work = clamp(total - w - c, 15, 30);
      return finish({
        kind: 'tempo', label: 'Tempo', title: `Tempodauerlauf ${work}'`, segs: [warm(w, false), seg(`Tempo ${work}'`, work, 0.98, 0.97), cool(c)],
        lines: [`${w}' Einlaufen locker`, `${work}' gleichmäßig im Schwellentempo`, `${c}' Auslaufen locker`],
        targets: [hrR(0.95, 1.00), paceR(1.01, 0.96)],
        purpose: 'Klassischer Schwellenreiz in einem Block, gut für Tempohärte.',
        evidence: 'Daniels: Tempoläufe (T-Pace) dauern typischerweise ~20 min und sollen höchstens etwa 10 % der Wochenleistung ausmachen.',
      });
    },
    // 30/30 nach Billat: 2 Serien, 30" deutlich über Schwellentempo / 30" Trab
    thirty(total) {
      const w = 12, c = 8, reps = clamp(Math.floor((total - w - c - 3) / 2), 6, 10), segs = [warm(w, true)];
      for (let s = 0; s < 2; s++) { segs.push(seg(`Serie ${s + 1}`, reps, 0.88, 0.96)); if (!s) segs.push(seg('Serienpause', 3, 0.65, 0.74)); }
      segs.push(cool(c));
      return finish({
        kind: 'interval', label: 'Intervall', title: `2 × ${reps} × 30"/30"`, segs,
        lines: [`${w}' Einlaufen locker + 3 Steigerungen`, `2 Serien à ${reps} × (30" zügig / 30" Trab), dazwischen 3' Gehen/Traben`, `${c}' Auslaufen locker`],
        targets: [hrR(1.00, 1.05) + ' am Ende der Serie', paceR(1.14, 1.08) + ' in den 30"'],
        purpose: 'Viel Zeit nahe VO2max bei geringer Ermüdung, abwechslungsreich.',
        evidence: '30"/30"-Intervalle halten die Belastung nahe vVO2max deutlich länger aufrecht als ein einzelner Dauerlauf-Block (Billat 2001).',
      });
    },
    fartlek(total) {
      const w = 10, c = 8, n = clamp(Math.floor((total - w - c) / 4), 3, 6), segs = [warm(w, false)];
      for (let i = 0; i < n; i++) { segs.push(seg(`flott ${i + 1}`, 2, 0.93, 0.92)); segs.push(seg('locker', 2, 0.78, 0.82)); }
      segs.push(cool(c));
      return finish({
        kind: 'fartlek', label: 'Fahrtspiel', title: `Fahrtspiel ${n} × 2'/2'`, segs,
        lines: [`${w}' Einlaufen locker`, `${n} × (2' zügig, aber nicht hart / 2' locker traben)`, `${c}' Auslaufen locker`],
        targets: [hrR(0.90, 0.95) + ' in den flotten Phasen', paceR(0.97, 0.90)],
        purpose: 'Milder Tempo-Reiz knapp unter der Schwelle für Tage mit mäßiger Frische, Mischung aus Dauerlauf und Intervall.',
        evidence: 'Wechsel zwischen moderater und lockerer Intensität setzt einen Reiz bei geringerem Risiko als harte Intervalle. Die Gesamtlast bleibt überschaubar.',
      });
    },
    // 5-km-Testlauf: so schnell wie möglich, gleichmäßig eingeteilt
    test5k() {
      const w = 15, c = 10, t = isNum(ctx.vdotNow) ? timeAt(ctx.vdotNow, 5000) : (ctx.goal5 || 1500), pace = t / 5 / 60, gf = (1000 / (pace * 60)) / ctx.vlt;
      return finish({
        kind: 'test', label: 'Testlauf', title: '5-km-Test (so schnell wie möglich)', segs: [warm(w, true), seg('5 km Test', t / 60, gf, 1.03), cool(c)],
        lines: [`${w}' Einlaufen locker + 4 Steigerungen`, `5 km so schnell wie möglich auf flacher Strecke, gleichmäßig einteilen: die ersten 1–2 km eher ${ctx.goalPace ? `bei ${pm(Math.max(pace, ctx.goalPace))}` : 'etwas ruhiger'} /km, ab km 3 steigern, letzter km alles`, `${c}' Auslaufen locker`],
        targets: [`erwartetes Tempo ≈ ${pm(pace)} /km (Zeit ≈ ${fmtT(t)})`, hrR(1.00, 1.06) + ' gegen Ende'],
        purpose: 'Misst deine aktuelle 5-km-Leistung. Aus dem Ergebnis berechnet die Seite Prognose und Ziellücke neu.',
        evidence: 'Ein Testlauf über die Zieldistanz ist der direkteste Leistungsnachweis. Renntempo und Einteilung lassen sich nur so üben; Prognosen aus Trainingsabschnitten (VDOT, Daniels) sind zu vorsichtig. Gleiche Bedingungen bei beiden Tests (Strecke, Tageszeit, Schuhe) machen sie vergleichbar.',
      });
    },
    // Vortag eines Tests: kurzer, sehr lockerer Lauf
    shake: () => finish({ kind: 'recovery', label: 'Vor dem Test', title: "Lockerer Lauf 15' + Steigerungen", segs: [seg("13' sehr locker", 13, 0.72, 0.76), seg('Steigerungen', 2, 1.0, 0.86)],
      lines: ["13' sehr locker laufen", '3 × 20" Steigerung (flott, kein Sprint)'], targets: [hrR(0.70, 0.80)],
      purpose: 'Hält die Beine locker, ohne zu ermüden.', evidence: 'Kurz vor einem Leistungstest reduziert man Umfang und Intensität (Tapering, Mujika & Padilla 2003), behält aber kurze Tempoimpulse zur Aktivierung.' }),
    rest: () => finish({ kind: 'rest', label: 'Ruhe', title: 'Ruhetag', segs: [], lines: ['Kein Training. Schlaf, Essen und Bewegung im Alltag genügen.'], targets: [],
      purpose: 'Die Anpassung an Training passiert in der Erholung.', evidence: 'Im Fitness-Ermüdungs-Modell (Banister 1975) entsteht Leistung aus Reiz und Erholung. Ruhetage verhindern, dass die Ermüdung die Fitness überdeckt.' }),
    active: () => finish({ kind: 'recovery', label: 'Aktive Erholung', title: 'Aktive Erholung (kein Laufen)', segs: [seg("25' Spaziergang/Rad/Mobility", 25, 0.45, 0.55, { nonRun: true })],
      lines: ["20–30' Spazieren, lockeres Radeln oder Mobility", 'Puls unter 80 % der Schwellen-HF, nichts Anstrengendes'], targets: [hrR(0.60, 0.78)],
      purpose: 'Fördert die Durchblutung, ohne die Laufmuskulatur zu belasten.', evidence: 'Leichte Bewegung an Ruhetagen ist ein gängiger Baustein von Entlastungstagen. Der Nutzen gegenüber völliger Ruhe ist gering, daher nur bei Bedarf.' }),
  };
}

// ------------------------------------------------------------------ Plan-Generator
// Lauftage: Zeitplan ab Datum (Standard in DEFAULTS). Rollen nach Reihenfolge der Wochentage:
// Q = Qualität, E/E2 = locker, Q2 = zweite Qualität (ab 5 Läufen), L = langer Lauf (letzter Lauftag der Woche, davor ein lockerer Tag)
const scheduleDays = date => {
  const wk = weekStart(date), list = [{ from: '', days: SET.sched[0].days }, ...SET.sched.slice(1).filter(x => x.from)].sort((a, b) => a.from < b.from ? -1 : 1);
  let days = list[0].days; list.forEach(x => { if (!x.from || x.from <= wk) days = x.days; });
  return [...days].sort((a, b) => a - b);
};
const ROLES = { 1: ['L'], 2: ['Q', 'L'], 3: ['Q', 'E', 'L'], 4: ['Q', 'E', 'E2', 'L'], 5: ['Q', 'E', 'Q2', 'E2', 'L'] };
const roleFor = date => {
  const d = scheduleDays(date), i = d.indexOf(wdIdx(date)); if (i < 0) return null;
  const r = d.length > 5 ? ['Q', 'E', 'Q2', 'E2', ...Array(d.length - 5).fill('E'), 'L'] : ROLES[d.length];
  return r[i];
};
const WEIGHT = { Q: 1, Q2: 0.9, E: 0.75, E2: 0.65, L: 1.2 };   // Anteil am Wochenumfang
const MINS = { Q: 33, Q2: 30, E: 20, E2: 20, L: 35 };   // Mindestdauer, damit eine Einheit ihren Zweck erfüllt (kurze lockere Läufe sind bei mehr Lauftagen gewollt)
const KIND = { build: ['Aufbau', 'Reiz setzen, der Umfang steigt um etwa 10 %.'], hold: ['Stabilisieren', 'Umfang halten, damit sich der Körper an die letzte Steigerung anpasst.'],
  deload: ['Entlastung', 'Umfang etwa −25 %, Intensität bleibt erhalten. So baut sich Ermüdung ab, ohne dass Fitness verloren geht.'] };

function buildPlan(ctx) {
  const B = makeBuilder(ctx), reasons = [];
  const hot = (ctx.acwr || 0) > 1.3 || ctx.form.light === 'red';
  let types;
  if (hot || ctx.streak >= 3) { types = ['deload', 'hold']; reasons.push(hot ? `ACWR ${fmt(ctx.acwr, 2)} bzw. rote Tagesform: Woche 1 wird zur Entlastungswoche.` : `Der Umfang ist seit ${ctx.streak} Wochen gestiegen: nach 3 Aufbauwochen folgt eine Entlastung (3:1-Prinzip).`); }
  else if (ctx.spike) { types = ['hold', 'build']; reasons.push(`Letzte Woche war mit ${fmt(ctx.lastWeek.min)} min eine Spitze (+${fmt(ctx.spikePct)} % gegenüber den 3 Wochen davor). Woche 1 hält deshalb das Niveau (Basis: Ø der letzten 4 Wochen, mindestens 75 % der letzten Woche = ${fmt(Math.max(ctx.v4, 0.75 * ctx.lastWeek.min))} min), danach folgt die Steigerung.`); }
  else if (ctx.streak >= 2) { types = ['build', 'deload']; reasons.push(`Der Umfang steigt seit ${ctx.streak} Wochen: Woche 1 baut noch auf, Woche 2 entlastet (3:1-Prinzip).`); }
  else { types = ['build', 'build']; reasons.push('Belastung im grünen Bereich und kein Sprung in den letzten Wochen: zwei moderate Aufbauwochen.'); }

  const lastMin = ctx.lastWeek ? ctx.lastWeek.min : 0;
  const base = Math.max(ctx.v4, 0.75 * lastMin, 60), t1 = { build: 1.10, hold: 1.0, deload: 0.75 }[types[0]] * base;
  const t2 = types[1] === 'build' ? t1 * 1.10 : types[1] === 'hold' ? base : t1 * 0.75;
  const start = ctx.today, weeks = [];   // der Plan beginnt heute

  [[types[0], t1], [types[1], t2]].forEach(([kind, target], wi) => {
    const dates = Array.from({ length: 7 }, (_, i) => addDays(start, wi * 7 + i)), roles = dates.map(roleFor), wantN = roles.filter(Boolean).length;
    // Deine Lauftage bleiben erhalten. Nur wenn die Mindestdauern den Zielumfang um mehr als 50 % überschreiten, fallen zuerst Q2, dann E2, dann E weg
    const minSum = () => sum(roles.filter(Boolean).map(r => MINS[r]));
    while (roles.filter(Boolean).length > 2 && minSum() > target * 1.5) {
      const r = ['Q2', 'E2', 'E'].find(k => roles.includes(k)); if (!r) break;
      roles[roles.lastIndexOf(r)] = null;
    }
    // Testläufe: Testtag T, Vortag kurzer lockerer Lauf, 2 Tage davor/danach keine harten Läufe, Tag danach frei
    const tests = SET.tests || [], rel = date => { const t = tests.map(x => Math.round((new Date(date + 'T12:00') - new Date(x + 'T12:00')) / 864e5)).filter(k => k >= -2 && k <= 2); return t.length ? t.sort((a, b) => Math.abs(a) - Math.abs(b))[0] : null; };   // Tage seit dem Test
    dates.forEach((date, i) => {
      const k = rel(date), r = roles[i];
      if (k === 0) roles[i] = 'T';
      else if (k === -1 && r) roles[i] = 'S';                                   // Vortag: kurzer lockerer Lauf
      else if (k === 1) roles[i] = null;                                        // Tag danach: frei
      else if ((k === 2 || k === -2) && r && r !== 'E' && r !== 'E2') roles[i] = 'E';
    });
    const fixed = { T: B.test5k(), S: B.shake() }, fixedMin = sum(roles.filter(r => fixed[r]).map(r => fixed[r].minutes));
    const others = roles.filter(r => r && !fixed[r]);
    const wsum = sum(others.map(r => WEIGHT[r])), N = roles.filter(Boolean).length;
    const rest = Math.max(target - fixedMin, 0);
    const days = dates.map((date, i) => {
      const role = roles[i]; let opts;
      if (fixed[role]) opts = role === 'T' ? { A: fixed.T, B: B.easy(30, { recovery: true, strides: false }) } : { A: fixed.S, B: B.rest() };
      else if (!role) opts = { A: B.rest(), B: B.active() };
      else {
        const min = Math.round(clamp(Math.max(rest * WEIGHT[role] / wsum, MINS[role]), 0, role === 'L' ? 120 : 999));
        if (role === 'Q') opts = { A: ctx.phase === 'specific' && ctx.goalPace ? B.goalpace(min) : kind === 'deload' || wi === 0 ? B.vo2(min, 3, 2) : B.vo2(min, 4, 3), B: B.cruise(min) };
        else if (role === 'Q2') opts = { A: wi === 0 ? B.tempo(min) : B.thirty(min), B: B.fartlek(min) };
        else if (role === 'L') opts = { A: B.long(min, { steady: kind !== 'deload' && wi === 1 && min >= 50 }), B: B.long(Math.round(min * 0.75)) };
        else opts = { A: B.easy(min), B: B.easy(Math.max(20, Math.round(min * 0.7)), { recovery: true }) };
      }
      return { date, wd: wdIdx(date), role, opts };
    });
    weeks.push({ idx: wi, kind, target, N, wantN, days });
  });
  const lbl = d => d.map(x => WD[x]).join('/');
  reasons.push(`Lauftage: ${lbl(scheduleDays(start))}${SET.sched.slice(1).some(x => x.from && x.from > start && x.from <= addDays(start, 13)) ? `, ab ${dm(SET.sched.find(x => x.from > start).from)} ${lbl(scheduleDays(SET.sched.find(x => x.from > start).from))}` : ''}. Der lange Lauf liegt auf dem letzten Lauftag der Woche, davor ein lockerer Tag, die Qualitätseinheit steht am ersten Lauftag.`);
  if (weeks.some(w => w.N < w.wantN)) reasons.push('Der Wochenumfang reicht nicht für alle gewünschten Läufe, ohne zu schnell zu steigern. Es werden weniger, dafür sinnvolle Einheiten geplant.');
  if (ctx.days4 < 2.5) reasons.push(`Du bist zuletzt im Schnitt ${fmt(ctx.days4, 1)}× pro Woche gelaufen. Mit mehr Lauftagen steigt die Frequenz, die einzelnen Läufe bleiben deshalb kurz.`);
  return { weeks, reasons, start };
}
const chosenOpt = (day) => day.opts[CHOSEN[day.date] === 'B' ? 'B' : 'A'];
function weekTotals(w) {
  const s = w.days.map(chosenOpt);
  return { min: sum(s.map(x => x.minutes)), km: sum(s.map(x => x.km)), load: sum(s.map(x => x.load)), bands: [0, 1, 2].map(i => sum(s.map(x => x.bands ? x.bands[i] : 0))) };
}

// ------------------------------------------------------------------ Projektion (Plan-Last in ATL/CTL)
function project(ctx, plan) {
  const days = plan.weeks.flatMap(w => w.days), todayDone = ctx.load[ctx.load.length - 1] > 0;   // heutige Last steckt schon in ATL/CTL
  const loads = days.map(d => d.date === ctx.today && todayDone ? 0 : chosenOpt(d).load);
  let atl = ctx.atl, ctl = ctx.ctl; const ATL = [], CTL = [];
  loads.forEach(v => { atl += (v - atl) * ctx.ka; ctl += (v - ctl) * ctx.kc; ATL.push(atl); CTL.push(ctl); });
  return { dates: days.map(d => d.date), loads, ATL, CTL, ACWR: ATL.map((a, i) => CTL[i] > 0 ? a / CTL[i] : null) };
}

// ------------------------------------------------------------------ Rendering
let CTX = null, PLAN = null;
root.innerHTML = `
<div id="pl-top"></div>
<section class="card pl-settings"><div class="frow">
  <span class="lbl">Lauftage</span>
  <div class="seg" id="pl-d1">${WD.map((w, i) => `<button data-d="${i}">${w}</button>`).join('')}</div>
  <span class="lbl">ab</span><input type="date" id="pl-from2">
  <div class="seg" id="pl-d2">${WD.map((w, i) => `<button data-d="${i}">${w}</button>`).join('')}</div>
</div><div class="frow" style="margin-top:8px">
  <span class="lbl">Ziele</span>
  <label>5 km <input type="text" id="pl-t5" size="6" placeholder="m:ss" style="width:68px"></label>
  <label>10 km <input type="text" id="pl-t10" size="6" placeholder="m:ss" style="width:68px"></label>
  <label>bis <input type="date" id="pl-gd"></label>
</div><div class="frow" style="margin-top:8px">  <label>Schwellen-HF <input type="number" id="pl-lthr" min="120" max="210" step="1"> bpm</label>
  <label>Schwellen-Pace <input type="text" id="pl-ltpace" size="5" placeholder="m:ss" inputmode="numeric" style="width:64px"> /km</label>
  <button class="icon-btn" id="pl-reset">Auto-Werte</button>
  <span class="meta" id="pl-auto"></span>
</div></section>
<div id="pl-charts"></div>
<div id="pl-plan"></div>
<div id="pl-refs"></div>`;

const PHASE = {
  base: ['Grundlage', 'Frequenz und Umfang schrittweise steigern, Intensität dosiert (ein Qualitätstag pro Woche).'],
  build: ['Aufbau', 'Schwellen- und VO2max-Einheiten, Umfang auf dem erreichten Niveau festigen, langer Lauf wächst Richtung 10 km.'],
  specific: ['Spezifisch', '1000-m-Intervalle im 5-km-Zielpace, dazu ein Tempolauf, Umfang halten.'],
  taper: ['Tapering', 'Umfang reduzieren, kurze Tempo-Reize, ausgeruht zum Ziel.'] };
const RATE = [[1, 'gut machbar'], [2, 'ambitioniert, aber realistisch'], [3, 'sehr ambitioniert'], [Infinity, 'unrealistisch in dieser Zeit']];
const dmy = d => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(2, 4)}`;
function goalsHtml(c) {
  if (!c.goalRows.length) return '';
  const wk = c.goalWeeks, ph = c.phase ? PHASE[c.phase] : null;
  const rows = c.goalRows.map(r => {
    const rate = r.perMonth == null ? null : RATE.find(x => r.perMonth <= x[0])[1];
    return `<tr><td class="l"><b>${r.name}</b>${r.prio ? ' <small>Priorität</small>' : ''}</td><td>${fmtT(r.tgt)}</td><td>${pm(r.tgt / r.d * 1000 / 60)} /km</td>
      <td>${r.best ? `${fmtT(r.best.t)} <small>${pm(r.best.t / r.d * 1000 / 60)} /km, ${dmy(r.best.date)}, Ø ${r.best.hr ?? '–'} bpm</small>` : '<small>kein Lauf über ' + r.name + '</small>'}</td>
      <td>${r.pred ? fmtT(r.pred) : '–'}</td><td>${r.gap != null ? fmt(r.gap * 100, 1) + ' % schneller' : '–'}</td><td class="l">${rate ? rate + ` <small>(${fmt(r.perMonth, 1)} %/Monat)</small>` : '–'}</td></tr>`;
  }).join('');
  return `<section class="card" style="margin-top:12px"><h3>Ziele <small>bis ${c.goalDate ? dmy(c.goalDate) : '–'}${isNum(wk) && wk > 0 ? `, noch ${fmt(wk)} Wochen` : ''}</small></h3>
    <div class="table-wrap"><table><thead><tr><th class="l">Ziel</th><th>Zielzeit</th><th>Zielpace</th><th>Bester Trainingsabschnitt</th><th>Prognose heute*</th><th>Lücke</th><th class="l">Einschätzung</th></tr></thead><tbody>${rows}</tbody></table></div>
    <p class="meta">* Zeit, die sich aus deinem besten Abschnitt über 3 km oder mehr (VDOT ${fmt(c.vdotNow, 1)}) für die Distanz ergibt. Das sind Trainingsabschnitte, keine Wettkämpfe: Bei voller Belastung liegst du vermutlich etwas besser. Die Einschätzung nach geforderter Verbesserung pro Monat (&le; 1 %, &le; 2 %, &le; 3 %) sind Faustwerte, keine Studienwerte.</p>
    ${ph ? `<p class="meta"><b>Aktuelle Phase: ${ph[0]}.</b> ${ph[1]} Ablauf: Grundlage bis 14 Wochen vor dem Ziel, dann Aufbau, in den letzten 6 Wochen zielpace-spezifisch, in der letzten Woche Tapering. Empfohlen: ein 5-km-Test (Tempolauf auf flacher Strecke) etwa alle 6–8 Wochen, danach das Schwellentempo oben neu setzen.</p>` : ''}</section>`;
}
const STATUS = [['●', 'ok'], ['▲', 'achtung'], ['■', 'kritisch']];
function renderTop() {
  const c = CTX, f = c.form, L = LIGHT[f.light], w = c.lastWeek;
  const acwrTxt = !isNum(c.acwr) ? '' : c.acwr > 1.5 ? 'sehr hoch' : c.acwr > 1.3 ? 'erhöht' : c.acwr < 0.8 ? 'niedrig' : 'günstig';
  const tile = (l, v, u, sub) => `<div class="tile"><div class="lbl">${l}</div><div class="val">${v}<small>${u || ''}</small></div><div class="delta">${sub || '&nbsp;'}</div></div>`;
  const dist = c.dist;
  const ins = [];
  if (dist) ins.push(`Intensitätsverteilung deiner Läufe (${fmt(c.distH, 1)} h): <b>${fmt(dist[0])} % locker</b>, <b>${fmt(dist[1])} % moderat</b>, <b>${fmt(dist[2])} % hart</b>. Empfohlen sind etwa 80 % locker und höchstens 20 % hart (Seiler 2010). ${dist[1] > 30 ? 'Du läufst oft im mittleren Bereich ("Grauzone"). Der Plan trennt deshalb klarer in locker und hart.' : ''}`);
  if (w) ins.push(`Letzte volle Woche: ${fmt(w.min)} min Laufen in ${w.nDays} Einheiten. Ø der letzten 4 Wochen: ${fmt(c.v4)} min bei ${fmt(c.days4, 1)} Läufen pro Woche.`);
  if (isNum(c.acwr)) ins.push(`Akute Last ${fmt(c.atl)} / chronische Last ${fmt(c.ctl)} → <b>ACWR ${fmt(c.acwr, 2)}</b> (${acwrTxt}), Frische ${c.fresh >= 0 ? '+' : ''}${fmt(c.fresh)}. Als Leitplanke gilt 0,8–1,3 (Gabbett 2016).`);
  const manual = SET.lthr || SET.ltpace;
  ins.push(`Alle Puls- und Pace-Zonen beziehen sich auf deine <b>Laktatschwelle</b>: <b>${c.lthr} bpm</b> bei <b>${pm(1000 / c.vlt / 60)} /km</b>${manual ? ' (teilweise manuell gesetzt)' : c.lthrDate ? ` (Schwellen-HF: Garmin, zuletzt aktualisiert ${dm(c.lthrDate)})` : ' (Schätzung aus HFmax, Garmin lieferte keinen Wert)'}.`);
  if (isNum(c.vltGarmin) || isNum(c.vltOwn)) ins.push(`Schwellentempo: Garmin schätzt ${isNum(c.vltGarmin) ? pm(1000 / c.vltGarmin / 60) + ' /km' : '–'}, deine Läufe ergeben bei ${c.lthr} bpm ${isNum(c.vltOwn) ? pm(1000 / c.vltOwn / 60) + ' /km (Regression über ' + c.vltOwnN + ' Läufe der letzten 12 Monate, r = ' + fmt(c.vltOwnR, 2) + '; Extrapolation, da du selten so hoch läufst)' : 'nichts Belastbares'}. ${isNum(c.vltGarmin) && isNum(c.vltOwn) && !SET.ltpace ? 'Genutzt wird der Mittelwert. ' : ''}Das Tempo ist nur Orientierung, der Puls geht vor. Tipp: Nach einem 20–30-min-Tempolauf oder Wettkampf kannst du es oben manuell setzen.`);
  PLAN.reasons.forEach(r => ins.push(r));

  $('#pl-top').innerHTML = `
  <div class="tiles" style="margin-top:16px">
    ${tile('Ø Laufumfang / Woche', fmt(c.v4), 'min', `${fmt(c.days4, 1)} Läufe pro Woche`)}
    ${tile('Akute Last (7 T)', fmt(c.atl), '', 'gleitender Mittelwert')}
    ${tile('Chronische Last (28 T)', fmt(c.ctl), '', 'Fitness-Basis')}
    ${tile('ACWR', fmt(c.acwr, 2), '', acwrTxt)}
    ${tile('Frische', (c.fresh >= 0 ? '+' : '') + fmt(c.fresh), '', c.fresh < -10 ? 'ermüdet' : c.fresh > 5 ? 'ausgeruht' : 'neutral')}
    ${tile('Laktatschwelle', `${c.lthr}`, 'bpm', `${pm(1000 / c.vlt / 60)} /km · ${SET.lthr || SET.ltpace ? 'manuell' : 'Garmin/eigene Läufe'}`)}
    ${tile('HFmax / Ruhepuls', `${c.hrmax} / ${fmt(c.restHr)}`, 'bpm', 'aus Garmin-Zonen')}
  </div>
  ${goalsHtml(c)}
  <div class="pl-grid2">
    <section class="card"><h3>Tagesform <small>Stand ${f.asOf ? dm(f.asOf) : '–'}</small></h3>
      <div class="light l-${f.light}"><span class="dot">${L.icon}</span><div><b>${L.label}</b><div>${L.text}</div></div></div>
      <div class="feel"><span class="lbl">Wie fühlst du dich heute?</span>
        <div class="seg" id="pl-feel">${[['good', 'Gut'], ['ok', 'Mittel'], ['bad', 'Schlecht']].map(([k, l]) => `<button data-f="${k}" class="${FEEL[c.today] === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>
      <table class="ftable"><tbody>${f.items.map(i => `<tr><td class="s${i.status}" title="${STATUS[i.status][1]}">${STATUS[i.status][0]}</td><td class="l">${esc(i.name)}</td><td class="l">${esc(i.value)}</td><td class="l meta">${esc(i.note)}</td></tr>`).join('')}</tbody></table>
      <p class="meta">Regel: grün → Variante A, gelb → Variante B, rot → Ruhe oder 20–30 min locker. Entscheide am Morgen, nach dem Sync. Die HRV-Spanne folgt dem Ansatz von Plews et al. (2013), die übrigen Schwellen sind Faustwerte.</p></section>
    <section class="card"><h3>Auswertung der letzten 90 Tage</h3><ul class="pl-list">${ins.map(t => `<li>${t}</li>`).join('')}</ul></section>
  </div>`;
  $('#pl-feel').onclick = e => { const k = e.target.dataset.f; if (!k) return; FEEL[c.today] = FEEL[c.today] === k ? undefined : k; lsSet('garmin-plan-feel', FEEL); refresh(); };
}

function renderCharts() {
  charts.forEach(ch => ch.destroy()); charts = [];
  const c = CTX, pj = project(c, PLAN), n = c.dates.length;
  const labels = [...c.dates, ...pj.dates].map(dm), pastN = n;
  const nulls = k => Array(k).fill(null);
  $('#pl-charts').innerHTML = `
  <div class="grid" style="margin-top:12px">
    <div class="card"><h3>Belastung</h3><p class="sub">Tageslast (Garmin) mit akuter und chronischer Last. Rechts der Plan mit deinen gewählten Varianten.</p>
      <div class="legend"><span><i style="background:var(--s1)"></i>Tageslast</span><span><i class="line" style="background:var(--s2)"></i>Akut (7 T)</span><span><i class="line" style="background:var(--s6)"></i>Chronisch (28 T)</span><span>gestrichelt/hell = Plan</span></div>
      <div class="chart"><canvas id="pl-c1"></canvas></div></div>
    <div class="card"><h3>Belastungsverhältnis (ACWR)</h3><p class="sub">Günstiger Bereich 0,8–1,3 (grau hinterlegt), ab 1,5 steigt das Verletzungsrisiko.</p>
      <div class="legend"><span><i class="line" style="background:var(--s1)"></i>ACWR</span><span>gestrichelt = Plan</span></div>
      <div class="chart"><canvas id="pl-c2"></canvas></div></div>
    <div class="card"><h3>Wochenumfang Laufen</h3><p class="sub">Minuten pro Woche (Beginn Montag), rechts die zwei geplanten Wochen.</p>
      <div class="chart"><canvas id="pl-c3"></canvas></div></div>
    <div class="card"><h3>Intensitätsverteilung</h3><p class="sub">Anteil der Laufzeit nach Pulsbereich (bezogen auf die Schwellen-HF: locker &lt; 86 %, moderat 86–95 %, hart ≥ 95 %).</p><div id="pl-dist"></div></div>
  </div>`;

  Chart.defaults.color = css('--text-2'); Chart.defaults.borderColor = css('--grid');
  Chart.defaults.font.family = getComputedStyle(document.body).fontFamily; Chart.defaults.font.size = 11;
  const s1 = css('--s1'), s2 = css('--s2'), s6 = css('--s6'), grid = css('--grid');
  const base = { animation: false, maintainAspectRatio: false, interaction: { mode: 'index', intersect: false }, plugins: { legend: { display: false } },
    scales: { x: { grid: { display: false }, ticks: { maxRotation: 0, autoSkipPadding: 18 } }, y: { border: { display: false }, grid: { color: grid } } } };
  const planBand = { id: 'planBand', beforeDatasetsDraw(ch) {
    const { ctx: g, chartArea: a, scales: { x } } = ch, x0 = x.getPixelForValue(pastN - 0.5);
    g.save(); g.fillStyle = s1 + '12'; g.fillRect(x0, a.top, a.right - x0, a.bottom - a.top); g.fillStyle = css('--text-2'); g.font = '11px ' + getComputedStyle(document.body).fontFamily; g.fillText('Plan', x0 + 6, a.top + 12); g.restore(); } };

  // 1) Last
  charts.push(new Chart($('#pl-c1'), { type: 'bar', data: { labels, datasets: [
    { label: 'Tageslast', data: [...c.load, ...nulls(pj.dates.length)], backgroundColor: s1, borderRadius: 3, order: 3, grouped: false },
    { label: 'Tageslast (Plan)', data: [...nulls(n), ...pj.loads], backgroundColor: s1 + '66', borderColor: s1, borderWidth: 1, borderDash: [3, 3], borderRadius: 3, order: 3, grouped: false },
    { type: 'line', label: 'Akut (7 T)', data: [...c.ATL, ...nulls(pj.dates.length)], borderColor: s2, borderWidth: 2, pointRadius: 0, tension: .25, order: 1 },
    { type: 'line', label: 'Akut (Plan)', data: [...nulls(n - 1), c.ATL[n - 1], ...pj.ATL], borderColor: s2, borderDash: [5, 4], borderWidth: 2, pointRadius: 0, tension: .25, order: 1 },
    { type: 'line', label: 'Chronisch (28 T)', data: [...c.CTL, ...nulls(pj.dates.length)], borderColor: s6, borderWidth: 2, pointRadius: 0, tension: .25, order: 2 },
    { type: 'line', label: 'Chronisch (Plan)', data: [...nulls(n - 1), c.CTL[n - 1], ...pj.CTL], borderColor: s6, borderDash: [5, 4], borderWidth: 2, pointRadius: 0, tension: .25, order: 2 },
  ] }, options: { ...base, plugins: { legend: { display: false }, tooltip: { filter: it => it.raw != null, callbacks: { label: it => `${it.dataset.label}: ${fmt(it.raw)}` } } } }, plugins: [planBand] }));

  // 2) ACWR (die ersten 28 Tage sind durch den Startwert verzerrt und werden nicht gezeigt)
  const acwr = c.ATL.map((a, i) => i >= 28 && c.CTL[i] > 0 ? a / c.CTL[i] : null);
  const band = { id: 'band', beforeDatasetsDraw(ch) {
    const { ctx: g, chartArea: a, scales: { y, x } } = ch, y1 = y.getPixelForValue(1.3), y0 = y.getPixelForValue(0.8), y15 = y.getPixelForValue(1.5);
    g.save(); g.fillStyle = css('--text-2') + '1f'; g.fillRect(a.left, y1, a.right - a.left, y0 - y1);
    g.strokeStyle = css('--s8'); g.setLineDash([4, 4]); g.beginPath(); g.moveTo(a.left, y15); g.lineTo(a.right, y15); g.stroke(); g.setLineDash([]);
    g.fillStyle = css('--text-2'); g.font = '10px ' + getComputedStyle(document.body).fontFamily; g.fillText('1,5', a.right - 22, y15 - 3); g.restore(); } };
  charts.push(new Chart($('#pl-c2'), { type: 'line', data: { labels, datasets: [
    { label: 'ACWR', data: [...acwr, ...nulls(pj.dates.length)], borderColor: s1, borderWidth: 2, pointRadius: 0, tension: .25 },
    { label: 'ACWR (Plan)', data: [...nulls(n - 1), acwr[n - 1], ...pj.ACWR], borderColor: s1, borderDash: [5, 4], borderWidth: 2, pointRadius: 0, tension: .25 },
  ] }, options: { ...base, scales: { ...base.scales, y: { ...base.scales.y, min: 0, suggestedMax: 2, ticks: { callback: v => fmt(v, 1) } } },
    plugins: { legend: { display: false }, tooltip: { filter: it => it.raw != null, callbacks: { label: it => `${it.dataset.label}: ${fmt(it.raw, 2)}` } } } }, plugins: [planBand, band] }));

  // 3) Wochenumfang
  const past = c.weeks.filter(w => !w.partial && w.complete), tot = PLAN.weeks.map(weekTotals);
  charts.push(new Chart($('#pl-c3'), { type: 'bar', data: { labels: [...past.map(w => dm(w.key)), ...PLAN.weeks.map((w, i) => 'Plan ' + (i + 1))],
    datasets: [{ label: 'Laufminuten', data: [...past.map(w => Math.round(w.min)), ...tot.map(t => t.min)],
      backgroundColor: ctx2 => ctx2.dataIndex >= past.length ? s1 + '66' : s1, borderColor: s1, borderWidth: ctx2 => ctx2.dataIndex >= past.length ? 1 : 0, borderDash: ctx2 => ctx2.dataIndex >= past.length ? [3, 3] : [], borderRadius: 4 }] },
    options: { ...base, scales: { ...base.scales, x: { ...base.scales.x, ticks: { autoSkip: false, maxRotation: 0, font: { size: 10 } } } }, plugins: { legend: { display: false }, tooltip: { callbacks: { label: it => { const w = it.dataIndex < past.length ? past[it.dataIndex] : null, km = w ? w.km : tot[it.dataIndex - past.length].km; return `${fmt(it.raw)} min · ${fmt(km, 1)} km`; } } } } } }));

  // 4) Verteilung (HTML-Balken, Werte als Text)
  const planBands = [0, 1, 2].map(i => sum(tot.map(t => t.bands[i]))), ps = sum(planBands) || 1, pp = planBands.map(x => x / ps * 100);
  const row = (name, d, sub) => d ? `<div class="drow"><div class="dn">${name}<small>${sub}</small></div><div class="dbar">${d.map((v, i) => `<i style="width:${v}%;background:var(--z${[1, 3, 5][i]})"></i>`).join('')}</div>
      <div class="dv">${['locker', 'moderat', 'hart'].map((l, i) => `<span><b>${fmt(d[i])} %</b> ${l}</span>`).join('')}</div></div>` : `<div class="meta">${name}: keine Pulsdaten.</div>`;
  $('#pl-dist').innerHTML = row('Letzte 90 Tage', c.dist, `${fmt(c.distH, 1)} h Laufzeit`) + row('Plan (2 Wochen)', pp, `${fmt(ps)} min`) +
    `<div class="drow"><div class="dn">Ziel<small>Seiler 2010</small></div><div class="dbar"><i style="width:80%;background:var(--z1)"></i><i style="width:5%;background:var(--z3)"></i><i style="width:15%;background:var(--z5)"></i></div><div class="dv"><span><b>≈ 80 %</b> locker</span><span><b>≤ 10 %</b> moderat</span><span><b>≈ 10–20 %</b> hart</span></div></div>`;
}

function dayHtml(d) {
  const sel = CHOSEN[d.date] === 'B' ? 'B' : 'A';
  const card = (o, key) => {
    const s = d.opts[key], who = key === 'A' ? 'Gute Tagesform' : 'Mäßige Tagesform';
    return `<div class="opt k-${s.kind} ${sel === key ? 'on' : ''}" data-d="${d.date}" data-o="${key}" role="button" tabindex="0" aria-pressed="${sel === key}">
      <div class="oh"><span class="ob">${key}</span><span class="ow">${who}</span><span class="ok">${sel === key ? '✓ gewählt' : ''}</span></div>
      <h4><span class="kl">${esc(s.label)}</span> ${esc(s.title)}</h4>
      ${s.minutes ? `<div class="om"><span>${s.minutes} min</span><span>≈ ${fmt(s.km, 1)} km</span><span>Last ≈ ${fmt(s.load)}</span></div>` : ''}
      <ul>${s.lines.map(l => `<li>${esc(l)}</li>`).join('')}</ul>
      ${s.targets.length ? `<div class="ot">${s.targets.map(t => `<span>${esc(t)}</span>`).join('')}</div>` : ''}
      ${s.kind === 'rest' ? '' : `<p class="op">${esc(s.purpose)}</p>`}
      <details><summary>Warum?</summary><p>${esc(s.evidence)}</p></details></div>`;
  };
  return `<div class="pl-day"><div class="pl-date"><b>${WD[d.wd]}</b> ${dm(d.date)}<span>${d.role ? 'Lauftag' : 'frei'}</span></div>${card(d.opts.A, 'A')}${card(d.opts.B, 'B')}</div>`;
}
function renderPlan() {
  const html = PLAN.weeks.map((w, wi) => {
    const t = weekTotals(w), [kn, kd] = KIND[w.kind], dn = w.days.filter(d => d.role).length;
    return `<section class="pl-week"><div class="pl-wh"><div><h3>Woche ${wi + 1} · ${dm(w.days[0].date)}–${dm(w.days[6].date)}<span class="kindtag">${kn}</span></h3><p class="meta">${kd}</p></div>
      <div class="pl-wt"><span><b>${t.min}</b> min</span><span><b>${fmt(t.km, 1)}</b> km</span><span>Last ≈ <b>${fmt(t.load)}</b></span><span><b>${dn}</b> Läufe</span><span>Ziel ≈ ${fmt(w.target)} min</span></div></div>
      ${w.days.map(d => dayHtml(d)).join('')}</section>`;
  }).join('');
  $('#pl-plan').innerHTML = `<h2>Plan für die nächsten 2 Wochen</h2>
    <p class="meta" style="margin:-6px 0 12px">Pro Tag zwei Varianten. Tippe auf die Karte, die du laufen willst (Standard: A). Belastungs- und Wochen-Diagramme passen sich deiner Auswahl an. Entscheide morgens nach der Tagesform-Ampel: <b>grün → A</b>, <b>gelb → B</b>, <b>rot → Ruhe</b> oder 20–30 min locker.</p>${html}`;
  $('#pl-plan').onclick = e => {
    if (e.target.closest('details')) return;
    const o = e.target.closest('.opt'); if (!o) return;
    CHOSEN[o.dataset.d] = o.dataset.o; lsSet('garmin-plan-chosen', CHOSEN); refresh(true);
  };
  $('#pl-plan').onkeydown = e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.classList.contains('opt')) { e.preventDefault(); e.target.click(); } };
}

const ZONES = [   // Name, %LTHR von/bis, Tempo-Anteil schnell/langsam, Einsatz
  ['Regeneration', .70, .78, .74, .64, 'Erholungsläufe'], ['Locker / Dauerlauf', .78, .86, .86, .74, 'Basis, langer Lauf'], ['Steady / moderat', .86, .95, .95, .87, 'Steady-Finish, Fahrtspiel (sparsam)'],
  ['Schwelle', .95, 1.00, 1.01, .96, 'Tempo, Cruise-Intervalle'], ['VO2max-Intervall', 1.00, 1.06, 1.10, 1.05, 'Intervalle 3–5 min']];
function renderRefs() {
  const c = CTX;
  $('#pl-refs').innerHTML = `
  <h2>Trainingsbereiche</h2>
  <div class="table-wrap"><table><thead><tr><th class="l">Bereich</th><th>% Schwellen-HF</th><th>Puls</th><th>Pace (Schwelle ${pm(1000 / c.vlt / 60)})</th><th class="l">Einsatz</th></tr></thead><tbody>
    ${ZONES.map(z => `<tr><td class="l">${z[0]}</td><td>${z[1] * 100}–${z[2] * 100} %</td><td>${Math.round(z[1] * c.lthr)}–${Math.round(z[2] * c.lthr)} bpm</td><td>${pm(c.paceAt(z[3]))}–${pm(c.paceAt(z[4]))} /km</td><td class="l">${z[5]}</td></tr>`).join('')}</tbody></table></div>
  <p class="meta">Zonen nach dem Schema von Friel (Anteile der Schwellen-HF, Pace als Anteil der Schwellengeschwindigkeit). Pace ist eine Orientierung. Bei Hitze, Müdigkeit und auf dem Laufband gilt zuerst der Puls. Intervalle: Der Puls hinkt dem Tempo um etwa 2 min hinterher.</p>
  <details class="pl-src"><summary>Methodik, Quellen und Grenzen</summary>
    <h4>So entsteht der Plan</h4>
    <ul>
      <li><b>Belastung:</b> Die tägliche Last stammt von Garmin (EPOC-basiert, alle Aktivitäten). Daraus entstehen gleitende Mittel (akut 7 Tage, chronisch 28 Tage); ihr Verhältnis ist der ACWR. Der Plan hält ihn in der Projektion möglichst zwischen 0,8 und 1,3.</li>
      <li><b>Entlastung:</b> Nach 3 Aufbauwochen, bei erhöhtem ACWR oder roter Tagesform folgt eine Woche mit etwa −25 % Umfang. Die Intensität bleibt, nur das Volumen sinkt (Mujika &amp; Padilla 2003).</li>
      <li><b>Verteilung:</b> ca. 80 % locker, höchstens 2 harte Einheiten pro Woche mit mindestens 48 h Abstand, vor dem langen Lauf keine Intervalle.</li>
      <li><b>Zonen:</b> Puls und Pace richten sich nach der von Garmin geschätzten Laktatschwelle (Schwellen-HF und Schwellentempo), nicht nach HFmax. Locker &lt; 86 % der Schwellen-HF, Schwelle 95–100 %, VO2max-Intervalle 100–106 %. Beides lässt sich oben manuell überschreiben, z. B. nach einem Test oder Wettkampf.</li>
      <li><b>Tagesform:</b> HRV-Spanne, Ruhepuls, Schlaf, Garmin-Bereitschaft, ACWR und dein Gefühl.</li>
    </ul>
    <h4>Quellen</h4>
    <ul class="refs">
      <li>Seiler S. (2010): What is best practice for training intensity and duration distribution in endurance athletes? Int J Sports Physiol Perform 5:276–291.</li>
      <li>Stöggl T, Sperlich B. (2014): Polarized training has greater impact on key endurance variables than threshold, high intensity, or high volume training. Front Physiol 5:33.</li>
      <li>Helgerud J et al. (2007): Aerobic high-intensity intervals improve VO2max more than moderate training. Med Sci Sports Exerc 39:665–671.</li>
      <li>Billat LV. (2001): Interval training for performance: a scientific and empirical practice. Sports Med 31:13–31.</li>
      <li>Friel J. (2016): The Triathlete's Training Bible, 4. Aufl., VeloPress (Pulszonen relativ zur Laktatschwellen-HF).</li>
      <li>Daniels J. (2013): Daniels' Running Formula, 3. Aufl., Human Kinetics.</li>
      <li>Gabbett TJ. (2016): The training-injury prevention paradox: should athletes be training smarter and harder? Br J Sports Med 50:273–280.</li>
      <li>Banister EW et al. (1975): A systems model of training for athletic performance. Aust J Sports Med 7:57–61.</li>
      <li>Mujika I, Padilla S. (2003): Scientific bases for precompetition tapering strategies. Med Sci Sports Exerc 35:1182–1187.</li>
      <li>Plews DJ et al. (2013): Training adaptation and heart rate variability in elite endurance athletes: opening the door to effective monitoring. Sports Med 43:773–781.</li>
      <li>Saw AE, Main LC, Gastin PB. (2016): Monitoring the athlete training response: subjective self-reported measures trump commonly used objective measures. Br J Sports Med 50:281–291.</li>
    </ul>
    <h4>Grenzen</h4>
    <ul>
      <li>Das ist eine Planungshilfe und kein medizinischer Rat. Bei Schmerzen, Krankheit oder Unwohlsein: pausieren.</li>
      <li>Garmin-Werte (Last, VO2max, Bereitschaft, HRV) sind Schätzungen. Die Last von Aktivitäten, die nicht gelaufen werden, fließt in die Analyse ein; im Plan wird nur Laufen berücksichtigt.</li>
      <li>Der ACWR ist ein grobes Maß und wird fachlich diskutiert (z. B. Impellizzeri et al. 2020). Hier dient er nur als Leitplanke neben Tagesform und Gefühl.</li>
      <li>Mit nur 90 Tagen Daten sind Basiswerte (Startwert der Last, HRV-Spanne) ungenauer. Garmin schätzt die Laktatschwelle aus deinen Läufen (keine Labormessung). Das Schwellentempo ist zusätzlich mit deinen eigenen Läufen abgeglichen. Nach einem Wettkampf oder Test solltest du Schwellen-HF und -Pace manuell setzen.</li>
    </ul>
  </details>`;
}

function syncSettings() {
  const s2 = SET.sched[1] || { from: '', days: [] };
  $('#pl-d1').querySelectorAll('button').forEach(b => b.classList.toggle('on', SET.sched[0].days.includes(+b.dataset.d)));
  $('#pl-d2').querySelectorAll('button').forEach(b => b.classList.toggle('on', !!s2.from && s2.days.includes(+b.dataset.d)));
  $('#pl-from2').value = s2.from || '';
  $('#pl-t5').value = SET.goals.t5 || ''; $('#pl-t10').value = SET.goals.t10 || ''; $('#pl-gd').value = SET.goals.date || '';
  $('#pl-lthr').value = SET.lthr || ''; $('#pl-lthr').placeholder = CTX.lthrAuto;
  $('#pl-ltpace').value = SET.ltpace || ''; $('#pl-ltpace').placeholder = pm(1000 / CTX.vltAuto / 60);
  $('#pl-auto').textContent = `Auto (Garmin): ${CTX.lthrAuto} bpm, ${pm(1000 / CTX.vltAuto / 60)} /km`;
}

function refresh(light) {
  if (root.hidden) return;
  if (!light) { CTX = analyze(); PLAN = buildPlan(CTX); }
  if (!light) renderTop();
  renderCharts(); renderPlan(); renderRefs(); syncSettings();
}

const save = () => { lsSet('garmin-plan-settings', SET); refresh(); };
const toggleDay = (list, d) => { const i = list.indexOf(d); if (i >= 0) { if (list.length > 1) list.splice(i, 1); } else list.push(d); list.sort((a, b) => a - b); };
$('#pl-d1').onclick = e => { const d = e.target.dataset.d; if (d == null) return; toggleDay(SET.sched[0].days, +d); save(); };
$('#pl-d2').onclick = e => { const d = e.target.dataset.d; if (d == null) return; SET.sched[1] ||= { from: '', days: [...SET.sched[0].days] }; toggleDay(SET.sched[1].days, +d); save(); };
$('#pl-from2').onchange = e => { SET.sched[1] ||= { from: '', days: [...SET.sched[0].days] }; SET.sched[1].from = e.target.value; save(); };
$('#pl-t5').onchange = e => { SET.goals.t5 = parseSec(e.target.value) ? e.target.value.trim() : ''; save(); };
$('#pl-t10').onchange = e => { SET.goals.t10 = parseSec(e.target.value) ? e.target.value.trim() : ''; save(); };
$('#pl-gd').onchange = e => { SET.goals.date = e.target.value; save(); };
$('#pl-lthr').onchange = e => { SET.lthr = e.target.value; lsSet('garmin-plan-settings', SET); refresh(); };
$('#pl-ltpace').onchange = e => { SET.ltpace = parsePace(e.target.value) ? e.target.value.trim() : ''; lsSet('garmin-plan-settings', SET); refresh(); };
$('#pl-reset').onclick = () => { SET = DEFAULTS(); lsSet('garmin-plan-settings', SET); refresh(); };
window.addEventListener('garmin-tab', e => { if (e.detail === 'plan') refresh(); });
window.addEventListener('garmin-theme', () => { if (!root.hidden) refresh(); });
})();

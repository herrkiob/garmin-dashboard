// Entschlüsselt die veröffentlichten Daten (data.enc, act/*.enc) im Browser. Wird nur aktiv, wenn data.js fehlt (also auf dem Git-Host).
// Format je Datei: iv(12) | AES-256-GCM-Chiffretext | tag(16). Schlüssel: PBKDF2-SHA256(Passwort, salt, iter) aus kdf.json.
(() => {
if (window.GARMIN_DATA) return;   // lokal: data.js ist da, nichts zu tun

const DB = 'garmin-secure', STORE = 'k', KEY_ID = 'key';
const hex = s => Uint8Array.from(s.match(/../g).map(h => parseInt(h, 16)));
const idb = () => new Promise((res, rej) => { const r = indexedDB.open(DB, 1); r.onupgradeneeded = () => r.result.createObjectStore(STORE); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const idbGet = async () => { try { const db = await idb(); return await new Promise((res, rej) => { const q = db.transaction(STORE).objectStore(STORE).get(KEY_ID); q.onsuccess = () => res(q.result || null); q.onerror = () => rej(q.error); }); } catch (e) { return null; } };
const idbSet = async k => { try { const db = await idb(); await new Promise((res, rej) => { const t = db.transaction(STORE, 'readwrite'); t.objectStore(STORE).put(k, KEY_ID); t.oncomplete = res; t.onerror = () => rej(t.error); }); } catch (e) {} };
const idbClear = async () => { try { const db = await idb(); await new Promise(res => { const t = db.transaction(STORE, 'readwrite'); t.objectStore(STORE).clear(); t.oncomplete = res; t.onerror = res; }); } catch (e) {} };

let KEY = null;
async function deriveKey(pw) {
  const kdf = await (await fetch('kdf.json', { cache: 'no-store' })).json();
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveKey']);
  // nicht exportierbar: das Skript (und fremde Skripte) kann den Schlüssel nicht auslesen, nur benutzen
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: hex(kdf.salt), iterations: kdf.iter }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
}
async function decrypt(url, key) {
  const r = await fetch(url, { cache: 'no-store' });
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  const buf = new Uint8Array(await r.arrayBuffer());
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: buf.slice(0, 12) }, key, buf.slice(12)));
}
const run = text => new Promise(res => { const s = document.createElement('script'); s.textContent = text; document.head.appendChild(s); s.remove(); res(); });

// Wird von activities.js beim Auswählen einer Aktivität aufgerufen
window.GARMIN_SECURE = {
  async loadAct(id) {
    const name = (window.GARMIN_ACT_FILES || {})[id];
    if (!name) throw new Error('Aktivität nicht veröffentlicht');
    await run(await decrypt(`act/${name}.enc`, KEY));
  },
  async forget() { await idbClear(); location.reload(); },
};

async function startApp() {
  // zurückgestellte Skripte in Dokumentreihenfolge ausführen (index.html markiert sie mit type="text/deferred")
  for (const old of [...document.querySelectorAll('script[type="text/deferred"]')]) {
    const s = document.createElement('script');
    if (old.src) { s.src = old.getAttribute('src'); await new Promise((res, rej) => { s.onload = res; s.onerror = () => rej(new Error(old.src)); document.head.appendChild(s); }); }
    else { s.textContent = old.textContent; document.head.appendChild(s); }
    old.remove();
  }
}

async function unlock(key) {
  const text = await decrypt('data.enc', key);   // schlägt bei falschem Passwort fehl (GCM-Tag)
  KEY = key;
  await run(text);
  await startApp();
}

// ---- Eingabemaske
const css = `
#sx{position:fixed;inset:0;display:grid;place-items:center;background:var(--bg);z-index:100;padding:16px}
#sx form{width:min(360px,100%);background:var(--surface);border:1px solid var(--border);border-radius:14px;padding:20px;display:grid;gap:12px}
#sx h1{margin:0;font-size:18px} #sx p{margin:0;color:var(--text-2);font-size:12.5px}
#sx input[type=password]{font:inherit;font-size:16px;padding:10px 12px;border-radius:8px;border:1px solid var(--border);background:var(--bg);color:var(--text);width:100%}
#sx button{font:inherit;font-weight:650;padding:10px;border-radius:8px;border:0;background:var(--s1);color:#fff;cursor:pointer}
#sx button:disabled{opacity:.6;cursor:wait}
#sx label{display:flex;gap:8px;align-items:center;font-size:12.5px;color:var(--text-2)}
#sx .err{color:var(--bad);min-height:1.2em}
#sx-out{position:fixed;right:10px;bottom:10px;z-index:50;font:inherit;font-size:11.5px;padding:4px 10px;border-radius:999px;border:1px solid var(--border);background:var(--surface);color:var(--text-2);cursor:pointer;opacity:.8}`;
const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

function mask() {
  const el = document.createElement('div'); el.id = 'sx';
  el.innerHTML = `<form autocomplete="on"><h1>Garmin Auswertung</h1><p>Die Daten sind verschlüsselt. Gib das Passwort ein, sie werden nur in diesem Browser entschlüsselt.</p>
    <input type="text" name="username" value="garmin" autocomplete="username" hidden>
    <input type="password" name="password" placeholder="Passwort" autocomplete="current-password" required autofocus>
    <label><input type="checkbox" id="sx-keep"> Auf diesem Gerät angemeldet bleiben</label>
    <div class="err" role="alert"></div><button type="submit">Entsperren</button></form>`;
  document.body.appendChild(el);
  const f = el.querySelector('form'), err = el.querySelector('.err'), btn = el.querySelector('button');
  f.onsubmit = async e => {
    e.preventDefault(); btn.disabled = true; err.textContent = '';
    try {
      const key = await deriveKey(f.password.value);
      await unlock(key);
      if (el.querySelector('#sx-keep').checked) await idbSet(key);
      el.remove(); addLogout();
    } catch (ex) {
      err.textContent = ex instanceof DOMException ? 'Falsches Passwort.' : 'Laden fehlgeschlagen: ' + ex.message;
      btn.disabled = false;
    }
  };
  return el;
}
function addLogout() {
  const b = document.createElement('button'); b.id = 'sx-out'; b.textContent = 'Sperren';
  b.title = 'Gespeicherten Schlüssel dieses Geräts löschen'; b.onclick = () => window.GARMIN_SECURE.forget();
  document.body.appendChild(b);
}

async function boot() {
  if (!crypto.subtle) { document.body.innerHTML = '<p style="padding:24px">Entschlüsselung braucht eine sichere Verbindung (https).</p>'; return; }
  const saved = await idbGet();
  if (saved) { try { await unlock(saved); addLogout(); return; } catch (e) { await idbClear(); } }   // Passwort/Salt geändert -> neu fragen
  mask();
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();

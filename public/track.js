// Public tracking page: no account, reads exactly one document (tracks/{token}).
// Security notes:
//  - The token lives in the URL fragment (#t=...), never sent to servers or in Referer.
//  - Only fixed strings and numbers are rendered, always through textContent (no innerHTML).
//  - On any error, expiry, ending or stale data the position is removed from the screen and memory.
//  - Firestore uses its default in-memory cache only (nothing persisted on the device).
import { firebaseConfig } from './firebase-config.js';
import { parseFragment, viewState, STRINGS, STALE_MS } from './tracking.js';

const V = '10.12.2';
const LEAFLET = {
  css: ['https://unpkg.com/leaflet@1.9.4/dist/leaflet.css', 'sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY='],
  js: ['https://unpkg.com/leaflet@1.9.4/dist/leaflet.js', 'sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo='],
};
const $ = id => document.getElementById(id);
const frag = parseFragment(location.hash);
const nav = (navigator.language || '').slice(0, 2);
let lang = frag.lang || (['he', 'ar', 'en'].includes(nav) ? nav : 'he');
let lastDoc = null, lastErr = null, unsub = null, map = null, marker = null, circle = null, leaflet = null;

const S = k => (STRINGS[lang] || STRINGS.en)[k];
const ORDER = { waiting: 0, assigned: 1, onway: 2 };

function loadLeaflet() {
  if (leaflet) return leaflet;
  leaflet = new Promise((ok, no) => {
    const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = LEAFLET.css[0]; l.integrity = LEAFLET.css[1]; l.crossOrigin = 'anonymous'; l.referrerPolicy = 'no-referrer'; document.head.appendChild(l);
    const s = document.createElement('script'); s.src = LEAFLET.js[0]; s.integrity = LEAFLET.js[1]; s.crossOrigin = 'anonymous'; s.referrerPolicy = 'no-referrer'; s.onload = ok; s.onerror = no; document.head.appendChild(s);
  });
  return leaflet;
}

function clearPosition() {
  if (marker) { marker.remove(); marker = null; }
  if (circle) { circle.remove(); circle = null; }
  $('map').hidden = true;
}

async function showPosition(pos) {
  try { await loadLeaflet(); } catch (e) { return; } // map is optional; status text still works
  const L = window.L, ll = [pos.lat, pos.lng];
  $('map').hidden = false;
  if (!map) {
    map = L.map('map', { zoomControl: true, attributionControl: true }).setView(ll, 14);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 17, attribution: '© OpenStreetMap', referrerPolicy: 'strict-origin' }).addTo(map);
    // OSM's tile policy asks web pages for a valid Referer: only the origin is sent (never the path or the #token).
  }
  if (!circle) circle = L.circle(ll, { radius: 200, color: '#477500', weight: 1, fillColor: '#A3FF12', fillOpacity: 0.25 }).addTo(map);
  if (!marker) marker = L.circleMarker(ll, { radius: 7, color: '#101c10', weight: 2, fillColor: '#A3FF12', fillOpacity: 1 }).addTo(map);
  circle.setLatLng(ll); marker.setLatLng(ll); map.panTo(ll);
  setTimeout(() => map.invalidateSize(), 0);
}

function render() {
  document.documentElement.lang = lang; document.documentElement.dir = lang === 'en' ? 'ltr' : 'rtl';
  document.title = 'Dakka · ' + S('title');
  document.querySelectorAll('[data-lang]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.lang === lang)));
  $('title').textContent = S('title');
  $('privacy').textContent = S('privacy');
  const now = Date.now();
  const v = frag.token ? (lastDoc || lastErr ? viewState(lastDoc, now, lastErr) : { kind: 'loading', pos: null }) : { kind: 'unavailable', pos: null };
  if (v.kind === 'unavailable' || v.kind === 'ended') stop(); // nothing more to receive
  const text = { loading: S('loading'), unavailable: S('unavailable'), ended: S('ended'), waiting: S('waiting'), assigned: S('assigned'), onway: S('onway') }[v.kind];
  $('state').textContent = text;
  $('hint').textContent = v.kind === 'unavailable' ? S('unavailableHint') : v.kind === 'ended' ? S('endedHint')
    : v.kind === 'onway' ? (v.pos ? S('approx') : (v.stale ? S('stalePos') : S('noPos'))) : '';
  const step = ORDER[v.kind];
  document.querySelectorAll('.steps span').forEach((el, i) => el.classList.toggle('on', step != null && i <= step));
  const meta = [];
  if (v.pos) { const m = Math.max(0, Math.round((now - v.posAt) / 60000)); meta.push(m < 1 ? S('updatedNow') : S('updated').replace('{n}', String(m))); }
  if (lastDoc && step != null && Number.isFinite(lastDoc.expiresAt)) meta.push(S('expires').replace('{t}', new Date(lastDoc.expiresAt).toLocaleTimeString(lang === 'en' ? 'en-GB' : lang, { hour: '2-digit', minute: '2-digit' })));
  $('meta').textContent = meta.join(' · ');
  if (v.pos) showPosition(v.pos); else clearPosition();
}

function stop() {
  if (unsub) { unsub(); unsub = null; }
  if (lastDoc) lastDoc = { status: lastDoc.status, expiresAt: lastDoc.expiresAt, pos: null, posAt: null }; // drop the position from memory
}

document.querySelectorAll('[data-lang]').forEach(b => b.addEventListener('click', () => { lang = b.dataset.lang; render(); }));
// Local timer: re-evaluates expiry and staleness even when no update arrives.
setInterval(render, Math.min(15000, STALE_MS));

(async () => {
  render();
  if (!frag.token) return;
  try {
    const { initializeApp } = await import(`https://www.gstatic.com/firebasejs/${V}/firebase-app.js`);
    const fs = await import(`https://www.gstatic.com/firebasejs/${V}/firebase-firestore.js`);
    const local = ['localhost', '127.0.0.1'].includes(location.hostname);
    const app = initializeApp(local ? { ...firebaseConfig, projectId: 'demo-dakka', apiKey: 'demo-key' } : firebaseConfig, 'track');
    const db = fs.getFirestore(app);
    if (local) fs.connectFirestoreEmulator(db, '127.0.0.1', 8080);
    unsub = fs.onSnapshot(fs.doc(db, 'tracks', frag.token),
      s => { lastErr = null; lastDoc = s.exists() ? s.data() : null; if (!s.exists()) lastErr = { code: 'not-found' }; render(); },
      e => { lastErr = { code: e.code }; lastDoc = null; unsub = null; render(); });
  } catch (e) { lastErr = { code: 'unavailable' }; lastDoc = null; render(); }
})();

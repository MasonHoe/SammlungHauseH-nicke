// Sammlung – PWA-Oberfläche (Vanilla JS, kein Build-Schritt)
import { scan } from '/scan.js';

const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const view = $('#view'), tabbar = $('#tabbar'), fab = $('#fab'), dlg = $('#dlg'), form = $('#dlg-form');

// ---------- Icons ----------
const DOT = (x, y) => `<circle cx="${x}" cy="${y}" r=".7" fill="currentColor"/>`;
const ICON = {
  disc: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.5"/><path d="M12 6a6 6 0 0 0-6 6"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l8-8M16 7l2.5 2.5M13.5 9.5l2 2"/>',
  dice: `<rect x="4" y="4" width="16" height="16" rx="3"/>${DOT(8.5, 8.5)}${DOT(15.5, 8.5)}${DOT(12, 12)}${DOT(8.5, 15.5)}${DOT(15.5, 15.5)}`,
  figure: `<rect x="6" y="3" width="12" height="10" rx="3.5"/><path d="M9.5 13v2.5h5V13M9.5 15.5L8.5 21h7l-1-5.5"/>${DOT(10, 8)}${DOT(14, 8)}`,
  book: '<path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z"/><path d="M5 17a3 3 0 0 1 3-3h11"/>',
  film: '<rect x="4" y="5" width="16" height="14" rx="2"/><path d="M8 5v14M16 5v14M4 9.5h4M4 14.5h4M16 9.5h4M16 14.5h4"/>',
  gamepad: `<rect x="3" y="7" width="18" height="10" rx="5"/><path d="M8 10v4M6 12h4"/>${DOT(15.5, 11)}${DOT(17.5, 13.5)}`,
  cards: '<rect x="4" y="7" width="10" height="13" rx="2"/><path d="M9 7V5.2a1 1 0 0 1 1.2-1l7.6 1.7a1 1 0 0 1 .8 1.2l-2.3 10a1 1 0 0 1-1.2.8L14 17.6"/>',
  bricks: '<rect x="4" y="9" width="16" height="10" rx="1.5"/><path d="M7 9V6.5h3.5V9M13.5 9V6.5H17V9"/>',
  box: '<path d="M4 8l8-4 8 4v8l-8 4-8-4z"/><path d="M4 8l8 4 8-4M12 12v8"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4 4"/>',
  back: '<path d="M14 6l-6 6 6 6"/>',
  chev: '<path d="M10 6l6 6-6 6"/>',
  camera: '<path d="M4 8.5h3l1.5-2.5h7L17 8.5h3v10H4z"/><circle cx="12" cy="13" r="3"/>',
  up: '<path d="M6 14l6-6 6 6"/>',
  down: '<path d="M6 10l6 6 6-6"/>',
  trash: '<path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12"/>',
  scan: '<path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2"/><path d="M8 8.5v7M11 8.5v7M13.5 8.5v7M16 8.5v7"/>',
  plus: '<path d="M12 6v12M6 12h12"/>'
};
const CAT_ICONS = ['disc', 'key', 'dice', 'figure', 'book', 'film', 'gamepad', 'cards', 'bricks', 'box'];
const icon = name => `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${(ICON[name] || ICON.box)}</svg>`;

// ---------- Zustand ----------
const CACHE_KEY = 'sammlung-data';
const S = { cats: [], items: [], at: null, offline: false, me: null };
const V = {}; // Ansicht je Kategorie: Suche, Reiter, Filter, Sortierung
let homeQuery = '';

function setData(d) {
  S.cats = d.categories || [];
  S.items = d.items || [];
  S.at = d.at || null;
  hayCache = new WeakMap();
}
function saveCache() {
  try { localStorage.setItem(CACHE_KEY, JSON.stringify({ categories: S.cats, items: S.items, at: S.at })); } catch { /* voll: egal */ }
}
function loadCache() {
  try { const d = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null'); if (d) setData(d); return !!d; } catch { return false; }
}

async function api(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch('/api' + path, {
      method, credentials: 'same-origin',
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined
    });
  } catch {
    const err = new Error('Keine Verbindung – Ändern geht nur online');
    err.offline = true;
    throw err;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || 'Fehler');
    err.status = res.status;
    if (res.status === 401 && S.me && S.me.authed) { S.me.authed = false; render(); }
    throw err;
  }
  return data;
}

async function refresh() {
  try {
    setData(await api('/data'));
    S.offline = false;
    saveCache();
  } catch (e) {
    if (e.offline) S.offline = true; else throw e;
  }
}

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  // Als Popover liegt der Hinweis auch über einem offenen Dialog
  if (t.showPopover) { try { t.hidePopover(); } catch { /* war zu */ } try { t.showPopover(); } catch { /* egal */ } }
  t.classList.add('on');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => {
    t.classList.remove('on');
    if (t.hidePopover) { try { t.hidePopover(); } catch { /* war zu */ } }
  }, 3200);
}

// ---------- Helfer ----------
const norm = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss');
const catOf = it => S.cats.find(c => c.id === it.category_id);
const mainField = c => c.fields.find(f => f.main);
const byTitle = (a, b) => a.title.localeCompare(b.title, 'de', { numeric: true, sensitivity: 'base' });
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const fmtNum = n => String(n).replace('.', ',');

let hayCache = new WeakMap();
function hay(it) {
  let h = hayCache.get(it);
  if (!h) {
    const c = catOf(it);
    h = norm([it.title, it.note, it.barcode, c ? c.name : '', ...Object.values(it.data || {}).filter(v => v !== true)].join(' '));
    hayCache.set(it, h);
  }
  return h;
}
const tokens = q => norm(q).split(/\s+/).filter(Boolean);
const matches = (it, toks) => { const h = hay(it); return toks.every(t => h.includes(t)); };

function fieldText(f, v) {
  if (v === undefined || v === null || v === '' || f.type === 'check') return '';
  if (f.type === 'number') return v >= 1000 && v <= 2100 ? String(v) : `${f.label}: ${fmtNum(v)}`;
  return String(v);
}

function rowHtml(it, { showCat = false, hideMain = false, action = '' } = {}) {
  const c = catOf(it);
  const parts = showCat ? [c.name] : [];
  for (const f of c.fields) {
    if (hideMain && f.main) continue;
    const t = fieldText(f, it.data[f.key]);
    if (t) parts.push(t);
  }
  const badges = [];
  if (it.qty > 1) badges.push(`<span class="badge">×${it.qty}</span>`);
  for (const f of c.fields) if (f.type === 'check' && it.data[f.key]) badges.push(`<span class="badge ok">${esc(f.label)}</span>`);
  if (it.status === 'wish' && !action) badges.push('<span class="badge warn">Wunsch</span>');
  const thumb = it.photo_v
    ? `<img loading="lazy" alt="" src="/img/${it.id}/${it.photo_v}/thumb.jpg">`
    : icon(c.icon);
  return `<div class="row" role="button" tabindex="0" data-item="${it.id}">
    <span class="thumb">${thumb}</span>
    <span class="grow"><span class="t">${esc(it.title)}</span>${parts.length ? `<span class="meta">${esc(parts.join(' · '))}</span>` : ''}</span>
    <span class="badges">${badges.join('')}${action}</span>
  </div>`;
}

function bindRows(root) {
  root.onclick = e => {
    const buy = e.target.closest('[data-buy]');
    if (buy) { e.stopPropagation(); return markBought(+buy.dataset.buy); }
    const row = e.target.closest('[data-item]');
    if (row) itemDialog({ item: S.items.find(i => i.id === +row.dataset.item) });
  };
  root.onkeydown = e => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[data-item]')) { e.preventDefault(); e.target.click(); }
  };
}

const offlineBanner = () => (S.offline
  ? `<div class="banner offline">Offline – du siehst den Stand vom ${S.at ? new Date(S.at).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : 'letzten Mal'}. Ändern geht erst wieder mit Netz.</div>`
  : '');

const searchBox = (value, placeholder) => `<div class="search">
    ${icon('search')}
    <input type="search" id="q" value="${esc(value)}" placeholder="${esc(placeholder)}" autocomplete="off" autocapitalize="off" enterkeyhint="search" aria-label="Suchen">
    <button type="button" class="clear" id="q-clear" aria-label="Suche leeren" ${value ? '' : 'hidden'}>×</button>
    <button type="button" class="scanbtn" id="q-scan" aria-label="Barcode scannen">${icon('scan')}</button>
  </div>`;

function bindSearch(onChange, cat = null) {
  const q = $('#q'), clear = $('#q-clear');
  q.oninput = () => { clear.hidden = !q.value; onChange(q.value); };
  clear.onclick = () => { q.value = ''; clear.hidden = true; onChange(''); q.focus(); };
  $('#q-scan').onclick = () => scanFlow(cat);
}

// ---------- Online-Vorschläge ----------
const hasLookup = () => S.cats.some(c => c.lookup);
const barcodeVariants = code => (code.length === 12 ? [code, '0' + code] : code.length === 13 && code[0] === '0' ? [code, code.slice(1)] : [code]);

// MusicBrainz und die Produktdatenbank fragt der Browser selbst ab (der Server liefert nur die Adresse):
// Beide begrenzen pro IP, und der Server teilt sich seine mit vielen anderen.
const TASK_URLS = ['https://musicbrainz.org/ws/2/', 'https://api.upcitemdb.com/prod/trial/lookup?'];
async function taskGet(t) {
  if (!TASK_URLS.some(u => t.url.startsWith(u))) throw new Error('Unerwartete Adresse');
  for (let i = 0; i < (t.kind === 'upc' ? 1 : 4); i++) {
    const res = await fetch(t.url, { headers: { Accept: 'application/json' } });
    if (res.ok) return res.json();
    if (t.kind === 'upc' && (res.status === 404 || res.status === 400)) return { items: [] }; // unbekannter Code
    if (res.status !== 503) break;
    await new Promise(r => setTimeout(r, 1200));
  }
  throw new Error('Quelle antwortet gerade nicht');
}

async function runTasks(r, barcode = '') {
  r.failed = false;
  for (const t of r.tasks || []) {
    try {
      const body = await taskGet(t);
      const m = await api('/lookup/map', { method: 'POST', body: { kind: t.kind, category_id: t.category_id, body, barcode } });
      r.suggestions.unshift(...m.suggestions);
    } catch {
      r.failed = true;
      if (t.kind !== 'upc') r.notes.push('MusicBrainz ist gerade nicht erreichbar');
    }
  }
  return r;
}

const lookupText = (q, { catId = null, artist = '' } = {}) =>
  api(`/lookup?q=${encodeURIComponent(q)}${catId ? `&category=${catId}` : ''}${artist ? `&artist=${encodeURIComponent(artist)}` : ''}`).then(r => runTasks(r));

// Barcode: MusicBrainz (Browser) → iTunes/Deezer (Server) → Produktdatenbank (Browser, notfalls Server)
async function lookupBarcode(code, catId = null) {
  const base = `/lookup?barcode=${code}${catId ? `&category=${catId}` : ''}`;
  const notes = [];
  let r = await runTasks(await api(base), code);
  notes.push(...r.notes);
  if (!r.suggestions.length && r.next === 'fallback') {
    r = await runTasks(await api(`${base}&step=fallback`), code);
    notes.push(...r.notes);
  }
  if (!r.suggestions.length && r.next === 'product' && r.failed) {
    r = await api(`${base}&step=product`);
    notes.push(...r.notes);
  }
  return { ...r, notes: r.suggestions.length ? [] : [...new Set(notes)] };
}

let lookupSeq = 0, lookupTimer = null;
function onlineSuggest(q, { catId = null, artist = '' } = {}, cb) {
  clearTimeout(lookupTimer);
  const seq = ++lookupSeq;
  const text = q.trim();
  if (text.length < 3 || S.offline) return cb(null);
  lookupTimer = setTimeout(async () => {
    try {
      const r = await lookupText(text, { catId, artist });
      if (seq === lookupSeq) cb(r);
    } catch { if (seq === lookupSeq) cb(null); }
  }, 550);
}

// Gibt es den Vorschlag schon in der Sammlung? (gleicher Titel, bei Hauptfeld auch gleicher Künstler o. Ä.)
function existing(s) {
  const c = S.cats.find(x => x.id === s.category_id);
  const m = c && mainField(c);
  return S.items.find(i => i.category_id === s.category_id && norm(i.title) === norm(s.title) &&
    (!m || !s.data[m.key] || !i.data[m.key] || norm(i.data[m.key]) === norm(s.data[m.key]))) || null;
}

function renderOnline(el, r, { showCat = true } = {}) {
  if (!el) return;
  const list = r ? r.suggestions : [];
  if (!list.length) {
    el.innerHTML = r && r.notes && r.notes.length ? `<p class="hint online-note">${esc(r.notes.join(' · '))}</p>` : '';
    return;
  }
  el.innerHTML = `<h2>Vorschläge zum Eintragen</h2><div class="rows">${list.map((s, i) => {
    const c = S.cats.find(x => x.id === s.category_id);
    const have = existing(s);
    return `<div class="row" role="button" tabindex="0" data-sugg="${i}">
      <span class="thumb add">${icon(have ? (c ? c.icon : 'box') : 'plus')}</span>
      <span class="grow"><span class="t">${esc(s.title)}</span><span class="meta">${esc([showCat && c ? c.name : '', s.sub].filter(Boolean).join(' · '))}</span></span>
      <span class="badges">${have ? `<span class="badge ${have.status === 'wish' ? 'warn' : 'ok'}">${have.status === 'wish' ? 'Wunsch' : 'Schon da'}</span>` : ''}</span>
    </div>`;
  }).join('')}</div>
  <p class="hint online-note">Aus ${esc([...new Set(list.map(s => s.source))].join(', '))}${r.notes && r.notes.length ? ` · ${esc(r.notes.join(' · '))}` : ''}</p>`;
  el.onclick = e => {
    const row = e.target.closest('[data-sugg]');
    if (!row) return;
    const s = list[+row.dataset.sugg], have = existing(s);
    if (have) itemDialog({ item: have });
    else itemDialog({ catId: s.category_id, title: s.title, data: s.data, barcode: s.barcode, note: `Vorschlag aus ${s.source} – bitte kurz prüfen.` });
  };
  el.onkeydown = e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[data-sugg]')) { e.preventDefault(); e.target.click(); } };
}

// Scannen aus der Suche: erst in der Sammlung nachsehen, sonst online nachschlagen und Eintrag vorbereiten
async function scanFlow(cat = null) {
  const code = await scan();
  if (!code) return;
  const variants = barcodeVariants(code);
  const have = S.items.filter(i => i.barcode && variants.includes(i.barcode));
  if (have.length) {
    homeQuery = have[0].barcode;
    if (route().name === 'home') render(); else location.hash = '#/';
    return toast(have[0].status === 'wish' ? `Steht auf der Wunschliste: ${have[0].title}` : `Haben wir schon: ${have[0].title}`);
  }
  if (S.offline) return toast('Zu diesem Code ist nichts eingetragen (offline, daher ohne Online-Suche)');
  toast('Nicht unter diesem Code eingetragen – suche online …');
  let r = null;
  try { r = await lookupBarcode(code, cat ? cat.id : null); } catch { /* ohne Vorschlag weiter */ }
  const list = r ? r.suggestions : [];
  const known = list.map(existing).find(Boolean);
  if (known) {
    // Schon eingetragen, nur ohne Barcode: Eintrag öffnen und den Code zum Merken vorschlagen
    return itemDialog({
      item: { ...known, barcode: code },
      note: `${known.status === 'wish' ? 'Steht schon auf der Wunschliste' : 'Haben wir schon'} – bisher ohne Barcode. „Speichern“ merkt sich den Code fürs nächste Scannen.`
    });
  }
  if (list.length) {
    const s = list[0];
    itemDialog({
      catId: s.category_id, title: s.title, data: s.data, barcode: code, suggestions: list.length > 1 ? list : [],
      note: `Zu diesem Code war noch nichts eingetragen. Vorschlag aus ${s.source} – bitte kurz prüfen.`
    });
  } else {
    itemDialog({
      catId: cat ? cat.id : null, barcode: code,
      note: `Zu diesem Code war online nichts zu finden${r && r.notes && r.notes.length ? ` (${r.notes.join('; ')})` : ''}. Tipp den Titel ein – dabei kommen Vorschläge.`
    });
  }
}

// ---------- Router ----------
function route() {
  const h = location.hash.replace(/^#\/?/, '');
  if (h.startsWith('c/')) return { name: 'cat', slug: decodeURIComponent(h.slice(2)) };
  if (h === 'wish') return { name: 'wish' };
  if (h === 'settings') return { name: 'settings' };
  return { name: 'home' };
}

function render() {
  if (!S.me || !S.me.authed) {
    tabbar.hidden = true; fab.hidden = true;
    return renderLogin();
  }
  const r = route();
  tabbar.hidden = false;
  fab.hidden = r.name === 'settings' || !S.cats.length;
  $$('a', tabbar).forEach(a => a.classList.toggle('on', a.dataset.tab === (r.name === 'cat' ? 'home' : r.name)));
  view.dataset.route = r.name;
  if (r.name === 'cat') {
    const cat = S.cats.find(c => c.slug === r.slug);
    if (!cat) { location.hash = '#/'; return; }
    return renderCategory(cat);
  }
  if (r.name === 'wish') return renderWish();
  if (r.name === 'settings') return renderSettings();
  renderHome();
}

fab.onclick = () => {
  const r = route();
  const cat = r.name === 'cat' ? S.cats.find(c => c.slug === r.slug) : null;
  itemDialog({ catId: cat ? cat.id : null, status: r.name === 'wish' || (cat && V[cat.slug] && V[cat.slug].tab === 'wish') ? 'wish' : 'owned' });
};

// ---------- Login / erstes Einrichten ----------
function renderLogin() {
  const setup = S.me && S.me.needs_setup;
  view.dataset.route = 'login';
  view.innerHTML = `<div class="login">
    <img class="logo" src="/icons/icon-192.png" alt="">
    <p class="eyebrow">Hause Hönicke</p>
    <h1>Sammlung</h1>
    <form id="login">
      ${setup ? '<p class="hint">Erster Start: Legt ein gemeinsames Passwort fest (mindestens 8 Zeichen). Damit meldet ihr euch auf euren Geräten an.</p>' : ''}
      <input type="password" name="password" placeholder="${setup ? 'Neues Passwort' : 'Passwort'}" autocomplete="${setup ? 'new-password' : 'current-password'}" required ${setup ? 'minlength="8"' : ''}>
      ${setup ? '<input type="password" name="repeat" placeholder="Passwort wiederholen" autocomplete="new-password" required minlength="8">' : ''}
      <button class="btn primary">${setup ? 'Passwort festlegen' : 'Anmelden'}</button>
      <p class="hint" id="login-msg" role="alert"></p>
    </form>
  </div>`;
  $('#login').onsubmit = async e => {
    e.preventDefault();
    const fd = new FormData(e.target);
    if (setup && fd.get('password') !== fd.get('repeat')) { $('#login-msg').textContent = 'Die beiden Eingaben sind nicht gleich'; return; }
    try {
      await api(setup ? '/setup' : '/login', { method: 'POST', body: { password: fd.get('password') } });
      S.me = await api('/me');
      await refresh();
      render();
    } catch (err) {
      $('#login-msg').textContent = err.message;
      if (err.status === 409) { S.me = await api('/me'); render(); }
    }
  };
}

// ---------- Übersicht ----------
function renderHome() {
  const owned = S.items.filter(i => i.status === 'owned');
  view.innerHTML = `
    <div class="head"><div class="title"><div><h1>Sammlung</h1>
      <div class="sub">${plural(owned.length, 'Teil', 'Teile')} in ${plural(S.cats.length, 'Kategorie', 'Kategorien')}</div></div></div></div>
    ${offlineBanner()}
    ${searchBox(homeQuery, 'Haben wir das schon?')}
    <div id="home-body"></div>`;
  const body = $('#home-body');
  body.onclick = e => {
    if (e.target.closest('#online')) return; // Vorschläge haben ihren eigenen Klick
    const row = e.target.closest('[data-item]');
    if (row) itemDialog({ item: S.items.find(i => i.id === +row.dataset.item) });
  };
  body.onkeydown = e => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[data-item]')) { e.preventDefault(); e.target.click(); }
  };
  const draw = () => {
    const toks = tokens(homeQuery);
    if (toks.length) {
      const hits = S.items.filter(i => matches(i, toks)).sort((a, b) => (a.status === b.status ? byTitle(a, b) : a.status === 'owned' ? -1 : 1));
      body.innerHTML = (hits.length
        ? `<div class="count">${plural(hits.length, 'Treffer', 'Treffer')} in der Sammlung</div><div class="rows" id="local">${hits.slice(0, 200).map(i => rowHtml(i, { showCat: true })).join('')}</div>`
        : `<div class="empty"><p>Nichts gefunden für „${esc(homeQuery)}“ – habt ihr also noch nicht.</p>
            <button class="btn" id="add-q">Jetzt eintragen</button></div>`) + '<div id="online"></div>';
      const add = $('#add-q');
      if (add) add.onclick = () => itemDialog({ title: homeQuery.trim() });
      if (hasLookup()) onlineSuggest(homeQuery, {}, r => renderOnline($('#online'), r));
      return;
    }
    if (!S.cats.length) {
      body.innerHTML = '<div class="empty"><p>Noch keine Kategorien.</p><a class="btn" href="#/settings">Kategorie anlegen</a></div>';
      return;
    }
    const recent = [...S.items].sort((a, b) => b.id - a.id).slice(0, 5);
    body.innerHTML = `<div class="catgrid">${S.cats.map(c => {
      const mine = S.items.filter(i => i.category_id === c.id);
      const n = mine.filter(i => i.status === 'owned').length, w = mine.length - n;
      return `<a class="cat" href="#/c/${encodeURIComponent(c.slug)}">
        <span class="cico">${icon(c.icon)}</span>
        <span><span class="n">${esc(c.name)}</span>
        <span class="c"><b>${n}</b>${n === 1 ? 'Teil' : 'Teile'}<small>${w ? `+ ${w} auf der Wunschliste` : ''}</small></span></span></a>`;
    }).join('')}</div>
    ${recent.length ? `<h2>Zuletzt eingetragen</h2><div class="rows">${recent.map(i => rowHtml(i, { showCat: true })).join('')}</div>` : ''}`;
  };
  bindSearch(v => { homeQuery = v; draw(); });
  draw();
}

// ---------- Kategorie ----------
function renderCategory(cat) {
  const st = V[cat.slug] || (V[cat.slug] = { q: '', tab: 'owned', filters: {}, sort: mainField(cat) ? 'main' : 'title' });
  const main = mainField(cat);
  if (st.sort === 'main' && !main) st.sort = 'title';
  const mine = () => S.items.filter(i => i.category_id === cat.id);
  const filterable = cat.fields.filter(f => f.type === 'select' || f.type === 'check');

  view.innerHTML = `
    <div class="head"><div class="title"><div>
      <a class="back" href="#/">${icon('back')}Sammlung</a>
      <h1>${esc(cat.name)}</h1></div></div></div>
    ${offlineBanner()}
    ${searchBox(st.q, `In ${cat.name} suchen`)}
    <div class="tabs" id="tabs"></div>
    <div class="filters" id="filters"></div>
    <div id="list"></div>
    <div id="online"></div>
    <div class="below"><button class="btn small ghost" id="bulk">Mehrere auf einmal eintragen</button></div>`;

  const list = $('#list');
  bindRows(list);

  const drawFilters = () => {
    const all = mine();
    $('#filters').innerHTML = filterable.map(f => {
      const cur = st.filters[f.key] || '';
      let opts;
      if (f.type === 'check') opts = [['yes', 'ja'], ['no', 'nein']];
      else {
        const present = new Set(all.map(i => i.data[f.key]).filter(Boolean));
        opts = [...new Set([...(f.options || []), ...present])].filter(o => present.has(o) || o === cur).map(o => [o, o]);
      }
      return `<select data-f="${esc(f.key)}" class="${cur ? 'on' : ''}" aria-label="${esc(f.label)}">
        <option value="">${esc(f.label)}: alle</option>
        ${opts.map(([v, l]) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(f.label)}: ${esc(l)}</option>`).join('')}
      </select>`;
    }).join('') + `<select id="sort" aria-label="Sortierung">
        ${main ? `<option value="main" ${st.sort === 'main' ? 'selected' : ''}>Nach ${esc(main.label)}</option>` : ''}
        <option value="title" ${st.sort === 'title' ? 'selected' : ''}>A–Z</option>
        <option value="new" ${st.sort === 'new' ? 'selected' : ''}>Neueste zuerst</option>
      </select>`;
    $$('#filters select[data-f]').forEach(s => { s.onchange = () => { st.filters[s.dataset.f] = s.value; drawFilters(); draw(); }; });
    $('#sort').onchange = e => { st.sort = e.target.value; draw(); };
  };

  const draw = () => {
    const all = mine();
    const toks = tokens(st.q);
    const pass = i => {
      if (toks.length && !matches(i, toks)) return false;
      for (const f of filterable) {
        const want = st.filters[f.key];
        if (!want) continue;
        if (f.type === 'check') { if (!!i.data[f.key] !== (want === 'yes')) return false; } else if (i.data[f.key] !== want) return false;
      }
      return true;
    };
    const hits = all.filter(pass);
    const owned = hits.filter(i => i.status === 'owned'), wish = hits.filter(i => i.status === 'wish');
    $('#tabs').innerHTML = `<a href="#" data-tab="owned" class="${st.tab === 'owned' ? 'on' : ''}">Vorhanden (${owned.length})</a>
      <a href="#" data-tab="wish" class="${st.tab === 'wish' ? 'on' : ''}">Wunschliste (${wish.length})</a>`;
    $$('#tabs a').forEach(a => { a.onclick = e => { e.preventDefault(); st.tab = a.dataset.tab; draw(); }; });

    const shown = st.tab === 'wish' ? wish : owned;
    const other = st.tab === 'wish' ? owned : wish;
    if (!shown.length) {
      const filtered = toks.length || Object.values(st.filters).some(Boolean);
      list.innerHTML = `<div class="empty"><p>${filtered
        ? `Kein Treffer${other.length ? ` hier – aber ${other.length} ${st.tab === 'wish' ? 'bei „Vorhanden“' : 'auf der Wunschliste'}` : ''}.`
        : st.tab === 'wish' ? 'Die Wunschliste ist leer.' : 'Noch nichts eingetragen.'}</p>
        ${filtered ? '' : '<button class="btn" id="first">Ersten Eintrag anlegen</button>'}</div>`;
      const first = $('#first');
      if (first) first.onclick = () => itemDialog({ catId: cat.id, status: st.tab === 'wish' ? 'wish' : 'owned' });
      return;
    }
    const action = i => (st.tab === 'wish' ? `<button class="btn small" data-buy="${i.id}">Gekauft</button>` : '');
    let html;
    if (st.sort === 'main' && main) {
      const groups = new Map();
      for (const i of shown) {
        const g = i.data[main.key] || '';
        if (!groups.has(g)) groups.set(g, []);
        groups.get(g).push(i);
      }
      const names = [...groups.keys()].sort((a, b) => (!a ? 1 : !b ? -1 : a.localeCompare(b, 'de', { numeric: true, sensitivity: 'base' })));
      html = names.map(g => `<div class="group">${esc(g || `Ohne ${main.label}`)}</div>${groups.get(g).sort(byTitle).map(i => rowHtml(i, { hideMain: true, action: action(i) })).join('')}`).join('');
    } else {
      const sorted = [...shown].sort(st.sort === 'new' ? (a, b) => b.id - a.id : byTitle);
      html = sorted.map(i => rowHtml(i, { action: action(i) })).join('');
    }
    const qty = shown.reduce((s, i) => s + i.qty, 0);
    list.innerHTML = `<div class="count">${plural(shown.length, 'Eintrag', 'Einträge')}${qty !== shown.length ? ` · ${qty} Stück` : ''}</div><div class="rows">${html}</div>`;
  };

  const online = () => {
    if (cat.lookup) onlineSuggest(st.q, { catId: cat.id }, r => renderOnline($('#online'), r, { showCat: false }));
  };
  bindSearch(v => { st.q = v; draw(); $('#online').innerHTML = ''; online(); }, cat);
  if (st.q) online();
  $('#bulk').onclick = () => bulkDialog(cat, st.tab === 'wish' ? 'wish' : 'owned');
  drawFilters();
  draw();
}

// ---------- Wunschliste ----------
function renderWish() {
  const wish = S.items.filter(i => i.status === 'wish');
  const groups = S.cats.map(c => [c, wish.filter(i => i.category_id === c.id).sort(byTitle)]).filter(([, l]) => l.length);
  view.innerHTML = `
    <div class="head"><div class="title"><div><h1>Wunschliste</h1>
      <div class="sub">${wish.length ? plural(wish.length, 'Wunsch', 'Wünsche') : 'Was noch fehlt'}</div></div></div></div>
    ${offlineBanner()}
    <div id="wl">${groups.length
      ? groups.map(([c, l]) => `<h2>${esc(c.name)}</h2><div class="rows">${l.map(i => rowHtml(i, { action: `<button class="btn small" data-buy="${i.id}">Gekauft</button>` })).join('')}</div>`).join('')
      : '<div class="empty"><p>Noch keine Wünsche. Über das Plus kannst du etwas vormerken – praktisch für Geschenke und Flohmärkte.</p></div>'}</div>`;
  bindRows($('#wl'));
}

async function markBought(id) {
  try {
    replaceItem(await api(`/items/${id}`, { method: 'PATCH', body: { status: 'owned' } }));
    toast('In die Sammlung verschoben');
    render();
  } catch (e) { toast(e.message); }
}

function replaceItem(row) {
  const i = S.items.findIndex(x => x.id === row.id);
  if (i >= 0) S.items[i] = row; else S.items.push(row);
  saveCache();
}

// ---------- Dialog ----------
function openDialog() {
  if (!dlg.open) dlg.showModal();
  dlg.scrollTop = 0;
}
function closeDialog() { if (dlg.open) dlg.close(); form.onsubmit = null; form.innerHTML = ''; }
dlg.addEventListener('click', e => { if (e.target === dlg || e.target.closest('[data-close]')) closeDialog(); });
dlg.addEventListener('cancel', () => { form.onsubmit = null; });

// Foto im Browser verkleinern: großes Bild (max. 1200 px) und quadratisches Vorschaubild
function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Bild konnte nicht gelesen werden')); };
    img.src = url;
  });
}
async function shrink(file) {
  const img = await loadImage(file);
  const w = img.naturalWidth, h = img.naturalHeight;
  const scale = Math.min(1, 1200 / Math.max(w, h));
  const big = document.createElement('canvas');
  big.width = Math.round(w * scale); big.height = Math.round(h * scale);
  big.getContext('2d').drawImage(img, 0, 0, big.width, big.height);
  const side = Math.min(w, h), t = document.createElement('canvas');
  t.width = t.height = 192;
  t.getContext('2d').drawImage(img, (w - side) / 2, (h - side) / 2, side, side, 0, 0, 192, 192);
  return { image: big.toDataURL('image/jpeg', 0.82), thumb: t.toDataURL('image/jpeg', 0.78) };
}

function fieldInput(cat, f, val) {
  const name = `f_${f.key}`;
  if (f.type === 'check') {
    return `<label class="field inline wide"><input type="checkbox" name="${name}" ${val ? 'checked' : ''}>${esc(f.label)}</label>`;
  }
  if (f.type === 'select') {
    const opts = [...new Set([...(f.options || []), ...(val ? [val] : [])])];
    return `<label class="field">${esc(f.label)}<select name="${name}"><option value="">–</option>
      ${opts.map(o => `<option ${o === val ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></label>`;
  }
  if (f.type === 'number') {
    return `<label class="field">${esc(f.label)}<input name="${name}" inputmode="decimal" value="${esc(val ?? '')}" autocomplete="off"></label>`;
  }
  // Text: bereits verwendete Werte als Vorschläge (z. B. Künstler, Verlag)
  const known = [...new Set(S.items.filter(i => i.category_id === cat.id).map(i => i.data[f.key]).filter(Boolean))].sort().slice(0, 300);
  return `<label class="field ${f.main ? 'wide' : ''}">${esc(f.label)}
    <input name="${name}" value="${esc(val ?? '')}" list="dl_${esc(f.key)}" autocomplete="off">
    <datalist id="dl_${esc(f.key)}">${known.map(k => `<option value="${esc(k)}">`).join('')}</datalist></label>`;
}

function itemDialog({ item = null, catId = null, status = 'owned', title = '', data = {}, barcode = '', suggestions = [], note = '' } = {}) {
  let cat = item ? catOf(item) : S.cats.find(c => c.id === catId) || S.cats[0];
  if (!cat) return toast('Lege zuerst eine Kategorie an');
  let photo = null; // { image, thumb } = neu, 'remove' = löschen
  let saving = false;
  let sugg = suggestions; // Online-Vorschläge unter dem Titel
  let info = note;        // Hinweiszeile oben im Dialog

  const draw = (vals) => {
    const hasPhoto = photo && photo !== 'remove' ? photo.thumb : item && item.photo_v && photo !== 'remove' ? `/img/${item.id}/${item.photo_v}/thumb.jpg` : '';
    form.innerHTML = `
      <div class="dlg-h"><h3>${item ? 'Eintrag bearbeiten' : 'Neuer Eintrag'}</h3>
        <button type="button" class="btn icon ghost" data-close aria-label="Schließen">×</button></div>
      ${info ? `<div class="dlg-note">${esc(info)}</div>` : ''}
      <label class="field">Kategorie<select name="category_id">
        ${S.cats.map(c => `<option value="${c.id}" ${c.id === cat.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
      <label class="field">${esc(cat.title_label)}<input name="title" value="${esc(vals.title)}" required maxlength="300" autocomplete="off" enterkeyhint="done"></label>
      <div class="similar" id="similar" hidden></div>
      <div class="sugg-box" id="sugg"></div>
      <div class="grid2">${cat.fields.map(f => fieldInput(cat, f, vals.data[f.key])).join('')}</div>
      <div class="seg" role="radiogroup" aria-label="Status">
        <label><input type="radio" name="status" value="owned" ${vals.status !== 'wish' ? 'checked' : ''}>Haben wir</label>
        <label><input type="radio" name="status" value="wish" ${vals.status === 'wish' ? 'checked' : ''}>Wunschliste</label>
      </div>
      <div class="grid2 qtyrow">
        <label class="field">Anzahl<input name="qty" type="number" inputmode="numeric" min="1" max="999" value="${esc(vals.qty)}"></label>
        <div class="field">Barcode<div class="withbtn">
          <input name="barcode" inputmode="numeric" autocomplete="off" maxlength="14" value="${esc(vals.barcode || '')}" aria-label="Barcode">
          <button type="button" class="btn icon" id="scanbtn" aria-label="Barcode scannen">${icon('scan')}</button>
        </div></div>
        <div class="field wide">Foto<div class="photo">
          <span class="pv" id="pv">${hasPhoto ? `<img alt="" src="${hasPhoto}">` : icon('camera')}</span>
          <label class="btn small">${hasPhoto ? 'Ändern' : 'Aufnehmen'}<input type="file" id="file" accept="image/*"></label>
          ${hasPhoto ? '<button type="button" class="btn small ghost" id="nophoto">Weg</button>' : ''}
        </div></div>
        <label class="field wide">Notiz<textarea name="note" maxlength="2000" rows="2">${esc(vals.note)}</textarea></label>
      </div>
      <div class="dlg-actions">
        ${item ? '<button type="button" class="btn danger left" id="del">Löschen</button>' : ''}
        ${item ? '<button type="button" class="btn ghost" data-close>Abbrechen</button>' : '<button type="submit" class="btn" value="next">Speichern &amp; weiter</button>'}
        <button type="submit" class="btn primary" value="save">Speichern</button>
      </div>`;

    form.elements.category_id.onchange = e => {
      const v = collect();
      cat = S.cats.find(c => c.id === +e.target.value);
      draw(v);
    };
    const similar = () => {
      const t = norm(form.elements.title.value).trim();
      const bc = form.elements.barcode.value.replace(/\D/g, '');
      const box = $('#similar');
      const codes = bc.length >= 8 ? barcodeVariants(bc) : [];
      const hits = S.items.filter(i => (!item || i.id !== item.id) &&
        ((i.barcode && codes.includes(i.barcode)) || (t.length >= 3 && i.category_id === cat.id && norm(i.title).includes(t)))).slice(0, 3);
      box.hidden = !hits.length;
      const m = mainField(cat);
      box.innerHTML = hits.length ? `<b>Schon eingetragen:</b> ${hits.map(i => esc(i.title + (m && i.data[m.key] ? ` (${i.data[m.key]})` : '') + (i.status === 'wish' ? ' – Wunschliste' : ''))).join(', ')}` : '';
    };
    const drawSugg = () => {
      const box = $('#sugg');
      if (!box) return;
      box.innerHTML = sugg.length ? `<div class="eyebrow">Vorschläge</div>${sugg.map((x, i) =>
        `<button type="button" class="sugg" data-pick="${i}"><b>${esc(x.title)}</b>${x.sub ? `<span>${esc(x.sub)}</span>` : ''}</button>`).join('')}
        <div class="hint">Aus ${esc([...new Set(sugg.map(x => x.source))].join(', '))} – antippen übernimmt die Angaben.</div>` : '';
    };
    const pick = x => {
      const v = collect();
      const target = S.cats.find(c => c.id === x.category_id);
      if (target) cat = target;
      sugg = [];
      draw({ ...v, category_id: cat.id, title: x.title, data: { ...v.data, ...x.data }, barcode: x.barcode || v.barcode });
    };
    $('#sugg').onclick = e => { const b = e.target.closest('[data-pick]'); if (b) pick(sugg[+b.dataset.pick]); };
    const mainText = () => { const m = cat.fields.find(f => f.main && f.type === 'text'); const el = m && form.elements[`f_${m.key}`]; return el ? el.value.trim() : ''; };
    form.elements.title.oninput = () => {
      similar();
      if (cat.lookup) onlineSuggest(form.elements.title.value, { catId: cat.id, artist: mainText() }, r => { if (dlg.open && $('#sugg')) { sugg = r ? r.suggestions : []; drawSugg(); } });
    };
    form.elements.barcode.oninput = similar;
    $('#scanbtn').onclick = async () => {
      const code = await scan();
      if (!code) return;
      form.elements.barcode.value = code;
      similar();
      if (S.offline) return;
      try {
        const r = await lookupBarcode(code, cat.id);
        if (!dlg.open || !r.suggestions.length) { if (dlg.open && !form.elements.title.value.trim()) toast('Zu diesem Code war online nichts zu finden'); return; }
        if (!form.elements.title.value.trim()) pick(r.suggestions[0]); else { sugg = r.suggestions; drawSugg(); }
      } catch { /* ohne Vorschlag weiter */ }
    };
    similar();
    drawSugg();
    $('#file').onchange = async e => {
      const file = e.target.files[0];
      if (!file) return;
      const v = collect();
      try { photo = await shrink(file); } catch (err) { toast(err.message); }
      draw(v);
    };
    const np = $('#nophoto');
    if (np) np.onclick = () => { const v = collect(); photo = 'remove'; draw(v); };
    const del = $('#del');
    if (del) del.onclick = async () => {
      if (!confirm(`„${item.title}“ wirklich löschen?`)) return;
      try {
        await api(`/items/${item.id}`, { method: 'DELETE' });
        S.items = S.items.filter(i => i.id !== item.id);
        saveCache(); closeDialog(); render(); toast('Gelöscht');
      } catch (err) { toast(err.message); }
    };
  };

  const collect = () => {
    const data = {};
    for (const f of cat.fields) {
      const el = form.elements[`f_${f.key}`];
      if (el) data[f.key] = f.type === 'check' ? el.checked : el.value;
    }
    return {
      category_id: cat.id, title: form.elements.title.value, data,
      status: form.elements.status.value, qty: form.elements.qty.value, note: form.elements.note.value,
      barcode: form.elements.barcode.value.replace(/\D/g, '')
    };
  };

  form.onsubmit = async e => {
    e.preventDefault();
    if (saving) return;
    saving = true;
    const next = e.submitter && e.submitter.value === 'next';
    const body = collect();
    try {
      let row = await api(item ? `/items/${item.id}` : '/items', { method: item ? 'PUT' : 'POST', body });
      if (photo === 'remove' && item && item.photo_v) row = await api(`/items/${row.id}/photo`, { method: 'DELETE' });
      else if (photo && photo !== 'remove') row = await api(`/items/${row.id}/photo`, { method: 'PUT', body: photo });
      replaceItem(row);
      hayCache = new WeakMap();
      toast(item ? 'Gespeichert' : `„${row.title}“ eingetragen`);
      if (next) {
        // Für die nächste Platte desselben Künstlers: Hauptfeld und Auswahlfelder bleiben stehen
        const keep = {};
        for (const f of cat.fields) if (f.main || f.type === 'select') keep[f.key] = body.data[f.key];
        photo = null; sugg = []; info = `„${row.title}“ ist eingetragen. Weiter mit dem nächsten:`;
        draw({ title: '', data: keep, status: body.status, qty: 1, note: '', barcode: '' });
        dlg.scrollTop = 0;
        form.elements.title.focus();
        render();
      } else {
        closeDialog();
        render();
      }
    } catch (err) { toast(err.message); }
    saving = false;
  };

  draw(item
    ? { title: item.title, data: item.data, status: item.status, qty: item.qty, note: item.note, barcode: item.barcode }
    : { title, data, status, qty: 1, note: '', barcode });
  openDialog();
  if (!item && !title) form.elements.title.focus();
}

function bulkDialog(cat, status) {
  const main = cat.fields.find(f => f.main && f.type === 'text');
  form.innerHTML = `
    <h3>Mehrere ${esc(cat.name)} eintragen</h3>
    <p class="hint">Eine Zeile pro Eintrag${main ? ` – am besten als „${esc(main.label)} – ${esc(cat.title_label)}“, dann wird beides getrennt` : ''}. Details kannst du später ergänzen.</p>
    <label class="field">Liste<textarea name="text" rows="10" required placeholder="${main ? 'Pink Floyd – The Wall&#10;Fleetwood Mac – Rumours' : 'Erster Titel&#10;Zweiter Titel'}"></textarea></label>
    <div class="seg" role="radiogroup" aria-label="Status">
      <label><input type="radio" name="status" value="owned" ${status !== 'wish' ? 'checked' : ''}>Haben wir</label>
      <label><input type="radio" name="status" value="wish" ${status === 'wish' ? 'checked' : ''}>Wunschliste</label>
    </div>
    <div class="dlg-actions"><button type="button" class="btn ghost" data-close>Abbrechen</button><button class="btn primary">Eintragen</button></div>`;
  form.onsubmit = async e => {
    e.preventDefault();
    try {
      const r = await api('/items/bulk', { method: 'POST', body: { category_id: cat.id, text: form.elements.text.value, status: form.elements.status.value } });
      S.items.push(...r.items);
      saveCache(); closeDialog(); render();
      toast(`${plural(r.items.length, 'Eintrag', 'Einträge')} angelegt`);
    } catch (err) { toast(err.message); }
  };
  openDialog();
}

// ---------- Setup ----------
function renderSettings() {
  const theme = localStorage.getItem('sammlung-theme') || 'auto';
  view.innerHTML = `
    <div class="head"><div class="title"><div><h1>Setup</h1><div class="sub">Kategorien, Export, Zugang</div></div></div></div>
    ${offlineBanner()}
    <h2>Kategorien</h2>
    <div class="card"><div class="list">${S.cats.map((c, i) => `
      <div class="item">
        <span class="cico">${icon(c.icon)}</span>
        <button class="grow" data-edit="${c.id}"><div>${esc(c.name)}</div>
          <div class="meta">${plural(S.items.filter(x => x.category_id === c.id).length, 'Eintrag', 'Einträge')} · ${plural(c.fields.length, 'Feld', 'Felder')}</div></button>
        <button class="btn icon ghost" data-move="${i}:-1" aria-label="Nach oben" ${i === 0 ? 'disabled' : ''}>${icon('up')}</button>
        <button class="btn icon ghost" data-move="${i}:1" aria-label="Nach unten" ${i === S.cats.length - 1 ? 'disabled' : ''}>${icon('down')}</button>
      </div>`).join('') || '<p class="hint">Noch keine Kategorie.</p>'}</div>
      <div class="row-actions" style="margin-top:12px"><button class="btn" id="newcat">Kategorie hinzufügen</button></div>
    </div>
    <h2>Daten</h2>
    <div class="card">
      <p class="hint" style="margin:0 0 12px">Alles als Tabelle für Excel oder als Sicherung herunterladen.</p>
      <div class="row-actions"><a class="btn" href="/api/export.csv" download>CSV-Export</a><a class="btn" href="/api/export.json" download>Sicherung (JSON)</a></div>
    </div>
    <h2>Darstellung</h2>
    <div class="card"><label class="field">Farbschema<select id="theme">
      <option value="auto" ${theme === 'auto' ? 'selected' : ''}>Wie das Gerät</option>
      <option value="dark" ${theme === 'dark' ? 'selected' : ''}>Dunkel</option>
      <option value="light" ${theme === 'light' ? 'selected' : ''}>Hell</option></select></label></div>
    <h2>Zugang</h2>
    <div class="card">
      <p class="hint" style="margin:0 0 12px">Auf dem iPhone: in Safari auf „Teilen“ und dann „Zum Home-Bildschirm“ – dann startet die Sammlung wie eine App.</p>
      <div class="row-actions">${S.me.can_change_password ? '<button class="btn" id="pw">Passwort ändern</button>' : ''}<button class="btn ghost" id="logout">Abmelden</button></div>
    </div>`;

  $$('[data-edit]').forEach(b => { b.onclick = () => categoryDialog(S.cats.find(c => c.id === +b.dataset.edit)); });
  $$('[data-move]').forEach(b => {
    b.onclick = async () => {
      const [i, d] = b.dataset.move.split(':').map(Number);
      const ids = S.cats.map(c => c.id);
      [ids[i], ids[i + d]] = [ids[i + d], ids[i]];
      try { await api('/categories/order', { method: 'POST', body: { ids } }); await refresh(); render(); } catch (e) { toast(e.message); }
    };
  });
  $('#newcat').onclick = () => categoryDialog(null);
  $('#theme').onchange = e => {
    const v = e.target.value;
    if (v === 'auto') { localStorage.removeItem('sammlung-theme'); delete document.documentElement.dataset.theme; } else { localStorage.setItem('sammlung-theme', v); document.documentElement.dataset.theme = v; }
  };
  $('#logout').onclick = async () => {
    await api('/logout', { method: 'POST' }).catch(() => {});
    localStorage.removeItem(CACHE_KEY);
    S.me = await api('/me').catch(() => ({ authed: false }));
    render();
  };
  const pw = $('#pw');
  if (pw) pw.onclick = passwordDialog;
}

function passwordDialog() {
  form.innerHTML = `
    <h3>Passwort ändern</h3>
    <p class="hint">Danach müsst ihr euch auf den anderen Geräten neu anmelden.</p>
    <label class="field">Aktuelles Passwort<input type="password" name="current" autocomplete="current-password" required></label>
    <label class="field">Neues Passwort<input type="password" name="next" autocomplete="new-password" required minlength="8"></label>
    <div class="dlg-actions"><button type="button" class="btn ghost" data-close>Abbrechen</button><button class="btn primary">Ändern</button></div>`;
  form.onsubmit = async e => {
    e.preventDefault();
    try {
      await api('/password', { method: 'POST', body: { current: form.elements.current.value, next: form.elements.next.value } });
      closeDialog(); toast('Passwort geändert');
    } catch (err) { toast(err.message); }
  };
  openDialog();
}

const TYPE_LABEL = { text: 'Text', number: 'Zahl', select: 'Auswahl', check: 'Ja/Nein' };

function categoryDialog(cat) {
  let fields = cat ? cat.fields.map(f => ({ ...f })) : [];
  const base = { name: cat ? cat.name : '', icon: cat ? cat.icon : 'box', title_label: cat ? cat.title_label : 'Titel', lookup: cat ? cat.lookup || '' : '' };
  const count = cat ? S.items.filter(i => i.category_id === cat.id).length : 0;

  const read = () => {
    base.name = form.elements.name.value;
    base.title_label = form.elements.title_label.value;
    base.icon = form.elements.icon.value;
    base.lookup = form.elements.lookup.value;
    const mainIdx = form.elements.main ? form.elements.main.value : '';
    fields = $$('.frow', form).map((row, i) => {
      const type = $('[data-k=type]', row).value;
      return {
        key: fields[i].key, label: $('[data-k=label]', row).value, type,
        options: type === 'select' ? $('[data-k=options]', row).value : undefined,
        main: String(i) === mainIdx && (type === 'text' || type === 'select')
      };
    });
  };

  const draw = () => {
    form.innerHTML = `
      <h3>${cat ? 'Kategorie bearbeiten' : 'Neue Kategorie'}</h3>
      <label class="field">Name<input name="name" value="${esc(base.name)}" required maxlength="60" placeholder="z. B. Bücher"></label>
      <div class="field">Symbol<div class="iconpick">${CAT_ICONS.map(n => `<label title="${n}"><input type="radio" name="icon" value="${n}" ${n === base.icon ? 'checked' : ''}>${icon(n)}</label>`).join('')}</div></div>
      <label class="field">So heißt der Titel<input name="title_label" value="${esc(base.title_label)}" maxlength="40" placeholder="Titel"></label>
      <label class="field">Online-Vorschläge beim Suchen und Eintragen<select name="lookup">
        <option value="" ${base.lookup === '' ? 'selected' : ''}>Keine (Barcode wird trotzdem nachgeschlagen)</option>
        <option value="music" ${base.lookup === 'music' ? 'selected' : ''}>Musik-Alben (MusicBrainz)</option>
        <option value="boardgame" ${base.lookup === 'boardgame' ? 'selected' : ''}>Brett- und Kartenspiele</option></select></label>
      <div><div class="eyebrow">Felder</div>
        <p class="hint" style="margin:4px 0 0">Was ihr zu jedem Eintrag festhalten wollt. Ein Feld kann als Untertitel dienen – danach wird gruppiert (z. B. Künstler).</p>
        <div id="frows">${fields.map((f, i) => `
          <div class="frow">
            <input data-k="label" value="${esc(f.label)}" placeholder="Feldname" maxlength="40" aria-label="Feldname">
            <select data-k="type" aria-label="Art">${Object.entries(TYPE_LABEL).map(([v, l]) => `<option value="${v}" ${f.type === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
            <button type="button" class="btn icon ghost" data-rm="${i}" aria-label="Feld entfernen">${icon('trash')}</button>
            ${f.type === 'select' ? `<input class="opts" data-k="options" value="${esc(Array.isArray(f.options) ? f.options.join(', ') : f.options || '')}" placeholder="Auswahl, mit Komma getrennt" aria-label="Auswahlmöglichkeiten">` : ''}
            ${f.type === 'text' || f.type === 'select' ? `<label class="mainpick"><input type="radio" name="main" value="${i}" ${f.main ? 'checked' : ''}>Als Untertitel und zum Gruppieren</label>` : ''}
          </div>`).join('')}</div>
        <button type="button" class="btn small" id="addf" style="margin-top:8px">Feld hinzufügen</button>
      </div>
      <div class="dlg-actions">
        ${cat ? '<button type="button" class="btn danger left" id="delcat">Löschen</button>' : ''}
        <button type="button" class="btn ghost" data-close>Abbrechen</button>
        <button class="btn primary">Speichern</button>
      </div>`;
    $$('[data-k=type]', form).forEach(s => { s.onchange = () => { read(); draw(); }; });
    $$('[data-rm]', form).forEach(b => { b.onclick = () => { read(); fields.splice(+b.dataset.rm, 1); draw(); }; });
    $('#addf').onclick = () => { read(); fields.push({ label: '', type: 'text' }); draw(); const rows = $$('.frow [data-k=label]', form); rows[rows.length - 1].focus(); };
    const del = $('#delcat');
    if (del) del.onclick = async () => {
      if (!confirm(count ? `„${cat.name}“ mit ${plural(count, 'Eintrag', 'Einträgen')} wirklich löschen? Das lässt sich nicht rückgängig machen.` : `„${cat.name}“ löschen?`)) return;
      try { await api(`/categories/${cat.id}`, { method: 'DELETE' }); await refresh(); closeDialog(); render(); toast('Kategorie gelöscht'); } catch (e) { toast(e.message); }
    };
  };

  form.onsubmit = async e => {
    e.preventDefault();
    read();
    try {
      await api(cat ? `/categories/${cat.id}` : '/categories', { method: cat ? 'PUT' : 'POST', body: { ...base, fields } });
      await refresh(); closeDialog(); render(); toast('Gespeichert');
    } catch (err) { toast(err.message); }
  };
  draw();
  openDialog();
}

// ---------- Start ----------
window.addEventListener('hashchange', () => { window.scrollTo(0, 0); render(); });
document.addEventListener('visibilitychange', async () => {
  // Beim Zurückkommen neu laden – die andere Person hat vielleicht etwas eingetragen
  if (document.visibilityState !== 'visible' || !S.me || !S.me.authed || dlg.open) return;
  const before = JSON.stringify([S.cats, S.items]);
  await refresh().catch(() => {});
  if (JSON.stringify([S.cats, S.items]) !== before && !dlg.open && document.activeElement !== $('#q')) render();
});

(async function start() {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
  const cached = loadCache();
  try {
    S.me = await api('/me');
  } catch (e) {
    // Offline: mit dem letzten Stand weiterarbeiten (nur lesen)
    if (e.offline && cached) { S.me = { authed: true, can_change_password: false }; S.offline = true; return render(); }
    view.innerHTML = '<div class="empty"><p>Keine Verbindung.</p><button class="btn" onclick="location.reload()">Noch einmal versuchen</button></div>';
    return;
  }
  if (S.me.authed) {
    if (cached) render();
    await refresh().catch(() => {});
  }
  render();
})();

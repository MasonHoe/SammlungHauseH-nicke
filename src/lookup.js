// Online-Vorschläge: Musik (MusicBrainz), Brettspiele (BoardGameGeek mit Token, sonst Wikidata),
// Barcodes allgemein (UPCitemdb, kostenloser Zugang ohne Schlüssel, 100 Abfragen pro Tag und IP).
// Jede Quelle liefert einheitlich { title, attrs, hint, source } – die Zuordnung zu den Feldern
// einer Kategorie macht lib.applyAttrs.

const { barcodeVariants, cleanProductTitle } = require('./lib');

const CONTACT = process.env.RAILWAY_PUBLIC_DOMAIN ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}` : 'private Sammlungs-App';
const UA = `Sammlung/0.2 ( ${CONTACT} )`;
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---------- Cache (im Speicher, 24 Stunden) ----------
const cache = new Map();
async function cached(key, fn, ttl = 24 * 3600e3) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttl) return hit.value;
  const value = await fn();
  cache.set(key, { at: Date.now(), value });
  if (cache.size > 800) cache.delete(cache.keys().next().value);
  return value;
}

async function request(url, { headers = {}, timeout = 7000 } = {}) {
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, Accept: 'application/json', ...headers },
    signal: AbortSignal.timeout(timeout)
  });
  if (!res.ok) {
    const err = new Error(`HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return res;
}
const getJson = async (url, opts) => (await request(url, opts)).json();

// Suchtext in einzelne Wörter ohne Lucene-Sonderzeichen zerlegen
const words = q => String(q ?? '').toLowerCase().replace(/[+\-&|!(){}[\]^"~*?:\\/]/g, ' ').split(/\s+/).filter(Boolean).slice(0, 8);

// ---------- MusicBrainz (höchstens eine Anfrage pro Sekunde) ----------
let mbChain = Promise.resolve(), mbLast = 0, mbWaiting = 0;
function mbQueue(fn) {
  if (mbWaiting >= 4) return Promise.reject(Object.assign(new Error('MusicBrainz ist gerade beschäftigt'), { busy: true }));
  mbWaiting++;
  const run = async () => {
    const wait = mbLast + 1100 - Date.now();
    if (wait > 0) await sleep(wait);
    mbLast = Date.now();
    try {
      try { return await fn(); } catch (e) {
        // 503 = MusicBrainz drosselt gerade: einmal kurz warten und wiederholen
        if (e.status !== 503) throw e;
        await sleep(1500);
        mbLast = Date.now();
        return await fn();
      }
    } finally { mbWaiting--; }
  };
  const p = mbChain.then(run, run);
  mbChain = p.catch(() => {});
  return p;
}

const credit = ac => (Array.isArray(ac) ? ac.map(a => `${a.name || (a.artist && a.artist.name) || ''}${a.joinphrase || ''}`).join('').trim() : '');

function mapReleaseGroup(rg) {
  return {
    title: rg.title,
    attrs: { artist: credit(rg['artist-credit']), year: String(rg['first-release-date'] || '').slice(0, 4) },
    hint: rg['primary-type'] || '',
    source: 'MusicBrainz'
  };
}

function mapRelease(r) {
  const media = Array.isArray(r.media) ? r.media : [];
  const label = (r['label-info'] || []).map(l => l.label && l.label.name).find(Boolean) || '';
  return {
    title: r.title,
    attrs: {
      artist: credit(r['artist-credit']),
      year: String(r.date || '').slice(0, 4),
      label,
      format: (media[0] && media[0].format) || '',
      discs: media.reduce((s, m) => s + (m['disc-count'] || 1), 0) || 1
    },
    hint: (media[0] && media[0].format) || '',
    barcode: r.barcode || '',
    source: 'MusicBrainz'
  };
}

function dedupe(list, max) {
  const seen = new Set(), out = [];
  for (const s of list) {
    const key = `${s.title}|${s.attrs.artist || s.attrs.publisher || ''}`.toLowerCase();
    if (!s.title || seen.has(key)) continue;
    seen.add(key);
    out.push(s);
    if (out.length >= max) break;
  }
  return out;
}

/** Alben zum getippten Text; ist der Künstler schon eingetragen, wird nur bei ihm gesucht. */
function musicSearch(q, artist = '') {
  const w = words(q);
  if (!w.length) return Promise.resolve([]);
  const last = w.length - 1;
  const parts = w.map((t, i) => {
    const term = i === last && t.length >= 2 ? `${t}*` : t;
    return artist ? `releasegroup:${term}` : `(releasegroup:${term} OR artist:${term})`;
  });
  for (const t of words(artist)) parts.push(`artist:${t}`);
  const query = parts.join(' AND ');
  return cached(`mb:rg:${query}`, () => mbQueue(async () => {
    const d = await getJson(`https://musicbrainz.org/ws/2/release-group?fmt=json&limit=12&query=${encodeURIComponent(query)}`);
    return dedupe((d['release-groups'] || []).map(mapReleaseGroup), 6);
  }));
}

function musicBarcode(code) {
  const query = `barcode:(${barcodeVariants(code).join(' OR ')})`;
  return cached(`mb:bc:${code}`, () => mbQueue(async () => {
    const d = await getJson(`https://musicbrainz.org/ws/2/release?fmt=json&limit=5&query=${encodeURIComponent(query)}`);
    return dedupe((d.releases || []).map(mapRelease), 3);
  }));
}

// ---------- UPCitemdb: Barcode → Produktname ----------
function productBarcode(code) {
  return cached(`upc:${code}`, async () => {
    let d;
    try {
      d = await getJson(`https://api.upcitemdb.com/prod/trial/lookup?upc=${encodeURIComponent(code)}`);
    } catch (e) {
      if (e.status === 404 || e.status === 400) return [];
      if (e.status === 429) throw Object.assign(new Error('Produktdatenbank: Limit für heute erreicht'), { limit: true });
      throw e;
    }
    return (d.items || []).slice(0, 2).map(it => {
      const num = /#\s?(\d{1,4})\b/.exec(it.title || '');
      return {
        title: cleanProductTitle(it.title, it.brand),
        attrs: { publisher: it.brand || '', number: num ? num[1] : '' },
        hint: it.brand || '',
        brand: it.brand || '',
        category: it.category || '',
        source: 'UPCitemdb'
      };
    }).filter(s => s.title);
  });
}

// ---------- Brettspiele ----------
const xmlText = s => String(s ?? '')
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

const playersText = (min, max) => (min && max && min !== max ? `${min}–${max}` : String(min || max || ''));

/** BoardGameGeek XML API 2 – braucht seit Herbst 2025 ein Token (Variable BGG_TOKEN). */
async function bggSearch(q, token) {
  const headers = { Authorization: `Bearer ${token}`, Accept: 'application/xml' };
  const xml = await (await request(`https://boardgamegeek.com/xmlapi2/search?type=boardgame,boardgameexpansion&query=${encodeURIComponent(q)}`, { headers })).text();
  const found = [];
  for (const m of xml.matchAll(/<item type="([^"]+)" id="(\d+)">([\s\S]*?)<\/item>/g)) {
    const name = /<name type="[^"]*" value="([^"]*)"/.exec(m[3]);
    const year = /<yearpublished value="(\d+)"/.exec(m[3]);
    if (name) found.push({ id: m[2], expansion: m[1] === 'boardgameexpansion', title: xmlText(name[1]), year: year ? year[1] : '' });
  }
  // Die Suche ist unsortiert: Treffer, die mit dem Suchtext beginnen, zuerst, dann kurze Namen
  const ql = q.toLowerCase();
  const rank = f => (f.title.toLowerCase() === ql ? 0 : f.title.toLowerCase().startsWith(ql) ? 1 : 2) + (f.expansion ? 0.5 : 0);
  const top = found.sort((a, b) => rank(a) - rank(b) || a.title.length - b.title.length).slice(0, 6);
  if (!top.length) return [];
  const detail = new Map();
  try {
    const things = await (await request(`https://boardgamegeek.com/xmlapi2/thing?id=${top.map(t => t.id).join(',')}`, { headers })).text();
    for (const m of things.matchAll(/<item type="[^"]+" id="(\d+)">([\s\S]*?)<\/item>/g)) {
      const val = tag => { const x = new RegExp(`<${tag} value="([^"]*)"`).exec(m[2]); return x ? x[1] : ''; };
      const pub = /<link type="boardgamepublisher" id="\d+" value="([^"]*)"/.exec(m[2]);
      detail.set(m[1], { players: playersText(val('minplayers'), val('maxplayers')), duration: val('playingtime'), publisher: pub ? xmlText(pub[1]) : '' });
    }
  } catch { /* Details sind Zugabe */ }
  return top.map(t => ({
    title: t.title,
    attrs: { year: t.year, ...(detail.get(t.id) || {}) },
    hint: t.expansion ? 'Erweiterung' : 'Brettspiel',
    source: 'BoardGameGeek'
  }));
}

/** Wikidata – ohne Schlüssel nutzbar; deckt bekannte Spiele ab, Nischentitel eher nicht. */
async function wikidataSearch(q) {
  const api = 'https://www.wikidata.org/w/api.php?format=json';
  const s = await getJson(`${api}&action=wbsearchentities&language=de&uselang=de&type=item&limit=20&search=${encodeURIComponent(q)}`);
  const hits = (s.search || []).filter(h => /spiel|game|erweiterung|expansion/i.test(h.description || '')).slice(0, 6);
  if (!hits.length) return [];
  const claimsOf = new Map();
  try {
    const e = await getJson(`${api}&action=wbgetentities&props=claims&ids=${hits.map(h => h.id).join('|')}`);
    for (const [id, ent] of Object.entries(e.entities || {})) claimsOf.set(id, ent.claims || {});
  } catch { /* Details sind Zugabe */ }
  const value = (claims, p) => {
    const snak = claims[p] && claims[p][0] && claims[p][0].mainsnak;
    return snak && snak.datavalue ? snak.datavalue.value : null;
  };
  const amount = v => (v && v.amount ? Math.round(Number(v.amount)) : '');
  const pubIds = new Set();
  for (const c of claimsOf.values()) { const p = value(c, 'P123'); if (p && p.id) pubIds.add(p.id); }
  const pubName = new Map();
  if (pubIds.size) {
    try {
      const l = await getJson(`${api}&action=wbgetentities&props=labels&languages=de|en&ids=${[...pubIds].join('|')}`);
      for (const [id, ent] of Object.entries(l.entities || {})) {
        const lab = ent.labels && (ent.labels.de || ent.labels.en);
        if (lab) pubName.set(id, lab.value);
      }
    } catch { /* ohne Verlag weiter */ }
  }
  return hits.map(h => {
    const c = claimsOf.get(h.id) || {};
    const time = value(c, 'P577') || value(c, 'P571');
    const dur = value(c, 'P2047');
    const pub = value(c, 'P123');
    let minutes = amount(dur);
    if (minutes && dur.unit && /Q25235$/.test(dur.unit)) minutes *= 60; // Angabe in Stunden
    return {
      title: h.label || '',
      attrs: {
        year: time && time.time ? String(time.time).slice(1, 5) : '',
        players: playersText(amount(value(c, 'P1872')), amount(value(c, 'P1873'))),
        duration: minutes,
        publisher: pub && pub.id ? pubName.get(pub.id) || '' : ''
      },
      hint: h.description || 'Spiel',
      source: 'Wikidata'
    };
  }).filter(x => x.title);
}

function gameSearch(q) {
  const text = String(q ?? '').trim();
  if (text.length < 2) return Promise.resolve([]);
  const token = process.env.BGG_TOKEN;
  return cached(`game:${token ? 'bgg' : 'wd'}:${text.toLowerCase()}`, async () => dedupe(token ? await bggSearch(text, token) : await wikidataSearch(text), 6));
}

// DIAG (vorübergehend): welche Abfrageform verträgt die MusicBrainz-Suche?
async function diag() {
  const forms = {
    P_plain: ['release', 'pink floyd wall'],
    O_or: ['release', '(release:pink OR artist:pink) AND (release:floyd OR artist:floyd) AND (release:wal* OR artist:wal*)'],
    F_fielded: ['release', 'release:wal* AND artist:pink AND artist:floyd'],
    T_title: ['release', 'release:abbey AND release:roa*'],
    G_group: ['release-group', 'releasegroup:abbey AND releasegroup:roa*']
  };
  const variants = {};
  for (let i = 1; i <= 3; i++) for (const [k, v] of Object.entries(forms)) variants[`${k}_${i}`] = v;
  const out = {};
  for (const [k, [ent, q]] of Object.entries(variants)) {
    await sleep(2500);
    try {
      const res = await fetch(`https://musicbrainz.org/ws/2/${ent}?fmt=json&limit=5&query=${encodeURIComponent(q)}`, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(12000) });
      const body = await res.text();
      let info = body.slice(0, 160);
      try { const d = JSON.parse(body); const l = d['release-groups'] || d.releases; if (l) info = l.slice(0, 4).map(r => `${r.title} – ${credit(r['artist-credit'])} (${r.date || r['first-release-date'] || ''}; ${(r.media || []).map(m => m.format).join('+')}; ${(r['release-group'] || {})['primary-type'] || r['primary-type'] || ''})`).join(' | '); } catch { /* Rohtext */ }
      out[k] = `${res.status}${res.status === 200 ? ': ' + info.slice(0, 90) : ''}`;
    } catch (e) { out[k] = `Fehler ${e.message}`; }
  }
  return out;
}

/** Beim Start einmal prüfen, ob die Quellen antworten – das Ergebnis steht im Log. */
async function selfTest() {
  const first = list => (list[0] ? `${list.length} Treffer, z. B. „${list[0].title}“ ${JSON.stringify(list[0].attrs)}` : 'keine Treffer');
  const out = {};
  for (const [name, fn] of [
    ['Musik-Suche', () => musicSearch('abbey road')],
    ['Musik-Barcode', () => musicBarcode('888837168618')],
    [`Spiele (${process.env.BGG_TOKEN ? 'BoardGameGeek' : 'Wikidata'})`, () => gameSearch('Catan')]
  ]) {
    try { out[name] = first(await fn()); } catch (e) { out[name] = `Fehler: ${e.message}`; }
  }
  return out;
}

module.exports = { musicSearch, musicBarcode, productBarcode, gameSearch, selfTest, diag, mapRelease, mapReleaseGroup, words };

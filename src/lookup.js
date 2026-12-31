// Online-Vorschläge. Jede Quelle liefert einheitlich { title, attrs, hint, source } – die Zuordnung
// zu den Feldern einer Kategorie macht lib.applyAttrs.
//
// - Alben beim Tippen: iTunes Search API (ohne Schlüssel; findet auch „pink floyd wall“ und halbe Wörter)
// - Platten per Barcode: MusicBrainz (liefert Label und Format). Die Abfrage macht der Browser selbst:
//   MusicBrainz drosselt pro IP und der Server teilt sich seine mit anderen. Der Server baut nur die
//   Adresse und ordnet die Antwort zu (/api/lookup/map).
//   Die Textsuche von MusicBrainz kam im Test (31.12.2026) von Server und Browser meist mit 503 zurück,
//   deshalb läuft das Tippen über iTunes.
// - Brett- und Kartenspiele: BoardGameGeek mit Token (BGG_TOKEN), sonst Wikidata
//   Kennt MusicBrainz den Code nicht, fragt der Server iTunes und Deezer nach dem Album zu diesem Code.
// - Barcodes allgemein: UPCitemdb, kostenloser Zugang ohne Schlüssel (100 Abfragen pro Tag und IP).
//   Auch das fragt zuerst der Browser ab: über die geteilte Server-IP war das Tageslimit schon beim
//   ersten Versuch aufgebraucht. Der Server ist nur noch die Rückfallebene.

const { barcodeVariants, cleanProductTitle, str } = require('./lib');

const CONTACT = process.env.RAILWAY_PUBLIC_DOMAIN ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}` : 'private Sammlungs-App';
const UA = `Sammlung/0.2 ( ${CONTACT} )`;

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

// ---------- MusicBrainz: Abfrage-URLs und Zuordnung ----------
const credit = ac => (Array.isArray(ac) ? ac.map(a => `${a.name || (a.artist && a.artist.name) || ''}${a.joinphrase || ''}`).join('').trim() : '');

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

const MB = 'https://musicbrainz.org/ws/2';
const musicBarcodeUrl = code => `${MB}/release?fmt=json&limit=5&query=${encodeURIComponent(`barcode:(${barcodeVariants(code).join(' OR ')})`)}`;

/** Antwort von MusicBrainz (vom Browser geholt) in Vorschläge umwandeln. */
function mapMusic(kind, body) {
  if (kind !== 'mb-barcode' || !body || typeof body !== 'object') return [];
  return dedupe((Array.isArray(body.releases) ? body.releases : []).slice(0, 25).map(mapRelease), 3);
}

// ---------- iTunes: Alben zum getippten Text ----------
/** „Rumours (Deluxe Edition)“ → Rumours, „X - Single“ → X mit Hinweis Single. */
function cleanAlbumTitle(name) {
  let title = String(name ?? '').trim(), hint = 'Album';
  const kind = / - (Single|EP)$/i.exec(title);
  if (kind) { hint = kind[1].toLowerCase() === 'ep' ? 'EP' : 'Single'; title = title.slice(0, kind.index); }
  const extra = /\s*[([][^)\]]*\b(remaster(ed)?|deluxe|edition|version|expanded|anniversary|bonus|remix|mix|mono|stereo)\b[^)\]]*[)\]]/gi;
  title = title.replace(extra, '').trim();
  return { title: title || String(name ?? '').trim(), hint };
}

/** Ist der Künstler schon eingetragen, wird er der Suche vorangestellt. */
function albumSearch(q, artist = '') {
  const term = words(`${artist} ${q}`).join(' ');
  if (term.length < 2) return Promise.resolve([]);
  return cached(`it:${term}`, async () => {
    const d = await getJson(`https://itunes.apple.com/search?media=music&entity=album&country=DE&limit=14&term=${encodeURIComponent(term)}`);
    return dedupe((Array.isArray(d.results) ? d.results : []).filter(r => r.collectionName).map(r => {
      const c = cleanAlbumTitle(r.collectionName);
      return { title: c.title, attrs: { artist: r.artistName || '', year: String(r.releaseDate || '').slice(0, 4) }, hint: c.hint, source: 'iTunes' };
    }), 6);
  });
}

// ---------- Album zum Barcode: iTunes, dann Deezer ----------
async function itunesUpc(code) {
  const d = await getJson(`https://itunes.apple.com/lookup?entity=album&country=DE&upc=${encodeURIComponent(code)}`);
  return (Array.isArray(d.results) ? d.results : []).filter(r => r.collectionName).map(r => {
    const c = cleanAlbumTitle(r.collectionName);
    return { title: c.title, attrs: { artist: r.artistName || '', year: String(r.releaseDate || '').slice(0, 4) }, hint: c.hint, source: 'iTunes' };
  });
}

async function deezerUpc(code) {
  const d = await getJson(`https://api.deezer.com/album/upc:${encodeURIComponent(code)}`);
  if (!d || d.error || !d.title) return [];
  const c = cleanAlbumTitle(d.title);
  return [{
    title: c.title,
    attrs: { artist: (d.artist && d.artist.name) || '', year: String(d.release_date || '').slice(0, 4), label: d.label || '' },
    hint: c.hint, source: 'Deezer'
  }];
}

/** Erst iTunes, dann Deezer, jeweils mit beiden Schreibweisen des Codes (12 und 13 Stellen). */
function albumBarcode(code) {
  return cached(`alb:${code}`, async () => {
    let failed = false;
    for (const source of [itunesUpc, deezerUpc]) {
      for (const v of barcodeVariants(code)) {
        try {
          const list = await source(v);
          if (list.length) return dedupe(list, 3);
        } catch { failed = true; }
      }
    }
    if (failed) throw new Error('Musikdatenbanken nicht erreichbar'); // nicht als „unbekannt“ merken
    return [];
  });
}

// ---------- UPCitemdb: Barcode → Produktname ----------
const productUrl = code => `https://api.upcitemdb.com/prod/trial/lookup?upc=${encodeURIComponent(code)}`;

function mapProduct(body) {
  const items = body && Array.isArray(body.items) ? body.items : [];
  return items.slice(0, 2).map(it => {
    const num = /#\s?(\d{1,4})\b/.exec(String(it.title || ''));
    return {
      title: cleanProductTitle(it.title, it.brand),
      attrs: { publisher: str(it.brand, 120), number: num ? num[1] : '' },
      hint: str(it.brand, 120),
      brand: str(it.brand, 120),
      category: str(it.category, 200),
      source: 'UPCitemdb'
    };
  }).filter(s => s.title);
}

/** Rückfallebene, falls der Browser die Produktdatenbank nicht erreicht. */
function productBarcode(code) {
  return cached(`upc:${code}`, async () => {
    try {
      return mapProduct(await getJson(productUrl(code)));
    } catch (e) {
      if (e.status === 404 || e.status === 400) return [];
      if (e.status === 429) throw Object.assign(new Error('Produktdatenbank: Limit für heute erreicht'), { limit: true });
      throw e;
    }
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

/** Beim Start einmal prüfen, ob die vom Server abgefragten Quellen antworten – das Ergebnis steht im Log. */
async function selfTest() {
  const first = list => (list[0] ? `${list.length} Treffer, z. B. „${list[0].title}“ ${JSON.stringify(list[0].attrs)}` : 'keine Treffer');
  const out = {};
  for (const [name, fn] of [
    ['Alben (iTunes)', () => albumSearch('abbey roa')],
    ['Album-Barcode (iTunes)', () => itunesUpc('888837168618')],
    ['Album-Barcode (Deezer)', () => deezerUpc('888837168618')],
    [`Spiele (${process.env.BGG_TOKEN ? 'BoardGameGeek' : 'Wikidata'})`, () => gameSearch('Catan')]
  ]) {
    try { out[name] = first(await fn()); } catch (e) { out[name] = `Fehler: ${e.message}`; }
  }
  return out;
}

module.exports = {
  albumSearch, albumBarcode, itunesUpc, deezerUpc, cleanAlbumTitle, musicBarcodeUrl, mapMusic,
  productUrl, mapProduct, productBarcode, gameSearch, selfTest, mapRelease, words
};

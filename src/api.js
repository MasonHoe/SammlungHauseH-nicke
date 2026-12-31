const express = require('express');
const db = require('./db');
const {
  ICONS, str, slugify, cleanFields, cleanData, parseBulk, toCsv, display,
  normalizeBarcode, applyAttrs, guessCategory, splitSeries, splitMainText
} = require('./lib');
const lookup = require('./lookup');

const router = express.Router();
const wrap = fn => (req, res, next) => fn(req, res, next).catch(next);
const bad = (res, msg, code = 400) => res.status(code).json({ error: msg });

// IDs in der URL müssen Zahlen sein
router.param('id', (req, res, next, id) => (/^\d{1,9}$/.test(id) ? next() : bad(res, 'Nicht gefunden', 404)));

const ITEM_COLS = 'id, category_id, title, data, status, qty, note, barcode, photo_v, created_at, updated_at';
const CAT_COLS = 'id, slug, name, icon, title_label, fields, lookup, sort';
const LOOKUPS = ['', 'music', 'boardgame'];

// ---------- Alles auf einmal: die App sucht und filtert lokal (auch offline) ----------
router.get('/data', wrap(async (req, res) => {
  const [categories, items] = await Promise.all([
    db.many(`SELECT ${CAT_COLS} FROM categories ORDER BY sort, id`),
    db.many(`SELECT ${ITEM_COLS} FROM items ORDER BY id`)
  ]);
  res.json({ categories, items, at: new Date() });
}));

// ---------- Kategorien ----------
function categoryInput(body) {
  const name = str(body.name, 60);
  if (!name) return { error: 'Name fehlt' };
  return {
    name,
    icon: ICONS.includes(body.icon) ? body.icon : 'box',
    title_label: str(body.title_label, 40) || 'Titel',
    fields: cleanFields(body.fields),
    lookup: LOOKUPS.includes(body.lookup) ? body.lookup : ''
  };
}

async function uniqueSlug(name) {
  const base = slugify(name) || 'kategorie';
  for (let i = 1; ; i++) {
    const slug = i === 1 ? base : `${base}-${i}`;
    if (!(await db.one('SELECT 1 FROM categories WHERE slug = $1', [slug]))) return slug;
  }
}

router.post('/categories', wrap(async (req, res) => {
  const c = categoryInput(req.body || {});
  if (c.error) return bad(res, c.error);
  const slug = await uniqueSlug(c.name);
  const row = await db.one(
    `INSERT INTO categories (slug, name, icon, title_label, fields, lookup, sort)
     VALUES ($1, $2, $3, $4, $5, $6, (SELECT coalesce(max(sort), 0) + 1 FROM categories))
     RETURNING ${CAT_COLS}`,
    [slug, c.name, c.icon, c.title_label, JSON.stringify(c.fields), c.lookup]
  );
  res.json(row);
}));

router.put('/categories/:id', wrap(async (req, res) => {
  const c = categoryInput(req.body || {});
  if (c.error) return bad(res, c.error);
  const row = await db.one(
    `UPDATE categories SET name = $2, icon = $3, title_label = $4, fields = $5, lookup = $6 WHERE id = $1
     RETURNING ${CAT_COLS}`,
    [req.params.id, c.name, c.icon, c.title_label, JSON.stringify(c.fields), c.lookup]
  );
  if (!row) return bad(res, 'Kategorie nicht gefunden', 404);
  res.json(row);
}));

// Reihenfolge: { ids: [3, 1, 2] }
router.post('/categories/order', wrap(async (req, res) => {
  const ids = (Array.isArray(req.body.ids) ? req.body.ids : []).map(Number).filter(Number.isInteger);
  for (let i = 0; i < ids.length; i++) await db.q('UPDATE categories SET sort = $2 WHERE id = $1', [ids[i], i + 1]);
  res.json({ ok: true });
}));

router.delete('/categories/:id', wrap(async (req, res) => {
  await db.q('DELETE FROM categories WHERE id = $1', [req.params.id]);
  res.json({ ok: true });
}));

// ---------- Einträge ----------
function itemInput(body, fields) {
  const title = str(body.title, 300);
  if (!title) return { error: 'Titel fehlt' };
  const qty = Math.min(999, Math.max(1, parseInt(body.qty, 10) || 1));
  return {
    title,
    data: cleanData(fields, body.data),
    status: body.status === 'wish' ? 'wish' : 'owned',
    qty,
    note: String(body.note ?? '').trim().slice(0, 2000),
    barcode: normalizeBarcode(body.barcode)
  };
}

const getCategory = id => db.one('SELECT id, fields FROM categories WHERE id = $1', [parseInt(id, 10) || 0]);

router.post('/items', wrap(async (req, res) => {
  const cat = await getCategory(req.body.category_id);
  if (!cat) return bad(res, 'Kategorie nicht gefunden', 404);
  const it = itemInput(req.body, cat.fields);
  if (it.error) return bad(res, it.error);
  const row = await db.one(
    `INSERT INTO items (category_id, title, data, status, qty, note, barcode) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING ${ITEM_COLS}`,
    [cat.id, it.title, JSON.stringify(it.data), it.status, it.qty, it.note, it.barcode]
  );
  res.json(row);
}));

// Mehrere auf einmal: { category_id, text, status }
router.post('/items/bulk', wrap(async (req, res) => {
  const cat = await getCategory(req.body.category_id);
  if (!cat) return bad(res, 'Kategorie nicht gefunden', 404);
  const parsed = parseBulk(req.body.text, cat.fields);
  if (!parsed.length) return bad(res, 'Keine Zeilen gefunden');
  const status = req.body.status === 'wish' ? 'wish' : 'owned';
  const rows = [];
  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');
    for (const p of parsed) {
      const r = await client.query(
        `INSERT INTO items (category_id, title, data, status) VALUES ($1, $2, $3, $4) RETURNING ${ITEM_COLS}`,
        [cat.id, p.title, JSON.stringify(cleanData(cat.fields, p.data)), status]
      );
      rows.push(r.rows[0]);
    }
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
  res.json({ items: rows });
}));

router.put('/items/:id', wrap(async (req, res) => {
  const cur = await db.one('SELECT id, category_id FROM items WHERE id = $1', [req.params.id]);
  if (!cur) return bad(res, 'Eintrag nicht gefunden', 404);
  const cat = await getCategory(req.body.category_id || cur.category_id);
  if (!cat) return bad(res, 'Kategorie nicht gefunden', 404);
  const it = itemInput(req.body, cat.fields);
  if (it.error) return bad(res, it.error);
  const row = await db.one(
    `UPDATE items SET category_id = $2, title = $3, data = $4, status = $5, qty = $6, note = $7, barcode = $8, updated_at = now()
     WHERE id = $1 RETURNING ${ITEM_COLS}`,
    [cur.id, cat.id, it.title, JSON.stringify(it.data), it.status, it.qty, it.note, it.barcode]
  );
  res.json(row);
}));

// Schnellaktion ohne das ganze Formular: Status (z. B. „Gekauft“) oder ein Ja/Nein-Feld
router.patch('/items/:id', wrap(async (req, res) => {
  const cur = await db.one('SELECT id, category_id, data, status FROM items WHERE id = $1', [req.params.id]);
  if (!cur) return bad(res, 'Eintrag nicht gefunden', 404);
  const cat = await getCategory(cur.category_id);
  const status = ['owned', 'wish'].includes(req.body.status) ? req.body.status : cur.status;
  const data = cleanData(cat.fields, { ...cur.data, ...(req.body.data || {}) });
  const row = await db.one(
    `UPDATE items SET status = $2, data = $3, updated_at = now() WHERE id = $1 RETURNING ${ITEM_COLS}`,
    [cur.id, status, JSON.stringify(data)]
  );
  res.json(row);
}));

router.delete('/items/:id', wrap(async (req, res) => {
  await db.q('DELETE FROM items WHERE id = $1', [req.params.id]);
  res.json({ ok: true });
}));

// ---------- Fotos (im Browser verkleinert, als Data-URL hochgeladen) ----------
function decodeImage(dataUrl, maxBytes) {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
  if (!m) return null;
  const buf = Buffer.from(m[2], 'base64');
  if (!buf.length || buf.length > maxBytes) return null;
  return { mime: m[1], buf };
}

router.put('/items/:id/photo', wrap(async (req, res) => {
  const image = decodeImage(req.body.image, 2 * 1024 * 1024);
  const thumb = decodeImage(req.body.thumb, 200 * 1024);
  if (!image || !thumb) return bad(res, 'Bild ungültig oder zu groß');
  const row = await db.one(
    `UPDATE items SET photo_v = photo_v + 1, updated_at = now() WHERE id = $1 RETURNING ${ITEM_COLS}`,
    [req.params.id]
  );
  if (!row) return bad(res, 'Eintrag nicht gefunden', 404);
  await db.q(
    `INSERT INTO photos (item_id, thumb, image, mime) VALUES ($1, $2, $3, $4)
     ON CONFLICT (item_id) DO UPDATE SET thumb = EXCLUDED.thumb, image = EXCLUDED.image, mime = EXCLUDED.mime`,
    [row.id, thumb.buf, image.buf, image.mime]
  );
  res.json(row);
}));

router.delete('/items/:id/photo', wrap(async (req, res) => {
  await db.q('DELETE FROM photos WHERE item_id = $1', [req.params.id]);
  const row = await db.one(`UPDATE items SET photo_v = 0, updated_at = now() WHERE id = $1 RETURNING ${ITEM_COLS}`, [req.params.id]);
  if (!row) return bad(res, 'Eintrag nicht gefunden', 404);
  res.json(row);
}));

/** Bild ausliefern. Die Version steckt in der URL, deshalb darf der Browser es dauerhaft behalten. */
async function sendPhoto(req, res) {
  const col = req.params.size === 'thumb' ? 'thumb' : 'image';
  const row = await db.one(`SELECT ${col} AS bytes, mime FROM photos WHERE item_id = $1`, [parseInt(req.params.id, 10) || 0]);
  if (!row) return res.status(404).end();
  res.set('Cache-Control', 'private, max-age=31536000, immutable');
  res.type(col === 'thumb' ? 'image/jpeg' : row.mime).send(row.bytes);
}

// ---------- Online-Vorschläge ----------
// ?q=Text[&category=ID][&artist=…]  → Vorschläge zum Eintragen (Musik, Brettspiele)
// ?barcode=EAN[&category=ID]         → Produkt zum gescannten Code
const subLine = (s) => [s.attrs.artist, s.attrs.publisher, s.attrs.year, s.hint].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(' · ');

function toSuggestion(cat, s, barcode = '') {
  const split = splitSeries(cat.fields, s.title);
  return {
    category_id: cat.id,
    title: split.title,
    data: cleanData(cat.fields, { ...applyAttrs(cat.fields, s.attrs), ...split.data }),
    barcode: barcode || '',
    sub: subLine(s),
    source: s.source
  };
}

// Produkt aus der Produktdatenbank: Kategorie raten, „Künstler - Album“ bzw. Reihe aus dem Titel ziehen
function productSuggestion(cats, preferred, s, code) {
  const cat = preferred || guessCategory(cats, s) || cats[0];
  const sug = toSuggestion(cat, s, code);
  const split = splitMainText(cat.fields, sug.title);
  return { ...sug, title: split.title, data: cleanData(cat.fields, { ...sug.data, ...split.data }) };
}

router.get('/lookup', wrap(async (req, res) => {
  const cats = await db.many(`SELECT ${CAT_COLS} FROM categories ORDER BY sort, id`);
  const preferred = cats.find(c => c.id === (parseInt(req.query.category, 10) || 0)) || null;
  const suggestions = [], notes = [], tasks = [];
  const settle = async (label, promise, onOk) => {
    try { onOk(await promise); } catch (e) {
      console.error(`Lookup ${label}:`, e.message);
      notes.push(e.limit ? e.message : `${label} ist gerade nicht erreichbar`);
    }
  };

  if (req.query.barcode !== undefined) {
    const code = normalizeBarcode(req.query.barcode);
    if (!code) return bad(res, 'Barcode ungültig');
    const musicCat = preferred && preferred.lookup === 'music' ? preferred : cats.find(c => c.lookup === 'music');
    const music = !!musicCat && (!preferred || preferred.lookup === 'music');
    const step = String(req.query.step || 'first');
    const done = extra => res.json({ barcode: code, suggestions, notes, tasks, ...extra });

    // 1. Platten: MusicBrainz, vom Browser abgefragt (siehe lookup.js)
    if (step === 'first' && music) {
      tasks.push({ kind: 'mb-barcode', category_id: musicCat.id, url: lookup.musicBarcodeUrl(code) });
      return done({ next: 'fallback' });
    }
    // 2. Album zum Code bei iTunes/Deezer, sonst Produktdatenbank – ebenfalls zuerst über den Browser
    if (step === 'first' || step === 'fallback') {
      if (music) {
        await settle('Musikdatenbank', lookup.albumBarcode(code), list => list.forEach(s => suggestions.push(toSuggestion(musicCat, s, code))));
        if (suggestions.length) return done();
      }
      tasks.push({ kind: 'upc', category_id: preferred ? preferred.id : null, url: lookup.productUrl(code) });
      return done({ next: 'product' });
    }
    // 3. Rückfallebene: Produktdatenbank vom Server aus
    await settle('Produktdatenbank', lookup.productBarcode(code), list => list.forEach(s => suggestions.push(productSuggestion(cats, preferred, s, code))));
    if (!suggestions.length) console.log(`Lookup Barcode ${code}: nichts gefunden${notes.length ? ` (${notes.join('; ')})` : ''}`);
    return done();
  }

  const q = str(req.query.q, 120);
  if (q.length < 3) return res.json({ suggestions, notes, tasks });
  // Ohne Kategorie (Suche auf der Startseite): je Quelle die passendste Kategorie
  const firstOf = kind => {
    const list = cats.filter(c => c.lookup === kind);
    return (kind === 'boardgame' && list.find(c => /brett|board|gesellschaft/i.test(c.name))) || list[0];
  };
  const targets = preferred ? [preferred] : ['music', 'boardgame'].map(firstOf).filter(Boolean);
  await Promise.all(targets.map(cat => {
    if (cat.lookup === 'music') {
      return settle('Musikdatenbank', lookup.albumSearch(q, preferred ? str(req.query.artist, 120) : ''), list => list.forEach(s => suggestions.push(toSuggestion(cat, s))));
    }
    if (cat.lookup === 'boardgame') {
      return settle('Spieledatenbank', lookup.gameSearch(q), list => list.forEach(s => suggestions.push(toSuggestion(cat, s))));
    }
    return null;
  }));
  res.json({ suggestions, notes, tasks });
}));

// Antworten, die der Browser selbst geholt hat (MusicBrainz, UPCitemdb), auf die Felder der Kategorie abbilden
router.post('/lookup/map', wrap(async (req, res) => {
  const cats = await db.many(`SELECT ${CAT_COLS} FROM categories ORDER BY sort, id`);
  const cat = cats.find(c => c.id === (parseInt(req.body.category_id, 10) || 0)) || null;
  const code = normalizeBarcode(req.body.barcode);
  if (req.body.kind === 'upc') {
    if (!cats.length) return res.json({ suggestions: [] });
    const list = lookup.mapProduct(req.body.body);
    if (!list.length) console.log(`Lookup Barcode ${code}: nichts gefunden`);
    return res.json({ suggestions: list.map(s => productSuggestion(cats, cat, s, code)) });
  }
  if (!cat) return bad(res, 'Kategorie nicht gefunden', 404);
  res.json({ suggestions: lookup.mapMusic(req.body.kind, req.body.body).map(s => toSuggestion(cat, s, code)) });
}));

// ---------- Export ----------
router.get('/export.csv', wrap(async (req, res) => {
  const cats = await db.many('SELECT id, name, title_label, fields FROM categories ORDER BY sort, id');
  const items = await db.many('SELECT category_id, title, data, status, qty, note, barcode, created_at FROM items ORDER BY category_id, title');
  const byId = new Map(cats.map(c => [c.id, c]));
  const rows = [['Kategorie', 'Titel', 'Zusatz', 'Status', 'Anzahl', 'Details', 'Notiz', 'Barcode', 'Angelegt']];
  for (const it of items) {
    const c = byId.get(it.category_id);
    const main = c.fields.find(f => f.main);
    const details = c.fields
      .filter(f => f !== main && display(f, it.data[f.key]))
      .map(f => `${f.label}: ${display(f, it.data[f.key])}`)
      .join(', ');
    rows.push([
      c.name, it.title, main ? display(main, it.data[main.key]) : '',
      it.status === 'wish' ? 'Wunschliste' : 'Vorhanden', it.qty, details, it.note, it.barcode,
      new Date(it.created_at).toISOString().slice(0, 10)
    ]);
  }
  res.set('Content-Disposition', `attachment; filename="sammlung-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.type('text/csv; charset=utf-8').send('\ufeff' + toCsv(rows));
}));

router.get('/export.json', wrap(async (req, res) => {
  const categories = await db.many('SELECT * FROM categories ORDER BY sort, id');
  const items = await db.many(`SELECT ${ITEM_COLS} FROM items ORDER BY id`);
  res.set('Content-Disposition', `attachment; filename="sammlung-${new Date().toISOString().slice(0, 10)}.json"`);
  res.json({ exported_at: new Date(), categories, items });
}));

/** Erster Start: Standard-Kategorien anlegen. */
async function seed() {
  const { n } = await db.one('SELECT count(*)::int AS n FROM categories');
  if (n > 0) return;
  const presets = require('./presets.json');
  for (let i = 0; i < presets.length; i++) {
    const p = presets[i];
    await db.q(
      'INSERT INTO categories (slug, name, icon, title_label, fields, lookup, sort) VALUES ($1, $2, $3, $4, $5, $6, $7)',
      [p.slug, p.name, p.icon, p.title_label, JSON.stringify(cleanFields(p.fields)), p.lookup || '', i + 1]
    );
  }
  console.log('Standard-Kategorien angelegt');
}

module.exports = { router, seed, sendPhoto, wrap };

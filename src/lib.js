// Reine Logik ohne Datenbank – getestet in test/lib.test.js

const FIELD_TYPES = ['text', 'number', 'select', 'check'];
const ICONS = ['disc', 'key', 'dice', 'figure', 'book', 'film', 'gamepad', 'cards', 'bricks', 'box'];

const str = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

function slugify(input, sep = '-') {
  const s = String(input ?? '')
    .toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, sep)
    .replace(new RegExp(`^\\${sep}+|\\${sep}+$`, 'g'), '');
  return s.slice(0, 40);
}

/** Felddefinitionen einer Kategorie prüfen und aufräumen. Bestehende Schlüssel bleiben erhalten. */
function cleanFields(input) {
  const out = [];
  const keys = new Set();
  let mainSet = false;
  for (const raw of Array.isArray(input) ? input.slice(0, 20) : []) {
    const label = str(raw && raw.label, 40);
    if (!label) continue;
    const type = FIELD_TYPES.includes(raw.type) ? raw.type : 'text';
    let key = /^[a-z0-9_]{1,40}$/.test(raw.key || '') ? raw.key : slugify(label, '_') || 'feld';
    for (let i = 2; keys.has(key); i++) key = `${key.replace(/_\d+$/, '')}_${i}`;
    keys.add(key);
    const field = { key, label, type };
    if (type === 'select') {
      const opts = Array.isArray(raw.options) ? raw.options : String(raw.options ?? '').split(',');
      field.options = [...new Set(opts.map(o => str(o, 60)).filter(Boolean))].slice(0, 50);
    }
    if (raw.main && !mainSet && (type === 'text' || type === 'select')) {
      field.main = true;
      mainSet = true;
    }
    out.push(field);
  }
  return out;
}

/** Werte eines Eintrags auf die Felder der Kategorie zuschneiden. Leere Werte fallen weg. */
function cleanData(fields, data) {
  const out = {};
  if (!data || typeof data !== 'object') return out;
  for (const f of fields) {
    const v = data[f.key];
    if (v === undefined || v === null || v === '') continue;
    if (f.type === 'check') {
      if (v === true || v === 'true' || v === 'on' || v === 1) out[f.key] = true;
    } else if (f.type === 'number') {
      const n = Number(String(v).replace(',', '.'));
      if (Number.isFinite(n)) out[f.key] = n;
    } else {
      const s = str(v, f.type === 'select' ? 60 : 300);
      if (s) out[f.key] = s;
    }
  }
  return out;
}

/**
 * Mehrere Einträge auf einmal: eine Zeile pro Eintrag.
 * Hat die Kategorie ein Text-Hauptfeld (z. B. Künstler), wird „Künstler – Titel“ getrennt.
 */
function parseBulk(text, fields) {
  const main = fields.find(f => f.main && f.type === 'text');
  const out = [];
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const clean = str(line, 400);
    if (!clean) continue;
    const m = main && clean.match(/^(.+?)\s+[–—-]\s+(.+)$/);
    if (m) out.push({ title: str(m[2], 300), data: { [main.key]: str(m[1], 300) } });
    else out.push({ title: str(clean, 300), data: {} });
    if (out.length >= 500) break;
  }
  return out;
}

/** CSV für Excel (Semikolon, CRLF). */
function toCsv(rows) {
  const cell = v => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[";\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return rows.map(r => r.map(cell).join(';')).join('\r\n') + '\r\n';
}

/** Lesbarer Wert eines Feldes. */
function display(field, value) {
  if (value === undefined || value === null || value === '') return '';
  if (field.type === 'check') return value ? 'Ja' : '';
  return String(value);
}


// ---------- Barcodes ----------
/** Nur Ziffern, 8–14 Stellen (EAN-8, UPC-A, EAN-13, GTIN-14). Sonst ''. */
function normalizeBarcode(v) {
  const d = String(v ?? '').replace(/[\s-]/g, '');
  return /^\d{8,14}$/.test(d) ? d : '';
}

/** Prüfziffer nach GS1 (EAN-8, UPC-A, EAN-13). */
function validBarcode(code) {
  if (!/^(\d{8}|\d{12}|\d{13})$/.test(code)) return false;
  const digits = code.split('').map(Number);
  const check = digits.pop();
  const sum = digits.reverse().reduce((s, d, i) => s + d * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === check;
}

/** UPC-A (12 Stellen) und EAN-13 mit führender 0 meinen dasselbe Produkt. */
function barcodeVariants(code) {
  const out = [code];
  if (code.length === 12) out.push('0' + code);
  if (code.length === 13 && code.startsWith('0')) out.push(code.slice(1));
  return out;
}

// ---------- Online-Vorschläge auf die Felder einer Kategorie abbilden ----------
// Die Felder sind frei benennbar – zugeordnet wird deshalb über den Feldnamen.
const ATTR_HINTS = {
  artist: /kuenstler|artist|interpret|band|musiker/,
  year: /jahr|year|erschienen|erscheinung/,
  label: /^label$|plattenfirma|plattenlabel/,
  format: /format/,
  publisher: /verlag|publisher|hersteller|marke|brand/,
  players: /spieler|player/,
  duration: /dauer|spielzeit|minuten|duration/,
  number: /nummer|number|^nr$/
};

function matchOption(options, value) {
  const v = slugify(value, ' ');
  if (!v) return '';
  const opts = (options || []).map(o => [o, slugify(o, ' ')]);
  const exact = opts.find(([, s]) => s === v);
  if (exact) return exact[0];
  const part = opts.find(([, s]) => s && (v.includes(s) || s.includes(v)));
  return part ? part[0] : '';
}

/** MusicBrainz-Format ("12\" Vinyl", 2 Scheiben) auf die eigenen Auswahlwerte (LP, Doppel-LP, Single 7" …). */
function matchFormat(options, format, discs) {
  const f = String(format || '').toLowerCase();
  const opts = options || [];
  const find = re => opts.find(o => re.test(o.toLowerCase())) || '';
  if (/box/.test(f)) return find(/box/);
  if (/7"/.test(f)) return find(/7/) || find(/single/);
  if (/10"|12"|vinyl|lp/.test(f)) {
    if (discs >= 2) return find(/doppel|2\s*lp|2xlp/) || find(/^lp$/);
    return find(/^lp$/) || find(/\blp\b/);
  }
  return matchOption(opts, format);
}

function applyAttrs(fields, attrs) {
  const data = {};
  if (!attrs) return data;
  for (const f of fields) {
    const name = `${slugify(f.key, '_')} ${slugify(f.label, '_')}`;
    const attr = Object.keys(ATTR_HINTS).find(a => name.split(' ').some(n => ATTR_HINTS[a].test(n)));
    if (!attr || attrs[attr] === undefined || attrs[attr] === null || attrs[attr] === '') continue;
    const v = attrs[attr];
    if (f.type === 'check') continue;
    if (f.type === 'number') {
      const n = Number(String(v).replace(/[^\d.,]/g, '').replace(',', '.'));
      if (Number.isFinite(n) && n > 0) data[f.key] = n;
    } else if (f.type === 'select') {
      const o = attr === 'format' ? matchFormat(f.options, v, attrs.discs) : matchOption(f.options, v);
      if (o) data[f.key] = o;
    } else {
      data[f.key] = str(v, 300);
    }
  }
  return data;
}

/** Händler-Titel aus Produktdatenbanken etwas aufräumen ("Kosmos-exit - …, Partyspiel-toys/spielz"). */
function cleanProductTitle(title, brand) {
  let t = str(title, 300);
  const parts = t.split(/,\s*/);
  while (parts.length > 1 && /toys|spielz|games?\b|\/|partyspiel|brettspiel|gesellschaftsspiel/i.test(parts[parts.length - 1])) parts.pop();
  t = parts.join(', ');
  if (brand) {
    const b = brand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    t = t.replace(new RegExp(`^${b}\\s*[-–:,]?\\s*`, 'i'), '');
  }
  t = t.replace(/\s{2,}/g, ' ').trim();
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : str(title, 300);
}

/** Zu einem Produkt die passende Kategorie raten (Name der Kategorie kommt im Produkttitel vor). */
function guessCategory(cats, product) {
  const text = slugify(`${product.title} ${product.brand || ''}`, ' ').split(' ');
  const generic = new Set(['spiele', 'spiel', 'pops', 'sammlung', 'meine', 'unsere', 'und']);
  for (const c of cats) {
    const words = slugify(c.name, ' ').split(' ').filter(w => w.length >= 4 && !generic.has(w));
    if (words.some(w => text.includes(w))) return c;
  }
  if (/vinyl|\blp\b|schallplatte/i.test(product.title)) {
    const music = cats.find(c => c.lookup === 'music');
    if (music) return music;
  }
  if (/game|spiel|puzzle/i.test(`${product.category || ''} ${product.title}`)) {
    const games = cats.filter(c => c.lookup === 'boardgame');
    return games.find(c => /brett|board|gesellschaft/i.test(c.name)) || games[0] || null;
  }
  return null;
}

/** Händler-Titel „Künstler - Album (Vinyl)“ aufteilen, wenn die Kategorie ein Text-Hauptfeld hat. */
function splitMainText(fields, title) {
  const main = fields.find(f => f.main && f.type === 'text');
  const m = main && String(title).match(/^(.+?)\s+[–—-]\s+(.+)$/);
  if (!m) return { title, data: {} };
  const rest = m[2].replace(/\s*[[(][^\])]*\b(vinyl|lp|schallplatte)\b[^\])]*[\])]\s*$/i, '').trim();
  return { title: rest || m[2], data: { [main.key]: m[1].trim() } };
}

/**
 * Beginnt der Titel mit einem Auswahlwert des Hauptfelds ("EXIT – Das Spiel – Die Grabkammer …"),
 * wird der Wert ins Feld übernommen und aus dem Titel entfernt.
 */
function splitSeries(fields, title) {
  const main = fields.find(f => f.main && f.type === 'select');
  if (!main) return { title, data: {} };
  const t = slugify(title, ' ');
  const hit = (main.options || [])
    .map(o => [o, slugify(o, ' ')])
    .filter(([, s]) => s && (t === s || t.startsWith(s + ' ')))
    .sort((a, b) => b[1].length - a[1].length)[0];
  if (!hit) return { title, data: {} };
  const words = hit[1].split(' ').length;
  const rest = title.replace(new RegExp(`^(?:[^\\p{L}\\p{N}]*[\\p{L}\\p{N}]+){${words}}[^\\p{L}\\p{N}]*`, 'u'), '').trim();
  return { title: rest || title, data: { [main.key]: hit[0] } };
}

module.exports = {
  FIELD_TYPES, ICONS, str, slugify, cleanFields, cleanData, parseBulk, toCsv, display,
  normalizeBarcode, validBarcode, barcodeVariants, applyAttrs, matchFormat, cleanProductTitle, guessCategory, splitSeries, splitMainText
};

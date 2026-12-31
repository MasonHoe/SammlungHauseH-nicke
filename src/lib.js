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

module.exports = { FIELD_TYPES, ICONS, str, slugify, cleanFields, cleanData, parseBulk, toCsv, display };

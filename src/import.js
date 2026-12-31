// Einmaliger Import über die Railway-Variable IMPORT_JSON – so landen Listen in der Datenbank,
// ohne dass die Daten im Repo stehen. Format:
//   { "id": "eindeutiger-name", "category": "slug",
//     "add_options": { "feldschluessel": ["neuer Auswahlwert", …] },
//     "items": [{ "title": "…", "data": { … }, "status": "owned|wish", "qty": 1, "note": "…" }] }
// Jede id läuft genau einmal (Merker in settings). Titel, die es in der Kategorie schon gibt, werden übersprungen.

const db = require('./db');
const { cleanData, str, normalizeBarcode } = require('./lib');

async function importFromEnv(raw = process.env.IMPORT_JSON) {
  if (!raw || !raw.trim()) return null;
  let spec;
  try { spec = JSON.parse(raw); } catch (e) { console.error('Import: IMPORT_JSON ist kein gültiges JSON –', e.message); return null; }
  const id = str(spec.id, 80);
  if (!id || !Array.isArray(spec.items)) { console.error('Import: id oder items fehlen'); return null; }
  const flag = `import:${id}`;
  if (await db.getSetting(flag)) return null;

  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');
    const cat = (await client.query('SELECT id, name, fields FROM categories WHERE slug = $1 FOR UPDATE', [str(spec.category, 60)])).rows[0];
    if (!cat) throw new Error(`Kategorie „${spec.category}“ gibt es nicht`);

    // fehlende Auswahlwerte ergänzen (bestehende bleiben, Reihenfolge auch)
    let fields = cat.fields, changed = false;
    for (const [key, options] of Object.entries(spec.add_options || {})) {
      const f = fields.find(x => x.key === key && x.type === 'select');
      if (!f || !Array.isArray(options)) continue;
      for (const o of options.map(x => str(x, 60)).filter(Boolean)) {
        if (!(f.options || []).includes(o)) { f.options = [...(f.options || []), o]; changed = true; }
      }
    }
    if (changed) await client.query('UPDATE categories SET fields = $2 WHERE id = $1', [cat.id, JSON.stringify(fields)]);

    const have = new Set((await client.query('SELECT lower(title) AS t FROM items WHERE category_id = $1', [cat.id])).rows.map(r => r.t));
    let added = 0;
    const skipped = [];
    for (const it of spec.items.slice(0, 2000)) {
      const title = str(it && it.title, 300);
      if (!title) continue;
      if (have.has(title.toLowerCase())) { skipped.push(title); continue; }
      have.add(title.toLowerCase());
      await client.query(
        'INSERT INTO items (category_id, title, data, status, qty, note, barcode) VALUES ($1, $2, $3, $4, $5, $6, $7)',
        [cat.id, title, JSON.stringify(cleanData(fields, it.data)), it.status === 'wish' ? 'wish' : 'owned',
          Math.min(999, Math.max(1, parseInt(it.qty, 10) || 1)), String(it.note ?? '').trim().slice(0, 2000), normalizeBarcode(it.barcode)]
      );
      added++;
    }
    await client.query(
      'INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value',
      [flag, JSON.stringify({ at: new Date(), added, skipped: skipped.length })]
    );
    await client.query('COMMIT');
    console.log(`Import ${id}: ${added} in „${cat.name}“ angelegt, ${skipped.length} schon vorhanden${skipped.length ? ` (${skipped.join('; ')})` : ''}`);
    return { added, skipped };
  } catch (e) {
    await client.query('ROLLBACK');
    console.error(`Import ${id} abgebrochen, nichts geändert:`, e.message);
    return null;
  } finally {
    client.release();
  }
}

module.exports = { importFromEnv };

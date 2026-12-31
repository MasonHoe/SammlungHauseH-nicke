const test = require('node:test');
const assert = require('node:assert/strict');
const { slugify, cleanFields, cleanData, parseBulk, toCsv } = require('../src/lib');

test('slugify: Umlaute und Sonderzeichen', () => {
  assert.equal(slugify('Funko Pops'), 'funko-pops');
  assert.equal(slugify('Bücher & Hörspiele'), 'buecher-hoerspiele');
  assert.equal(slugify('Pressung / Farbe', '_'), 'pressung_farbe');
  assert.equal(slugify('  '), '');
});

test('cleanFields: Schlüssel bleiben, neue werden abgeleitet, nur ein Hauptfeld', () => {
  const f = cleanFields([
    { key: 'kuenstler', label: 'Interpret', type: 'text', main: true },
    { label: 'Format', type: 'select', options: 'LP, EP, LP, ', main: true },
    { label: 'Format', type: 'unsinn' },
    { label: '   ' },
    { label: 'Gespielt', type: 'check', main: true }
  ]);
  assert.deepEqual(f.map(x => x.key), ['kuenstler', 'format', 'format_2', 'gespielt']);
  assert.deepEqual(f[1].options, ['LP', 'EP']);
  assert.equal(f[2].type, 'text');
  assert.deepEqual(f.filter(x => x.main).map(x => x.key), ['kuenstler']);
});

test('cleanData: nur bekannte Felder, Typen, leere Werte fallen weg', () => {
  const fields = cleanFields([
    { label: 'Künstler', type: 'text' }, { label: 'Jahr', type: 'number' },
    { label: 'Gespielt', type: 'check' }, { label: 'Format', type: 'select', options: ['LP'] }
  ]);
  assert.deepEqual(
    cleanData(fields, { kuenstler: '  Pink   Floyd ', jahr: '1979', gespielt: true, format: 'LP', fremd: 'x' }),
    { kuenstler: 'Pink Floyd', jahr: 1979, gespielt: true, format: 'LP' }
  );
  assert.deepEqual(cleanData(fields, { kuenstler: '', jahr: 'abc', gespielt: false, format: '' }), {});
  assert.deepEqual(cleanData(fields, { jahr: '7,5' }), { jahr: 7.5 });
  assert.deepEqual(cleanData(fields, null), {});
});

test('parseBulk: „Künstler – Titel“ wird getrennt, wenn es ein Text-Hauptfeld gibt', () => {
  const fields = cleanFields([{ label: 'Künstler', type: 'text', main: true }]);
  assert.deepEqual(parseBulk('Pink Floyd – The Wall\n\n AC/DC - Back in Black \nNur Titel', fields), [
    { title: 'The Wall', data: { kuenstler: 'Pink Floyd' } },
    { title: 'Back in Black', data: { kuenstler: 'AC/DC' } },
    { title: 'Nur Titel', data: {} }
  ]);
  // ohne Hauptfeld bleibt die Zeile ganz – wichtig für „EXIT – Das Spiel: …“
  assert.deepEqual(parseBulk('EXIT – Die verlassene Hütte', []), [{ title: 'EXIT – Die verlassene Hütte', data: {} }]);
  // Bindestrich im Wort trennt nicht
  assert.deepEqual(parseBulk('Jean-Michel Jarre', fields), [{ title: 'Jean-Michel Jarre', data: {} }]);
});

test('toCsv: Semikolon, Anführungszeichen, Zeilenumbrüche', () => {
  assert.equal(toCsv([['a', 'b;c', 'sagt "hi"', null, 3]]), 'a;"b;c";"sagt ""hi""";;3\r\n');
});

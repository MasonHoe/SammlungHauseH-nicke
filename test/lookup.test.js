const test = require('node:test');
const assert = require('node:assert/strict');
const { mockFetch } = require('./fixtures');
const lib = require('../src/lib');
const presets = require('../src/presets.json');

const log = [];
global.fetch = mockFetch(log);
const lookup = require('../src/lookup');
const [platten, exit, brett, funko] = presets.map(p => ({ ...p, fields: lib.cleanFields(p.fields) }));

test('Barcode: Prüfziffer und Varianten', () => {
  assert.equal(lib.validBarcode('4002051692698'), true);
  assert.equal(lib.validBarcode('4002051692699'), false);
  assert.equal(lib.validBarcode('602537479870'), true); // UPC-A
  assert.equal(lib.normalizeBarcode(' 4002051-692698 '), '4002051692698');
  assert.equal(lib.normalizeBarcode('abc'), '');
  assert.deepEqual(lib.barcodeVariants('888837168618'), ['888837168618', '0888837168618']);
  assert.deepEqual(lib.barcodeVariants('0888837168618'), ['0888837168618', '888837168618']);
});

const fx = require('./fixtures');

test('Alben (iTunes): Künstler voran, Zusätze im Titel weg, Doppelte zusammengefasst', async () => {
  const r = await lookup.albumSearch('the wal', 'Pink Floyd');
  assert.match(decodeURIComponent(log.at(-1)), /term=pink floyd the wal$/);
  assert.deepEqual(r.map(x => [x.title, x.hint]), [['The Wall', 'Album'], ['Watch the Throne', 'Album'], ['Rumours', 'Single']]);
  assert.deepEqual(r[0].attrs, { artist: 'Pink Floyd', year: '1979' });
  assert.deepEqual(lib.applyAttrs(platten.fields, r[0].attrs), { kuenstler: 'Pink Floyd', jahr: 1979 });
  assert.deepEqual(lookup.cleanAlbumTitle('Abbey Road (Super Deluxe Edition) [2019 Remix & Remaster]'), { title: 'Abbey Road', hint: 'Album' });
  assert.deepEqual(lookup.cleanAlbumTitle('Live (At Leeds)'), { title: 'Live (At Leeds)', hint: 'Album' });
  assert.deepEqual(await lookup.albumSearch(' ?! '), []);
});

test('Musik: Barcode liefert Künstler, Jahr, Label und das passende Format', () => {
  assert.match(decodeURIComponent(lookup.musicBarcodeUrl('888837168618')), /release\?.*query=barcode:\(888837168618 OR 0888837168618\)/);
  const [r] = lookup.mapMusic('mb-barcode', fx.releases);
  assert.equal(r.title, 'Random Access Memories');
  assert.deepEqual(lib.applyAttrs(platten.fields, r.attrs), { kuenstler: 'Daft Punk', jahr: 2013, format: 'Doppel-LP', label: 'Columbia' });
  // unerwartete Eingaben vom Browser dürfen nichts kaputt machen
  assert.deepEqual(lookup.mapMusic('mb-barcode', { releases: 'x' }), []);
  assert.deepEqual(lookup.mapMusic('unsinn', fx.releases), []);
  assert.deepEqual(lookup.mapMusic('mb-barcode', null), []);
});

test('Album zum Barcode: iTunes zuerst, sonst Deezer, sonst leer', async () => {
  const a = await lookup.albumBarcode('602547048479');
  assert.deepEqual([a[0].title, a[0].source, a[0].attrs.artist], ['The Wall', 'iTunes', 'Pink Floyd']);
  const d = await lookup.albumBarcode('5099902987613');
  assert.equal(d[0].source, 'Deezer');
  assert.deepEqual(lib.applyAttrs(platten.fields, d[0].attrs), { kuenstler: 'Pink Floyd', jahr: 1973, label: 'Pink Floyd Records' });
  assert.equal(d[0].title, 'The Dark Side of the Moon');
  assert.deepEqual(await lookup.albumBarcode('4002051692698'), []);
});

test('Produkt: Titel aufgeräumt, Kategorie geraten, Reihe erkannt', async () => {
  const [p] = lookup.mapProduct(fx.upc);
  assert.equal(p.title, 'Exit - Das Spiel - Die Grabkammer Des Pharao');
  const cats = [platten, exit, brett, funko];
  assert.equal(lib.guessCategory(cats, p).slug, 'exit-spiele');
  assert.deepEqual(lib.splitSeries(exit.fields, p.title), { title: 'Die Grabkammer Des Pharao', data: { reihe: 'EXIT – Das Spiel' } });
  assert.deepEqual(await lookup.productBarcode('4005556260256'), []);
  assert.deepEqual(lookup.mapProduct(null), []);
  assert.deepEqual(lookup.mapProduct({ items: 'x' }), []);
  // Platte aus der Produktdatenbank: Kategorie Schallplatten, Künstler und Album getrennt
  assert.equal(lib.guessCategory(cats, { title: 'Fleetwood Mac - Rumours (Vinyl)' }).slug, 'platten');
  assert.deepEqual(lib.splitMainText(platten.fields, 'Fleetwood Mac - Rumours (180g Vinyl LP)'), { title: 'Rumours', data: { kuenstler: 'Fleetwood Mac' } });
  assert.deepEqual(lib.splitMainText(exit.fields, 'Exit - Das Spiel'), { title: 'Exit - Das Spiel', data: {} });
});

test('Brettspiele (Wikidata): nur Spiele, mit Verlag, Spielerzahl, Dauer', async () => {
  const r = await lookup.gameSearch('Azul');
  assert.equal(r.length, 1);
  assert.deepEqual(r[0].attrs, { year: '2017', players: '2–4', duration: 40, publisher: 'Plan B Games' });
  assert.deepEqual(lib.applyAttrs(brett.fields, r[0].attrs), { verlag: 'Plan B Games', spieler: '2–4', dauer: 40 });
});

test('matchFormat: Vinyl-Angaben auf eigene Auswahlwerte', () => {
  const o = platten.fields.find(f => f.key === 'format').options;
  assert.equal(lib.matchFormat(o, '12" Vinyl', 1), 'LP');
  assert.equal(lib.matchFormat(o, '12" Vinyl', 2), 'Doppel-LP');
  assert.equal(lib.matchFormat(o, '7" Vinyl', 1), 'Single 7"');
  assert.equal(lib.matchFormat(o, 'CD', 1), '');
});

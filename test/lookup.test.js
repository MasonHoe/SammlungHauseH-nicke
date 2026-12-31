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

test('Musik: Abfrage je Wort, letzter Begriff offen; Antwort wird zusammengefasst und zugeordnet', () => {
  const url = lookup.musicSearchUrl('the wal');
  assert.ok(url.startsWith('https://musicbrainz.org/ws/2/release-group?'));
  assert.match(decodeURIComponent(url), /\(releasegroup:the OR artist:the\) AND \(releasegroup:wal\* OR artist:wal\*\)/);
  const r = lookup.mapMusic('mb-search', fx.releaseGroups);
  assert.deepEqual(r.map(x => x.title), ['The Wall', 'Watch the Throne']);
  assert.deepEqual(r[0].attrs, { artist: 'Pink Floyd', year: '1979' });
  assert.equal(r[1].attrs.artist, 'JAY‐Z & Kanye West');
  assert.deepEqual(lib.applyAttrs(platten.fields, r[0].attrs), { kuenstler: 'Pink Floyd', jahr: 1979 });
});

test('Musik: Sonderzeichen landen nicht in der Abfrage', () => {
  const q = decodeURIComponent(lookup.musicSearchUrl('AC/DC: "Back" (in) black!', 'AC/DC').split('query=')[1]);
  assert.equal(q, 'releasegroup:ac AND releasegroup:dc AND releasegroup:back AND releasegroup:in AND releasegroup:black* AND artist:ac AND artist:dc');
  assert.equal(lookup.musicSearchUrl(' ?! '), '');
});

test('Musik: Barcode liefert Künstler, Jahr, Label und das passende Format', () => {
  assert.match(decodeURIComponent(lookup.musicBarcodeUrl('888837168618')), /release\?.*query=barcode:\(888837168618 OR 0888837168618\)/);
  const [r] = lookup.mapMusic('mb-barcode', fx.releases);
  assert.equal(r.title, 'Random Access Memories');
  assert.deepEqual(lib.applyAttrs(platten.fields, r.attrs), { kuenstler: 'Daft Punk', jahr: 2013, format: 'Doppel-LP', label: 'Columbia' });
  // unerwartete Eingaben vom Browser dürfen nichts kaputt machen
  assert.deepEqual(lookup.mapMusic('mb-barcode', { releases: 'x' }), []);
  assert.deepEqual(lookup.mapMusic('unsinn', fx.releases), []);
  assert.deepEqual(lookup.mapMusic('mb-search', null), []);
});

test('Produkt: Titel aufgeräumt, Kategorie geraten, Reihe erkannt', async () => {
  const [p] = await lookup.productBarcode('4002051692698');
  assert.equal(p.title, 'Exit - Das Spiel - Die Grabkammer Des Pharao');
  assert.equal(lib.guessCategory([platten, exit, brett, funko], p).slug, 'exit-spiele');
  assert.deepEqual(lib.splitSeries(exit.fields, p.title), { title: 'Die Grabkammer Des Pharao', data: { reihe: 'EXIT – Das Spiel' } });
  assert.deepEqual(await lookup.productBarcode('4005556260256'), []);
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

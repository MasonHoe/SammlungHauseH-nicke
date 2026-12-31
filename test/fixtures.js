// Antworten der Online-Quellen im Originalformat (gekürzt), für Tests ohne Netz.
const itunes = {
  resultCount: 4,
  results: [
    { wrapperType: 'collection', collectionType: 'Album', artistName: 'Pink Floyd', collectionName: 'The Wall', releaseDate: '1979-11-30T08:00:00Z' },
    { wrapperType: 'collection', collectionType: 'Album', artistName: 'Pink Floyd', collectionName: 'The Wall (Remastered) [Deluxe Edition]', releaseDate: '1979-11-30T08:00:00Z' },
    { wrapperType: 'collection', collectionType: 'Album', artistName: 'JAY‐Z & Kanye West', collectionName: 'Watch the Throne (Deluxe)', releaseDate: '2011-08-08T07:00:00Z' },
    { wrapperType: 'collection', collectionType: 'Album', artistName: 'Awesome', collectionName: 'Rumours - Single', releaseDate: '1997-01-01T08:00:00Z' }
  ]
};
const releases = {
  releases: [
    { id: 'r1', title: 'Random Access Memories', date: '2013-05-17', barcode: '0888837168618',
      'artist-credit': [{ name: 'Daft Punk', artist: { name: 'Daft Punk' } }],
      'label-info': [{ 'catalog-number': '88883716861', label: { name: 'Columbia' } }],
      media: [{ format: '12" Vinyl', 'disc-count': 2, 'track-count': 13 }] }
  ]
};
const upc = {
  code: 'OK', total: 1, offset: 0,
  items: [{ ean: '4002051692698', title: 'Kosmos-exit - Das Spiel - Die Grabkammer Des Pharao, Partyspiel-toys/spielz', description: '',
    brand: 'Kosmos', model: '', category: 'Toys & Games > Toys > Building Toys', images: [], offers: [] }]
};
const wdSearch = {
  search: [
    { id: 'Q21450', label: 'Azul', description: 'Stadt in Argentinien' },
    { id: 'Q43390530', label: 'Azul', description: 'Brettspiel von Michael Kiesling' }
  ]
};
const wdEntities = {
  entities: { Q43390530: { claims: {
    P577: [{ mainsnak: { datavalue: { value: { time: '+2017-00-00T00:00:00Z' } } } }],
    P1872: [{ mainsnak: { datavalue: { value: { amount: '+2', unit: '1' } } } }],
    P1873: [{ mainsnak: { datavalue: { value: { amount: '+4', unit: '1' } } } }],
    P2047: [{ mainsnak: { datavalue: { value: { amount: '+40', unit: 'http://www.wikidata.org/entity/Q7727' } } } }],
    P123: [{ mainsnak: { datavalue: { value: { id: 'Q7202320' } } } }]
  } } }
};
const wdLabels = { entities: { Q7202320: { labels: { de: { value: 'Plan B Games' } } } } };

/** fetch-Ersatz, der die Quellen anhand der URL beantwortet. */
function mockFetch(log = []) {
  return async url => {
    const u = String(url);
    log.push(u);
    const json = body => ({ ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) });
    if (u.includes('itunes.apple.com/search')) return json(itunes);
    if (u.includes('itunes.apple.com/lookup')) return json(u.includes('upc=602547048479') ? { resultCount: 1, results: [itunes.results[1]] } : { resultCount: 0, results: [] });
    if (u.includes('api.deezer.com/album/upc:')) return json(u.endsWith('upc:5099902987613') ? { id: 1, title: 'The Dark Side of the Moon (2011 Remastered Version)', upc: '5099902987613', label: 'Pink Floyd Records', release_date: '1973-03-01', artist: { name: 'Pink Floyd' } } : { error: { type: 'DataException', message: 'no data', code: 800 } });
    if (u.includes('musicbrainz.org/ws/2/release')) return json(u.includes('0888837168618') || u.includes('888837168618') ? releases : { releases: [] });
    if (u.includes('upcitemdb.com')) return u.includes('4002051692698') ? json(upc) : { ok: false, status: 404, json: async () => ({}) };
    if (u.includes('wbsearchentities')) return json(wdSearch);
    if (u.includes('props=claims')) return json(wdEntities);
    if (u.includes('props=labels')) return json(wdLabels);
    return { ok: false, status: 500, json: async () => ({}) };
  };
}

module.exports = { mockFetch, itunes, releases, upc };

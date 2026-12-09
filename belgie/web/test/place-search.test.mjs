/**
 * Finding a place (src/data/geolocation.ts, src/data/place-match.ts and the place functions of
 * src/data/search-index.ts).
 *
 * Two sources. The site's own list of gemeenten and deelgemeenten (the entity-page manifest) is
 * searched in the browser: it knows deelgemeenten, names typed without their hyphen, and typing
 * errors. The Geolocation API of Digitaal Vlaanderen adds streets, addresses and the outline of a
 * gemeente; it knows none of those three (checked December 2026: "Drongen" answers the gemeente
 * Gent, "Mechlen" and "Sint Niklaas" answer nothing, and it never returns more than five).
 * Nothing here asks the network: the API answers below are trimmed copies of real ones.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { geolocation, placeMatch, searchIndex } from './helpers/src.mjs';

const { GEOLOCATION_MAX, GEOLOCATION_URL, geoLocate, placeHitFromResult, placeHitsFromResponse, placeTypeOf } = geolocation;
const { editDistance, guessPlaces, matchPlaces, placeEntries, placeHitFromEntry, placeKey } = placeMatch;
const { locatePlace, mergePlaces, suggestPlaces } = searchIndex;

/** `/v4/Location?q=Gent`: a gemeente with its outline. */
const GENT = {
  Municipality: 'Gent', Zipcode: null, Thoroughfarename: null, Housenumber: null, ID: 44021, FormattedAddress: 'Gent', LocationType: 'basisregisters_gemeente',
  Location: { Lat_WGS84: 51.0755, Lon_WGS84: 3.7333, X_Lambert72: 105200, Y_Lambert72: 196500 },
  BoundingBox: { LowerLeft: { Lat_WGS84: 50.9795, Lon_WGS84: 3.5798 }, UpperRight: { Lat_WGS84: 51.1881, Lon_WGS84: 3.8493 } },
};
/** `/v4/Location?q=Korenmarkt Gent`: a street. */
const KORENMARKT = {
  Municipality: 'Gent', Zipcode: '9000', Thoroughfarename: 'Korenmarkt', Housenumber: null, ID: 69812, FormattedAddress: 'Korenmarkt, Gent', LocationType: 'basisregisters_straatnaam',
  Location: { Lat_WGS84: 51.0546, Lon_WGS84: 3.7219 },
  BoundingBox: { LowerLeft: { Lat_WGS84: 51.0541, Lon_WGS84: 3.721 }, UpperRight: { Lat_WGS84: 51.0552, Lon_WGS84: 3.7227 } },
};
/** An address: one point, so its box has no size. */
const HUISNUMMER = {
  Municipality: 'Gent', Zipcode: '9000', Thoroughfarename: 'Korenmarkt', Housenumber: '1', ID: 1234567, FormattedAddress: 'Korenmarkt 1, 9000 Gent', LocationType: 'basisregisters_adrespositie',
  Location: { Lat_WGS84: 51.0548, Lon_WGS84: 3.7221 },
  BoundingBox: { LowerLeft: { Lat_WGS84: 51.0548, Lon_WGS84: 3.7221 }, UpperRight: { Lat_WGS84: 51.0548, Lon_WGS84: 3.7221 } },
};

const LISTS = {
  gemeenten: [
    { slug: 'gent', name: 'Gent', lon: 3.7219, lat: 51.0546 },
    { slug: 'genk', name: 'Genk' },
    { slug: 'mechelen', name: 'Mechelen' },
    { slug: 'sint-niklaas', name: 'Sint-Niklaas' },
    { slug: 'antwerpen', name: 'Antwerpen' },
    { slug: 'sint-genesius-rode', name: 'Sint-Genesius-Rode' },
  ],
  woonplaatsen: [
    { slug: 'drongen', name: 'Drongen', gemeente: 'Gent', lon: 3.6622, lat: 51.0503 },
    { slug: 'gentbrugge', name: 'Gentbrugge', gemeente: 'Gent' },
    { slug: 'gent', name: 'Gent', gemeente: 'Gent' },
    { slug: 'mechelen-bovelingen', name: 'Mechelen-Bovelingen', gemeente: 'Heers' },
    { slug: 'sint-denijs-westrem', name: 'Sint-Denijs-Westrem', gemeente: 'Gent' },
    { slug: 'onze-lieve-vrouw-waver', name: 'Onze-Lieve-Vrouw-Waver', gemeente: 'Sint-Katelijne-Waver' },
  ],
};
const ENTRIES = placeEntries(LISTS);
const labels = (hits) => hits.map((h) => `${h.type}:${h.label}`);

describe('the Geolocation API as places', () => {
  it('asks for five results of one text, and nothing for a single letter', async () => {
    const asked = [];
    const fetchImpl = async (url, init) => {
      asked.push([url, init]);
      return { ok: true, json: async () => ({ LocationResult: [GENT] }) };
    };
    assert.deepEqual(await geoLocate('g', undefined, fetchImpl), []);
    assert.equal(asked.length, 0);
    const signal = new AbortController().signal;
    const hits = await geoLocate(' Sint-Niklaas & co ', signal, fetchImpl);
    assert.equal(asked[0][0], `${GEOLOCATION_URL}?q=Sint-Niklaas%20%26%20co&c=${GEOLOCATION_MAX}`);
    assert.equal(asked[0][1].signal, signal);
    assert.equal(GEOLOCATION_URL, 'https://geo.api.vlaanderen.be/geolocation/v4/Location');
    assert.equal(GEOLOCATION_MAX, 5);
    assert.equal(hits.length, 1);
  });

  it('rejects when the service answers with an error, so the caller can say so', async () => {
    await assert.rejects(geoLocate('Gent', undefined, async () => ({ ok: false, status: 503 })), /Geolocation 503/);
  });

  it('reads a gemeente with its outline, a street and an address', () => {
    assert.deepEqual(placeHitFromResult(GENT), {
      kind: 'place', id: 'geo:gemeente:44021', name: 'Gent', type: 'gemeente', label: 'Gent', gemeente: 'Gent',
      loc: { name: 'Gent', type: 'gemeente', center: [3.7333, 51.0755], bbox: [3.5798, 50.9795, 3.8493, 51.1881] },
    });
    const street = placeHitFromResult(KORENMARKT);
    assert.equal(street.type, 'weg');
    assert.equal(street.label, 'Korenmarkt, Gent');
    assert.equal(street.gemeente, 'Gent');
    assert.deepEqual(street.loc.center, [3.7219, 51.0546]);
    const address = placeHitFromResult(HUISNUMMER);
    assert.equal(address.type, 'adres');
    assert.equal(address.label, 'Korenmarkt 1, 9000 Gent');
    assert.equal(address.loc.bbox, null, 'a point has no outline: the map zooms on its centre');
  });

  it('knows the location types of both registers (Flanders and Brussels)', () => {
    assert.equal(placeTypeOf('basisregisters_gemeente'), 'gemeente');
    assert.equal(placeTypeOf('urbis_gemeente'), 'gemeente');
    assert.equal(placeTypeOf('basisregisters_straatnaam'), 'weg');
    assert.equal(placeTypeOf('urbis_straat'), 'weg');
    assert.equal(placeTypeOf('basisregisters_adrespositie'), 'adres');
    assert.equal(placeTypeOf(undefined), 'adres');
  });

  it('trusts nothing it reads: no name, no position or a position outside Belgium is no hit', () => {
    assert.equal(placeHitFromResult(null), null);
    assert.equal(placeHitFromResult({ ...GENT, Location: null }), null);
    assert.equal(placeHitFromResult({ ...GENT, Location: { Lat_WGS84: '51', Lon_WGS84: 3.7 } }), null);
    assert.equal(placeHitFromResult({ ...GENT, Location: { Lat_WGS84: 52.37, Lon_WGS84: 4.9 } }), null, 'Amsterdam');
    assert.equal(placeHitFromResult({ ...GENT, FormattedAddress: ' ', Municipality: null }), null);
    assert.equal(placeHitFromResult({ ...GENT, BoundingBox: { LowerLeft: GENT.BoundingBox.UpperRight, UpperRight: GENT.BoundingBox.LowerLeft } }).loc.bbox, null, 'a box turned inside out');
    assert.deepEqual(placeHitsFromResponse({ LocationResult: [GENT, null, { ...KORENMARKT, Location: {} }] }).map((h) => h.label), ['Gent']);
    for (const body of [null, [], {}, { LocationResult: 'x' }]) assert.deepEqual(placeHitsFromResponse(body), []);
  });
});

describe('our own list: gemeenten and deelgemeenten', () => {
  it('one key for a name however it is typed', () => {
    for (const text of ['Sint-Niklaas', 'sint niklaas', 'St. Niklaas', 'ST-NIKLAAS', ' Sint  Niklaas ']) assert.equal(placeKey(text), 'sint niklaas', text);
    assert.equal(placeKey("'s-Gravenvoeren"), 's gravenvoeren');
    assert.equal(placeKey('Onze-Lieve-Vrouw-Waver'), 'onze lieve vrouw waver');
    assert.equal(placeKey('Stekene'), 'stekene', '"st" is only "sint" as a word of its own');
  });

  it('lists gemeenten before deelgemeenten, each with the gemeente it lies in', () => {
    assert.equal(ENTRIES.length, 12);
    assert.deepEqual(ENTRIES[0], { type: 'gemeente', slug: 'gent', name: 'Gent', gemeente: null, lon: 3.7219, lat: 51.0546 });
    assert.deepEqual(ENTRIES[1], { type: 'gemeente', slug: 'genk', name: 'Genk', gemeente: null });
    assert.deepEqual(ENTRIES[6], { type: 'woonplaats', slug: 'drongen', name: 'Drongen', gemeente: 'Gent', lon: 3.6622, lat: 51.0503 });
  });

  it('a hit carries its position only when the list has one', () => {
    assert.deepEqual(placeHitFromEntry(ENTRIES[6]), {
      kind: 'place', id: 'local:woonplaats:drongen', name: 'Drongen', type: 'woonplaats', label: 'Drongen', gemeente: 'Gent',
      loc: { name: 'Drongen', type: 'woonplaats', center: [3.6622, 51.0503], bbox: null },
    });
    assert.deepEqual(placeHitFromEntry(ENTRIES[1]), { kind: 'place', id: 'local:gemeente:genk', name: 'Genk', type: 'gemeente', label: 'Genk', gemeente: 'Genk' });
  });

  it('finds a deelgemeente the API does not know', () => {
    assert.deepEqual(labels(matchPlaces(ENTRIES, 'drongen')), ['woonplaats:Drongen']);
    assert.deepEqual(labels(matchPlaces(ENTRIES, 'dron')), ['woonplaats:Drongen']);
  });

  it('ranks the exact name first, the gemeente before a deelgemeente of that name, then the start of a name', () => {
    assert.deepEqual(labels(matchPlaces(ENTRIES, 'Gent')), ['gemeente:Gent', 'woonplaats:Gent', 'woonplaats:Gentbrugge']);
    assert.deepEqual(labels(matchPlaces(ENTRIES, 'ge')), ['gemeente:Genk', 'gemeente:Gent', 'woonplaats:Gent', 'woonplaats:Gentbrugge', 'gemeente:Sint-Genesius-Rode']);
    assert.deepEqual(labels(matchPlaces(ENTRIES, 'ge', 2)), ['gemeente:Genk', 'gemeente:Gent']);
  });

  it('finds a name typed without its hyphen, by a later word, or by a part of at least four letters', () => {
    assert.deepEqual(labels(matchPlaces(ENTRIES, 'sint niklaas')), ['gemeente:Sint-Niklaas']);
    assert.deepEqual(labels(matchPlaces(ENTRIES, 'st niklaas')), ['gemeente:Sint-Niklaas']);
    assert.deepEqual(labels(matchPlaces(ENTRIES, 'westrem')), ['woonplaats:Sint-Denijs-Westrem']);
    assert.deepEqual(labels(matchPlaces(ENTRIES, 'brugge')), ['woonplaats:Gentbrugge']);
    assert.deepEqual(matchPlaces(ENTRIES, 'rug'), [], 'three letters inside a word say too little');
    assert.deepEqual(matchPlaces(ENTRIES, 'g'), []);
    assert.deepEqual(matchPlaces(ENTRIES, 'zzqx'), []);
  });
});

describe('typing errors', () => {
  it('counts single edits: a letter left out, added, replaced, or two swapped', () => {
    assert.equal(editDistance('mechelen', 'mechelen'), 0);
    assert.equal(editDistance('mechlen', 'mechelen'), 1);
    assert.equal(editDistance('mecheleen', 'mechelen'), 1);
    assert.equal(editDistance('mechelem', 'mechelen'), 1);
    assert.equal(editDistance('mehcelen', 'mechelen'), 1, 'two letters swapped is one slip');
    assert.equal(editDistance('mchln', 'mechelen'), 3, 'more than the limit: stops counting');
    assert.equal(editDistance('gent', 'antwerpen'), 3);
    assert.equal(editDistance('', 'ab'), 2);
  });

  it('guesses the name that was meant, the closest first', () => {
    assert.deepEqual(labels(guessPlaces(ENTRIES, 'Mechlen')), ['gemeente:Mechelen']);
    assert.deepEqual(labels(guessPlaces(ENTRIES, 'Antwerpn')), ['gemeente:Antwerpen']);
    assert.deepEqual(labels(guessPlaces(ENTRIES, 'antewrpen')), ['gemeente:Antwerpen']);
    assert.deepEqual(labels(guessPlaces(ENTRIES, 'Drogen')), ['woonplaats:Drongen']);
    assert.deepEqual(labels(guessPlaces(ENTRIES, 'sint niklas')), ['gemeente:Sint-Niklaas']);
  });

  it('allows one slip in a short name, two from six letters on, and never guesses for less than four', () => {
    assert.deepEqual(labels(guessPlaces(ENTRIES, 'Gant')), ['gemeente:Gent', 'woonplaats:Gent']);
    assert.deepEqual(labels(guessPlaces(ENTRIES, 'Gnk')), [], 'every three-letter name is one letter from another');
    assert.deepEqual(labels(guessPlaces(ENTRIES, 'Gaat')), [], 'two slips in four letters');
    assert.deepEqual(labels(guessPlaces(ENTRIES, 'Mchlen')), ['gemeente:Mechelen'], 'two slips in a longer name');
    assert.deepEqual(guessPlaces(ENTRIES, 'Gent').map((h) => h.label), ['Genk'], 'the exact name is no guess; its neighbour is');
    assert.deepEqual(guessPlaces(ENTRIES, 'zzqxzz'), []);
  });
});

describe('both sources together', () => {
  const geoGent = placeHitFromResult(GENT);
  const geoStreet = placeHitFromResult(KORENMARKT);
  const geoAddress = placeHitFromResult(HUISNUMMER);
  /** Fake sources: our list, and an API that answers `remote` (or fails) and counts its calls. */
  const sources = (remote, calls = []) => ({
    entries: async () => ENTRIES,
    locate: async (query) => {
      calls.push(query);
      if (remote instanceof Error) throw remote;
      return remote;
    },
  });

  it('a gemeente both know is one row: ours, with the outline of the API', () => {
    const merged = mergePlaces(matchPlaces(ENTRIES, 'Gent'), [geoGent, geoStreet]);
    assert.deepEqual(labels(merged), ['gemeente:Gent', 'woonplaats:Gent', 'woonplaats:Gentbrugge', 'weg:Korenmarkt, Gent']);
    assert.equal(merged[0].id, 'local:gemeente:gent');
    assert.deepEqual(merged[0].loc.bbox, geoGent.loc.bbox);
    const brussel = { ...geoGent, id: 'geo:gemeente:21004', label: 'Brussel', name: 'Brussel' };
    assert.deepEqual(labels(mergePlaces([], [brussel])), ['gemeente:Brussel'], 'a gemeente outside our list (Brussels) comes from the API');
  });

  it('the search box gets places only: our own first, then a gemeente the API adds', async () => {
    const hits = await suggestPlaces('Gent', undefined, 6, 'places', false, sources([geoGent, geoStreet, geoAddress]));
    assert.deepEqual(labels(hits), ['gemeente:Gent', 'woonplaats:Gent', 'woonplaats:Gentbrugge']);
  });

  it('streets come from the API, and a route stop may also be an address', async () => {
    const src = sources([geoGent, geoStreet, geoAddress]);
    assert.deepEqual(labels(await suggestPlaces('Korenmarkt', undefined, 5, 'streets', false, src)), ['weg:Korenmarkt, Gent']);
    assert.deepEqual(labels(await suggestPlaces('Korenmarkt 1', undefined, 6, 'stops', false, src)), ['gemeente:Gent', 'weg:Korenmarkt, Gent', 'adres:Korenmarkt 1, 9000 Gent']);
  });

  it('a typing error is answered from our own list, without asking the API', async () => {
    const calls = [];
    const hits = await suggestPlaces('Mechlen', undefined, 4, 'towns', true, sources([], calls));
    assert.deepEqual(labels(hits), ['gemeente:Mechelen']);
    assert.deepEqual(calls, []);
  });

  it('a failing API costs the streets, never our own places; without one of ours the caller hears it', async () => {
    const down = sources(new Error('Geolocation 503'));
    assert.deepEqual(labels(await suggestPlaces('Drongen', undefined, 6, 'places', false, down)), ['woonplaats:Drongen']);
    await assert.rejects(suggestPlaces('Korenmarkt', undefined, 6, 'places', false, down), /Geolocation 503/);
    await assert.rejects(suggestPlaces('Korenmarkt', undefined, 6, 'streets', false, down), /Geolocation 503/);
  });

  it('asks nothing for less than two letters, and respects the number of rows', async () => {
    const calls = [];
    assert.deepEqual(await suggestPlaces(' g ', undefined, 6, 'places', false, sources([geoGent], calls)), []);
    assert.deepEqual(calls, []);
    assert.equal((await suggestPlaces('Gent', undefined, 2, 'places', false, sources([geoGent]))).length, 2);
  });

  it('where a hit is: its own position, else the outline of its gemeente', async () => {
    const calls = [];
    const src = sources([geoGent], calls);
    const [drongen] = matchPlaces(ENTRIES, 'Drongen');
    assert.deepEqual(await locatePlace(drongen, undefined, src), { name: 'Drongen', type: 'woonplaats', center: [3.6622, 51.0503], bbox: null });
    assert.deepEqual(calls, [], 'a position of our own needs no request');
    const [gentbrugge] = matchPlaces(ENTRIES, 'Gentbrugge');
    assert.deepEqual(await locatePlace(gentbrugge, undefined, src), { ...geoGent.loc, name: 'Gentbrugge', type: 'woonplaats' });
    assert.deepEqual(calls, ['Gent'], 'a deelgemeente without a position frames the gemeente it lies in');
    assert.deepEqual(await locatePlace(geoStreet, undefined, src), geoStreet.loc);
  });

  it('where a hit is: null when nothing is known, never a guess', async () => {
    const [genk] = matchPlaces(ENTRIES, 'Genk');
    assert.equal(await locatePlace(genk, undefined, sources([geoGent])), null, 'the API answered another gemeente');
    assert.equal(await locatePlace({ kind: 'place', id: 'x', name: 'Dorpsstraat', type: 'weg', label: 'Dorpsstraat', gemeente: 'Genk' }, undefined, sources([geoGent])), null);
  });
});

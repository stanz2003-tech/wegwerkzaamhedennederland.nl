/**
 * Unit tests for web/src/data/search-index.ts (local matching, ranking, postcodes.io) and the pure
 * helpers of web/src/data/index.ts (row → item, per-entity filters, sorting).
 *
 * The index rows are real rows of the pipeline run of 1 Dec 2026 (index/all.json). postcodes.io
 * is never called: fetch is stubbed with real answers recorded on 9 Dec 2026 in
 * test/fixtures/postcodes-io/ (places?q=Ashford, places?q=shre, places/<Shrewsbury>,
 * postcodes/SY1 1H/autocomplete, postcodes/SY1 1/autocomplete, postcodes/QQ/autocomplete,
 * postcodes/SY1 1HH, postcodes/ZZ1 1ZZ).
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { dataIndex, searchIndex, uiSearch, verdict } from './helpers/src.mjs';

const fixture = (name) => JSON.parse(readFileSync(new URL(`./fixtures/postcodes-io/${name}.json`, import.meta.url), 'utf8'));
const PLACES_ASHFORD = fixture('places');
const PLACES_SHRE = fixture('places-fuzzy');
const PLACE_SHREWSBURY = fixture('place');
const AUTO_SY1_1H = fixture('autocomplete');
const AUTO_SY1_1 = fixture('autocomplete-space');
const AUTO_NONE = fixture('autocomplete-none');
const POSTCODE_SY1_1HH = fixture('postcode');
const POSTCODE_404 = fixture('postcode-404');

const { normalizeRoadQuery, scoreItem, searchLocal, zoomForPlaceType } = searchIndex;
const { indexItemFromRow, itemsInGemeente, itemsInWoonplaats, itemsOnRoad, rowsToItems, sortIndexItems, splitActive } = dataIndex;

/* Real rows of index/all.json, pipeline run 1 Dec 2026 (22 positions, contract v3). */
const R = {
  m25: ['NH-00439011-001-M25', 'afsluiting', 'carriagewayClosures', 3, 'M25 Anti-clockwise Jct 9 to Jct 8', 'M25', 'M', 'Surrey', null, 'South East', '2026-12-08T22:00:00Z', '2026-12-10T05:30:00Z', -0.26844, 51.28489, 1, null, 0, 'rijbaan', null, 1, null, null],
  m25b: ['NH-00433633-001-M25', 'afsluiting', 'carriagewayClosures', 3, 'M25 Clockwise Jct 27 to Jct 28', 'M25', 'M', 'Essex', null, 'East of England', '2026-12-10T22:00:00Z', '2026-12-11T05:30:00Z', 0.21568, 51.63792, 1, null, 0, 'rijbaan', null, 0, null, null],
  a1m: ['NH-00443692-001-A1M', 'afsluiting', 'carriagewayClosures', 3, 'A1(M) Northbound Jct 4 to Jct 6', 'A1(M)', 'M', 'Hertfordshire', null, 'East of England', '2026-12-08T22:00:00Z', '2026-12-10T05:30:00Z', -0.22843, 51.80309, 1, null, 0, 'rijbaan', null, 1, null, null],
  york: ['SM-AZ5041001550242-02', 'werk', 'multi_way_signals', 2, 'York Road, Shrewsbury', null, null, 'Shropshire', 'Shrewsbury', 'West Midlands', '2026-11-02T08:00:00Z', '2026-12-15T00:00:00Z', -2.73891, 52.73948, 0, null, 1, 'hinder', null, 0, null, null],
  grange: ['SM-AZ90570722766-02', 'afsluiting', 'road_closure', 3, 'Grange Lane, Shrewsbury', null, null, 'Shropshire', 'Shrewsbury', 'West Midlands', '2026-11-16T08:25:00Z', '2026-12-12T00:00:00Z', -2.76778, 52.64761, 1, null, 1, 'dicht', null, 0, null, null],
  albert: ['SM-EB00677440067-01', 'afsluiting', 'road_closure', 3, 'Albert Road, Ashford', null, null, 'Kent', 'Ashford', 'South East', '2026-11-30T09:34:00Z', '2026-12-02T17:00:00Z', 0.87003, 51.15277, 1, null, 1, 'dicht', null, 0, null, null],
  kingston: ['SM-AZ1121001558813-01', 'werk', 'multi_way_signals', 2, 'Kingston Road, Ashford', null, null, 'Surrey', 'Ashford', 'South East', '2026-11-26T13:00:00Z', '2026-12-03T00:00:00Z', -0.48292, 51.4269, 0, null, 1, 'hinder', null, 0, null, null],
  hamlin: ['SM-AD03169453828-01', 'werk', 'two_way_signals', 2, "Hamlin Way, King's Lynn", null, null, 'Norfolk', "King's Lynn", 'East of England', '2026-11-16T09:23:00Z', '2026-12-04T00:00:00Z', 0.40554, 52.73455, 0, null, 1, 'hinder', null, 0, null, null],
  lewisham: ['TIMS-239230', 'incident', null, 2, 'New Cross Road, Lewisham', 'A2', 'A', 'Lewisham', null, 'London', '2026-12-01T00:05:00Z', null, -0.033, 51.47589, 0, null, 1, 'hinder', null, 0, null, null],
  seaham: ['SM-JD213DI80134D-05', 'werk', 'multi_way_signals', 2, 'B1287 (from Seaham Hall to County Boundary at Ryhope Dene House Convent), Seaham', 'B1287', 'B', 'County Durham', 'Seaham', 'North East', '2026-11-13T14:30:00Z', '2027-01-12T00:00:00Z', -1.34958, 54.85474, 0, null, 1, 'hinder', null, 0, null, null],
};
const ITEMS = Object.values(R).map(indexItemFromRow);
const byId = (id) => ITEMS.find((i) => i.id === id);

describe('indexItemFromRow', () => {
  it('maps every position of a real Street Manager row to its named field', () => {
    const item = indexItemFromRow(R.grange);
    const expect = {
      id: 'SM-AZ90570722766-02', cat: 'afsluiting', sub: 'road_closure', sev: 3, title: 'Grange Lane, Shrewsbury', road: null, roadType: null,
      gemeente: 'Shropshire', woonplaats: 'Shrewsbury', prov: 'West Midlands', start: '2026-11-16T08:25:00Z', end: '2026-12-12T00:00:00Z',
      lon: -2.76778, lat: 52.64761, closed: true, active: true, imp: 'dicht', veh: null, per: false, spd: null, lc: null,
    };
    // Field by field: `hind` (always null in England) may leave the item.
    for (const [k, v] of Object.entries(expect)) assert.deepEqual(item[k], v, k);
  });

  it('reads the v3 positions of a National Highways row (permanent closure flag)', () => {
    const item = indexItemFromRow(R.m25);
    assert.equal(item.imp, 'rijbaan');
    assert.equal(item.per, true);
    assert.equal(item.roadType, 'M');
    assert.equal(item.active, false);
  });

  it('tolerates garbage in the v3 positions (unknown impact, unknown vehicles, zero lanes)', () => {
    const item = indexItemFromRow(['id3', 'werk', null, 1, 't', null, null, null, null, null, '2026-09-09T06:00:00Z', null, -1, 52, 0, null, 1, 'gesloten', ['tank', 'car'], 0, 0, 0]);
    assert.equal(item.imp, 'onbekend');
    assert.deepEqual(item.veh, ['car']);
    assert.equal(item.per, false);
    assert.equal(item.spd, null);
    assert.equal(item.lc, null);
  });

  it('rowsToItems skips rows that do not have the right shape', () => {
    assert.equal(rowsToItems([...Object.values(R), ['too', 'short'], null, 42]).length, ITEMS.length);
  });
});

describe('normalizeRoadQuery', () => {
  it('normalises M, A and B road numbers written in different ways', () => {
    assert.equal(normalizeRoadQuery('m25'), 'M25');
    assert.equal(normalizeRoadQuery('M 25'), 'M25');
    assert.equal(normalizeRoadQuery('a 14'), 'A14');
    assert.equal(normalizeRoadQuery('A014'), 'A14');
    assert.equal(normalizeRoadQuery('a1 (m)'), 'A1(M)');
    assert.equal(normalizeRoadQuery('b1287'), 'B1287');
  });

  it('returns null for anything that is not an English road number', () => {
    assert.equal(normalizeRoadQuery('shrewsbury'), null);
    assert.equal(normalizeRoadQuery('n57'), null, 'a Dutch provincial road');
    assert.equal(normalizeRoadQuery('M25(M)'), null);
    assert.equal(normalizeRoadQuery('B12345'), null);
    assert.equal(normalizeRoadQuery(''), null);
  });
});

describe('scoreItem', () => {
  it('scores an exact road match highest', () => {
    assert.ok(scoreItem(byId('NH-00439011-001-M25'), 'm25') >= 100);
    assert.ok(scoreItem(byId('NH-00439011-001-M25'), 'm25') > scoreItem(byId('SM-AZ5041001550242-02'), 'm25'));
  });

  it('accepts a differently written road number, also the A1(M)', () => {
    for (const q of ['m25', 'M 25', 'M025']) assert.ok(scoreItem(byId('NH-00439011-001-M25'), q) >= 100, `road query "${q}"`);
    for (const q of ['A1(M)', 'a1 (m)']) assert.ok(scoreItem(byId('NH-00443692-001-A1M'), q) >= 100, `road query "${q}"`);
    assert.equal(scoreItem(byId('NH-00443692-001-A1M'), 'a12'), 0, 'the A1(M) is not the A12');
  });

  it('scores an exact place match above a prefix', () => {
    const exact = scoreItem(byId('SM-AZ5041001550242-02'), 'shrewsbury');
    const prefix = scoreItem(byId('SM-AZ5041001550242-02'), 'shrews');
    assert.ok(exact > prefix, `${exact} > ${prefix}`);
  });

  it("matches a place without its apostrophe (King's Lynn)", () => {
    assert.ok(scoreItem(byId('SM-AD03169453828-01'), 'kings lynn') > 0);
    assert.ok(scoreItem(byId('SM-AD03169453828-01'), "King's Lynn") > 0);
  });

  it('gives active items a small bonus over identical inactive ones', () => {
    const active = scoreItem({ ...byId('NH-00439011-001-M25'), active: true }, 'm25');
    const inactive = scoreItem(byId('NH-00439011-001-M25'), 'm25');
    assert.equal(active - inactive, 5);
  });

  it('requires every term of a multi-word query', () => {
    assert.ok(scoreItem(byId('NH-00439011-001-M25'), 'm25 surrey') > 0);
    assert.equal(scoreItem(byId('NH-00439011-001-M25'), 'm25 essex'), 0);
  });

  it('scores nothing for an empty query or a miss', () => {
    assert.equal(scoreItem(byId('NH-00439011-001-M25'), ''), 0);
    assert.equal(scoreItem(byId('NH-00439011-001-M25'), '   '), 0);
    assert.equal(scoreItem(byId('NH-00439011-001-M25'), 'carlisle'), 0);
  });
});

describe('searchLocal', () => {
  it('needs at least two characters', () => {
    assert.deepEqual(searchLocal(ITEMS, 'm'), []);
    assert.deepEqual(searchLocal(ITEMS, ' '), []);
    assert.ok(searchLocal(ITEMS, 'm25').length > 0);
  });

  it('returns hits sorted by score, highest first; ties alphabetically', () => {
    const hits = searchLocal(ITEMS, 'ashford');
    assert.deepEqual(hits.map((h) => h.title), ['Albert Road, Ashford', 'Kingston Road, Ashford']);
    for (let i = 1; i < hits.length; i++) assert.ok(hits[i - 1].score >= hits[i].score);
  });

  it('honours the limit', () => {
    assert.equal(searchLocal(ITEMS, 'm25', 1).length, 1);
  });

  it('returns a complete hit object with its row', () => {
    const [hit] = searchLocal(ITEMS, 'seaham');
    assert.equal(hit.kind, 'item');
    assert.equal(hit.id, 'SM-JD213DI80134D-05');
    assert.equal(hit.road, 'B1287');
    assert.equal(hit.roadType, 'B');
    assert.equal(hit.woonplaats, 'Seaham');
    assert.equal(hit.gemeente, 'County Durham');
    assert.equal(hit.item.id, hit.id);
  });

  it('returns nothing for a query nobody matches', () => {
    assert.deepEqual(searchLocal(ITEMS, 'zzzz'), []);
  });
});

describe('entity filters and sorting', () => {
  it('filters on road', () => {
    assert.deepEqual(itemsOnRoad(ITEMS, 'M25').map((i) => i.id).sort(), ['NH-00433633-001-M25', 'NH-00439011-001-M25']);
    assert.deepEqual(itemsOnRoad(ITEMS, 'A1(M)').map((i) => i.id), ['NH-00443692-001-A1M']);
    assert.deepEqual(itemsOnRoad(ITEMS, 'M6'), []);
  });

  it('filters on area and place, case insensitive', () => {
    assert.deepEqual(itemsInGemeente(ITEMS, 'shropshire').map((i) => i.id).sort(), ['SM-AZ5041001550242-02', 'SM-AZ90570722766-02']);
    assert.deepEqual(itemsInWoonplaats(ITEMS, 'SEAHAM').map((i) => i.id), ['SM-JD213DI80134D-05']);
    // Two places called Ashford: the place filter alone does not tell them apart.
    assert.equal(itemsInWoonplaats(ITEMS, 'Ashford').length, 2);
  });

  it('sorts active items first and splits active from upcoming', () => {
    const sorted = sortIndexItems(ITEMS);
    const firstUpcoming = sorted.findIndex((i) => !i.active);
    assert.ok(sorted.slice(firstUpcoming).every((i) => !i.active));
    const { active, upcoming } = splitActive(ITEMS);
    assert.equal(active.length + upcoming.length, ITEMS.length);
    assert.deepEqual(upcoming.map((i) => i.id).sort(), ['NH-00433633-001-M25', 'NH-00439011-001-M25', 'NH-00443692-001-A1M']);
  });
});

describe('zoom levels', () => {
  it('picks a zoom level per kind of place (postcodes.io gives no outline)', () => {
    assert.equal(zoomForPlaceType('gemeente'), 10);
    assert.equal(zoomForPlaceType('city'), 11);
    assert.equal(zoomForPlaceType('town'), 12.5);
    assert.equal(zoomForPlaceType('woonplaats'), 12.5);
    assert.equal(zoomForPlaceType('village'), 14);
    assert.equal(zoomForPlaceType('postcode'), 16);
    assert.equal(zoomForPlaceType('something else'), 12);
  });
});

describe('suggestions that would read the same are one row (Dutch review 2026-10-16)', { skip: !uiSearch && 'ui/search.ts does not load yet (bridge search still imported)' }, () => {
  const distinctRows = uiSearch?.distinctRows;
  const at = Date.parse('2026-12-01T12:00:00Z');
  const ctx = { mode: verdict?.DEFAULT_VEHICLE_MODE, at };
  const nh = (id, end, extra = {}) => indexItemFromRow([id, 'afsluiting', 'carriagewayClosures', 3, 'M25 Clockwise Jct 27 to Jct 28', 'M25', 'M', 'Essex', null, 'East of England', '2026-11-30T22:00:00Z', end, 0.21568, 51.63792, 1, null, 1, extra.imp ?? 'rijbaan', null, 0, null, null]);

  it('identical "M25 Clockwise Jct 27 to Jct 28" rows become one; another period keeps its own row', () => {
    const items = [nh('n1', '2026-12-02T05:30:00Z'), nh('n2', '2026-12-02T05:30:00Z'), nh('n3', '2026-12-19T06:00:00Z')];
    assert.deepEqual(distinctRows(searchLocal(items, 'm25', 12), ctx, at).map((h) => h.id), ['n1', 'n3']);
  });

  it('a heavier verdict under the same name is never folded into a lighter one', () => {
    const items = [nh('h', '2026-12-02T05:30:00Z', { imp: 'hinder' }), nh('d', '2026-12-02T05:30:00Z', { imp: 'dicht' })];
    assert.deepEqual(distinctRows(searchLocal(items, 'm25', 12), ctx, at).map((h) => h.id).sort(), ['d', 'h']);
  });
});

/* ------------------------------------ postcodes.io ------------------------------------ */

describe('postcodes.io answers (recorded 9 Dec 2026)', () => {
  const { parsePlacesResponse, parseAutocompleteResponse, parsePostcodeResponse, placeHitFromPlace, registryAreaName, registryRegionName } = searchIndex;

  it('reads the ten places called Ashford, with the area as the area registry writes it', () => {
    const hits = parsePlacesResponse(PLACES_ASHFORD);
    assert.equal(hits.length, 10);
    const kent = hits.find((h) => h.id === 'place:osgb4000000074564849');
    assert.deepEqual(
      { name: kent.name, type: kent.type, label: kent.label, gemeente: kent.gemeente, region: kent.region, placeType: kent.placeType, lon: kent.lon, lat: kent.lat },
      { name: 'Ashford, Kent', type: 'woonplaats', label: 'Ashford', gemeente: 'Kent', region: 'South East', placeType: 'town', lon: 0.87109, lat: 51.14844 },
    );
    const surrey = hits.find((h) => h.placeType === 'town' && h.gemeente === 'Surrey');
    assert.equal(surrey.name, 'Ashford, Surrey', 'Surrey (a county), not the district Spelthorne');
    assert.ok(hits.some((h) => h.label === 'Ashford Carbonell' && h.gemeente === 'Shropshire'), 'a unitary authority');
  });

  it('keeps places in England only and drops a result without a position', () => {
    const wales = { ...PLACES_ASHFORD.result[0], country: 'Wales' };
    const noPos = { ...PLACES_ASHFORD.result[1], longitude: null };
    assert.equal(parsePlacesResponse({ status: 200, result: [wales, noPos, PLACES_ASHFORD.result[2]] }).length, 1);
    assert.equal(placeHitFromPlace({ name_1: 'X' }), null);
    assert.equal(placeHitFromPlace('Ashford'), null);
  });

  it('a London suburb or a metropolitan district gets the borough, not Greater London', () => {
    const base = PLACES_ASHFORD.result[0];
    const london = placeHitFromPlace({ ...base, name_1: 'Soho', county_unitary: 'Greater London', county_unitary_type: 'GreaterLondonAuthority', district_borough: 'City of Westminster', region: 'London' });
    assert.equal(london.gemeente, 'Westminster');
    assert.equal(london.region, 'London');
    const leeds = placeHitFromPlace({ ...base, name_1: 'Headingley', county_unitary: null, county_unitary_type: null, district_borough: 'Leeds', region: 'Yorkshire and the Humber' });
    assert.equal(leeds.gemeente, 'Leeds');
    assert.equal(leeds.region, 'Yorkshire and The Humber');
  });

  it('writes area and region names as the registries do', () => {
    assert.equal(registryAreaName('City of Westminster'), 'Westminster');
    assert.equal(registryAreaName('Bristol, City of'), 'Bristol');
    assert.equal(registryAreaName('Herefordshire, County of'), 'Herefordshire');
    assert.equal(registryAreaName('City of Kingston upon Hull'), 'Hull');
    assert.equal(registryAreaName('City of Stoke-on-Trent'), 'Stoke-on-Trent');
    assert.equal(registryAreaName('City of London'), 'City of London');
    assert.equal(registryAreaName(null), null);
    assert.equal(registryRegionName('Eastern'), 'East of England');
    assert.equal(registryRegionName('West Midlands'), 'West Midlands');
    assert.equal(registryRegionName('Wales'), null);
  });

  it('autocomplete: keeps the postcodes that start with what was typed, space and all', () => {
    assert.deepEqual(parseAutocompleteResponse(AUTO_SY1_1H, 'SY1 1H').map((h) => h.label).slice(0, 3), ['SY1 1HA', 'SY1 1HD', 'SY1 1HE']);
    assert.equal(parseAutocompleteResponse(AUTO_SY1_1H, 'sy11h').length, 10, 'typed without the space');
    // The service ignores the space: "SY1 1" also returns SY11 1AA … (recorded 9 Dec 2026).
    assert.deepEqual(parseAutocompleteResponse(AUTO_SY1_1, 'SY1 1'), []);
    assert.equal(parseAutocompleteResponse(AUTO_SY1_1, 'SY11').length, 10);
    assert.deepEqual(parseAutocompleteResponse(AUTO_NONE, 'QQ'), []);
    const [hit] = parseAutocompleteResponse(AUTO_SY1_1H, 'SY1 1H');
    assert.deepEqual(hit, { kind: 'place', id: 'postcode:SY1 1HA', name: 'SY1 1HA', type: 'postcode', label: 'SY1 1HA', gemeente: null, region: null, placeType: null, lon: null, lat: null });
  });

  it('a postcode lookup: the point and the area; an unknown postcode is null', () => {
    assert.deepEqual(parsePostcodeResponse(POSTCODE_SY1_1HH), { name: 'SY1 1HH', type: 'postcode', center: [-2.75895, 52.70953], bbox: null, gemeente: 'Shropshire' });
    assert.equal(parsePostcodeResponse(POSTCODE_404), null);
    assert.equal(parsePostcodeResponse('<html>'), null);
  });

  it('throws on an answer of another shape', () => {
    assert.throws(() => parsePlacesResponse({ status: 500, error: 'x' }), /unexpected/);
    assert.throws(() => parsePlacesResponse(null), /unexpected/);
    assert.throws(() => parseAutocompleteResponse({ status: 200, result: 'SY1 1HH' }, 'SY1'), /unexpected/);
  });
});

describe('postcodes and typos', () => {
  const { looksLikePostcode, formatPostcode, editDistance, typoMatches, parsePlacesResponse } = searchIndex;

  it('tells a postcode from a road number and a place name', () => {
    for (const q of ['SY1 1HH', 'sy1', 'SY1 1', 'sw1a1aa', 'M25 1AB']) assert.equal(looksLikePostcode(q), true, q);
    for (const q of ['M25', 'B1', 'A14', 'Shrewsbury', 'M25 J10']) assert.equal(looksLikePostcode(q), false, q);
  });

  it('formats a full postcode and leaves a partial one as typed', () => {
    assert.equal(formatPostcode('sy11hh'), 'SY1 1HH');
    assert.equal(formatPostcode('sw1a1aa'), 'SW1A 1AA');
    assert.equal(formatPostcode(' sy1  1h '), 'SY1 1H');
  });

  it('finds Shrewsbury for "Shrewsbry" among the places starting with "shre"', () => {
    assert.equal(editDistance('shrewsbry', 'shrewsbury'), 1);
    assert.equal(editDistance('', 'abc'), 3);
    const hits = parsePlacesResponse(PLACES_SHRE);
    assert.deepEqual(typoMatches(hits, 'Shrewsbry').map((h) => h.label), ['Shrewsbury']);
    assert.deepEqual(typoMatches(hits, 'Shrewtn').map((h) => h.label), ['Shrewton']);
    assert.deepEqual(typoMatches(hits, 'Leeds'), []);
  });
});

describe('suggestPlaces and lookupPlace (fetch stubbed with the recorded answers)', () => {
  const { suggestPlaces, lookupPlace, POSTCODES_IO } = searchIndex;
  const realFetch = globalThis.fetch;
  /** Every request: its URL and its init. */
  let calls;
  const answers = new Map([
    [`${POSTCODES_IO}/places?q=Ashford&limit=10`, [200, PLACES_ASHFORD]],
    [`${POSTCODES_IO}/places?q=shre&limit=100`, [200, PLACES_SHRE]],
    [`${POSTCODES_IO}/places/osgb4000000074560208`, [200, PLACE_SHREWSBURY]],
    [`${POSTCODES_IO}/postcodes/SY1%201H/autocomplete`, [200, AUTO_SY1_1H]],
    [`${POSTCODES_IO}/postcodes/SY1%201HH`, [200, POSTCODE_SY1_1HH]],
    [`${POSTCODES_IO}/postcodes/ZZ1%201ZZ`, [404, POSTCODE_404]],
  ]);

  beforeEach(() => {
    calls = [];
    globalThis.fetch = async (url, init = {}) => {
      calls.push({ url: String(url), init });
      if (init.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      const hit = answers.get(String(url));
      if (!hit) return new Response('<html>busy</html>', { status: 503 });
      return new Response(JSON.stringify(hit[1]), { status: hit[0], headers: { 'content-type': 'application/json' } });
    };
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  // First, while no suggestion has put Shrewsbury in the memory of found places.
  it('a postcode and an unknown place are asked; an unknown postcode is null', async () => {
    assert.deepEqual((await lookupPlace('postcode:SY1 1HH')).center, [-2.75895, 52.70953]);
    const shrewsbury = await lookupPlace('place:osgb4000000074560208');
    assert.deepEqual(shrewsbury, { name: 'Shrewsbury', type: 'town', center: [-2.75433, 52.70817], bbox: null, gemeente: 'Shropshire' });
    assert.equal(await lookupPlace('postcode:ZZ1 1ZZ'), null);
    assert.deepEqual(calls.map((c) => c.url), [
      'https://api.postcodes.io/postcodes/SY1%201HH',
      'https://api.postcodes.io/places/osgb4000000074560208',
      'https://api.postcodes.io/postcodes/ZZ1%201ZZ',
    ]);
  });

  it('sends only the typed query: no cookies, no referrer, no headers', async () => {
    const hits = await suggestPlaces('Ashford');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://api.postcodes.io/places?q=Ashford&limit=10');
    assert.equal(calls[0].init.credentials, 'omit');
    assert.equal(calls[0].init.referrerPolicy, 'no-referrer');
    assert.equal(calls[0].init.headers, undefined);
    assert.ok(calls[0].init.signal instanceof AbortSignal, 'a timeout signal');
    // Towns first (Ashford, Surrey and Ashford, Kent), then the villages, six rows.
    assert.equal(hits.length, 6);
    assert.deepEqual(hits.slice(0, 2).map((h) => h.name), ['Ashford, Surrey', 'Ashford, Kent']);
  });

  it('never sends a road number or a postcode as a place name', async () => {
    assert.deepEqual(await suggestPlaces('M25'), []);
    assert.deepEqual(await suggestPlaces('SY1 1H'), []);
    assert.deepEqual(await suggestPlaces('a'), []);
    assert.equal(calls.length, 0);
  });

  it('postcodes: asks the autocomplete with the formatted postcode', async () => {
    const hits = await suggestPlaces('sy1 1h', undefined, 4, 'postcodes');
    assert.equal(calls[0].url, 'https://api.postcodes.io/postcodes/SY1%201H/autocomplete');
    assert.deepEqual(hits.map((h) => h.label), ['SY1 1HA', 'SY1 1HD', 'SY1 1HE', 'SY1 1HF']);
    assert.deepEqual(await suggestPlaces('M25', undefined, 4, 'postcodes'), [], 'a road number is no postcode');
    assert.equal(calls.length, 1);
  });

  it('route stops: a postcode or a place, whichever the query is', async () => {
    assert.equal((await suggestPlaces('SY1 1H', undefined, 6, 'stops'))[0].type, 'postcode');
    assert.equal((await suggestPlaces('Ashford', undefined, 6, 'stops'))[0].type, 'woonplaats');
  });

  it('the typo retry asks for the first four letters and keeps the near names', async () => {
    const hits = await suggestPlaces('Shrewsbry', undefined, 4, 'towns', true);
    assert.equal(calls[0].url, 'https://api.postcodes.io/places?q=shre&limit=100');
    assert.deepEqual(hits.map((h) => h.label), ['Shrewsbury']);
  });

  it('throws when the service answers with something else (503 page)', async () => {
    await assert.rejects(suggestPlaces('Leeds'), /postcodes\.io 503/);
  });

  it("passes the caller's abort on", async () => {
    const ctrl = new AbortController();
    ctrl.abort();
    await assert.rejects(suggestPlaces('Ashford', ctrl.signal), (e) => e.name === 'AbortError');
  });

  it('a place picked from the suggestions is answered from memory', async () => {
    await suggestPlaces('Ashford');
    calls = [];
    const loc = await lookupPlace('place:osgb4000000074564849');
    assert.equal(calls.length, 0);
    assert.deepEqual(loc, { name: 'Ashford', type: 'town', center: [0.87109, 51.14844], bbox: null, gemeente: 'Kent' });
  });

  it('a registry hit or a forged id is never sent', async () => {
    assert.equal(await lookupPlace('town:shrewsbury'), null);
    assert.equal(await lookupPlace('place:../../postcodes'), null);
    assert.equal(calls.length, 0);
  });
});

/* ------------------------------------ suggestion order ------------------------------------ */

describe('suggestion order (Dutch zoek-4, zoek-5, zoek-8, ported)', () => {
  const { orderOptions, applyAlias, didYouMeanHits, roadFromName, noResultText, searchRegistry, parsePlacesResponse, parseAutocompleteResponse } = searchIndex;
  // The page registry as entity-pages.json lists it (slugs from england/pipeline/static/places.json).
  const REG_PLACES = [
    { slug: 'ashford', name: 'Ashford', parent: 'Surrey' },
    { slug: 'ashford-devon', name: 'Ashford', parent: 'Devon' },
    { slug: 'ashford-kent', name: 'Ashford', parent: 'Kent' },
    { slug: 'shrewsbury', name: 'Shrewsbury', parent: 'Shropshire' },
    { slug: 'kings-lynn', name: "King's Lynn", parent: 'Norfolk' },
  ];
  const REG_AREAS = [
    { slug: 'kent', name: 'Kent', parent: 'South East' },
    { slug: 'shropshire', name: 'Shropshire', parent: 'West Midlands' },
  ];
  const kinds = (o) => o.options.map((x) => (x.kind === 'place' ? `${x.type}:${x.name}` : x.kind === 'item' ? `item:${x.id}` : x.kind));

  it('the registry: pages whose name matches, best first, with their slug', () => {
    const hits = searchRegistry(REG_PLACES, 'ashford', 'woonplaats');
    assert.deepEqual(hits.map((h) => [h.id, h.name, h.gemeente]), [
      ['town:ashford-devon', 'Ashford, Devon', 'Devon'],
      ['town:ashford-kent', 'Ashford, Kent', 'Kent'],
      ['town:ashford', 'Ashford, Surrey', 'Surrey'],
    ]);
    assert.deepEqual(searchRegistry(REG_PLACES, 'kings lynn', 'woonplaats').map((h) => h.slug), ['kings-lynn']);
    const [kent] = searchRegistry(REG_AREAS, 'kent', 'gemeente');
    assert.deepEqual([kent.id, kent.type, kent.name, kent.gemeente, kent.region], ['area:kent', 'gemeente', 'Kent, South East', 'Kent', 'South East']);
    assert.deepEqual(searchRegistry(REG_PLACES, 's', 'woonplaats'), []);
  });

  it('a page and the postcodes.io place of the same name and area are one row, with slug and point', () => {
    const places = [...searchRegistry(REG_PLACES, 'Ashford', 'woonplaats'), ...parsePlacesResponse(PLACES_ASHFORD)];
    const o = orderOptions({ query: 'Ashford', road: null, places, local: searchLocal(ITEMS, 'ashford', 5), postcodes: [] });
    const kent = o.options.filter((x) => x.kind === 'place' && x.name === 'Ashford, Kent');
    assert.equal(kent.length, 1);
    assert.equal(kent[0].slug, 'ashford-kent');
    assert.deepEqual([kent[0].lon, kent[0].lat], [0.87109, 51.14844]);
    // The towns lead (the village in Devon after them), the first preselected; "South Ashford" only contains the query.
    assert.deepEqual(kinds(o).slice(0, 3), ['woonplaats:Ashford, Kent', 'woonplaats:Ashford, Surrey', 'woonplaats:Ashford, Devon']);
    assert.equal(o.active, 0);
    const iSouth = kinds(o).findIndex((k) => k.startsWith('woonplaats:South Ashford'));
    assert.ok(iSouth > kinds(o).lastIndexOf('item:SM-EB00677440067-01'), 'after the items');
    assert.deepEqual(o.rows.filter((r) => r.kind === 'heading').map((r) => r.label), ['Roadworks and closures', 'Places']);
    assert.equal(o.options.at(-1).kind, 'query');
    assert.equal(o.rows.filter((r) => r.kind === 'option').length, o.options.length);
  });

  it('the town before its area of the same name', () => {
    const places = [...searchRegistry(REG_AREAS, 'Shropshire', 'gemeente'), { ...searchRegistry(REG_PLACES, 'Shrewsbury', 'woonplaats')[0], label: 'Shropshire' }];
    const o = orderOptions({ query: 'Shropshire', road: null, places, local: [], postcodes: [] });
    assert.deepEqual(o.options.slice(0, 2).map((x) => x.type), ['woonplaats', 'gemeente']);
  });

  it('at most three items, and items that share a label are never merged', () => {
    const local = searchLocal(ITEMS, 'shrewsbury', 5);
    const o = orderOptions({ query: 'Shrewsbury', road: null, places: [], local: [...local, ...local], postcodes: [] });
    assert.equal(o.options.filter((x) => x.kind === 'item').length, 3);
    assert.ok(o.options.filter((x) => x.kind === 'item').every((x) => x.item && x.item.id === x.id));
  });

  it('a road number: the road option first and preselected', () => {
    const o = orderOptions({ query: 'M25', road: 'M25', places: [], local: searchLocal(ITEMS, 'm25', 5), postcodes: [] });
    assert.equal(kinds(o)[0], 'road');
    assert.equal(o.active, 0);
    assert.equal(o.options.at(-1).kind, 'query');
  });

  it('postcodes under their own heading; an exact postcode is preselected', () => {
    const postcodes = parseAutocompleteResponse(AUTO_SY1_1H, 'SY1 1H').slice(0, 3);
    const o = orderOptions({ query: 'SY1 1HD', road: null, places: [], local: [], postcodes });
    assert.deepEqual(o.rows.filter((r) => r.kind === 'heading').map((r) => r.label), ['Postcodes']);
    assert.equal(o.options[o.active].label, 'SY1 1HD');
  });

  it('no hit: "Did you mean Shrewsbury?" first and preselected, without the filter row', () => {
    const fuzzy = searchIndex.typoMatches(parsePlacesResponse(PLACES_SHRE), 'Shrewsbry');
    const o = orderOptions({ query: 'Shrewsbry', road: null, places: [], local: [], postcodes: [], fuzzy });
    assert.equal(o.options[0].didYouMean, true);
    assert.equal(o.options[0].label, 'Shrewsbury');
    assert.equal(o.active, 0);
    assert.ok(!o.options.some((x) => x.kind === 'query'));
    assert.equal(didYouMeanHits([]).length, 0);
  });

  it('nothing at all: an explanatory note and no options', () => {
    const o = orderOptions({ query: 'zzqx', road: null, places: [], local: [], postcodes: [], fuzzy: [] });
    assert.equal(o.options.length, 0);
    assert.equal(o.active, -1);
    assert.deepEqual(o.rows, [{ kind: 'note', text: noResultText('zzqx') }]);
    assert.equal(noResultText('zzqx'), 'No road or place found for “zzqx”. Try a road number (M25, A14) or a town, village or postcode.');
  });

  it('maps the aliases before anything is asked, compared after normalizeText (checked 9 Dec 2026)', () => {
    assert.equal(applyAlias('hull'), 'Kingston upon Hull');
    assert.equal(applyAlias(' Hull '), 'Kingston upon Hull');
    assert.equal(applyAlias('BRUM'), 'Birmingham');
    assert.equal(applyAlias('Leeds'), 'Leeds');
  });

  it('reads a road number out of a name', () => {
    assert.equal(roadFromName('M25 J10'), 'M25');
    assert.equal(roadFromName('A1(M), Stevenage'), 'A1(M)');
    assert.equal(roadFromName('York Road, Shrewsbury'), null);
  });
});

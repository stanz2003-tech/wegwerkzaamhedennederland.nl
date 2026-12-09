/**
 * Unit tests for web/src/data/search-index.ts (local matching and ranking) and the pure
 * helpers of web/src/data/index.ts (row → item, per-entity filters, sorting).
 * Places come from two sources (the site's own list and the Flemish Geolocation API); both are
 * replaced by fakes here, so nothing asks the network. The adapters themselves:
 * test/place-search.test.mjs.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { dataIndex, placeMatch, searchIndex, uiSearch } from './helpers/src.mjs';

const { normalizeRoadQuery, scoreItem, searchLocal, zoomForPlaceType } = searchIndex;
const { indexItemFromRow, itemsInGemeente, itemsInWoonplaats, itemsOnRoad, rowsToItems, sortIndexItems, splitActive } = dataIndex;

/** Builds a positional IndexRow (see web/src/data/types.ts). */
function row({ id, cat = 'werk', sev = 2, title, road = null, gemeente = null, woonplaats = null, start = '2026-09-09T06:00:00Z', active = 1 }) {
  return [id, cat, null, sev, title, road, road ? 'A' : null, gemeente, woonplaats, 'Utrecht', start, null, 5.1, 52.1, 0, null, active];
}

const ROWS = [
  row({ id: 'a', title: 'A2 · Vinkeveen', road: 'A2', gemeente: 'De Ronde Venen', woonplaats: 'Vinkeveen' }),
  row({ id: 'b', title: 'Croeselaan, Utrecht', gemeente: 'Utrecht', woonplaats: 'Utrecht' }),
  row({ id: 'c', cat: 'file', sev: 3, title: 'A27 · Lunetten', road: 'A27', active: 0, start: '2026-09-20T06:00:00Z' }),
  row({ id: 'd', title: 'Súdwest-Fryslân onderhoud', gemeente: 'Súdwest-Fryslân', woonplaats: 'Bolsward' }),
  row({ id: 'e', title: 'A2 · Den Bosch', road: 'A2', gemeente: "'s-Hertogenbosch", woonplaats: "'s-Hertogenbosch", active: 0, start: '2026-09-11T06:00:00Z' }),
];
const ITEMS = ROWS.map(indexItemFromRow);

describe('indexItemFromRow', () => {
  it('maps every position of the row to its named field', () => {
    const item = indexItemFromRow(['id1', 'afsluiting', 'roadClosed', 4, 'A2 dicht', 'A2', 'A', 'Utrecht', 'Utrecht', 'Utrecht', '2026-09-09T06:00:00Z', '2026-09-09T18:00:00Z', 5.12, 52.09, 1, 'B', 1]);
    assert.deepEqual(item, {
      id: 'id1', cat: 'afsluiting', sub: 'roadClosed', sev: 4, title: 'A2 dicht', road: 'A2', roadType: 'A',
      gemeente: 'Utrecht', woonplaats: 'Utrecht', prov: 'Utrecht', start: '2026-09-09T06:00:00Z',
      end: '2026-09-09T18:00:00Z', lon: 5.12, lat: 52.09, closed: true, hind: 'B', active: true,
      // A 17-column (v2) row: no impact data → onbekend, no vehicle groups.
      imp: 'onbekend', veh: null, per: false, spd: null, lc: null,
    });
  });

  it('reads the five v3 positions of a 22-column row', () => {
    const item = indexItemFromRow(['id2', 'werk', 'laneClosures', 2, 'A12 · Duiven', 'A12', 'A', 'Duiven', 'Duiven', 'Gelderland', '2026-09-09T06:00:00Z', null, 6.0, 51.95, 0, 'D', 1, 'hinder', ['lorry'], 1, 90, 1]);
    assert.equal(item.imp, 'hinder');
    assert.deepEqual(item.veh, ['lorry']);
    assert.equal(item.per, true);
    assert.equal(item.spd, 90);
    assert.equal(item.lc, 1);
  });

  it('tolerates garbage in the v3 positions (unknown impact, unknown vehicles, zero lanes)', () => {
    const item = indexItemFromRow(['id3', 'werk', null, 1, 't', null, null, null, null, null, '2026-09-09T06:00:00Z', null, 5, 52, 0, null, 1, 'gesloten', ['tank', 'car'], 0, 0, 0]);
    assert.equal(item.imp, 'onbekend');
    assert.deepEqual(item.veh, ['car']);
    assert.equal(item.per, false);
    assert.equal(item.spd, null);
    assert.equal(item.lc, null);
  });

  it('rowsToItems accepts a mix of 17- and 22-column rows', () => {
    const v2 = ['v2', 'werk', null, 1, 'oud', null, null, null, null, null, '2026-09-09T06:00:00Z', null, 5, 52, 0, null, 1];
    const v3 = [...v2.slice(0, 16), 1, 'geen', null, 0, null, null];
    v3[0] = 'v3';
    const items = rowsToItems([v2, v3]);
    assert.equal(items.length, 2);
    assert.equal(items[0].imp, 'onbekend');
    assert.equal(items[1].imp, 'geen');
  });

  it('rowsToItems skips rows that do not have the right shape', () => {
    assert.equal(rowsToItems([...ROWS, ['te', 'kort'], null, 42]).length, ROWS.length);
  });
});

describe('normalizeRoadQuery', () => {
  it('normalises E/A/R/N road numbers written in different ways', () => {
    assert.equal(normalizeRoadQuery('e40'), 'E40');
    assert.equal(normalizeRoadQuery('E 40'), 'E40');
    assert.equal(normalizeRoadQuery('E040'), 'E40');
    assert.equal(normalizeRoadQuery('a12'), 'A12');
    assert.equal(normalizeRoadQuery('r0'), 'R0');
    assert.equal(normalizeRoadQuery('n60'), 'N60');
  });

  it('returns null for anything that is not a road number', () => {
    assert.equal(normalizeRoadQuery('brugge'), null);
    assert.equal(normalizeRoadQuery('a1234'), null);
    assert.equal(normalizeRoadQuery(''), null);
    // The Dutch city routes (S100) do not exist here.
    assert.equal(normalizeRoadQuery('s100'), null);
  });
});

describe('scoreItem', () => {
  const byId = (id) => ITEMS.find((i) => i.id === id);

  it('scores an exact road match highest', () => {
    assert.ok(scoreItem(byId('a'), 'a2') > scoreItem(byId('c'), 'a2'));
    assert.ok(scoreItem(byId('a'), 'a2') >= 100);
  });

  it('accepts a differently written road number', () => {
    for (const q of ['a2', 'a 2', 'A02']) assert.ok(scoreItem(byId('a'), q) >= 100, `road query "${q}"`);
  });

  it('scores an exact place match above a prefix and a prefix above a substring', () => {
    const exact = scoreItem(byId('b'), 'utrecht');
    const prefix = scoreItem(byId('b'), 'croes');
    assert.ok(exact > prefix, `${exact} > ${prefix}`);
  });

  it('matches gemeente and woonplaats without diacritics', () => {
    assert.ok(scoreItem(byId('d'), 'sudwest') > 0);
    assert.ok(scoreItem(byId('d'), 'bolsward') > 0);
  });

  it('gives active items a small bonus over identical inactive ones', () => {
    const active = scoreItem(byId('a'), 'a2');
    const inactive = scoreItem(byId('e'), 'a2');
    assert.equal(active - inactive, 5);
  });

  it('requires every term of a multi-word query', () => {
    assert.ok(scoreItem(byId('e'), 'a2 bosch') > 0);
    assert.equal(scoreItem(byId('e'), 'a2 groningen'), 0);
  });

  it('scores nothing for an empty query or a miss', () => {
    assert.equal(scoreItem(byId('a'), ''), 0);
    assert.equal(scoreItem(byId('a'), '   '), 0);
    assert.equal(scoreItem(byId('a'), 'maastricht'), 0);
  });
});

describe('searchLocal', () => {
  it('needs at least two characters', () => {
    assert.deepEqual(searchLocal(ITEMS, 'a'), []);
    assert.deepEqual(searchLocal(ITEMS, ' '), []);
    assert.ok(searchLocal(ITEMS, 'a2').length > 0);
  });

  it('returns hits sorted by score, highest first', () => {
    const hits = searchLocal(ITEMS, 'a2');
    assert.deepEqual(hits.map((h) => h.id), ['a', 'e', 'c']);
    for (let i = 1; i < hits.length; i++) assert.ok(hits[i - 1].score >= hits[i].score);
  });

  it('honours the limit', () => {
    assert.equal(searchLocal(ITEMS, 'a2', 2).length, 2);
    assert.equal(searchLocal(ITEMS, 'a2', 1).length, 1);
  });

  it('returns a complete hit object', () => {
    const [hit] = searchLocal(ITEMS, 'vinkeveen');
    assert.equal(hit.kind, 'item');
    assert.equal(hit.id, 'a');
    assert.equal(hit.road, 'A2');
    assert.equal(hit.roadType, 'A');
    assert.equal(hit.woonplaats, 'Vinkeveen');
    assert.equal(hit.cat, 'werk');
    assert.equal(hit.active, true);
    assert.equal(typeof hit.lon, 'number');
    assert.equal(typeof hit.lat, 'number');
  });

  it('returns nothing for a query nobody matches', () => {
    assert.deepEqual(searchLocal(ITEMS, 'zzzz'), []);
  });
});

describe('entity filters and sorting', () => {
  it('filters on road, ignoring how the number is written', () => {
    assert.deepEqual(itemsOnRoad(ITEMS, 'a 2').map((i) => i.id), ['a', 'e']);
    assert.deepEqual(itemsOnRoad(ITEMS, 'A27').map((i) => i.id), ['c']);
    assert.deepEqual(itemsOnRoad(ITEMS, 'A99'), []);
  });

  it('filters on gemeente and woonplaats, case and diacritics insensitive', () => {
    assert.deepEqual(itemsInGemeente(ITEMS, 'utrecht').map((i) => i.id), ['b']);
    assert.deepEqual(itemsInGemeente(ITEMS, 'sudwest-fryslan').map((i) => i.id), ['d']);
    assert.deepEqual(itemsInWoonplaats(ITEMS, 'BOLSWARD').map((i) => i.id), ['d']);
    assert.deepEqual(itemsInWoonplaats(ITEMS, 'Vinkeveen').map((i) => i.id), ['a']);
  });

  it('sorts active items first (impact) and upcoming items by start', () => {
    const sorted = sortIndexItems(ITEMS);
    assert.deepEqual(sorted.map((i) => i.id), ['a', 'b', 'd', 'e', 'c']);
    assert.ok(sorted.slice(0, 3).every((i) => i.active));
  });

  it('splits active from upcoming', () => {
    const { active, upcoming } = splitActive(ITEMS);
    assert.deepEqual(active.map((i) => i.id), ['a', 'b', 'd']);
    assert.deepEqual(upcoming.map((i) => i.id), ['c', 'e']);
  });
});

describe('zoom levels', () => {
  it('picks a zoom level per place type, for a hit without an outline', () => {
    assert.equal(zoomForPlaceType('gemeente'), 11);
    assert.equal(zoomForPlaceType('woonplaats'), 12.5);
    assert.equal(zoomForPlaceType('weg'), 14);
    assert.equal(zoomForPlaceType('adres'), 16);
    assert.equal(zoomForPlaceType('iets anders'), 12);
  });
});

describe('suggestions that would read the same are one row (review 2026-10-16)', () => {
  const { distinctRows } = uiSearch;
  const at = Date.parse('2026-10-16T20:00:00Z');
  const ctx = { mode: 'auto', at };
  // A 22-column (v3) row with its own end and impact.
  const v3 = (id, title, road, end, { imp = 'hinder', start = '2026-09-14T09:57:00Z', woonplaats = null } = {}) =>
    indexItemFromRow([id, 'werk', null, 2, title, road, road ? 'A' : null, 'Utrecht', woonplaats, 'Utrecht', start, end, 5.1, 52.06, 0, null, 1, imp, null, 0, null, null]);

  it('identical "A12 · Ring Utrecht" rows become one; another period keeps its own row, after the other names', () => {
    const items = [
      v3('r1', 'A12 · Ring Utrecht', 'A12', '2026-11-10T22:59:00Z'),
      v3('r2', 'A12 · Ring Utrecht', 'A12', '2026-11-10T22:59:00Z', { woonplaats: 'Utrecht' }),
      v3('r3', 'A12 · Ring Utrecht', 'A12', '2026-11-10T22:59:00Z'),
      v3('r4', 'A12 · Ring Utrecht', 'A12', '2026-11-14T06:00:00Z'),
      v3('r5', 'A2 · Ring Utrecht', 'A2', '2026-11-30T11:00:00Z'),
    ];
    const rows = distinctRows(searchLocal(items, 'utrecht', 12), ctx, at);
    // Equal scores: every name once first, so three suggestions are three different places.
    assert.deepEqual(rows.map((h) => h.id), ['r1', 'r5', 'r4']);
  });

  it('a better match keeps its place before a new name', () => {
    const items = [v3('x1', 'Utrecht, Croeselaan', null, null), v3('x2', 'Utrecht, Croeselaan', null, '2026-11-01T00:00:00Z'), v3('y', 'A27 · Lunetten bij Utrecht', 'A27', null)];
    const rows = distinctRows(searchLocal(items, 'utrecht', 12), ctx, at);
    assert.deepEqual(rows.map((h) => h.id), ['x1', 'x2', 'y'], 'a title that starts with the query scores higher than one that only contains it');
  });

  it('a heavier verdict under the same name is never folded into a lighter one', () => {
    const items = [v3('h', 'A12 · Ring Utrecht', 'A12', '2026-11-10T22:59:00Z'), v3('d', 'A12 · Ring Utrecht', 'A12', '2026-11-10T22:59:00Z', { imp: 'dicht' })];
    assert.deepEqual(distinctRows(searchLocal(items, 'utrecht', 12), ctx, at).map((h) => h.id).sort(), ['d', 'h']);
  });

  it('the same street at other moments keeps one row per moment (zoek-4)', () => {
    const items = [
      v3('p1', 'Provincialeweg Noord, Almkerk', null, null),
      v3('p2', 'Provincialeweg Noord, Almkerk', null, null, { start: '2026-10-28T05:00:00Z' }),
      v3('p3', 'Provincialeweg Noord, Almkerk', null, null, { start: '2026-11-05T05:00:00Z' }),
    ];
    assert.equal(distinctRows(searchLocal(items, 'provincialeweg', 12), ctx, at).length, 3);
  });
});

describe('suggestion order (zoek-4, zoek-5, zoek-8)', () => {
  const { orderOptions, applyAlias, didYouMeanHits, roadFromName, noResultText } = searchIndex;
  const { placeHitFromEntry } = placeMatch;
  const slug = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const gemeente = (name) => placeHitFromEntry({ type: 'gemeente', slug: slug(name), name, gemeente: null });
  const deel = (name, inGemeente) => placeHitFromEntry({ type: 'woonplaats', slug: slug(name), name, gemeente: inGemeente });
  const street = (name, inGemeente = null) => ({ kind: 'place', id: `geo:weg:${name}`, name, type: 'weg', label: name, gemeente: inGemeente });
  const DRONGEN = deel('Drongen', 'Gent');
  const STREET = street('Drongensesteenweg, Gent', 'Gent');
  const drongenRows = [
    row({ id: 'p1', title: 'Deinsesteenweg, Drongen', gemeente: 'Gent', woonplaats: 'Drongen' }),
    row({ id: 'p2', title: 'Deinsesteenweg, Drongen', gemeente: 'Gent', woonplaats: 'Drongen', active: 0, start: '2026-09-28T05:00:00Z' }),
    row({ id: 'p3', title: 'Deinsesteenweg, Drongen', gemeente: 'Gent', woonplaats: 'Drongen', active: 0, start: '2026-10-05T05:00:00Z' }),
    row({ id: 'p4', title: 'N466 · Drongen', road: 'N466', gemeente: 'Gent', woonplaats: 'Drongen' }),
  ].map(indexItemFromRow);
  const kinds = (o) => o.options.map((x) => (x.kind === 'place' ? `place:${x.label}` : x.kind === 'item' ? `item:${x.id}` : x.kind));

  it('puts the exact deelgemeente before the items, preselects it, and keeps the filter row last', () => {
    const local = searchLocal(drongenRows, 'drongen', 5);
    const o = orderOptions({ query: 'Drongen', road: null, places: [DRONGEN], local, streets: [STREET] });
    assert.equal(kinds(o)[0], 'place:Drongen');
    assert.equal(o.active, 0);
    assert.equal(o.options.filter((x) => x.kind === 'item').length, 3, 'at most three items');
    assert.equal(o.options.at(-1).kind, 'query');
    // Headings are rows, never options: arrow keys and aria-activedescendant skip them.
    assert.deepEqual(o.rows.filter((r) => r.kind === 'heading').map((r) => r.label), ['Meldingen', 'Straten']);
    assert.equal(o.rows.filter((r) => r.kind === 'option').length, o.options.length);
  });

  it('never merges items that share a label', () => {
    const local = searchLocal(drongenRows, 'deinsesteenweg', 5);
    const o = orderOptions({ query: 'deinsesteenweg', road: null, places: [], local, streets: [] });
    assert.deepEqual(o.options.filter((x) => x.kind === 'item').map((x) => x.id).sort(), ['p1', 'p2', 'p3']);
    // Every hit carries its row, for the verdict pill and the when-text that tell them apart.
    assert.ok(o.options.filter((x) => x.kind === 'item').every((x) => x.item && x.item.id === x.id));
  });

  it('a road number: the road option first and preselected, no "N60, Gent / Oudenaarde …" duplicates', () => {
    const streets = ['N60, Gent', 'N60, Oudenaarde', 'N60, Ronse', 'Ring R4, Gent', 'R4, Evergem'].map((n) => street(n));
    const o = orderOptions({ query: 'N60', road: 'N60', places: [], local: searchLocal(ITEMS, 'n60', 5), streets });
    assert.equal(kinds(o)[0], 'road');
    assert.equal(o.active, 0);
    const streetNames = o.options.filter((x) => x.kind === 'place').map((x) => x.name);
    assert.ok(!streetNames.some((n) => roadFromName(n) === 'N60'), streetNames.join(' | '));
    // Other roads stay, but once per road number.
    assert.deepEqual(streetNames, ['Ring R4, Gent']);
  });

  it('reads a road number out of a street name, E- and R-roads included', () => {
    assert.equal(roadFromName('N60, Oudenaarde'), 'N60');
    assert.equal(roadFromName('Ring R4'), 'R4');
    assert.equal(roadFromName('Afrit E40 (Aalst)'), 'E40');
    assert.equal(roadFromName('Antwerpsesteenweg, Gent'), null);
    assert.equal(roadFromName('Straat S100'), null);
  });

  it('a place that only contains the query comes after the items; the gemeente before a deelgemeente of that name', () => {
    const gent = gemeente('Gent');
    const gentbrugge = deel('Gentbrugge', 'Gent');
    const town = deel('Gent', 'Gent');
    const sas = deel('Sas van Gent', null);
    const rows = [row({ id: 'g', title: 'Korenmarkt, Gent', gemeente: 'Gent', woonplaats: 'Gent' })].map(indexItemFromRow);
    const o = orderOptions({ query: 'Gent', road: null, places: [gentbrugge, town, gent, sas], local: searchLocal(rows, 'gent', 5), streets: [] });
    assert.deepEqual(kinds(o).slice(0, 3), ['place:Gent', 'place:Gentbrugge', 'place:Gent']);
    assert.equal(o.options[0].type, 'gemeente');
    assert.equal(o.active, 0);
    const iSas = kinds(o).indexOf('place:Sas van Gent');
    assert.ok(iSas > kinds(o).lastIndexOf('item:g'), 'after the items');
  });

  it('no hit: "Bedoelde je Mechelen?" first and preselected, without "Filter de lijst"', () => {
    const fuzzy = [gemeente('Mechelen'), deel('Mechelen-Bovelingen', 'Heers')];
    const o = orderOptions({ query: 'Mechlen', road: null, places: [], local: [], streets: [], fuzzy });
    assert.equal(o.options[0].didYouMean, true);
    assert.equal(o.options[0].label, 'Mechelen');
    assert.equal(o.options[1].didYouMean, undefined, 'only the closest guess asks the question');
    assert.equal(o.active, 0);
    assert.ok(!o.options.some((x) => x.kind === 'query'));
    assert.equal(didYouMeanHits([]).length, 0);
  });

  it('nothing at all: an explanatory note and no options', () => {
    const o = orderOptions({ query: 'zzqx', road: null, places: [], local: [], streets: [], fuzzy: [] });
    assert.equal(o.options.length, 0);
    assert.equal(o.active, -1);
    assert.deepEqual(o.rows, [{ kind: 'note', text: noResultText('zzqx') }]);
    assert.equal(noResultText('zzqx'), 'Geen weg of plaats gevonden voor “zzqx”. Probeer een wegnummer (E40, N60) of de naam van een gemeente.');
  });

  it('maps the French and English city names before anything is asked, compared after normalizeText', () => {
    assert.equal(applyAlias('ghent'), 'Gent');
    assert.equal(applyAlias(' Anvers'.trim()), 'Antwerpen');
    assert.equal(applyAlias('BRUGES'), 'Brugge');
    assert.equal(applyAlias('Malines'), 'Mechelen');
    assert.equal(applyAlias('Gent'), 'Gent');
    assert.equal(applyAlias('Sint-Niklaas'), 'Sint-Niklaas');
  });

  it('names what a suggestion is: deelgemeente of its gemeente, gemeente, weg, straat or adres', () => {
    const { placeSub } = uiSearch;
    assert.equal(placeSub(DRONGEN), 'deelgemeente van Gent');
    assert.equal(placeSub(deel('Voeren', null)), 'deelgemeente');
    assert.equal(placeSub(gemeente('Gent')), 'gemeente');
    assert.equal(placeSub(street('N60, Oudenaarde')), 'weg');
    assert.equal(placeSub(STREET), 'straat');
    assert.equal(placeSub({ type: 'adres', name: 'Korenmarkt 1, 9000 Gent', gemeente: 'Gent' }), 'adres');
  });
});

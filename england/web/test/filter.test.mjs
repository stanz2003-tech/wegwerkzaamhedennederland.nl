/**
 * Unit tests for web/src/data/filter.ts (geometry helpers, filtering, sorting). Titles and roads
 * are real ones from the England pipeline run of 1 Dec 2026 (National Highways, TfL, Street
 * Manager); the coordinates are close to the real places.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { filter } from './helpers/src.mjs';

const {
  CATEGORY_PRIORITY, SORT_OPTIONS, bboxIntersects, bboxOf, coordsOf, countByCategory, dedupeById,
  filterItems, haversineKm, isSortId, matchesQuery, midpointOf, normalizeRoad, normalizeText,
  padBbox, sameRoad, sortItems, unionBbox,
} = filter;

const NOW = Date.parse('2026-09-09T12:00:00Z');

// Westminster; the A14 near Bury St Edmunds; the M25 between junctions 2 and 3; the A13 at Barking.
const POINT = { type: 'Point', coordinates: [-0.1357, 51.4975] };
const LINE = { type: 'LineString', coordinates: [[0.65, 52.25], [0.7, 52.26], [0.75, 52.27]] };
const MULTI = {
  type: 'MultiLineString',
  coordinates: [[[0.23, 51.43], [0.24, 51.4]], [[0.2, 51.37], [0.18, 51.35]]],
};
const A13 = { type: 'LineString', coordinates: [[0.07, 51.53], [0.08, 51.53], [0.09, 51.53]] };

function feature(props, geometry = POINT) {
  const base = {
    id: props.id,
    cat: 'werk',
    sev: 2,
    title: 'Roadworks',
    start: '2026-09-09T06:00:00Z',
    end: '2026-09-09T18:00:00Z',
    src: 'National Highways',
  };
  return { type: 'Feature', id: props.id, geometry, properties: { ...base, ...props } };
}

const ITEMS = [
  feature({ id: 'a', cat: 'werk', sev: 2, road: 'A14', roadType: 'A', title: 'A14 westbound Jct 59 to Jct 58', gemeente: 'Suffolk' }, LINE),
  feature({ id: 'b', cat: 'afsluiting', sev: 4, road: 'M25', roadType: 'M', title: 'M25 Clockwise Jct 2 to Jct 3', closed: true }, MULTI),
  feature({ id: 'c', cat: 'incident', sev: 3, road: 'A13', roadType: 'A', title: 'A13, Barking and Dagenham', gemeente: 'Barking and Dagenham', src: 'Transport for London', start: '2026-09-09T11:40:00Z', end: undefined }, A13),
  feature({ id: 'd', cat: 'werk', sev: 1, title: 'Wyle Cop, Shrewsbury', woonplaats: 'Shrewsbury', gemeente: 'Shropshire', src: 'Severn Trent Water' }, { type: 'Point', coordinates: [-2.7497, 52.707] }),
  feature({ id: 'e', cat: 'werk', sev: 2, title: "Tuesday Market Place, King's Lynn", woonplaats: "King's Lynn", gemeente: 'Norfolk', start: '2026-09-20T06:00:00Z', end: '2026-09-22T18:00:00Z' }, { type: 'Point', coordinates: [0.3953, 52.7547] }),
];

describe('geometry helpers', () => {
  it('flattens coordinates of every supported geometry type', () => {
    assert.deepEqual(coordsOf(POINT), [[-0.1357, 51.4975]]);
    assert.equal(coordsOf(LINE).length, 3);
    assert.equal(coordsOf(MULTI).length, 4);
    assert.deepEqual(coordsOf({ type: 'Polygon', coordinates: [] }), []);
  });

  it('computes the bbox of a geometry and null for an empty one', () => {
    assert.deepEqual(bboxOf(POINT), [-0.1357, 51.4975, -0.1357, 51.4975]);
    assert.deepEqual(bboxOf(LINE), [0.65, 52.25, 0.75, 52.27]);
    assert.deepEqual(bboxOf(MULTI), [0.18, 51.35, 0.24, 51.43]);
    assert.equal(bboxOf({ type: 'LineString', coordinates: [] }), null);
  });

  it('takes the centre vertex as the midpoint of a line', () => {
    assert.deepEqual(midpointOf(POINT), [-0.1357, 51.4975]);
    assert.deepEqual(midpointOf(LINE), [0.7, 52.26]);
    assert.deepEqual(midpointOf(MULTI), [0.2, 51.37]);
    assert.equal(midpointOf({ type: 'LineString', coordinates: [] }), null);
  });

  it('detects bbox intersection, including edge contact', () => {
    assert.equal(bboxIntersects([0, 0, 2, 2], [1, 1, 3, 3]), true);
    assert.equal(bboxIntersects([0, 0, 2, 2], [2, 2, 3, 3]), true);
    assert.equal(bboxIntersects([0, 0, 2, 2], [2.1, 2.1, 3, 3]), false);
  });

  it('unions boxes and pads degenerate ones', () => {
    assert.deepEqual(unionBbox([[1, 1, 2, 2], [3, 0, 4, 5]]), [1, 0, 4, 5]);
    assert.equal(unionBbox([]), null);
    const padded = padBbox([-2, 52, -2, 52], 0.01);
    assert.deepEqual(padded.map((n) => Number(n.toFixed(5))), [-2.005, 51.995, -1.995, 52.005]);
    assert.deepEqual(padBbox([-3, 51, -2, 52], 0.01), [-3, 51, -2, 52]);
  });

  it('measures great-circle distance in kilometres', () => {
    const westminster = [-0.1357, 51.4975];
    const birmingham = [-1.8904, 52.4862];
    assert.ok(Math.abs(haversineKm(westminster, birmingham) - 162.8) < 1.5, 'Westminster–Birmingham ≈ 163 km');
    assert.equal(haversineKm(westminster, westminster), 0);
  });
});

describe('text and road normalisation', () => {
  it('strips diacritics, apostrophes and full stops, treats hyphens as spaces and lower-cases', () => {
    assert.equal(normalizeText('Café Zürich'), 'cafe zurich');
    assert.equal(normalizeText("King's Lynn"), 'kings lynn');
    assert.equal(normalizeText('King’s Lynn'), 'kings lynn', 'a typographic apostrophe too');
    assert.equal(normalizeText('St. Albans'), 'st albans');
    assert.equal(normalizeText('Stoke-on-Trent'), 'stoke on trent');
    assert.equal(normalizeText('  Newcastle   upon Tyne '), 'newcastle upon tyne');
  });

  it('normalises road numbers written in different ways', () => {
    assert.equal(normalizeRoad('m 25'), 'M25');
    assert.equal(normalizeRoad('M025'), 'M25');
    assert.equal(normalizeRoad('a14'), 'A14');
    assert.equal(normalizeRoad('a1 (m)'), 'A1(M)');
    assert.equal(normalizeRoad('b1234'), 'B1234');
    assert.equal(normalizeRoad('n57'), 'n57', 'a Dutch N road is not a road number here');
    assert.equal(normalizeRoad('High Street'), 'high street');
  });

  it('compares roads through their normalised form', () => {
    assert.equal(sameRoad('M25', 'm 25'), true);
    assert.equal(sameRoad('A014', 'A14'), true);
    assert.equal(sameRoad('A2', 'A20'), false);
    assert.equal(sameRoad('A1', 'A1(M)'), false, 'A1 and A1(M) have different pages');
    assert.equal(sameRoad('A1(M)', 'a1 (m)'), true);
    assert.equal(sameRoad(null, 'A2'), false);
    assert.equal(sameRoad('A2', undefined), false);
  });
});

describe('matchesQuery', () => {
  const props = { title: 'A14 westbound Jct 59 to Jct 58', road: 'A14', gemeente: 'Suffolk', woonplaats: 'Stowmarket', prov: 'East of England' };

  it('matches on any field and ignores case, diacritics and apostrophes', () => {
    assert.equal(matchesQuery(props, 'stowmarket'), true);
    assert.equal(matchesQuery(props, 'SUFFOLK'), true);
    assert.equal(matchesQuery(props, 'east of england'), true);
    assert.equal(matchesQuery(props, 'westbound'), true);
    assert.equal(matchesQuery({ ...props, woonplaats: "King's Lynn" }, 'kings lynn'), true);
  });

  it('requires every term of a multi-word query', () => {
    assert.equal(matchesQuery(props, 'a14 westbound'), true);
    assert.equal(matchesQuery(props, 'a14 leeds'), false);
  });

  it('matches a differently written road number', () => {
    assert.equal(matchesQuery(props, 'a014'), true);
    assert.equal(matchesQuery({ ...props, title: 'A1(M) northbound Jct 61 to Jct 62', road: 'A1(M)' }, 'a1(m)'), true);
  });

  it('an empty query matches everything', () => {
    assert.equal(matchesQuery(props, ''), true);
    assert.equal(matchesQuery(props, '   '), true);
  });
});

describe('filterItems', () => {
  it('filters on categories', () => {
    const out = filterItems(ITEMS, { cats: new Set(['werk']), time: 'now' }, NOW);
    assert.deepEqual(out.map((f) => f.properties.id), ['a', 'd']);
  });

  it('null categories means all categories', () => {
    const out = filterItems(ITEMS, { cats: null, time: 'now' }, NOW);
    assert.deepEqual(out.map((f) => f.properties.id), ['a', 'b', 'c', 'd']);
  });

  it('filters on the time window', () => {
    const now = filterItems(ITEMS, { cats: null, time: 'now' }, NOW).map((f) => f.properties.id);
    const in30 = filterItems(ITEMS, { cats: null, time: '30d' }, NOW).map((f) => f.properties.id);
    assert.equal(now.includes('e'), false);
    assert.equal(in30.includes('e'), true);
  });

  it('filters on the map bounds', () => {
    const shropshire = filterItems(ITEMS, { cats: null, time: 'now', bounds: [-2.9, 52.6, -2.6, 52.8] }, NOW);
    assert.deepEqual(shropshire.map((f) => f.properties.id), ['d']);
  });

  it('filters on the text query', () => {
    const out = filterItems(ITEMS, { cats: null, time: 'now', query: 'barking' }, NOW);
    assert.deepEqual(out.map((f) => f.properties.id), ['c']);
  });

  it('combines category, time, bounds and query', () => {
    const out = filterItems(
      ITEMS,
      { cats: new Set(['werk', 'incident']), time: '30d', bounds: [-3.0, 52.0, 0.8, 52.8], query: 'shropshire' },
      NOW,
    );
    assert.deepEqual(out.map((f) => f.properties.id), ['d']);
  });

  it('returns an empty list when nothing matches', () => {
    assert.deepEqual(filterItems(ITEMS, { cats: new Set(['evenement']), time: 'now' }, NOW), []);
  });
});

// `now` is deliberately passed to every sortItems call: the impact score demotes long-running
// measures and promotes near-term changes relative to it, so a call that falls back to the real
// clock quietly changes its answer as the fixtures (dated 2026-09-09) age. That turned this suite
// red on 2026-09-16 without a single line of production code having changed.
describe('sortItems', () => {
  it('impact sorts on severity, then category priority, then start', () => {
    const out = sortItems(ITEMS, 'impact', null, NOW).map((f) => f.properties.id);
    assert.deepEqual(out, ['b', 'c', 'a', 'e', 'd']);
    assert.ok(CATEGORY_PRIORITY.afsluiting < CATEGORY_PRIORITY.incident);
    assert.ok(CATEGORY_PRIORITY.incident < CATEGORY_PRIORITY.werk);
    // Queues and bridge openings stay in the shared contract type but England has neither: they sort last.
    assert.ok(CATEGORY_PRIORITY.file > CATEGORY_PRIORITY.overig && CATEGORY_PRIORITY.brug > CATEGORY_PRIORITY.overig);
  });

  it('start sorts ascending by start time', () => {
    const out = sortItems(ITEMS, 'start', null, NOW).map((f) => f.properties.id);
    assert.equal(out[out.length - 1], 'e');
    assert.equal(out[out.length - 2], 'c');
  });

  it('distance sorts by distance to the map centre', () => {
    // From Shrewsbury: Wyle Cop, then King's Lynn (212 km), the A13 (233), the A14 (239), the M25 (251).
    const out = sortItems(ITEMS, 'distance', [-2.7497, 52.707], NOW).map((f) => f.properties.id);
    assert.deepEqual(out, ['d', 'e', 'c', 'a', 'b']);
  });

  it('distance without a centre falls back to impact', () => {
    assert.deepEqual(sortItems(ITEMS, 'distance', null, NOW).map((f) => f.properties.id), sortItems(ITEMS, 'impact', null, NOW).map((f) => f.properties.id));
  });

  it('does not mutate the input array', () => {
    const before = ITEMS.map((f) => f.properties.id);
    sortItems(ITEMS, 'start', null);
    assert.deepEqual(ITEMS.map((f) => f.properties.id), before);
  });

  it('knows its own sort ids', () => {
    for (const s of SORT_OPTIONS) assert.equal(isSortId(s.id), true);
    assert.equal(isSortId('random'), false);
    assert.equal(isSortId('afstand'), false, 'the Dutch id is gone');
    assert.deepEqual(SORT_OPTIONS.map((o) => [o.id, o.label]), [
      ['impact', 'Most serious first'],
      ['start', 'Starting soonest'],
      ['distance', 'Nearest (centre of the map)'],
    ]);
  });
});

describe('counting and deduplication', () => {
  it('counts every category, zero included', () => {
    const counts = countByCategory(ITEMS);
    assert.equal(counts.werk, 3);
    assert.equal(counts.afsluiting, 1);
    assert.equal(counts.incident, 1);
    assert.equal(counts.file, 0);
    assert.equal(counts.brug, 0);
    assert.equal(Object.keys(counts).length, 7, 'meta.counts carries every key of the shared contract');
  });

  it('keeps the first occurrence of a duplicate id', () => {
    const dup = [...ITEMS, feature({ id: 'a', title: 'copy' })];
    const out = dedupeById(dup);
    assert.equal(out.length, ITEMS.length);
    assert.equal(out.find((f) => f.properties.id === 'a').properties.title, 'A14 westbound Jct 59 to Jct 58');
  });
});

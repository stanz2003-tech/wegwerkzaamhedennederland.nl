/**
 * Unit tests for web/src/data/url-state.ts (shareable deep-link state). Ported from the Dutch site
 * on 9 Dec 2026: the parameter names are routes.ts MAP_PARAMS (place, area, road, from, to, day,
 * part); the Dutch names and values (weg, plaats, gemeente, van, naar, dag, deel, nu, ochtend,
 * file, brug) are ignored. Ids, places and coordinates are real: the pipeline run of 1 Dec 2026,
 * the place registry and postcodes.io (Shrewsbury, Ashford in Kent).
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { types, urlState, verdict } from './helpers/src.mjs';

const { DEFAULT_URL_STATE, hashToSearch, itemDeepLink, parseUrlState, serializeUrlState } = urlState;
const { CATEGORIES } = types;
/** verdict.ts renames the vehicle modes to car | lorry | bicycle (decision 9 Dec 2026). */
const MODES_IN_ENGLISH = verdict?.isVehicleMode?.('lorry') === true;
const WAIT_FOR_MODES = !MODES_IN_ENGLISH && 'waits for the car | lorry | bicycle rename in verdict.ts';

describe('hashToSearch (page links put map state after #)', () => {
  it('moves map state from the hash into the query string', () => {
    assert.equal(hashToSearch('#id=SM-AZ90570722766-02', ''), 'id=SM-AZ90570722766-02');
    assert.equal(hashToSearch('#c=-2.739,52.739&z=12', ''), 'c=-2.739,52.739&z=12');
    assert.equal(hashToSearch('#road=m25&day=2026-12-10&part=morning', '?'), 'road=m25&day=2026-12-10&part=morning');
    assert.equal(hashToSearch('#place=shrewsbury', ''), 'place=shrewsbury');
    assert.equal(hashToSearch('#area=kent', ''), 'area=kent');
    assert.equal(parseUrlState(`?${hashToSearch('#id=a%2Fb&cat=werk', '')}`).id, 'a/b');
  });

  it('leaves anchors, foreign hashes, old Dutch keys and URLs that already have a query alone', () => {
    assert.equal(hashToSearch('', ''), null);
    assert.equal(hashToSearch('#', ''), null);
    assert.equal(hashToSearch('#how-it-works', ''), null);
    assert.equal(hashToSearch('#foo=bar', ''), null);
    assert.equal(hashToSearch('#weg=a2', ''), null, 'a Dutch key is not map state here');
    assert.equal(hashToSearch('#id=x', '?id=y'), null, 'the query wins: never two states');
  });
});

describe('parseUrlState', () => {
  it('returns the defaults for an empty query string', () => {
    for (const input of ['', '?', '?x=1']) {
      assert.deepEqual(parseUrlState(input), DEFAULT_URL_STATE);
    }
  });

  it('reads every supported parameter', () => {
    const state = parseUrlState('?cat=werk,incident&t=7d&z=9.2&c=-2.739,52.739&id=SM-AZ90570722766-02&q=york%20road');
    assert.deepEqual(state.cats, ['werk', 'incident']);
    assert.equal(state.time, '7d');
    assert.equal(state.zoom, 9.2);
    assert.deepEqual(state.center, [-2.739, 52.739]);
    assert.equal(state.id, 'SM-AZ90570722766-02');
    assert.equal(state.query, 'york road');
  });

  it('accepts a query string with or without the leading question mark', () => {
    assert.deepEqual(parseUrlState('t=30d'), parseUrlState('?t=30d'));
  });

  it('ignores unknown categories, also the Dutch queues and bridges, and keeps the known ones', () => {
    assert.deepEqual(parseUrlState('?cat=werk,nonsense,incident').cats, ['werk', 'incident']);
    assert.deepEqual(parseUrlState('?cat=werk,file,brug').cats, ['werk']);
    assert.equal(parseUrlState('?cat=file').cats, null);
    assert.equal(parseUrlState('?cat=').cats, null);
  });

  it('treats "all categories" as no filter at all', () => {
    assert.equal(parseUrlState(`?cat=${CATEGORIES.join(',')}`).cats, null);
  });

  it('deduplicates categories', () => {
    assert.deepEqual(parseUrlState('?cat=werk,werk,afsluiting').cats, ['werk', 'afsluiting']);
  });

  it('falls back to the default window for an unknown or Dutch time id', () => {
    assert.equal(parseUrlState('?t=ever').time, DEFAULT_URL_STATE.time);
    assert.equal(parseUrlState('?t=vandaag').time, DEFAULT_URL_STATE.time);
    for (const t of ['now', 'today', 'tomorrow', 'tonight', 'weekend', '7d', '30d']) assert.equal(parseUrlState(`?t=${t}`).time, t);
  });

  it('rejects out-of-range or unparsable zoom and centre values', () => {
    assert.equal(parseUrlState('?z=23').zoom, null);
    assert.equal(parseUrlState('?z=-1').zoom, null);
    assert.equal(parseUrlState('?z=lots').zoom, null);
    assert.equal(parseUrlState('?c=200,52').center, null);
    assert.equal(parseUrlState('?c=-2.7').center, null);
    assert.equal(parseUrlState('?c=lon,lat').center, null);
    assert.equal(parseUrlState('?z=0').zoom, 0);
  });

  it('caps the id length and truncates the query', () => {
    assert.equal(parseUrlState(`?id=${'x'.repeat(201)}`).id, null);
    assert.equal(parseUrlState(`?id=${'x'.repeat(200)}`).id?.length, 200);
    assert.equal(parseUrlState(`?q=${'a'.repeat(150)}`).query.length, 100);
  });

  it('ignores every Dutch subject and day parameter (old links from the Dutch site)', () => {
    const state = parseUrlState('?weg=a27&plaats=almkerk&gemeente=altena&dag=2026-10-06&deel=ochtend&van=4.95830,51.77172,Almkerk&naar=4.95300,52.04500,Montfoort');
    assert.deepEqual(state, DEFAULT_URL_STATE);
  });
});

describe('road mode in the URL (?road=)', () => {
  const { normalizeRoadParam } = urlState;

  it('reads a road page slug or a road number', () => {
    assert.equal(normalizeRoadParam('m25'), 'M25');
    assert.equal(normalizeRoadParam('a1-m'), 'A1(M)');
    assert.equal(normalizeRoadParam('A1(M)'), 'A1(M)');
    assert.equal(normalizeRoadParam('b1287'), 'B1287');
    assert.equal(normalizeRoadParam('M 25'), 'M25');
    for (const bad of ['', null, 'n57', 'shrewsbury', 'm25-m', '../m25']) assert.equal(normalizeRoadParam(bad), null, String(bad));
  });

  it('writes the road page slug: ?road=a1-m round-trips', () => {
    const s = parseUrlState('?road=a1-m');
    assert.equal(s.road, 'A1(M)');
    assert.equal(serializeUrlState(s), 'road=a1-m');
    assert.equal(serializeUrlState({ ...DEFAULT_URL_STATE, road: 'M25' }), 'road=m25');
  });
});

describe('serializeUrlState', () => {
  it('writes nothing when everything is default', () => {
    assert.equal(serializeUrlState(DEFAULT_URL_STATE), '');
  });

  it('omits a category list that covers everything', () => {
    assert.equal(serializeUrlState({ ...DEFAULT_URL_STATE, cats: [...CATEGORIES] }), '');
    assert.equal(serializeUrlState({ ...DEFAULT_URL_STATE, cats: [] }), '');
  });

  it('sorts categories in contract order and keeps commas readable', () => {
    const qs = serializeUrlState({ ...DEFAULT_URL_STATE, cats: ['incident', 'werk'] });
    assert.equal(qs, 'cat=werk,incident');
    assert.equal(qs.includes('%2C'), false);
  });

  it('rounds zoom to one and centre to three decimals', () => {
    const qs = serializeUrlState({ ...DEFAULT_URL_STATE, zoom: 9.23456, center: [-2.738912, 52.739481] });
    assert.equal(qs, 'z=9.2&c=-2.739,52.739');
  });

  it('encodes the id and the query', () => {
    const qs = serializeUrlState({ ...DEFAULT_URL_STATE, id: 'SM-AZ a b', query: 'm25 & a1(m)' });
    assert.ok(qs.includes('id=SM-AZ+a+b'));
    assert.ok(qs.includes('q=m25+%26+a1%28m%29'));
  });

  it('drops a non-finite zoom', () => {
    assert.equal(serializeUrlState({ ...DEFAULT_URL_STATE, zoom: Number.NaN }), '');
  });
});

describe('round trip', () => {
  const cases = [
    '',
    'cat=werk,incident',
    't=weekend',
    't=tonight',
    'z=9.2&c=-2.739,52.739',
    'id=NH-00439011-001-M25',
    'q=shrewsbury',
    'cat=afsluiting,evenement&t=30d&z=11.0&c=0.870,51.153&id=SM-EB00677440067-01&q=albert%20road',
    'road=a1-m',
    'area=kent',
  ];

  it('parse → serialise → parse loses no state', () => {
    for (const qs of cases) {
      const once = parseUrlState(`?${qs}`);
      const serialized = serializeUrlState(once);
      assert.deepEqual(parseUrlState(`?${serialized}`), once, `round trip of "${qs}"`);
    }
  });

  it('serialising is stable: a second pass changes nothing', () => {
    for (const qs of cases) {
      const first = serializeUrlState(parseUrlState(`?${qs}`));
      const second = serializeUrlState(parseUrlState(`?${first}`));
      assert.equal(second, first, `stable for "${qs}"`);
    }
  });

  it('unknown parameters are dropped, not carried along', () => {
    assert.equal(serializeUrlState(parseUrlState('?cat=werk&unknown=1&weg=a2')), 'cat=werk');
  });
});

describe('itemDeepLink', () => {
  it('builds an absolute link with an encoded id', () => {
    assert.equal(itemDeepLink('TIMS-239230', 'https://example.org'), 'https://example.org/?id=TIMS-239230');
    assert.equal(itemDeepLink('a b&c', 'https://example.org'), 'https://example.org/?id=a%20b%26c');
  });

  it('works without an origin (server-side rendering)', () => {
    assert.equal(itemDeepLink('x', ''), '/?id=x');
  });
});

describe('place mode in the URL (?place= / ?area=)', () => {
  const { parsePlaceParam } = urlState;

  it('round-trips ?place= and ?area= as a slug without a name', () => {
    const place = parseUrlState('?place=ashford-kent');
    assert.deepEqual(place.place, { kind: 'woonplaats', slug: 'ashford-kent', name: '' });
    assert.equal(serializeUrlState(place), 'place=ashford-kent');
    const area = parseUrlState('?area=shropshire&t=today');
    assert.deepEqual(area.place, { kind: 'gemeente', slug: 'shropshire', name: '' });
    assert.equal(serializeUrlState(area), 't=today&area=shropshire');
    // A named place serialises to the same slug.
    assert.equal(serializeUrlState({ ...DEFAULT_URL_STATE, place: { kind: 'woonplaats', slug: 'kings-lynn', name: "King's Lynn" } }), 'place=kings-lynn');
  });

  it('road and place are mutually exclusive: road mode wins both ways', () => {
    assert.equal(parseUrlState('?road=m25&place=ashford').place, null);
    assert.equal(parseUrlState('?road=m25&place=ashford').road, 'M25');
    const both = { ...DEFAULT_URL_STATE, road: 'M25', place: { kind: 'woonplaats', slug: 'ashford', name: 'Ashford' } };
    assert.equal(serializeUrlState(both), 'road=m25');
  });

  it('drops a slug that gen-pages could not have written', () => {
    for (const bad of ['king s lynn', '-ashford', 'ashford-', 'a/b', '../x', 'x'.repeat(81)]) {
      assert.equal(parsePlaceParam(new URLSearchParams({ place: bad })), null, bad);
    }
    assert.deepEqual(parsePlaceParam(new URLSearchParams({ place: 'SHREWSBURY' })), { kind: 'woonplaats', slug: 'shrewsbury', name: '' });
  });

  it('a place parameter wins over an area parameter', () => {
    assert.equal(parseUrlState('?place=shrewsbury&area=shropshire').place.kind, 'woonplaats');
  });
});

describe('route mode in the URL (?from= / ?to=)', () => {
  const { parseStopParam, formatStopParam, inStopBounds } = urlState;
  // postcodes.io, 9 Dec 2026: Shrewsbury (town) and Ashford (town, Kent).
  const FROM = '-2.75433,52.70817,Shrewsbury';
  const TO = '0.87109,51.14844,Ashford, Kent';

  it('reads two stops with names that may hold commas, and a route wins over road and place', () => {
    const s = parseUrlState(`?from=${FROM}&to=${encodeURIComponent(TO)}&road=m25&q=x`);
    assert.deepEqual(s.route, { from: { lon: -2.75433, lat: 52.70817, name: 'Shrewsbury' }, to: { lon: 0.87109, lat: 51.14844, name: 'Ashford, Kent' } });
    assert.equal(s.road, null);
    assert.equal(s.query, '', 'no text filter next to a route');
    assert.equal(serializeUrlState(s), `from=${FROM}&to=0.87109,51.14844,Ashford,+Kent`);
  });

  it('drops a stop outside England (an old Dutch link) or a malformed one', () => {
    assert.equal(parseStopParam('4.95830,51.77172,Almkerk'), null);
    assert.equal(parseStopParam('x,y,Shrewsbury'), null);
    assert.equal(parseStopParam('52.70817,-2.75433,Shrewsbury'), null, 'lat and lon swapped');
    assert.equal(parseUrlState(`?from=${FROM}`).route, null, 'one stop is no route');
    assert.equal(inStopBounds(-6.31, 49.91), true, 'the Isles of Scilly');
    assert.equal(inStopBounds(-2.0, 55.77), true, 'Berwick-upon-Tweed');
    // A loose box: Cardiff, Glasgow and even Calais lie inside it; Edinburgh and Paris do not.
    assert.equal(inStopBounds(-3.19, 55.95), false, 'Edinburgh');
    assert.equal(inStopBounds(1.86, 50.95), true, 'Calais lies within the margin');
    assert.equal(inStopBounds(2.35, 48.86), false, 'Paris');
  });

  it('cleans a stop name a forged link could abuse, and names a nameless point', () => {
    assert.equal(parseStopParam('-2.75433,52.70817,<script>Shrewsbury</script>').name, 'scriptShrewsbury/script');
    assert.equal(parseStopParam('-2.75433,52.70817').name, '52.7082, -2.7543');
    assert.equal(formatStopParam({ lon: -2.754329, lat: 52.708167, name: 'Shrewsbury' }), '-2.75433,52.70817,Shrewsbury');
  });
});

describe('writeUrlState and the back button (Dutch mobiel-5)', () => {
  const { writeUrlState, detailStepBackAllowed } = urlState;

  /** A minimal window with a history stack, enough for writeUrlState. */
  function fakeWindow(search = '') {
    const stack = [{ state: null, url: `/${search}` }];
    let i = 0;
    const location = { pathname: '/', hash: '' };
    Object.defineProperty(location, 'search', { get: () => (stack[i].url.split('?')[1] ? `?${stack[i].url.split('?')[1]}` : '') });
    return {
      stack,
      location,
      history: {
        get state() {
          return stack[i].state;
        },
        get length() {
          return stack.length;
        },
        pushState(state, _t, url) {
          stack.splice(i + 1);
          stack.push({ state, url });
          i += 1;
        },
        replaceState(state, _t, url) {
          stack[i] = { state, url };
        },
        back() {
          i = Math.max(0, i - 1);
        },
      },
    };
  }

  const wait = () => new Promise((r) => setTimeout(r, 5));

  it('pushes a step at once, keeps the marker on later replaces, and writes a pending replace first', async () => {
    const w = fakeWindow();
    globalThis.window = w;
    try {
      assert.equal(detailStepBackAllowed(), false, 'nothing pushed yet in this test window');
      const road = { ...DEFAULT_URL_STATE, road: 'M25' };
      // A pending camera replace, then the step: the old entry must keep that camera.
      writeUrlState({ ...DEFAULT_URL_STATE, zoom: 9 }, 50);
      assert.equal(writeUrlState(road, { push: true }), true);
      assert.deepEqual(w.stack.map((e) => e.url), ['/?z=9.0', '/?road=m25']);
      assert.deepEqual(w.history.state, { wegwerk: true });
      // Opening an item: its own entry, marked as a detail.
      writeUrlState({ ...road, id: 'x1' }, { push: true, marker: { wegwerk: true, detail: true } });
      assert.equal(detailStepBackAllowed(), true);
      // A camera move afterwards replaces the entry and keeps the marker.
      writeUrlState({ ...road, id: 'x1', zoom: 12 }, 0);
      await wait();
      assert.equal(w.stack.length, 3);
      assert.equal(w.stack[2].url, '/?z=12.0&id=x1&road=m25');
      assert.equal(detailStepBackAllowed(), true);
      // Back: the road entry is no detail, so "Back" would not step back from there.
      w.history.back();
      assert.equal(detailStepBackAllowed(), false);
    } finally {
      delete globalThis.window;
    }
  });

  it('does not push when the address would not change, and a number still means delayMs', async () => {
    const w = fakeWindow('?road=a1-m');
    globalThis.window = w;
    try {
      assert.equal(writeUrlState({ ...DEFAULT_URL_STATE, road: 'A1(M)' }, { push: true }), false);
      assert.equal(w.stack.length, 1);
      writeUrlState({ ...DEFAULT_URL_STATE, road: 'M25' }, 0);
      await wait();
      assert.deepEqual(w.stack.map((e) => e.url), ['/?road=m25']);
    } finally {
      delete globalThis.window;
    }
  });
});

describe('?day= and &part= (Dutch vooruit-9, vooruit-10)', () => {
  const { setWhenParams } = urlState;

  it('reads a day and a day part', () => {
    const s = parseUrlState('?day=2026-12-12&part=morning');
    assert.equal(s.day, '2026-12-12');
    assert.equal(s.part, 'morning');
    assert.equal(s.moment, null);
  });

  it('round-trips ?day alone and ?day&part', () => {
    for (const qs of ['day=2026-12-12', 'day=2026-12-12&part=night', 'day=2026-10-25&part=evening&road=m25']) {
      const once = parseUrlState(`?${qs}`);
      const serialized = serializeUrlState(once);
      assert.equal(serialized, qs);
      assert.deepEqual(parseUrlState(`?${serialized}`), once, qs);
    }
  });

  it('drops a malformed or impossible date, a part without a day and a Dutch part', () => {
    assert.equal(parseUrlState('?day=2026-02-31').day, null);
    assert.equal(parseUrlState('?day=tomorrow').day, null);
    assert.equal(parseUrlState('?part=morning').part, null);
    assert.equal(parseUrlState('?day=2026-12-12&part=lunch').part, null);
    assert.equal(parseUrlState('?day=2026-12-12&part=ochtend').part, null);
  });

  it('an exact London moment in ?t= wins over ?day= (old shared links keep working)', () => {
    const s = parseUrlState('?t=2026-12-10T08:00&day=2026-12-12&part=morning');
    assert.equal(s.day, null);
    assert.equal(s.part, null);
    // 08:00 in London in December is 08:00 UTC (GMT); in July it is 07:00 UTC (BST).
    assert.equal(s.moment, Date.parse('2026-12-10T08:00:00Z'));
    assert.equal(parseUrlState('?t=2026-07-10T08:00').moment, Date.parse('2026-07-10T07:00:00Z'));
    assert.equal(serializeUrlState(s), 't=2026-12-10T08:00');
  });

  it('setWhenParams replaces t / day / part and keeps everything else', () => {
    const params = new URLSearchParams('road=m25&t=2026-12-10T08:00&x=1');
    setWhenParams(params, { moment: null, day: '2026-12-12', part: null });
    assert.equal(params.toString(), 'road=m25&x=1&day=2026-12-12');
    setWhenParams(params, { moment: null, day: null, part: null, time: 'weekend' });
    assert.equal(params.toString(), 'road=m25&x=1&t=weekend');
    setWhenParams(params, { moment: null, day: null, part: null });
    assert.equal(params.toString(), 'road=m25&x=1');
  });
});

describe('?v= (vehicle mode; no switch in the England UI)', { skip: WAIT_FOR_MODES }, () => {
  it('reads car | lorry | bicycle, writes nothing for the default car, ignores the Dutch values', () => {
    assert.equal(parseUrlState('?v=lorry').mode, 'lorry');
    assert.equal(parseUrlState('?v=bicycle').mode, 'bicycle');
    assert.equal(parseUrlState('?v=vracht').mode, 'car');
    assert.equal(parseUrlState('?v=fiets').mode, 'car');
    assert.equal(serializeUrlState(parseUrlState('?v=car')), '');
    assert.equal(serializeUrlState(parseUrlState('?day=2026-12-12&v=lorry&area=kent')), 'day=2026-12-12&v=lorry&area=kent');
  });
});

// 14 Dec 2026: entity pages wrote 'roadworks:mode' = 'car' on every change, a browser key the
// cookie page did not list. The site answers for drivers only: nothing to remember.
describe('stored mode', () => {
  it('the vehicle mode is not kept in the browser', () => {
    assert.equal('storeMode' in urlState, false);
    assert.equal('readStoredMode' in urlState, false);
  });
});

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createGeography } from '../src/geography.js';
import { fetchTflDisruptions, tflItems } from '../src/tfl.js';

/** 18 real disruptions from the TfL feed of 7 December 2026 (see the notes per test). */
const SAMPLE = JSON.parse(readFileSync(new URL('./fixtures/tfl-disruptions.json', import.meta.url), 'utf8'));
/** The real boundaries: the boroughs in the titles below come from the coordinates. */
const geo = createGeography(JSON.parse(readFileSync(new URL('../static/areas.json', import.meta.url), 'utf8')), { places: [] });
const NOW = Date.parse('2026-12-07T20:00:00Z');
const ctx = { nowMs: NOW, geo };
const SOURCE = 'Transport for London';

const all = tflItems(SAMPLE, ctx);

/** @param {string} id */
function itemOf(id) {
  const item = all.items.find((i) => i.id === id);
  assert.ok(item, `no item ${id}`);
  return item;
}

/** @param {string} tims */
function idsOf(tims) {
  return all.items.filter((i) => i.detail.ref === tims).map((i) => i.id);
}

/**
 * A disruption as TfL sends it, with only the fields a test is about filled in differently.
 * @param {Record<string, unknown>} over
 */
function disruption(over) {
  return {
    id: 'TIMS-1',
    category: 'Works',
    subCategory: 'Utility works',
    severity: 'Minimal',
    comments: '[A10] High Road (Both directions) at the junction of Green Lane - Lane restrictions are in place.',
    currentUpdate: 'Delays are possible.',
    location: '[A10] HIGH ROAD (N15 ) (Haringey)',
    status: 'Active',
    startDateTime: '2026-12-01T08:00:00Z',
    endDateTime: '2026-12-20T18:00:00Z',
    lastModifiedTime: '2026-12-06T10:15:40Z',
    point: '[-0.0722,51.5886]',
    geography: { type: 'Point', coordinates: [-0.0722, 51.5886] },
    recurringSchedules: [],
    streets: [],
    ...over,
  };
}

/** @param {Record<string, unknown>} over */
function one(over) {
  const { items } = tflItems([disruption(over)], ctx);
  assert.equal(items.length, 1);
  return items[0];
}

/** @param {string} measure  what TfL writes after the place */
function verdictOf(measure, head = '[A10] High Road (Both directions) at the junction of Green Lane') {
  const { props } = one({ comments: `${head} - ${measure}` });
  return [props.imp, props.sub];
}

test('a road closed in both directions: the whole item', () => {
  const item = itemOf('TIMS-238555');

  assert.equal(item.role, 'planning');
  assert.equal(item.state, 'active');
  assert.equal(item.cat, 'afsluiting');
  assert.equal(item.provCode, 'E12000007');
  assert.deepEqual(item.props, {
    id: 'TIMS-238555',
    cat: 'afsluiting',
    sub: 'roadClosed',
    sev: 3,
    title: 'Westbury Avenue, Haringey',
    road: 'A1080',
    roadType: 'A',
    gemeente: 'Haringey',
    prov: 'London',
    start: '2026-11-23T16:56:00Z',
    end: '2026-12-11T23:59:00Z',
    closed: true,
    src: SOURCE,
    imp: 'dicht',
  });
  assert.deepEqual(item.detail, {
    id: 'TIMS-238555',
    desc: 'A1080 Westbury Avenue (Both directions) between A105 Green Lanes and Crawley Road - Road is closed due to Thames Water works.',
    gevolg: 'Use an alternative route. There are no reported delays on diversion.',
    street: 'Westbury Avenue',
    dir: 'both',
    src: SOURCE,
    works: 'Utility works',
    ref: 'TIMS-238555',
    upd: '2026-12-07T16:33:00Z',
  });
});

test('the 17 loose pieces of a street are drawn as one line', () => {
  const { geometry, mid } = itemOf('TIMS-238555');

  assert.equal(geometry.type, 'LineString');
  const line = /** @type {[number, number][]} */ (geometry.coordinates);
  assert.ok(line.length >= 2 && line.length <= 18, `${line.length} points`);
  assert.deepEqual([line[0], line[line.length - 1]].map((p) => p.join(',')).sort(), ['-0.09512,51.59525', '-0.10332,51.59038']);
  // The representative point lies on the street, not at one of its ends.
  assert.ok(mid[0] < -0.0952 && mid[0] > -0.1033 && mid[1] > 51.5904 && mid[1] < 51.5952, mid.join(','));
});

test('closed in one direction, on a street without a road number', () => {
  const { props, detail, geometry } = itemOf('TIMS-200007');

  assert.equal(props.imp, 'rijbaan');
  assert.equal(props.sub, 'carriagewayClosures');
  assert.equal(props.cat, 'afsluiting');
  assert.equal(props.sev, 3);
  assert.equal(props.closed, true);
  assert.equal(props.title, 'King William Street, City of London');
  assert.equal(props.road, undefined);
  assert.equal(props.roadType, undefined);
  assert.equal(detail.dir, undefined);
  assert.equal(geometry.type, 'LineString');
});

test('a side street that is closed gets an item of its own; the main road is not called closed', () => {
  // "[A400] Hampstead Road … Various restrictions in place, including temporary signals, for HS2
  // works. Additionally, Varndell Street is closed in both directions."
  assert.deepEqual(idsOf('TIMS-216408'), ['TIMS-216408', 'TIMS-216408-varndell-street']);
  const main = itemOf('TIMS-216408');
  const side = itemOf('TIMS-216408-varndell-street');

  assert.equal(main.props.title, 'Hampstead Road, Camden');
  assert.equal(main.props.imp, 'hinder');
  assert.equal(main.props.sub, 'temporaryTrafficLights');
  assert.equal(main.props.cat, 'werk');
  assert.equal(main.props.sev, 2);
  assert.equal(main.props.closed, undefined);
  assert.deepEqual(main.geometry, { type: 'Point', coordinates: [-0.13886, 51.53014] });
  assert.deepEqual(main.mid, [-0.13886, 51.53014]);

  assert.equal(side.props.title, 'Varndell Street, Camden');
  assert.equal(side.props.imp, 'dicht');
  assert.equal(side.props.sub, 'roadClosed');
  assert.equal(side.props.cat, 'afsluiting');
  assert.equal(side.props.closed, true);
  assert.equal(side.props.road, undefined);
  assert.equal(side.props.start, main.props.start);
  assert.equal(side.props.end, main.props.end);
  assert.equal(side.detail.dir, 'both');
  assert.equal(side.detail.street, 'Varndell Street');
  assert.equal(side.detail.ref, 'TIMS-216408');
  assert.equal(side.detail.desc, main.detail.desc);
  assert.equal(side.geometry.type, 'LineString');
});

test('a closed side street the text does not mention is still shown as closed', () => {
  // "[A3214] Buckingham Palace Road … Temporary traffic lights in operation"; streets: Eccleston
  // Street, closed westbound.
  const main = itemOf('TIMS-239215');
  const side = itemOf('TIMS-239215-eccleston-street');

  assert.deepEqual([main.props.imp, main.props.sub], ['hinder', 'temporaryTrafficLights']);
  assert.deepEqual([side.props.imp, side.props.sub, side.props.road, side.props.roadType], ['rijbaan', 'carriagewayClosures', 'A3213', 'A']);
  assert.equal(side.props.title, 'Eccleston Street, Westminster');
});

test('two closed side streets, one closed in one direction, a bus lane', () => {
  assert.deepEqual(idsOf('TIMS-238249'), ['TIMS-238249', 'TIMS-238249-rangemoor-road', 'TIMS-238249-talbot-road']);
  assert.deepEqual([itemOf('TIMS-238249').props.imp, itemOf('TIMS-238249').props.sub], ['hinder', 'temporaryTrafficLights']);
  assert.equal(itemOf('TIMS-238249-talbot-road').props.imp, 'dicht');

  // "Lane one (of two) is closed due to emergency gas works. In addition, Bedford Road is closed
  // northbound at the junction."
  assert.deepEqual([itemOf('TIMS-239310').props.imp, itemOf('TIMS-239310').props.sub], ['hinder', 'laneClosures']);
  const bedford = itemOf('TIMS-239310-bedford-road');
  assert.deepEqual([bedford.props.imp, bedford.props.road, bedford.props.roadType], ['rijbaan', 'B221', 'B']);

  // "The bus lane is closed": the road is open, and there is no word for it in the contract.
  assert.deepEqual([itemOf('TIMS-236121').props.imp, itemOf('TIMS-236121').props.sub], ['hinder', undefined]);
  assert.equal(itemOf('TIMS-236121-sydenham-rise').props.imp, 'dicht');
});

test('the text says closed, the street list says open: the heavier reading', () => {
  // "[A3] Hook Rise North (Both directions) … The road is closed due to utility works."
  const hook = itemOf('TIMS-239348');

  assert.deepEqual([hook.props.imp, hook.props.sub, hook.detail.dir], ['dicht', 'roadClosed', 'both']);
  assert.equal(hook.props.title, 'Hook Rise North, Kingston upon Thames');
  // The street has no pieces in the feed: the point TfL gives.
  assert.deepEqual(hook.geometry, { type: 'Point', coordinates: [-0.28314, 51.37685] });
});

test('listed with the dates of the next closure: active now, with no end', () => {
  // The Blackwall Tunnel on Monday 7 December: closed since Friday, while the feed carried the
  // dates of the closure of the weekend after (11 to 15 December). Two days later, between the
  // two closures, the feed no longer listed it at all: what is listed is in force.
  const tunnel = itemOf('TIMS-236361');

  assert.equal(tunnel.state, 'active');
  assert.deepEqual([tunnel.props.imp, tunnel.props.sub], ['rijbaan', 'carriagewayClosures']);
  assert.equal(tunnel.props.title.startsWith('Blackwall Tunnel, '), true);
  // The time TfL last changed the entry: the earliest moment that is certain.
  assert.equal(tunnel.props.start, '2026-12-07T19:58:00Z');
  assert.equal(tunnel.props.end, undefined);
  assert.equal(tunnel.props.per, undefined);
  assert.equal(tunnel.detail.periods, undefined);
  assert.equal(tunnel.geometry.type, 'LineString');
});

test('an event with a schedule: every day is a period', () => {
  const event = itemOf('TIMS-237462');

  assert.equal(event.role, 'planning');
  assert.equal(event.cat, 'evenement');
  assert.deepEqual([event.props.cat, event.props.imp, event.props.sub, event.props.sev], ['evenement', 'hinder', undefined, 2]);
  assert.equal(event.props.title, 'Park Lane, Westminster');
  assert.equal(event.props.per, true);
  assert.equal(event.props.start, '2026-12-07T09:00:00Z');
  const periods = /** @type {[string, string][]} */ (event.detail.periods);
  assert.equal(periods.length, 27);
  assert.deepEqual(periods[0], ['2026-12-07T09:00:00Z', '2026-12-07T23:59:00Z']);
  assert.deepEqual(periods[1], ['2026-12-08T09:00:00Z', '2026-12-08T23:59:00Z']);
  assert.equal(event.props.end, periods[26][1]);
  assert.equal(event.detail.works, 'Community event');
});

test('incidents go to the live layer, with no end time', () => {
  // A signal fault that TfL still listed three days after its own end time.
  const fault = itemOf('TIMS-239230');
  assert.equal(fault.role, 'live');
  assert.equal(fault.state, 'active');
  assert.deepEqual([fault.cat, fault.props.cat, fault.props.imp, fault.props.sub], ['incident', 'incident', 'hinder', undefined]);
  assert.equal(fault.props.start, '2026-12-04T20:19:00Z');
  assert.equal(fault.props.end, undefined);
  assert.equal(fault.detail.works, 'Traffic signal fault');

  // "The lanes three and four (of four) are blocked due to a vehicle fire." End in the feed:
  // 23:59:59 of the same day, which is not a forecast.
  const fire = itemOf('TIMS-239354');
  assert.equal(fire.role, 'live');
  assert.deepEqual([fire.props.cat, fire.props.imp, fire.props.sub], ['incident', 'hinder', 'laneClosures']);
  assert.equal(fire.props.end, undefined);
  assert.deepEqual(fire.geometry, {
    type: 'LineString',
    coordinates: [
      [-0.20364, 51.56142],
      [-0.20376, 51.56156],
      [-0.20501, 51.56368],
    ],
  });
});

test('other measures from the feed of 7 December 2026', () => {
  assert.deepEqual([itemOf('TIMS-239353').props.imp, itemOf('TIMS-239353').props.sub, itemOf('TIMS-239353').props.roadType], ['hinder', 'temporaryTrafficLights', 'B']);
  assert.equal(itemOf('TIMS-239353').props.title, 'College Road, Harrow');
  // "The exit slip road to the Northern Roundabout is closed to facilitate repair works."
  assert.deepEqual([itemOf('TIMS-210389').props.imp, itemOf('TIMS-210389').props.sub], ['hinder', 'exitSlipRoadClosed']);
  // "The footpath is blocked due to Cadent Gas works.": nothing for traffic on the road.
  assert.deepEqual([itemOf('TIMS-239334').props.imp, itemOf('TIMS-239334').props.sub, itemOf('TIMS-239334').props.sev], ['geen', undefined, 1]);
  assert.deepEqual([itemOf('TIMS-232622').props.imp, itemOf('TIMS-232622').props.sub], ['hinder', 'contraflow']);
  // "Road restricted due to Local Borough Works." is not a closure.
  assert.deepEqual([itemOf('TIMS-238929').props.imp, itemOf('TIMS-238929').props.sub], ['hinder', undefined]);
});

test('a street that is listed twice is drawn once', () => {
  // Woolwich Church Street: the same 34 pieces twice, and Woolwich High Street (open).
  const { geometry, props } = itemOf('TIMS-218924');
  const lines = geometry.type === 'MultiLineString' ? geometry.coordinates : [geometry.coordinates];
  const points = lines.reduce((n, line) => n + /** @type {unknown[]} */ (line).length, 0);

  assert.notEqual(geometry.type, 'Point');
  assert.ok(points <= 46, `${points} points`);
  assert.deepEqual([props.imp, props.sub], ['hinder', undefined]);
  assert.deepEqual(idsOf('TIMS-218924'), ['TIMS-218924']);
});

test('the whole sample: counts, order and nothing unreadable', () => {
  assert.deepEqual(all.stats, { disruptions: 18, bad: 0, items: 24, unknown: 0 });
  assert.equal(all.items.length, 24);
  assert.deepEqual(
    all.items.map((i) => i.id),
    all.items.map((i) => i.id).sort(),
  );
  for (const item of all.items) {
    assert.equal(item.state, 'active');
    assert.equal(item.props.src, SOURCE);
    assert.equal(item.props.prov, 'London', item.id);
    assert.equal(item.props.id, item.id);
    assert.equal(item.detail.id, item.id);
  }
});

test('what the words after the place mean', () => {
  /** @type {[string, string, string | undefined][]} */
  const cases = [
    ['Road closed due to a burst water main.', 'dicht', 'roadClosed'],
    ['The road is closed for emergency UKPN works.', 'dicht', 'roadClosed'],
    ['The bridge is closed to facilitate local borough works.', 'dicht', 'roadClosed'],
    ['Road closure in place to facilitate urgent repairs due to a burst water main.', 'dicht', 'roadClosed'],
    ['The road is closed northbound due to a collision.', 'rijbaan', 'carriagewayClosures'],
    ['The road is blocked due to a collision.', 'dicht', 'roadClosed'],
    ['All lanes are blocked due to a broken down lorry.', 'dicht', 'roadClosed'],
    ['Temporary signals in operation. High Road is closed southbound between Green Lane and West Green Road.', 'rijbaan', 'carriagewayClosures'],
    ['Lane one (of two) is closed due to Thames Water works.', 'hinder', 'laneClosures'],
    ['Lanes two and three (of three) are blocked due to a collision.', 'hinder', 'laneClosures'],
    ['Lane closure in operation due to water works.', 'hinder', 'laneClosures'],
    ['Lane restrictions are in place due to electrical works.', 'hinder', 'laneClosures'],
    ['Lane one restriction in place due to utility works.', 'hinder', 'laneClosures'],
    ['Lanes one and two (of three) on the exit slip are closed for carriageway repair works.', 'hinder', 'laneClosures'],
    ['The entry slip road is closed for resurfacing.', 'hinder', 'entrySlipRoadClosed'],
    ['Three-way temporary traffic signals in place to facilitate tree works.', 'hinder', 'temporaryTrafficLights'],
    ['Two way temporary traffic signals in operation to facilitate roadworks.', 'hinder', 'temporaryTrafficLights'],
    ['Temporary traffic lights in operation to facilitate utility work.', 'hinder', 'temporaryTrafficLights'],
    ['There are temporary signals in operation and lane restrictions in place for junction improvement works.', 'hinder', 'temporaryTrafficLights'],
    ['Contraflow traffic system to be implemented to facilitate Thames Water works.', 'hinder', 'contraflow'],
    ['Various restrictions in place for Cadent Gas works.', 'hinder', undefined],
    ['Some carriageway incursion due to gas works.', 'hinder', undefined],
    ['Bus lane restrictions for TfL works.', 'hinder', undefined],
    ['Traffic signals are out of order.', 'hinder', undefined],
    ['Lane one (of one) and the cycle lane are blocked due to roadworks. Additionally, the footway is partially obstructed.', 'hinder', 'laneClosures'],
    ['The footway is closed for cable works.', 'geen', undefined],
    // Something is closed, and it is not clear what that means for the road: no guess.
    ['The junction is closed for resurfacing.', 'onbekend', undefined],
    ['Temporary signals alongside road closures owing to UKPN works.', 'onbekend', undefined],
  ];

  for (const [measure, imp, sub] of cases) assert.deepEqual(verdictOf(measure), [imp, sub], measure);
});

test('the direction of a closure: the sentence first, then the place, and both ways when in doubt', () => {
  const southbound = '[A10] High Road (Southbound) at the junction of Green Lane';

  assert.deepEqual(verdictOf('Road closed due to a burst water main.', southbound), ['rijbaan', 'carriagewayClosures']);
  assert.deepEqual(verdictOf('The road is closed in both directions due to a burst water main.', southbound), ['dicht', 'roadClosed']);
  assert.deepEqual(verdictOf('Road closed due to a burst water main.', '[A10] High Road (All approaches) at the junction of Green Lane'), ['dicht', 'roadClosed']);
  assert.deepEqual(verdictOf('Road closed due to a burst water main.', 'High Road at Green Lane'), ['dicht', 'roadClosed']);
});

test('the street list decides when it says closed', () => {
  const closed = (/** @type {string} */ directions, name = '[A10] HIGH ROAD (N15)') => ({ name, closure: 'Closed', directions, segments: [{ lineString: '[[-0.0722,51.5886],[-0.0723,51.5890]]' }] });

  // Closed in the list, nothing about it in the text.
  assert.equal(one({ streets: [closed('Northbound')] }).props.imp, 'rijbaan');
  assert.equal(one({ streets: [closed('Both directions')] }).props.imp, 'dicht');
  // Two entries, one for each direction.
  assert.equal(one({ streets: [closed('Northbound'), closed('Southbound')] }).props.imp, 'dicht');
  // The list says one direction where the text is about the whole junction.
  assert.equal(one({ comments: '[A10] High Road (All directions) at Green Lane - Temporary signals in operation. High Road is closed southbound.', streets: [closed('Southbound')] }).props.imp, 'rijbaan');
});

test('a closed side street without a drawing is placed at the point of the disruption', () => {
  const { items } = tflItems([disruption({ streets: [{ name: 'GREEN LANE (N15)', closure: 'Closed', directions: 'Both directions', segments: [] }] })], ctx);

  assert.deepEqual(
    items.map((i) => [i.id, i.props.imp, i.geometry.type]),
    [
      ['TIMS-1', 'hinder', 'Point'],
      ['TIMS-1-green-lane', 'dicht', 'Point'],
    ],
  );
});

test('severity: what TfL calls serious goes first', () => {
  assert.equal(one({ severity: 'Serious' }).props.sev, 4);
  assert.equal(one({ severity: 'Severe' }).props.sev, 4);
  assert.equal(one({ severity: 'Moderate' }).props.sev, 2);
  assert.equal(one({ severity: 'No impact' }).props.sev, 2);
});

test('times: inside the window, past it, and with no usable time at all', () => {
  const inside = one({});
  assert.deepEqual([inside.props.start, inside.props.end], ['2026-12-01T08:00:00Z', '2026-12-20T18:00:00Z']);

  // Still listed after its end: in force, end unknown.
  const overrun = one({ endDateTime: '2026-12-05T18:00:00Z' });
  assert.deepEqual([overrun.state, overrun.props.start, overrun.props.end], ['active', '2026-12-01T08:00:00Z', undefined]);

  // No start at all: the time of the last change.
  const noStart = one({ startDateTime: null, endDateTime: null });
  assert.deepEqual([noStart.props.start, noStart.props.end], ['2026-12-06T10:15:00Z', undefined]);

  // A last change "in the future" (clock differences) never gives a start after now.
  const ahead = one({ startDateTime: '2026-12-11T22:00:00Z', endDateTime: '2026-12-15T05:00:00Z', lastModifiedTime: '2026-12-07T20:03:00Z' });
  assert.equal(ahead.props.start, '2026-12-07T20:00:00Z');

  const { items, stats } = tflItems([disruption({ startDateTime: 'soon', endDateTime: null, lastModifiedTime: null })], ctx);
  assert.deepEqual([items.length, stats.bad], [0, 1]);
});

test('a title without a borough when the point is in no area, and without a street name', () => {
  const nowhere = { areaOfSwa: () => undefined, areaAt: () => undefined, placeOf: () => undefined };
  const { items } = tflItems([disruption({}), disruption({ id: 'TIMS-2', location: '(N15 ) (Haringey)' })], { nowMs: NOW, geo: nowhere });

  assert.deepEqual(
    items.map((i) => [i.props.title, i.props.gemeente, i.provCode]),
    [
      ['High Road', undefined, undefined],
      ['Unnamed road', undefined, undefined],
    ],
  );
});

test('disruptions that cannot be trusted are counted, not published', () => {
  const bad = [
    null,
    'text',
    disruption({ id: '<script>' }),
    disruption({ id: 'TIMS-3', point: '[2.35,48.86]', geography: { type: 'Point', coordinates: [2.35, 48.86] } }),
    disruption({ id: 'TIMS-4', point: 'nowhere', geography: null }),
    disruption({ id: 'TIMS-5', comments: null, location: null }),
  ];

  const { items, stats } = tflItems([...bad, disruption({ id: 'TIMS-6' })], ctx);

  assert.deepEqual(items.map((i) => i.id), ['TIMS-6']);
  assert.deepEqual(stats, { disruptions: 7, bad: 6, items: 1, unknown: 0 });
});

test('pieces of a street outside England or unreadable are left out, the rest is drawn', () => {
  const streets = [
    {
      name: '[A10] HIGH ROAD (N15)',
      closure: 'Open',
      directions: 'Both directions',
      segments: [{ lineString: '[[-0.0722,51.5886],[-0.0723,51.5890]]' }, { lineString: '[[2.35,48.86],[2.36,48.87]]' }, { lineString: 'not json' }, { lineString: '[[1,2,3]]' }, null],
    },
    'not a street',
  ];

  const item = one({ streets });

  assert.deepEqual(item.geometry, {
    type: 'LineString',
    coordinates: [
      [-0.0722, 51.5886],
      [-0.0723, 51.589],
    ],
  });
});

test('text from the feed is cut to size and never carries control characters', () => {
  const item = one({ comments: `[A10] High Road (Both directions) at Green Lane - Lane restrictions\u0007 are in place. ${'x'.repeat(900)}`, currentUpdate: 'y'.repeat(900), subCategory: 'z'.repeat(200) });

  assert.equal(/** @type {string} */ (item.detail.desc).length, 600);
  assert.equal(/** @type {string} */ (item.detail.desc).includes('\u0007'), false);
  assert.equal(/** @type {string} */ (item.detail.gevolg).length, 300);
  assert.equal(/** @type {string} */ (item.detail.works).length, 80);
});

test('fetchTflDisruptions returns the list and fails loudly on anything else', async () => {
  /** @type {string[]} */
  const asked = [];
  const ok = async (/** @type {string} */ url) => {
    asked.push(String(url));
    return new Response(JSON.stringify(SAMPLE.slice(0, 2)), { status: 200 });
  };

  const list = await fetchTflDisruptions({ fetchImpl: ok });

  assert.equal(list.length, 2);
  assert.deepEqual(asked, ['https://api.tfl.gov.uk/Road/all/Disruption']);
  await assert.rejects(fetchTflDisruptions({ fetchImpl: async () => new Response('busy', { status: 429 }) }), /TfL.*429/);
  await assert.rejects(fetchTflDisruptions({ fetchImpl: async () => new Response('{"message":"no"}', { status: 200 }) }), /TfL.*list/);
  await assert.rejects(fetchTflDisruptions({ fetchImpl: async () => new Response('<html>', { status: 200 }) }), /TfL/);
});

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { closureVerdict, fetchNhFeatures, nhItems } from '../src/nh.js';

/** 29 real features of seven events from the National Highways feed of 8 December 2026. */
const SAMPLE = JSON.parse(readFileSync(new URL('./fixtures/nh-closures.json', import.meta.url), 'utf8'));
const NOW = Date.parse('2026-12-08T12:00:00Z');
const STAFFORDSHIRE = { code: 'E10000028', name: 'Staffordshire', slug: 'staffordshire', region: 'West Midlands', regionCode: 'E12000005' };
const geo = { areaOfSwa: () => undefined, areaAt: () => STAFFORDSHIRE, placeOf: () => undefined };
const ctx = { nowMs: NOW, geo };

/** @param {string} id */
function itemOf(id) {
  const item = nhItems(SAMPLE.features, ctx).items.find((i) => i.id === id);
  assert.ok(item, `no item ${id}`);
  return item;
}

test('closureVerdict reads what is closed and in which direction', () => {
  /** @type {[string, string, string | undefined][]} */
  const cases = [
    ['A500 both directions Hanford to Cliff Vale.\r\nCarriageway closure for maintenance works.', 'dicht', 'roadClosed'],
    ['A38 westbound Dartbridge to Marley Head carriageway closure for structural maintenance works. Diversion via A384 & A385', 'rijbaan', 'carriagewayClosures'],
    ['M25 Clockwise Jct 2 to Jct 3\nCarriageway and lane closure for cabling works', 'rijbaan', 'carriagewayClosures'],
    ['M25 Anti-clockwise Jct 13 to Jct 11\nCarriageway, lane and link road closure for carriageway repairs', 'rijbaan', 'carriagewayClosures'],
    ['A38 eastbound Carkeel roundabout to Saltash Tunnel carriageway closed for sign erection works. Diversion via the B3271', 'rijbaan', 'carriagewayClosures'],
    ['M62 eastbound Jct 26 to Jct 27, M621 clockwise and anticlockwise Jct 27 to Jct 1\nCarriageway closure and lane closures for general cleaning', 'dicht', 'roadClosed'],
    ['M18 northbound and southbound Jct 4 to Jct 6 and M180 eastbound and westbound Jct 5 to Jct 1.\r\nCarriageway closure, Slip road closures and lane closures for electrical works.', 'dicht', 'roadClosed'],
    ['A282 Northbound Dartford Crossing East Tunnel\r\nTunnel closure for routine maintenance works', 'rijbaan', 'carriagewayClosures'],
    ['M6 northbound Jct 13.\r\nEntry slip road closure for maintenance works.', 'hinder', 'entrySlipRoadClosed'],
    ['M40 Southbound Jct 4, entry slip road closure and diversion route for maintenance works.', 'hinder', 'entrySlipRoadClosed'],
    ['A1(M) northbound\nJct 8 - exit slip road closure, lane closure, hard shoulder closure and diversion route due to drainage works', 'hinder', 'exitSlipRoadClosed'],
    ['A19/A183 North and Southbound Chester Road interchange.  Entry and Exit Slip road Closures for Electrical Works.', 'hinder', 'slipRoadsClosed'],
    ['A23 southbound Bolney to Hickstead -\nslip road and lane closure for sign renewals', 'hinder', 'slipRoadsClosed'],
    ['M1 southbound M1 Jct 24 to Jct 23a.\nEntry slip road, link road, and lane closures for maintenance works.', 'hinder', 'entrySlipRoadClosed'],
    // "carriageway" after "for" is the kind of works, not what is closed.
    ['M56 both directions jct 6 to 7 - lane closure and slip road closures for carriageway - reconstruction/renewal on behalf of National Highways', 'hinder', 'slipRoadsClosed'],
    ['M1 northbound jct 30 to Jct 31 \r\nlane closures for general maintenance works ', 'hinder', 'laneClosures'],
    ['M4 westbound Jct 4b link road closure for barrier repairs', 'hinder', 'connectingCarriagewayClosed'],
    ['A1 northbound Newark, layby closure for litter clearance', 'hinder', 'laneClosures'],
    // Nothing recognisable: the item is shown with the text of National Highways and no verdict.
    ['A1 northbound Newark to Carlton on Trent, works', 'onbekend', undefined],
    ['', 'onbekend', undefined],
  ];
  for (const [description, imp, sub] of cases) {
    const verdict = closureVerdict(description);
    assert.equal(verdict.imp, imp, description);
    assert.equal(verdict.sub, sub, description);
  }
});

test('closureVerdict: wording found in the feed of 8 December 2026', () => {
  /** @type {[string, string, string | undefined][]} */
  const cases = [
    // "Slip road carriageway closure" is the carriageway of the slip road, not of the main road.
    ['A14 westbound Jct 52 - Entry slip road carriageway closure for horticulture (cutting and planting) on behalf of National Highways', 'hinder', 'entrySlipRoadClosed'],
    ['A14 eastbound Jct 18 to Jct 19 - lane closure and exit slip road carriageway closure for drainage on behalf of National Highways', 'hinder', 'exitSlipRoadClosed'],
    ['A14 westbound Junction 46 to Junction 45 - slip road carriageway closure and lane closure for horticulture (cutting and planting) on behalf of National Highways', 'hinder', 'slipRoadsClosed'],
    ['A12 both directions Jct 17 exit and entry slip - carriageway closure and diversion route on behalf of UKPN', 'hinder', 'slipRoadsClosed'],
    ['A303 eastbound Deptford interchange entry slip carriageway closure for horticultural works. Diversion via A36 to Wylye and return.', 'hinder', 'entrySlipRoadClosed'],
    ['A30 eastbound Holyway Cross exit slip closed 24/7 for carriageway upgrade. Diversion via Kennards House and back.', 'hinder', 'exitSlipRoadClosed'],
    // From a slip road to somewhere else is a stretch of road.
    ['M57 southbound J1 exit slip to Tarbuck Island carriageway closure due to works by Knowsley Council', 'rijbaan', 'carriagewayClosures'],
    ['M4 eastbound Jct 20 exit slip road to M5 southbound Jct 15 - carriageway closure for structure maintenance.', 'rijbaan', 'carriagewayClosures'],
    // Could be read both ways (up to the slip road, or the slip road itself): the heavier reading.
    ['M5 northbound Jct 4 to Jct 5 exit slip carriageway closure for resurfacing', 'rijbaan', 'carriagewayClosures'],
    // The main carriageway is named too, after the diversion route.
    ['A12 northbound Jct 25 to Jct 26 entry slip closure, lane closure and diversion route - carriageway closure for horticulture (cutting and planting) on behalf of National Highways', 'rijbaan', 'carriagewayClosures'],
    ['M25 Clockwise Jct 27 to Jct 28\nCarriageway, link and slip road closure for resurfacing works\nDiversion via Local Authority and National Highway network', 'rijbaan', 'carriagewayClosures'],
    ['A38 both directions Branston to Toyota roundabout.\r\nCarriageway and Lay by closures for maintenance works.', 'dicht', 'roadClosed'],
    ['A66 eastbound and westbound Long Newton to Boathouse Carriageway closures, 40mph speed restriction, lane closures and 24/7 layby closures with diversion route for Renewal of Barrier', 'dicht', 'roadClosed'],
    ['A1M northbound closed between junction 44 and junction 46 (or junction 45 to junction 46) for bridge joint repairs. Diversion on Local Authority network', 'rijbaan', 'carriagewayClosures'],
    ['M3 and A34 both directions Jct 9. Narrow lanes and 24/7 lane closure for major improvement work.', 'hinder', 'laneClosures'],
    ['A3 both directions Hindhead Tunnel. Contraflow for tunnel maintenance.', 'hinder', 'contraflow'],
    ['A47 Wansford to Sutton road closure for resurfacing', 'dicht', 'roadClosed'],
    // Words doubled or run together by whoever typed them.
    ['A3 southbound Hogs Back to Compton - slip road road and lane closures for maintenance work', 'hinder', 'slipRoadsClosed'],
    ['M25 Anti-clockwise Jct 4 Entry Slip Road\nSlip Road and lane closure for technology works', 'hinder', 'entrySlipRoadClosed'],
    ['M25 Clockwise 31 entry slip road\nLane and slip road closure for technology works', 'hinder', 'entrySlipRoadClosed'],
    ['M40 Northbound Jct 14, hardshoulder closure and entry slip road closure for maintenance works.', 'hinder', 'entrySlipRoadClosed'],
    ['A3 southbound Hindhead Tunnel closure for maintenance', 'rijbaan', 'carriagewayClosures'],
    // The whole feed of 9 December 2026 (2,223 features) added these.
    ['A1 northbound and southbound Barrowby to Newark On Trent Carriageway, slip road, gap, layby and lane closure due to maintenance works Diversion via National Highways and local authority network', 'dicht', 'roadClosed'],
    ['A1M junction 48 northbound exit slip and southbound entry slip closed plus carriageway lane closures for drainage inspection. Diversion on National Highways and Local Authority network', 'hinder', 'slipRoadsClosed'],
    ['M6 Northbound and Southbound Jct 36 Lane 3 closures for Replacing the VRS', 'hinder', 'laneClosures'],
    ['A590 Eastbound and Westbound Meathop Roundabout to Millside Lane 1 closure for Resurfacing', 'hinder', 'laneClosures'],
    ['A36 northbound Deptford closed between exit and entry slip road for electrical works. Diversion via A303 to Wylye and return', 'rijbaan', 'carriagewayClosures'],
    ['M5 northbound Jct 19 closed between exit and entry slip leading to carriageway closure from Jct 18 to Jct 18A for surveys.', 'rijbaan', 'carriagewayClosures'],
    ['A414 both directions M1 Jct 8 Exit to A414 Park Street/Watling Street Roundabout - contra flow, lane closures and carriageway closures for carriageway works', 'dicht', 'roadClosed'],
    ['A1(M) both directions Jct 14 to Jct 17 - Slip road carriageway closures and lane closures for communications on behalf of National Highways', 'hinder', 'slipRoadsClosed'],
    // Nothing is said to be closed.
    ['A249 both directions Key Street to Bobbing Northbound and Bobbing off slip to Bobbing on slip Southbound for Bobbing joint replacement/repairs.', 'onbekend', undefined],
    // A word this module does not know in the list of closed things must not hide the carriageway.
    ['A1 northbound Barrowby to Newark Carriageway, crossover and lane closure for maintenance works', 'rijbaan', 'carriagewayClosures'],
    // "for" in the location, before the closure words.
    ['M6 northbound Jct 15 (for Stoke) carriageway closure for resurfacing', 'rijbaan', 'carriagewayClosures'],
    // A junction roundabout: not one of the things this module knows the effect of.
    ['M62 jct 6 roundabout closures due to off network works', 'onbekend', undefined],
  ];
  for (const [description, imp, sub] of cases) {
    const verdict = closureVerdict(description);
    assert.equal(verdict.imp, imp, description);
    assert.equal(verdict.sub, sub, description);
  }
});

test('closureVerdict: the title is the place, without the words for what is done there', () => {
  /** @type {[string, string][]} */
  const cases = [
    ['A14 westbound Jct 52 - Entry slip road carriageway closure for horticulture', 'A14 westbound Jct 52'],
    ['A12 both directions Jct 17 exit and entry slip - carriageway closure and diversion route on behalf of UKPN', 'A12 both directions Jct 17'],
    ['A30 eastbound Holyway Cross exit slip closed 24/7 for carriageway upgrade.', 'A30 eastbound Holyway Cross'],
    ['M3 and A34 both directions Jct 9. Narrow lanes and 24/7 lane closure for major improvement work.', 'M3 and A34 both directions Jct 9'],
    ['A1M northbound closed between junction 44 and junction 46 (or junction 45 to junction 46) for bridge joint repairs.', 'A1M northbound between junction 44 and junction 46 (or junction 45 to junction 46)'],
    ['A3 both directions Hindhead Tunnel. Contraflow for tunnel maintenance.', 'A3 both directions Hindhead Tunnel'],
    ['A3 southbound Hogs Back to Compton - slip road road and lane closures for maintenance work', 'A3 southbound Hogs Back to Compton'],
    ['M40 Northbound Jct 14, hardshoulder closure and entry slip road closure for maintenance works.', 'M40 Northbound Jct 14'],
    ['A1 northbound and southbound Barrowby to Newark On Trent Carriageway, slip road, gap, layby and lane closure due to maintenance works', 'A1 northbound and southbound Barrowby to Newark On Trent'],
    ['A1 northbound Barrowby to Newark Carriageway, crossover and lane closure for maintenance works', 'A1 northbound Barrowby to Newark'],
    ['A1M junction 48 northbound exit slip and southbound entry slip closed plus carriageway lane closures for drainage inspection.', 'A1M junction 48 northbound'],
    ['M6 Northbound and Southbound Jct 36 Lane 3 closures for Replacing the VRS', 'M6 Northbound and Southbound Jct 36'],
    ['A36 northbound Deptford closed between exit and entry slip road for electrical works.', 'A36 northbound Deptford between exit and entry slip road'],
    ['M5 northbound Jct 19 closed between exit and entry slip leading to carriageway closure from Jct 18 to Jct 18A for surveys.', 'M5 northbound Jct 19 between exit and entry slip'],
    ['A414 both directions M1 Jct 8 Exit to A414 Park Street/Watling Street Roundabout - contra flow, lane closures and carriageway closures for carriageway works', 'A414 both directions M1 Jct 8 Exit to A414 Park Street/Watling Street Roundabout'],
    ['M6 northbound Jct 15 (for Stoke) carriageway closure for resurfacing', 'M6 northbound Jct 15 (for Stoke)'],
    // "Road" and "Tunnel" can be the last word of a name as well as the thing that is closed.
    ['A21 both directions Johns Cross roundabout to Junction Road, Carriageway closure For electrical works', 'A21 both directions Johns Cross roundabout to Junction Road'],
    ['A3 southbound Hindhead Tunnel closure for maintenance', 'A3 southbound Hindhead Tunnel'],
    ['A282 Northbound Dartford Crossing East Tunnel\r\nTunnel closure for routine maintenance works', 'A282 Northbound Dartford Crossing East Tunnel'],
    ['A47 Wansford to Sutton road closure for resurfacing', 'A47 Wansford to Sutton'],
    // 9 December 2026: the closure words start in the middle of "between the … slip roads".
    ['A13 Eastbound Wennington between the exit and entry slip roads Carriageway closure for urgent carriageway repairs.', 'A13 Eastbound Wennington'],
    // Too long: cut between two words.
    ['A282 Northbound Dartford Crossing West Tunnel to M25 Anti-clockwise Jct 30 and M25 Anti-clockwise Jct 31 to Jct 30 Link Road\r\nTunnel, lane and link road closure for carriageway repairs', 'A282 Northbound Dartford Crossing West Tunnel to M25 Anti-clockwise Jct 30 and M25 Anti-clockwise Jct 31 to Jct 30 Link'],
  ];
  for (const [description, title] of cases) assert.equal(closureVerdict(description).title, title, description);
});

test('closureVerdict: diversions in other wording', () => {
  /** @type {[string, string | undefined][]} */
  const cases = [
    ['A1M northbound closed between junction 44 and junction 46 for bridge joint repairs. Diversion on Local Authority network', 'Local Authority network'],
    ['A38 both directions Streethay to Fradley. Carriageway closure for HS2 works. Diversion route is via National Highways and local authority network.', 'National Highways and local authority network'],
    ['M4 eastbound Jct 20 to 19 carriageway closure for cyclical works\r\nDiversion:  Exit M5 at Jct 16, A38, B4469 to M32 Jct 2 North to M4 Jct 19.', 'Exit M5 at Jct 16, A38, B4469 to M32 Jct 2 North to M4 Jct 19'],
    [
      'A30 westbound Victoria to Indian Queens - carriageway closure for reconstruction/renewals scheme. Light vehicle diversion via - Victoria Jct, A391 and rejoin at Indian Queens Jct. HGV diversion via - Local Rd to the A389.',
      'Light vehicle diversion via - Victoria Jct, A391 and rejoin at Indian Queens Jct. HGV diversion via - Local Rd to the A389',
    ],
    ['M62 eastbound Jct 34 to Jct 35 Carriageway and lane closures for structures maintenance works. Diversion A19 M62', 'A19 M62'],
    // Written on one line, with only the capital to show where the sentence starts.
    ['A36 both directions Beckington to Warminster - carriageway closure for carriageway reconstruction Diversion via A350, A363, A361', 'A350, A363, A361'],
    ['A12 northbound Jct 18 - exit slip road closure, lane closure and diversion route due to communications works on behalf of Ringway', undefined],
    ['A1 both directions Wyboston Interchange - entry slip road closure, lane closures and diversion route for barrier/fence safety repairs', undefined],
  ];
  for (const [description, detour] of cases) assert.equal(closureVerdict(description).detour, detour, description);
});

test('closureVerdict: with two roads in one text, each road gets its own direction', () => {
  const twoRoads = 'M42 southbound Jct 2 to M5 both directions Jct 4A.\r\nCarriageway closure for maintenance works.';
  const ring = 'M62 eastbound Jct 26 to Jct 27, M621 clockwise and anticlockwise Jct 27 to Jct 1\nCarriageway closure and lane closures for general cleaning';

  assert.equal(closureVerdict(twoRoads, 'M42').imp, 'rijbaan');
  assert.equal(closureVerdict(twoRoads, 'M5').imp, 'dicht');
  assert.equal(closureVerdict(ring, 'M62').imp, 'rijbaan');
  assert.equal(closureVerdict(ring, 'M621').imp, 'dicht');
  // A road the text does not name gets the reading of the whole text.
  assert.equal(closureVerdict(ring, 'A58').imp, 'dicht');
});

test('closureVerdict: a carriageway closure with no direction named counts for the whole road', () => {
  assert.equal(closureVerdict('A30 Carland Cross to Chiverton carriageway closure for resurfacing').imp, 'dicht');
});

test('closureVerdict takes the location as title and the diversion apart', () => {
  /** @type {[string, string, string | undefined][]} */
  const cases = [
    ['M6 northbound Jct 13.\r\nEntry slip road closure for maintenance works.\r\nDiversion via National Highways network.', 'M6 northbound Jct 13', 'National Highways network'],
    ['A38 westbound Dartbridge to Marley Head carriageway closure for structural maintenance works. Diversion via A384 & A385', 'A38 westbound Dartbridge to Marley Head', 'A384 & A385'],
    ['A1(M) northbound\nJct 8 - exit slip road closure, lane closure and diversion route due to drainage works on behalf of National Highways', 'A1(M) northbound Jct 8', undefined],
    ['A38 eastbound Carkeel roundabout to Saltash Tunnel carriageway closed for sign erection works. Diversion via the B3271', 'A38 eastbound Carkeel roundabout to Saltash Tunnel', 'the B3271'],
    ['A282 Northbound Dartford Crossing East Tunnel\r\nTunnel closure for routine maintenance works\r\nDiversion via National Highways network', 'A282 Northbound Dartford Crossing East Tunnel', 'National Highways network'],
    ['A19/A1027 Southbound. Stockton Ring Road Exit Slip Road Closure for Electrical Works.', 'A19/A1027 Southbound. Stockton Ring Road', undefined],
    ['M25 Anti-Clockwise Jct 14 slip road and T5 Spur \nLane, slip road and link road closure for resurfacing works \nDiversion via Local Authorities and National Highways Network', 'M25 Anti-Clockwise Jct 14 slip road and T5 Spur', 'Local Authorities and National Highways Network'],
    ['M18 northbound and southbound Jct 4 to Jct 6 and M180 eastbound and westbound Jct 5 to Jct 1.\r\nCarriageway closure, Slip road closures and lane closures for electrical works.\r\nDiversion M18 A614 M180 A630 A18\r\n', 'M18 northbound and southbound Jct 4 to Jct 6 and M180 eastbound and westbound Jct 5 to Jct 1', 'M18 A614 M180 A630 A18'],
    ['A23 northbound Gypsy Lane to Airport Way\nslip road and lane closures for street lighting works', 'A23 northbound Gypsy Lane to Airport Way', undefined],
    ['A1 northbound Newark to Carlton on Trent, works. More text here.', 'A1 northbound Newark to Carlton on Trent, works', undefined],
  ];
  for (const [description, title, detour] of cases) {
    const verdict = closureVerdict(description);
    assert.equal(verdict.title, title, description);
    assert.equal(verdict.detour, detour, description);
  }
});

test('one night on a slip road', () => {
  const item = itemOf('NH-00527276-005-M6');

  assert.equal(item.state, 'upcoming');
  assert.equal(item.role, 'planning');
  assert.equal(item.cat, 'werk');
  assert.equal(item.provCode, 'E12000005');
  assert.equal(item.geometry.type, 'LineString');
  assert.deepEqual(item.props, {
    id: 'NH-00527276-005-M6',
    cat: 'werk',
    sub: 'entrySlipRoadClosed',
    sev: 2,
    title: 'M6 northbound Jct 13',
    road: 'M6',
    roadType: 'M',
    gemeente: 'Staffordshire',
    prov: 'West Midlands',
    start: '2026-12-09T22:00:00Z',
    end: '2026-12-10T05:00:00Z',
    src: 'National Highways',
    imp: 'hinder',
  });
  assert.deepEqual(item.detail, {
    id: 'NH-00527276-005-M6',
    desc: 'M6 northbound Jct 13. Entry slip road closure for maintenance works. Diversion via National Highways network.',
    detour: 'National Highways network',
    src: 'National Highways',
    works: 'Electrical Works',
    ref: '00527276-005',
    upd: '2026-12-08T00:00:00Z',
  });
});

test('the nights of one event become one item with periods', () => {
  const item = itemOf('NH-00517736-002-A38');

  assert.equal(item.props.imp, 'rijbaan');
  assert.equal(item.props.closed, true);
  assert.equal(item.props.sev, 3);
  assert.equal(item.cat, 'afsluiting');
  assert.equal(item.props.per, true);
  assert.equal(item.props.start, '2026-12-14T20:00:00Z');
  assert.equal(item.props.end, '2026-12-19T06:00:00Z');
  assert.deepEqual(item.detail.periods, [
    ['2026-12-14T20:00:00Z', '2026-12-15T06:00:00Z'],
    ['2026-12-15T20:00:00Z', '2026-12-16T06:00:00Z'],
    ['2026-12-16T20:00:00Z', '2026-12-17T06:00:00Z'],
    ['2026-12-17T20:00:00Z', '2026-12-18T06:00:00Z'],
    ['2026-12-18T20:00:00Z', '2026-12-19T06:00:00Z'],
  ]);
  assert.equal(item.detail.detour, 'A384 & A385');
  assert.equal(item.geometry.type, 'MultiLineString');
});

test('a closure in both directions is a closed road, and it is active during its night', () => {
  const day = itemOf('NH-00522034-001-A500');
  assert.equal(day.props.imp, 'dicht');
  assert.equal(day.props.sub, 'roadClosed');
  assert.equal(day.props.sev, 4);
  assert.equal(day.detail.dir, 'both');
  // At noon between two nights the closure is not in force: the item is planned, not active.
  assert.equal(day.state, 'upcoming');
  assert.equal(day.props.start, '2026-12-07T21:00:00Z');
  assert.deepEqual(day.detail.periods, [
    ['2026-12-07T21:00:00Z', '2026-12-08T06:00:00Z'],
    ['2026-12-08T21:00:00Z', '2026-12-09T06:00:00Z'],
  ]);

  const night = nhItems(SAMPLE.features, { nowMs: Date.parse('2026-12-08T23:00:00Z'), geo }).items.find((i) => i.id === 'NH-00522034-001-A500');
  assert.equal(night?.state, 'active');
});

test('the same link reported for several nights is drawn once', () => {
  const item = itemOf('NH-00522034-001-A500');

  // Six features, three distinct geometries, four lines in all.
  assert.equal(item.geometry.type, 'MultiLineString');
  assert.equal(item.geometry.coordinates.length, 4);
});

test('an event on two roads becomes one item per road, each with its own nights', () => {
  const m18 = itemOf('NH-00506865-003-M18');
  const m180 = itemOf('NH-00506865-003-M180');

  assert.equal(m18.props.road, 'M18');
  assert.equal(m180.props.road, 'M180');
  assert.equal(m18.detail.periods.length, 4);
  assert.equal(m180.detail.periods.length, 2);
  assert.equal(m18.props.imp, 'dicht');
  assert.equal(m18.detail.ref, '00506865-003');
});

test('a second road that is only the end of the closure is not reported as closed', () => {
  // Real texts of 8 December 2026; the lines of the M6 and the M5 are the links onto the closed road.
  const base = SAMPLE.features.find((/** @type {any} */ f) => f.properties.formattedeventnumber === '00527276-005');
  const feature = (/** @type {string} */ event, /** @type {string} */ road, /** @type {string} */ description, /** @type {number} */ shift) => ({
    ...base,
    properties: { ...base.properties, formattedeventnumber: event, road_number: road, description },
    geometry: { type: 'LineString', coordinates: base.geometry.coordinates.map((/** @type {number[]} */ c) => [c[0] + shift, c[1]]) },
  });
  const endOfClosure = 'M5 both directions Jct 1 to M6 Jct 8.\r\nCarriageway closure for maintenance works';
  const notNamed = 'M4 eastbound Jct 20 to 19 carriageway closure for cyclical works\r\nDiversion:  Exit M5 at Jct 16, A38';

  const { items } = nhItems(
    [feature('00499224-001', 'M6', endOfClosure, 0.01), feature('00499224-001', 'M5', endOfClosure, 0), feature('00513430-001', 'M5', notNamed, 0.02), feature('00513430-001', 'M4', notNamed, 0.03)],
    ctx,
  );

  assert.deepEqual(
    items.map((i) => [i.id, i.props.road, i.props.imp, i.geometry.type]),
    [
      ['NH-00499224-001-M5', 'M5', 'dicht', 'MultiLineString'],
      ['NH-00513430-001-M4', 'M4', 'rijbaan', 'MultiLineString'],
    ],
  );
});

test('when the text names none of the roads, the road with most of the closure gives the item its road', () => {
  const base = SAMPLE.features.find((/** @type {any} */ f) => f.properties.formattedeventnumber === '00527276-005');
  const long = { ...base, properties: { ...base.properties, road_number: 'A20', description: 'Swanley Interchange carriageway closure for signal works' } };
  const short = { ...long, properties: { ...long.properties, road_number: 'M25' }, geometry: { type: 'LineString', coordinates: base.geometry.coordinates.slice(0, 2) } };

  const { items } = nhItems([short, long], ctx);

  assert.deepEqual(
    items.map((i) => [i.id, i.props.road]),
    [['NH-00527276-005-A20', 'A20']],
  );
});

test('the road the text is about wins over the road its lines are coded on, unless the closure is of a junction', () => {
  // Real texts of 9 December 2026 whose lines carry another road number: the links and
  // roundabouts at the junction. Found by bin/check-nh.js ("road of the item is not in its title").
  const base = SAMPLE.features.find((/** @type {any} */ f) => f.properties.formattedeventnumber === '00527276-005');
  /** @type {[string, string, string, string][]} lines coded on, text, expected road, expected verdict */
  const cases = [
    ['M18', 'M1 northbound Jct 32 Carriageway closure and lane closures for technology works Diversion M1 A631 M18', 'M1', 'rijbaan'],
    ['A14', 'A1 both directions Brampton to Alconbury - carriageway closure and diversion route for drainage on behalf of National Highways', 'A1', 'dicht'],
    ['A13', 'M25 Clockwise 31 entry slip road Lane and slip road closure for technology works Diversion via Local Authorities and National Highways Network', 'M25', 'hinder'],
    ['M61', 'M6 Northbound and Southbound junction 31 to junction 30 - Carriageway Closure for Horticulture', 'M6', 'dicht'],
    ['A419', 'A417 northbound from Burford Road to Air Balloon Roundabout Carriageway Closure for earthworks for Missing Link works Diversion route via A429, A40 and A436.', 'A417', 'rijbaan'],
    // The roundabout or interchange itself is closed, not the road the junction is named after.
    ['A20', 'M25 Jct 3 Roundabout and Approaches Carriageway and lane closure for traffic signal upgrade works Diversion via Local Authorities and National Highways Network', 'A20', 'dicht'],
    ['A1081', 'M1 clockwise Jct 10 Pepperstock Roundabout - carriageway closure and diversion route due to inspection/survey works on behalf of National Highways', 'A1081', 'rijbaan'],
    ['A19', 'A183 North and Southbound Chester Road interchange. Entry and Exit Slip road Closure for Electrical Works.', 'A19', 'hinder'],
    // "A1" in the text, A1(M) in the feed: the same road, and the feed is more precise.
    ['A1M', 'A1 northbound Jct 37 to Jct 38 slip road and lane closures for general maintenance works Diversion via A1 A639 A635', 'A1(M)', 'hinder'],
    // The text gives the coded road a direction of its own: the lines are that road's.
    ['A168', 'A1M southbound Jct 49 to A168 eastbound and westbound Dishforth Int. Carriageway closures and traffic signals with convoy working for Resurfacing, white lining and signage works', 'A168', 'dicht'],
    // …but only the end of the stretch: the closure is of the road the text starts with.
    ['M6', 'M5 both directions Jct 1 to M6 Jct 8.\r\nCarriageway closure for maintenance works', 'M5', 'dicht'],
  ];
  for (const [coded, description, road, imp] of cases) {
    const feature = { ...base, properties: { ...base.properties, road_number: coded, description } };

    const { items } = nhItems([feature], ctx);

    assert.deepEqual([items[0].props.road, items[0].props.imp], [road, imp], description);
    assert.equal(items[0].id, `NH-00527276-005-${road.replace(/[()]/g, '')}`);
    assert.equal(items[0].props.roadType, road.startsWith('M') || road.endsWith('(M)') ? 'M' : 'A');
  }
});

test('events that are over are left out', () => {
  const later = nhItems(SAMPLE.features, { nowMs: Date.parse('2026-12-12T12:00:00Z'), geo });

  assert.equal(
    later.items.some((i) => i.id === 'NH-00527276-005-M6'),
    false,
  );
  assert.equal(later.stats.ended > 0, true);
});

test('"A1M" in the feed is the A1(M), a motorway', () => {
  const feature = structuredClone(SAMPLE.features.find((/** @type {any} */ f) => f.properties.formattedeventnumber === '00527276-005'));
  feature.properties.road_number = 'A1M';
  feature.properties.description = 'A1M junction 48 northbound exit slip closed for drainage inspection.';

  const { items } = nhItems([feature], ctx);

  assert.equal(items[0].props.road, 'A1(M)');
  assert.equal(items[0].props.roadType, 'M');
});

test('features that cannot be trusted are counted and skipped', () => {
  const good = SAMPLE.features.find((/** @type {any} */ f) => f.properties.formattedeventnumber === '00527276-005');
  const broken = [
    null,
    { type: 'Feature' },
    { ...good, properties: { ...good.properties, formattedeventnumber: '<script>' } },
    { ...good, properties: { ...good.properties, scheduledplannedstartdate: 'soon' } },
    { ...good, properties: { ...good.properties, scheduledplannedenddate: good.properties.scheduledplannedstartdate - 1 } },
    { ...good, geometry: { type: 'Point', coordinates: [1, 2] } },
    { ...good, geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] } },
    { ...good, geometry: { type: 'LineString', coordinates: [['a', 'b'], [1, 1]] } },
  ];

  const out = nhItems([...broken, good], ctx);

  assert.equal(out.items.length, 1);
  assert.equal(out.stats.bad, broken.length);
});

test('a long route is simplified, not dropped', () => {
  const good = SAMPLE.features.find((/** @type {any} */ f) => f.properties.formattedeventnumber === '00532858-001');
  const coords = Array.from({ length: 3000 }, (_, i) => [-1.3 + i * 0.0001, 53.3 + i * 0.00002]);

  const { items } = nhItems([{ ...good, geometry: { type: 'LineString', coordinates: coords } }], ctx);

  assert.equal(items[0].geometry.type, 'LineString');
  assert.ok(items[0].geometry.coordinates.length <= 3, `kept ${items[0].geometry.coordinates.length} points`);
});

test('fetchNhFeatures follows the pages until the service says there is no more', async () => {
  /** @type {string[]} */
  const urls = [];
  const pages = [
    { properties: { exceededTransferLimit: true }, features: [1, 2] },
    { properties: { exceededTransferLimit: true }, features: [3, 4] },
    { features: [5] },
  ];
  const fetchImpl = async (/** @type {string} */ url) => {
    urls.push(url);
    return { ok: true, status: 200, json: async () => pages[urls.length - 1] };
  };

  const features = await fetchNhFeatures({ fetchImpl: /** @type {any} */ (fetchImpl), pageSize: 2 });

  assert.deepEqual(features, [1, 2, 3, 4, 5]);
  assert.equal(urls.length, 3);
  assert.match(urls[1], /resultOffset=2/);
  assert.match(urls[2], /resultOffset=4/);
});

test('fetchNhFeatures fails loudly on an error answer', async () => {
  const notOk = async () => ({ ok: false, status: 503, json: async () => ({}) });
  const errorBody = async () => ({ ok: true, status: 200, json: async () => ({ error: { code: 400, message: 'Invalid query' } }) });

  await assert.rejects(() => fetchNhFeatures({ fetchImpl: /** @type {any} */ (notOk) }), /503/);
  await assert.rejects(() => fetchNhFeatures({ fetchImpl: /** @type {any} */ (errorBody) }), /Invalid query|no features/i);
});

/**
 * The fixture item set: synthetic but realistic England data in the shapes the pipeline writes
 * (england/pipeline/src/street-manager.js, nh.js, tfl.js; checked against a real run of
 * 1 Dec 2026). Every time is derived from the base timestamp `now`, either as a London wall-clock
 * time on a day relative to it (`london(now, -1, 9, 30)` = yesterday 09:30 London) or as an
 * offset, so the same table works for any `--now`. Active items start before `now` on every base
 * timestamp, planned items after it.
 *
 * Places, areas, regions and roads are real names from england/pipeline/static/*.json.
 * Item ids: `SM-<permit reference>` (Street Manager), `NH-<event>-<road>` (National Highways),
 * `TIMS-<id>` (TfL).
 *
 * The cases the web tests rely on (see web/test/fixtures.test.mjs):
 *   SM-ST045-3320417-02    road closure with a date-only end (Wyle Cop, Shrewsbury)
 *   SM-KS010-0047281-01    two-way signals (Tonbridge Road, Maidstone)
 *   SM-CG012-5510987-01    give and take (Gaywood Road, Kings Lynn)
 *   SM-YW001-7731204-01    footpath closure: dicht for pedestrians only (Otley Footpath 47)
 *   SM-AW050-8823401-02    overrun past the stated window: imp onbekend (Prince of Wales Road, Norwich)
 *   SM-NG030-4410293-03    overrun within two days: still dicht, prob probable (Kirkstall Road, Leeds)
 *   SM-LC100-9921034-01    planned permit without a start notice: prob probable (Roundhay Road, Leeds)
 *   NH-00512001-004-M25    overnight carriageway closure, five nights (M25 Jct 2 to Jct 3, Kent)
 *   NH-00533410-002-A14    planned overnight full closure, three nights (A14 Jct 55 to Jct 57, Suffolk)
 *   NH-00498765-002-M20    exit slip road closed (M20 Jct 9, Kent)
 *   NH-00533411-001-A14    planned entry slip road closure (A14 Jct 55, Suffolk)
 *   NH-00501234-008-M4     planned closure outside every area (M4 Severn crossing): region `_`
 *   TIMS-241002            TfL carriageway closure in Westminster (Victoria Embankment)
 *   TIMS-241388            TfL incident in live.geojson (Park Lane, Westminster)
 */
import { AREAS, DAY, HOUR, MIN, london, line, multiline, nightlyPeriods, point } from './helpers.mjs';

const NH = 'National Highways';
const TFL = 'Transport for London';

/* ------------------------------ Street Manager ------------------------------ */

/**
 * A Street Manager permit. `d` holds the permit fields of the detail; `place` is a place name
 * of places.json, absent in London boroughs (the gazetteer has no town there).
 */
function permit({ ref, sub, cat, sev, imp, street, road, place, area, start, end, closed, prob, src, veh, g, d, upd }) {
  const title = `${street}, ${place ?? AREAS[area].name}`;
  return {
    id: `SM-${ref}`, cat, sub, sev, title, road, roadType: road ? 'A' : undefined, area, place, start, end, closed, prob, src, imp, veh, g,
    d: { street, ...d, ref }, upd,
  };
}

/** Street Manager items in force now (werk-actueel). */
function streetManagerActive(now) {
  return [
    permit({
      ref: 'KS010-0047281-01', sub: 'two_way_signals', cat: 'werk', sev: 2, imp: 'hinder', street: 'Tonbridge Road', place: 'Maidstone', area: 'kent',
      start: london(now, -2, 9, 12), end: london(now, 3), src: 'Southern Water',
      g: line([[0.50612, 51.27094], [0.50951, 51.27142], [0.51322, 51.27198], [0.51605, 51.27231]]),
      d: { status: 'in_progress', works: 'Utility asset works', dateOnly: 'e', wc: 'standard', ha: 'Kent County Council', fw: 'walkway', loc: ['carriageway'], usrn: '22501873' },
      upd: london(now, -2, 9, 19),
    }),
    permit({
      ref: 'UK020-1183920-02', sub: 'multi_way_signals', cat: 'werk', sev: 2, imp: 'hinder', street: 'A28 Canterbury Road', road: 'A28', place: 'Ashford', area: 'kent',
      start: london(now, -4, 7, 45), end: london(now, 2, 18, 0), src: 'UK Power Networks',
      g: line([[0.87512, 51.15412], [0.87903, 51.15688], [0.88301, 51.15942]]),
      d: { status: 'in_progress', works: 'Utility repair and maintenance works', wc: 'major', ha: 'Kent County Council', loc: ['carriageway', 'footway'], ts: true, usrn: '22503310' },
      upd: london(now, -4, 7, 52),
    }),
    permit({
      ref: 'KS010-0047300-01', sub: 'lane_closure', cat: 'werk', sev: 2, imp: 'hinder', street: 'Folkestone Road', place: 'Dover', area: 'kent',
      start: london(now, -1, 8, 0), end: london(now, 6), src: 'Southern Water',
      g: line([[1.29408, 51.12501], [1.30102, 51.12312], [1.30811, 51.12184]]),
      d: { status: 'in_progress', works: 'Utility asset works', dateOnly: 'e', wc: 'standard', ha: 'Kent County Council', loc: ['carriageway'], usrn: '22504411' },
      upd: london(now, -1, 8, 4),
    }),
    permit({
      ref: 'YW001-7731204-01', sub: 'road_closure', cat: 'werk', sev: 1, imp: 'dicht', street: 'Otley Footpath 47', place: 'Otley', area: 'leeds',
      start: london(now, -10, 8, 0), end: london(now, 20), src: 'Yorkshire Water', veh: ['pedestrian'],
      g: line([[-1.69402, 53.90712], [-1.69641, 53.90856], [-1.69897, 53.90991]]),
      d: { status: 'in_progress', works: 'Utility asset works', dateOnly: 'e', wc: 'major', ha: 'Leeds City Council', loc: ['footpath'], ttro: true, usrn: '47202214' },
      upd: london(now, -10, 8, 11),
    }),
    permit({
      ref: 'NG030-4410293-03', sub: 'road_closure', cat: 'afsluiting', sev: 3, imp: 'dicht', street: 'Kirkstall Road', place: 'Leeds', area: 'leeds',
      start: london(now, -6, 9, 0), closed: true, prob: 'probable', src: 'Northern Gas Networks',
      g: line([[-1.56931, 53.80309], [-1.58102, 53.80612], [-1.59288, 53.80943]]),
      d: { status: 'in_progress', works: 'Utility asset works', overrun: true, due: london(now, -1, 17, 0), wc: 'standard', ha: 'Leeds City Council', fw: 'route', loc: ['carriageway', 'footway'], ttro: true, ts: true, usrn: '47200981' },
      upd: london(now, -6, 9, 6),
    }),
    permit({
      ref: 'LC100-9921034-01', sub: 'stop_go_boards', cat: 'werk', sev: 2, imp: 'hinder', street: 'Roundhay Road', place: 'Leeds', area: 'leeds',
      start: london(now, -1), end: london(now, 3), prob: 'probable', src: 'Leeds City Council',
      g: line([[-1.52671, 53.81302], [-1.52105, 53.81804], [-1.51577, 53.82313]]),
      d: { status: 'planned', works: 'Highway repair and maintenance works', dateOnly: 'se', wc: 'minor', ha: 'Leeds City Council', loc: ['carriageway'], usrn: '47201563' },
      upd: london(now, -3, 15, 40),
    }),
    permit({
      ref: 'YW001-7731388-01', sub: 'two_way_signals', cat: 'werk', sev: 2, imp: 'hinder', street: 'Headingley Lane', place: 'Leeds', area: 'leeds',
      start: london(now, -3, 10, 20), end: london(now, 1, 16, 0), src: 'Yorkshire Water',
      g: line([[-1.56002, 53.81501], [-1.56421, 53.81802], [-1.56879, 53.82094]]),
      d: { status: 'in_progress', works: 'Utility asset works', wc: 'standard', ha: 'Leeds City Council', fw: 'walkway', loc: ['carriageway', 'footway'], usrn: '47203077' },
      upd: london(now, -3, 10, 31),
    }),
    permit({
      ref: 'ST045-3320417-02', sub: 'road_closure', cat: 'afsluiting', sev: 3, imp: 'dicht', street: 'Wyle Cop', place: 'Shrewsbury', area: 'shropshire',
      start: london(now, -1, 9, 30), end: london(now, 3), closed: true, src: 'Severn Trent Water',
      g: line([[-2.74951, 52.70721], [-2.74802, 52.70691], [-2.74646, 52.70652]]),
      d: { status: 'in_progress', works: 'Utility asset works', dateOnly: 'e', wc: 'standard', ha: 'Shropshire Council', fw: 'route', loc: ['carriageway'], ttro: true, ts: true, usrn: '3245117' },
      upd: london(now, -1, 9, 37),
    }),
    permit({
      ref: 'CG012-5510234-01', sub: 'convoy_workings', cat: 'werk', sev: 2, imp: 'hinder', street: 'Smithfield Road', place: 'Shrewsbury', area: 'shropshire',
      start: london(now, -2, 19, 0), end: london(now, 2, 6, 0), src: 'Cadent Gas',
      g: line([[-2.75592, 52.71032], [-2.75341, 52.70921], [-2.75108, 52.70822]]),
      d: { status: 'in_progress', works: 'Utility asset works', wc: 'major', ha: 'Shropshire Council', loc: ['carriageway'], ts: true, usrn: '3245402' },
      upd: london(now, -2, 19, 8),
    }),
    permit({
      ref: 'OR005-2213345-01', sub: 'priority_working', cat: 'werk', sev: 1, imp: 'hinder', street: 'Corve Street', place: 'Ludlow', area: 'shropshire',
      start: london(now, -1, 7, 30), end: london(now, 1), src: 'Openreach',
      g: line([[-2.71891, 52.37201], [-2.71812, 52.37012], [-2.71741, 52.36842]]),
      d: { status: 'in_progress', works: 'Utility asset works', dateOnly: 'e', wc: 'minor', ha: 'Shropshire Council', loc: ['footway', 'carriageway'], usrn: '3245889' },
      upd: london(now, -1, 7, 33),
    }),
    permit({
      ref: 'TW001-6612045-01', sub: 'lane_closure', cat: 'werk', sev: 2, imp: 'hinder', street: 'Strand', area: 'westminster',
      start: london(now, -8, 9, 30), end: london(now, 12, 17, 0), src: 'Thames Water',
      g: line([[-0.12411, 51.50912], [-0.12102, 51.51021], [-0.11812, 51.51121]]),
      d: { status: 'in_progress', works: 'Utility asset works', wc: 'major', ha: 'Westminster City Council', loc: ['carriageway'], ts: true, usrn: '8400412' },
      upd: london(now, -8, 9, 41),
    }),
    permit({
      ref: 'UK090-1102938-04', sub: 'contra_flow', cat: 'werk', sev: 2, imp: 'hinder', street: 'Baker Street', area: 'westminster',
      start: london(now, -3, 20, 0), end: london(now, 4), src: 'UK Power Networks',
      g: line([[-0.15781, 51.52011], [-0.15702, 51.51812], [-0.15621, 51.51598]]),
      d: { status: 'in_progress', works: 'Utility repair and maintenance works', dateOnly: 'e', wc: 'standard', ha: 'Westminster City Council', loc: ['carriageway'], ts: true, usrn: '8400977' },
      upd: london(now, -3, 20, 2),
    }),
    permit({
      ref: 'AW050-8823401-02', sub: 'road_closure', cat: 'afsluiting', sev: 1, imp: 'onbekend', street: 'Prince of Wales Road', place: 'Norwich', area: 'norfolk',
      start: london(now, -12, 8, 15), src: 'Anglian Water',
      g: line([[1.30012, 52.62912], [1.30402, 52.62802], [1.30804, 52.62711]]),
      d: { status: 'in_progress', works: 'Utility asset works', dateOnly: 'e', overrun: true, due: london(now, -5), wc: 'standard', ha: 'Norfolk County Council', fw: 'route', loc: ['carriageway'], ttro: true, usrn: '26001174' },
      upd: london(now, -12, 8, 20),
    }),
    permit({
      ref: 'CG012-5510987-01', sub: 'give_and_take', cat: 'werk', sev: 1, imp: 'hinder', street: 'Gaywood Road', place: 'Kings Lynn', area: 'norfolk',
      start: london(now, -1, 10, 5), end: london(now, 5), src: 'Cadent Gas',
      g: line([[0.40912, 52.75712], [0.41602, 52.75805], [0.42301, 52.75898]]),
      d: { status: 'in_progress', works: 'New service connection', dateOnly: 'e', wc: 'standard', ha: 'Norfolk County Council', fw: 'walkway', loc: ['footway'], usrn: '26004402' },
      upd: london(now, -1, 10, 12),
    }),
    permit({
      ref: 'NC001-0099312-01', sub: 'temp_obstruction_15_minute_delay', cat: 'werk', sev: 1, imp: 'hinder', street: 'A140 Cromer Road', road: 'A140', place: 'Norwich', area: 'norfolk',
      start: now - 3 * HOUR, end: now + 5 * HOUR, src: 'Norfolk County Council',
      g: line([[1.27512, 52.65602], [1.27701, 52.66302], [1.27902, 52.67012]]),
      d: { status: 'in_progress', works: 'Highway repair and maintenance works', wc: 'immediate_urgent', ha: 'Norfolk County Council', loc: ['carriageway'], usrn: '26000318' },
      upd: now - 3 * HOUR + 4 * MIN,
    }),
  ];
}

/** Street Manager permits granted for works that start within the horizon (werk-gepland). */
function streetManagerPlanned(now) {
  return [
    permit({
      ref: 'TW001-6619999-01', sub: 'road_closure', cat: 'afsluiting', sev: 3, imp: 'dicht', street: 'Oxford Street', area: 'westminster',
      start: london(now, 0, 20, 0), end: london(now, 1, 6, 0), closed: true, src: 'Thames Water',
      g: line([[-0.15091, 51.51401], [-0.14512, 51.51512], [-0.13902, 51.51601]]),
      d: { status: 'planned', works: 'Utility asset works', wc: 'minor', ha: 'Westminster City Council', fw: 'route', loc: ['carriageway'], ttro: true, ts: true, usrn: '8400233' },
      upd: london(now, -4, 11, 2),
    }),
    permit({
      ref: 'KS010-0047555-01', sub: 'road_closure', cat: 'afsluiting', sev: 3, imp: 'dicht', street: 'Week Street', place: 'Maidstone', area: 'kent',
      start: london(now, 3, 9, 30), end: london(now, 3, 15, 30), closed: true, src: 'Southern Water',
      g: line([[0.52241, 51.27512], [0.52194, 51.27768], [0.52158, 51.27996]]),
      d: { status: 'planned', works: 'Utility asset works', wc: 'minor', ha: 'Kent County Council', loc: ['carriageway'], ttro: true, usrn: '22500771' },
      upd: london(now, -6, 14, 18),
    }),
    permit({
      ref: 'ST045-3320999-01', sub: 'road_closure', cat: 'afsluiting', sev: 3, imp: 'dicht', street: 'Frankwell', place: 'Shrewsbury', area: 'shropshire',
      start: weekendDay(now, 6, 8), end: weekendDay(now, 0, 18), closed: true, src: 'Severn Trent Water',
      g: line([[-2.76108, 52.71089], [-2.75902, 52.70991], [-2.75712, 52.70912]]),
      d: { status: 'planned', works: 'Utility asset works', wc: 'standard', ha: 'Shropshire Council', fw: 'route', loc: ['carriageway'], ttro: true, usrn: '3245006' },
      upd: london(now, -9, 10, 45),
    }),
    permit({
      ref: 'YW001-7735555-02', sub: 'two_way_signals', cat: 'werk', sev: 2, imp: 'hinder', street: 'Otley Road', place: 'Leeds', area: 'leeds',
      start: london(now, 6, 9, 30), end: london(now, 10), src: 'Yorkshire Water',
      g: line([[-1.57812, 53.82602], [-1.58603, 53.83311], [-1.59402, 53.84012]]),
      d: { status: 'planned', works: 'Utility asset works', dateOnly: 'e', wc: 'standard', ha: 'Leeds City Council', loc: ['carriageway'], usrn: '47203540' },
      upd: london(now, -2, 16, 3),
    }),
    permit({
      ref: 'UK020-1190001-01', sub: 'multi_way_signals', cat: 'werk', sev: 2, imp: 'hinder', street: 'St Dunstans Street', place: 'Canterbury', area: 'kent',
      start: london(now, 10), end: london(now, 15), src: 'UK Power Networks',
      g: line([[1.07258, 51.28304], [1.07512, 51.28202], [1.07761, 51.28107]]),
      d: { status: 'planned', works: 'Utility asset works', dateOnly: 'se', wc: 'major', ha: 'Kent County Council', loc: ['carriageway'], usrn: '22506630' },
      upd: london(now, -12, 9, 0),
    }),
    permit({
      ref: 'AW050-8829001-01', sub: 'lane_closure', cat: 'werk', sev: 2, imp: 'hinder', street: 'Dereham Road', place: 'Norwich', area: 'norfolk',
      start: london(now, 20, 9, 30), end: london(now, 27, 16, 0), src: 'Anglian Water',
      g: line([[1.26012, 52.63801], [1.27002, 52.63612], [1.27912, 52.63412]]),
      d: { status: 'planned', works: 'Utility asset works', wc: 'major', ha: 'Norfolk County Council', loc: ['carriageway'], usrn: '26002096' },
      upd: london(now, -20, 13, 30),
    }),
    permit({
      ref: 'CG012-5511120-01', sub: 'multi_way_signals', cat: 'werk', sev: 2, imp: 'hinder', street: 'Southtown Road', place: 'Great Yarmouth', area: 'norfolk',
      start: london(now, 13, 7, 30), end: london(now, 18), src: 'Cadent Gas',
      g: line([[1.72101, 52.59912], [1.72202, 52.60401]]),
      d: { status: 'planned', works: 'Utility asset works', dateOnly: 'e', wc: 'standard', ha: 'Norfolk County Council', loc: ['carriageway', 'footway'], usrn: '26007712' },
      upd: london(now, -5, 12, 12),
    }),
  ];
}

/** The next Saturday (weekday 6) or the Sunday after it (weekday 0), at `hour` London. */
function weekendDay(now, weekday, hour) {
  const today = new Date(london(now, 0, 12)).getUTCDay();
  const toSaturday = (6 - today + 7) % 7 || 7;
  return london(now, toSaturday + (weekday === 0 ? 1 : 0), hour);
}

/* ----------------------------- National Highways ----------------------------- */

/**
 * A National Highways closure. `periods` holds one block per night; with a single block the
 * item has no `per` and no `periods` (the pipeline writes them only for more than one).
 */
function closure({ event, road, title, sub, cat, sev, imp, area, closed, both, periods, desc, detour, works, g, now }) {
  const roadKey = road.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return {
    id: `NH-${event}-${roadKey}`, cat, sub, sev, title, road, roadType: road.startsWith('M') || road.endsWith('(M)') ? 'M' : 'A', area,
    start: periods[0][0], end: periods[periods.length - 1][1], closed, src: NH, imp, g,
    d: { desc, detour, periods: periods.length > 1 ? periods : undefined, dir: both ? 'both' : undefined, works, ref: event },
    // The feed has no "last changed": the pipeline writes the start of the day of the download.
    upd: london(now, 0),
  };
}

const block = (start, end) => [[start, end]];

function nationalHighwaysActive(now) {
  return [
    closure({
      now, event: '00512001-004', road: 'M25', title: 'M25 clockwise Jct 2 to Jct 3', sub: 'carriagewayClosures', cat: 'afsluiting', sev: 3, imp: 'rijbaan', area: 'kent', closed: true,
      periods: nightlyPeriods(now, -1, 5, 20, 6),
      desc: 'M25 clockwise Jct 2 to Jct 3 carriageway closure for resurfacing. Diversion via A20 and A2.', detour: 'A20 and A2', works: 'Resurfacing',
      g: line([[0.24062, 51.41205], [0.22714, 51.40598], [0.21177, 51.39969], [0.19702, 51.39408], [0.18512, 51.38964]]),
    }),
    closure({
      now, event: '00498765-002', road: 'M20', title: 'M20 coastbound Jct 9', sub: 'exitSlipRoadClosed', cat: 'werk', sev: 2, imp: 'hinder', area: 'kent',
      periods: block(now - 3 * HOUR, london(now, 2, 6)),
      desc: 'M20 coastbound Jct 9 exit slip road closed for drainage works. Diversion via Jct 10 and return.', detour: 'Jct 10 and return', works: 'Drainage',
      g: line([[0.84211, 51.16182], [0.84598, 51.15941], [0.84963, 51.15702]]),
    }),
    closure({
      now, event: '00476512-011', road: 'A2', title: 'A2 both directions Bean to Cobham', sub: 'laneClosures', cat: 'werk', sev: 2, imp: 'hinder', area: 'kent',
      periods: block(london(now, -20, 7), london(now, 40, 6)),
      desc: 'A2 both directions Bean to Cobham 24/7 lane closures and narrow lanes for barrier repairs.', works: 'Barrier repairs',
      g: multiline([
        [[0.28362, 51.42274], [0.31744, 51.41632], [0.35208, 51.40718], [0.38521, 51.39702], [0.40311, 51.39084]],
        [[0.40298, 51.39061], [0.38507, 51.39679], [0.35195, 51.40695], [0.31731, 51.41609], [0.28349, 51.42251]],
      ]),
    }),
    closure({
      now, event: '00380055-003', road: 'A38', title: 'A38 northbound Haldon Hill', sub: 'laneClosures', cat: 'werk', sev: 2, imp: 'hinder', area: 'devon',
      periods: block(london(now, -2, 9), london(now, 5, 18)),
      desc: 'A38 northbound Haldon Hill lane one closed for vegetation clearance.', works: 'Vegetation clearance',
      g: line([[-3.60201, 50.64412], [-3.58912, 50.65102], [-3.57612, 50.65812]]),
    }),
  ];
}

function nationalHighwaysPlanned(now) {
  return [
    closure({
      now, event: '00533410-002', road: 'A14', title: 'A14 both directions Jct 55 to Jct 57', sub: 'roadClosed', cat: 'afsluiting', sev: 4, imp: 'dicht', area: 'suffolk', closed: true, both: true,
      periods: nightlyPeriods(now, 5, 3, 20, 6),
      desc: 'A14 both directions Jct 55 to Jct 57 closed for bridge joint replacement. Diversion via A1214 and A12.', detour: 'A1214 and A12', works: 'Construction - Bridge/Structure',
      g: multiline([
        [[1.11891, 52.03812], [1.15302, 52.02911], [1.18804, 52.02402], [1.22161, 52.02812]],
        [[1.22149, 52.02789], [1.18791, 52.02379], [1.15289, 52.02888], [1.11878, 52.03789]],
      ]),
    }),
    closure({
      now, event: '00533411-001', road: 'A14', title: 'A14 westbound Jct 55', sub: 'entrySlipRoadClosed', cat: 'werk', sev: 2, imp: 'hinder', area: 'suffolk',
      periods: block(london(now, 8, 20), london(now, 9, 6)),
      desc: 'A14 westbound Jct 55 entry slip road closed for resurfacing. Diversion via Jct 56 and return.', detour: 'Jct 56 and return', works: 'Resurfacing',
      g: line([[1.12012, 52.04012], [1.11712, 52.03912]]),
    }),
    closure({
      now, event: '00532305-001', road: 'A38', title: 'A38 eastbound Lee Mill', sub: 'exitSlipRoadClosed', cat: 'werk', sev: 2, imp: 'hinder', area: 'devon',
      periods: nightlyPeriods(now, 12, 4, 20, 6),
      desc: 'A38 eastbound Lee Mill exit slip road closed for BT works. Diversion via A38 eastbound to Ivybridge junction and return to exit', detour: 'A38 eastbound to Ivybridge junction and return to exit', works: 'SU Works',
      g: line([[-3.98912, 50.38312], [-3.98401, 50.38512], [-3.97902, 50.38701]]),
    }),
    closure({
      now, event: '00544120-003', road: 'A1(M)', title: 'A1(M) northbound Jct 61 to Jct 62', sub: 'carriagewayClosures', cat: 'afsluiting', sev: 3, imp: 'rijbaan', area: 'durham', closed: true,
      periods: nightlyPeriods(now, 2, 2, 21, 6),
      desc: 'A1(M) northbound Jct 61 to Jct 62 carriageway closure for surveys. Diversion via A177 and A167.', detour: 'A177 and A167', works: 'Surveys',
      g: line([[-1.52261, 54.72902], [-1.52512, 54.74501], [-1.52801, 54.76012], [-1.53131, 54.77541]]),
    }),
    closure({
      now, event: '00501234-008', road: 'M4', title: 'M4 westbound Jct 21 to Jct 23', sub: 'carriagewayClosures', cat: 'afsluiting', sev: 3, imp: 'rijbaan', area: undefined, closed: true,
      periods: block(london(now, 4, 22), london(now, 5, 5)),
      desc: 'M4 westbound Jct 21 to Jct 23 carriageway closure for bridge inspection. Diversion via M48 Severn Bridge.', detour: 'M48 Severn Bridge', works: 'Inspection',
      g: line([[-2.65212, 51.57702], [-2.67401, 51.57512], [-2.69601, 51.57203], [-2.71812, 51.56912]]),
    }),
    closure({
      now, event: '00512077-001', road: 'M25', title: 'M25 anticlockwise Jct 5 to Jct 4', sub: 'carriagewayClosures', cat: 'afsluiting', sev: 3, imp: 'rijbaan', area: 'kent', closed: true,
      periods: block(weekendFriday(now, 21), weekendFriday(now, 5, 3)),
      desc: 'M25 anticlockwise Jct 5 to Jct 4 weekend carriageway closure for bridge demolition. Diversion via A21 and A25.', detour: 'A21 and A25', works: 'Construction - Bridge/Structure',
      g: line([[0.12812, 51.29954], [0.13022, 51.31012], [0.13408, 51.32234], [0.13862, 51.33881]]),
    }),
  ];
}

/** The next Friday at `hour` London, or `plusDays` after it (a weekend closure ends on Monday). */
function weekendFriday(now, hour, plusDays = 0) {
  const today = new Date(london(now, 0, 12)).getUTCDay();
  const toFriday = (5 - today + 7) % 7 || 7;
  return london(now, toFriday + plusDays, hour);
}

/* ------------------------------------ TfL ------------------------------------ */

function disruption({ id, cat, sub, sev, imp, street, road, area, start, end, closed, both, desc, gevolg, works, g, upd }) {
  return {
    id: `TIMS-${id}`, cat, sub, sev, title: `${street}, ${AREAS[area].name}`, road, roadType: road ? 'A' : undefined, area,
    start, end, closed, src: TFL, imp, g,
    d: { desc, gevolg, street, dir: both ? 'both' : undefined, works, ref: `TIMS-${id}` },
    upd,
  };
}

function tflActive(now) {
  return [
    disruption({
      id: '241002', cat: 'afsluiting', sub: 'carriagewayClosures', sev: 3, imp: 'rijbaan', street: 'Victoria Embankment', road: 'A3211', area: 'westminster', closed: true,
      start: london(now, -12, 7), end: london(now, 18, 19),
      desc: 'A3211 Victoria Embankment (Eastbound) at the junction of Horse Guards Avenue - Road closed to facilitate Thames Water works.',
      gevolg: 'Use an alternative route. Delays are possible on diversion.', works: 'Utility works',
      g: line([[-0.12312, 51.50608], [-0.12211, 51.50421], [-0.12198, 51.50238]]), upd: now - DAY,
    }),
    disruption({
      id: '241120', cat: 'evenement', sub: 'roadClosed', sev: 3, imp: 'dicht', street: 'Whitehall', road: 'A3212', area: 'westminster', closed: true, both: true,
      start: now - 2 * HOUR, end: now + 6 * HOUR,
      desc: 'A3212 Whitehall (Both directions) between Trafalgar Square and Parliament Square - Road closed for a ceremonial event.',
      gevolg: 'Use an alternative route.', works: 'Special event',
      g: line([[-0.12601, 51.50441], [-0.12612, 51.50301], [-0.12631, 51.50158]]), upd: now - 3 * HOUR,
    }),
    disruption({
      id: '241215', cat: 'werk', sev: 1, imp: 'geen', street: 'Edgware Road', road: 'A5', area: 'westminster',
      start: london(now, -4, 9), end: london(now, 10, 17),
      desc: 'A5 Edgware Road (Both directions) at the junction of Praed Street - Footway works, the carriageway is not affected.',
      works: 'Borough works',
      g: line([[-0.17012, 51.51752], [-0.17211, 51.51902], [-0.17401, 51.52051]]), upd: now - 2 * DAY,
    }),
    disruption({
      id: '240877', cat: 'werk', sub: 'laneClosures', sev: 2, imp: 'hinder', street: 'Old Kent Road', road: 'A2', area: 'southwark',
      start: london(now, -5, 9, 30), end: london(now, 9, 17),
      desc: 'A2 Old Kent Road (Eastbound) at the junction of Devon Street - Lane one (of two) is closed due to Thames Water works.',
      gevolg: 'Delays are possible.', works: 'Utility works',
      g: line([[-0.08398, 51.49301], [-0.07912, 51.49012], [-0.07401, 51.48712]]), upd: now - 5 * HOUR,
    }),
  ];
}

/** TfL incidents: live.geojson. An incident has no end; it leaves the feed when it is cleared. */
export function liveItems(now) {
  return [
    disruption({
      id: '241388', cat: 'incident', sub: 'laneClosures', sev: 2, imp: 'hinder', street: 'Park Lane', road: 'A4202', area: 'westminster',
      start: now - 35 * MIN,
      desc: 'A4202 Park Lane (Northbound) at the junction of Upper Brook Street - Lane one (of three) is closed due to a collision.',
      gevolg: 'Traffic is slow in the area.', works: 'Vehicle collision',
      g: point(-0.15421, 51.51001), upd: now - 10 * MIN,
    }),
    disruption({
      id: '241391', cat: 'incident', sev: 4, imp: 'hinder', street: 'Marylebone Road', road: 'A501', area: 'westminster',
      start: now - 15 * MIN,
      desc: 'A501 Marylebone Road (Westbound) at the junction of Baker Street - Road restricted due to a broken down vehicle.',
      gevolg: 'Use caution on approach.', works: 'Vehicle breakdown',
      g: point(-0.15701, 51.52251), upd: now - 4 * MIN,
    }),
  ];
}

/* ---------------------------------- exports ---------------------------------- */

/** Items in force now: werk-actueel.geojson. */
export function activeItems(now) {
  return [...streetManagerActive(now), ...nationalHighwaysActive(now), ...tflActive(now)];
}

/** Items that start within the horizon: werk-gepland.geojson. */
export function plannedItems(now) {
  return [...streetManagerPlanned(now), ...nationalHighwaysPlanned(now)];
}

/**
 * Minor works (tier 2) per area slug: `[street, place, type, promoter, start, end, active]`.
 * Westminster rows have no place, one row has no end. Areas with items but no rows get an empty
 * file, as the pipeline writes one for every area.
 */
export function minorRows(now) {
  const row = (street, place, type, promoter, start, end, active) => [street, place, type, promoter, start, end, active];
  return {
    kent: [
      row('Bower Mount Road', 'Maidstone', 'some_carriageway_incursion', 'UK Power Networks', london(now, -2, 8), london(now, 2), 1),
      row('Station Road', 'Ashford', 'no_carriageway_incursion', 'Openreach', london(now, 4, 9), london(now, 6), 0),
    ],
    leeds: [
      row('Harrogate Road', 'Leeds', 'no_carriageway_incursion', 'Yorkshire Water', london(now, -1, 7, 30), null, 1),
      row('Bradford Road', 'Otley', 'some_carriageway_incursion', 'Northern Gas Networks', london(now, -3, 9), london(now, 1), 1),
    ],
    shropshire: [
      row('Castle Street', 'Shrewsbury', 'some_carriageway_incursion', 'Severn Trent Water', london(now, -1, 9), london(now, 3), 1),
    ],
    westminster: [
      row('Marylebone High Street', null, 'no_carriageway_incursion', 'Thames Water', london(now, -2, 9), london(now, 5), 1),
      row('Wigmore Street', null, 'some_carriageway_incursion', 'UK Power Networks', london(now, 2, 9, 30), london(now, 4), 0),
    ],
    norfolk: [
      row('Unthank Road', 'Norwich', 'some_carriageway_incursion', 'Anglian Water', london(now, -4, 8), london(now, 1), 1),
    ],
  };
}

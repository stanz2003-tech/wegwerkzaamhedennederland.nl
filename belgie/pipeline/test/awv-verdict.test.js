import assert from 'node:assert/strict';
import { test } from 'node:test';
import { brusselsLocalIso, brusselsLocalToMs } from '../src/awv/time.js';
import { EXCLUDED_STATUSES, parseInnametypes, parseMitigation, statusDecision, STATUS_DECISIONS, verdictOfInname } from '../src/awv/verdict.js';

const utc = (value) => new Date(brusselsLocalToMs(value)).toISOString();

// ---- time ----

test('winter time is UTC+1, summer time UTC+2', () => {
  assert.equal(utc('2026-11-29T00:00:00'), '2026-11-28T23:00:00.000Z');
  assert.equal(utc('2026-07-01T08:30:00'), '2026-07-01T06:30:00.000Z');
  assert.equal(utc('2026-12-18T23:59'), '2026-12-18T22:59:00.000Z');
  assert.equal(utc('2026-12-18 23:59:30.250'), '2026-12-18T22:59:30.000Z');
});

test('around the start of summer time (29 March 2026) the missing hour moves one hour on', () => {
  assert.equal(utc('2026-03-29T01:59:59'), '2026-03-29T00:59:59.000Z');
  assert.equal(utc('2026-03-29T02:30:00'), '2026-03-29T01:30:00.000Z');
  assert.equal(utc('2026-03-29T03:00:00'), '2026-03-29T01:00:00.000Z');
});

test('around the end of summer time (25 October 2026) the double hour is read as winter time', () => {
  assert.equal(utc('2026-10-25T01:59:59'), '2026-10-24T23:59:59.000Z');
  assert.equal(utc('2026-10-25T02:30:00'), '2026-10-25T01:30:00.000Z');
  assert.equal(utc('2026-10-25T03:00:00'), '2026-10-25T02:00:00.000Z');
});

test('a value with a zone is taken as it is; what is not a date and time gives undefined', () => {
  assert.equal(utc('2026-07-01T08:30:00Z'), '2026-07-01T08:30:00.000Z');
  assert.equal(utc('2026-07-01T08:30:00+02:00'), '2026-07-01T06:30:00.000Z');
  for (const bad of [undefined, null, 20261129, '', 'morgen', '2026-11-29', '2026-02-31T00:00:00', '2026-13-01T00:00:00', '2026-11-29T24:00:00', '2026-11-29T10:61:00', 'x+01:00']) {
    assert.equal(brusselsLocalToMs(bad), undefined, String(bad));
  }
});

test('brusselsLocalIso writes the Belgian wall clock and is the inverse of brusselsLocalToMs', () => {
  assert.equal(brusselsLocalIso(Date.parse('2026-12-08T22:35:41.446Z')), '2026-12-08T23:35:41');
  assert.equal(brusselsLocalIso(Date.parse('2026-07-01T22:30:00Z')), '2026-07-02T00:30:00');
  assert.equal(brusselsLocalToMs(brusselsLocalIso(1_800_000_000_000)), 1_800_000_000_000);
});

// ---- status ----

/** Every status in the layer on 2026-12-08, with the decision. */
const STATUSES = [
  ['InUitvoering', 'keep'],
  ['ConcreetVoorUitvoering', 'keep'],
  ['ConcreetGepland', 'keep'],
  ['Geannuleerd', 'skip'],
  ['NietConcreetGepland', 'skip'],
  ['Uitgevoerd', 'skip'],
  ['InOpmaak', 'skip'],
];

for (const [status, decision] of STATUSES) {
  test(`status ${status} is ${decision === 'keep' ? 'published' : 'never published'}`, () => {
    assert.equal(statusDecision(status), decision);
  });
}

test('the status table holds exactly the seven known statuses; anything else is unknown', () => {
  assert.deepEqual(Object.keys(STATUS_DECISIONS).sort(), STATUSES.map(([s]) => s).sort());
  assert.deepEqual([...EXCLUDED_STATUSES].sort(), ['Geannuleerd', 'InOpmaak', 'NietConcreetGepland', 'Uitgevoerd']);
  for (const odd of ['Gepland', 'inuitvoering', '', null, undefined, 3, 'constructor', 'toString']) assert.equal(statusDecision(odd), 'unknown', String(odd));
});

// ---- Innametypes ----

test('Innametypes are split into the carriageway, lanes, and what lies beside them', () => {
  assert.deepEqual(parseInnametypes('Rijstrook 2,1;Mobiele werf;Pechstrook;Middenberm'), { full: false, lanes: [1, 2], mobile: true, cyclePath: false, busLane: false, offCarriageway: true, unknown: [] });
  assert.deepEqual(parseInnametypes('Rijstrook 3;Rijstrook 3,1').lanes, [1, 3]);
  assert.deepEqual(parseInnametypes(' Volledige rijbaan ; ').full, true);
  assert.deepEqual(parseInnametypes(null), { full: false, lanes: [], mobile: false, cyclePath: false, busLane: false, offCarriageway: false, unknown: [] });
  assert.deepEqual(parseInnametypes('Rijstrook links;Tunnelbuis').unknown, ['Rijstrook links', 'Tunnelbuis']);
});

/** Every part that occurred on 2026-12-08, alone, with the verdict; [Innametypes, imp, sub, extra]. */
const PART_VERDICTS = [
  ['Volledige rijbaan', 'rijbaan', 'carriagewayClosures', { closed: true }],
  ['Rijstrook 1', 'hinder', 'laneClosures', { lc: 1 }],
  ['Rijstrook 2', 'hinder', 'laneClosures', { lc: 1 }],
  ['Rijstrook 2,1', 'hinder', 'laneClosures', { lc: 2 }],
  ['Rijstrook 3,2', 'hinder', 'laneClosures', { lc: 2 }],
  ['Rijstrook 3,2,1', 'hinder', 'laneClosures', { lc: 3 }],
  ['Rijstrook 4,3,2,1', 'hinder', 'laneClosures', { lc: 4 }],
  ['Rijstrook 5', 'hinder', 'laneClosures', { lc: 1 }],
  ['Busbaan', 'hinder', 'laneClosures', { veh: ['bus'] }],
  ['Fietspad', 'hinder', 'cyclePathWorks', { veh: ['bicycle'] }],
  ['Mobiele werf', 'hinder', 'mobileRoadworks', {}],
  ['Pechstrook', 'geen', 'roadsideWork', {}],
  ['Zijberm', 'geen', 'roadsideWork', {}],
  ['Middenberm', 'geen', 'roadsideWork', {}],
  ['Tussenberm', 'geen', 'roadsideWork', {}],
  ['Voetpad', 'geen', 'roadsideWork', {}],
  ['Parkeerstrook', 'geen', 'roadsideWork', {}],
  ['Halte openbaar vervoer', 'geen', 'roadsideWork', {}],
];

for (const [innametypes, imp, sub, extra] of PART_VERDICTS) {
  test(`Innametype "${innametypes}" alone is ${imp} (${sub})`, () => {
    assert.deepEqual(verdictOfInname(innametypes, null), { imp, sub, closed: false, open: undefined, unknown: [], ...extra });
  });
}

test('combinations: the heaviest part decides, the lanes are counted once', () => {
  const v = (types, measures = null) => verdictOfInname(types, measures);

  assert.deepEqual([v('Rijstrook 1;Mobiele werf;Pechstrook').imp, v('Rijstrook 1;Mobiele werf;Pechstrook').lc], ['hinder', 1]);
  assert.deepEqual([v('Rijstrook 2,1;Pechstrook;Middenberm').lc, v('Rijstrook 1;Rijstrook 2,1').lc], [2, 2]);
  assert.deepEqual([v('Pechstrook;Zijberm').imp, v('Mobiele werf;Zijberm').imp, v('Mobiele werf;Zijberm').sub], ['geen', 'geen', 'mobileRoadworks']);
  assert.deepEqual([v('Rijstrook 1;Fietspad').veh, v('Rijstrook 1;Busbaan').veh, v('Rijstrook 1;Busbaan').lc], [undefined, undefined, 1]);
  assert.deepEqual([v('Fietspad;Voetpad').imp, v('Fietspad;Voetpad').veh], ['hinder', ['bicycle']]);
  assert.deepEqual([v('Volledige rijbaan;Rijstrook 1').imp, v('Volledige rijbaan;Rijstrook 1').closed], ['rijbaan', true]);
});

test('no Innametypes at all is "onbekend", never "geen"', () => {
  assert.deepEqual(verdictOfInname(null, null), { imp: 'onbekend', sub: 'maintenanceWork', closed: false, open: undefined, unknown: [] });
  assert.equal(verdictOfInname('', undefined).imp, 'onbekend');
});

test('an Innametype without a row is reported and does not decide', () => {
  assert.deepEqual(verdictOfInname('Tunnelbuis', null), { imp: 'onbekend', sub: 'maintenanceWork', closed: false, open: undefined, unknown: ['Innametype:Tunnelbuis'] });
  assert.deepEqual(verdictOfInname('Tunnelbuis;Rijstrook 1', null).unknown, ['Innametype:Tunnelbuis']);
  assert.equal(verdictOfInname('Tunnelbuis;Rijstrook 1', null).imp, 'hinder');
});

// ---- Milderende maatregelen ----

test('mitigating measures are read: lanes open, narrowed, speed, lights, detours and who they are for', () => {
  const m = parseMitigation('Doorgang: 1 rijstroken versmald;Omleidingen: <3,5t, >3,5t (2), >7,5t (2), fietsers, voetgangers;Snelheidsbeperking;Verkeerslichten: tijdelijke lichten;Handelaars bereikbaar');

  assert.deepEqual(m, {
    open: 1,
    narrowed: true,
    speed: true,
    lights: true,
    alternating: false,
    bypass: false,
    detourFor: ['<3,5t', '>3,5t', '>7,5t', 'fietsers', 'voetgangers'],
    motorDetour: true,
    parts: ['Doorgang: 1 rijstroken versmald', 'Snelheidsbeperking', 'Verkeerslichten: tijdelijke lichten', 'Handelaars bereikbaar'],
    unknown: [],
  });
  assert.deepEqual(parseMitigation('Omleidingen: alle (3)').detourFor, ['alle']);
  assert.equal(parseMitigation('Omleidingen: fietsers (2), voetgangers').motorDetour, false);
  assert.equal(parseMitigation('Doorgang: 3 rijstroken;Doorgang: 2 rijstroken').open, 2);
  assert.deepEqual(parseMitigation(null), { narrowed: false, speed: false, lights: false, alternating: false, bypass: false, detourFor: [], motorDetour: false, parts: [], unknown: [] });
});

test('every measure of 2026-12-08 has a row; a new one is reported with its numbers masked', () => {
  const known = [
    'Doorgang: 2 rijstroken',
    'Snelheidsbeperking',
    'Handelaars bereikbaar',
    'Doorgang: 1 rijstroken versmald',
    'fietsers en voetgangers hebben doorgang',
    'Verkeerslichten: tijdelijke lichten',
    'Kruispunten maximaal bereikbaar',
    'Plaatselijk verkeer toegelaten',
    'Omleidingen: alle',
    'Alternerend verkeer via borden',
    'Doorsteek',
    'fietsers op de rijweg',
    'Tijdelijke bypass: 2 rijstroken',
    'voetgangers op de rijbaan, fietsers op de rijweg, fietsers en voetgangers hebben doorgang',
    'voetgangers op de rijbaan',
    'Verkeerslichten: aanpassing cyclus',
  ];

  assert.deepEqual(parseMitigation(known.join(';')).unknown, []);
  assert.deepEqual(verdictOfInname('Rijstrook 1', 'Pendelbus om de 15 minuten;Doorsteek').unknown, ['Maatregel:Pendelbus om de N minuten']);
});

test('"Volledige rijbaan" with lanes that stay open is hindrance, not a closed carriageway', () => {
  assert.deepEqual(verdictOfInname('Volledige rijbaan', 'Doorgang: 1 rijstroken;Snelheidsbeperking;Doorsteek'), { imp: 'hinder', sub: 'lanesDeviated', closed: false, open: 1, unknown: [] });
  assert.equal(verdictOfInname('Volledige rijbaan', 'Omleidingen: alle;Plaatselijk verkeer toegelaten').imp, 'rijbaan');
  assert.equal(verdictOfInname('Volledige rijbaan', 'Doorgang: 0 rijstroken').imp, 'rijbaan');
});

test('a measure every driver meets makes hindrance of "geen" and "onbekend"', () => {
  const v = (types, measures) => [verdictOfInname(types, measures).imp, verdictOfInname(types, measures).sub];

  assert.deepEqual(v('Pechstrook;Zijberm', 'Snelheidsbeperking'), ['hinder', 'speedRestrictionInOperation']);
  assert.deepEqual(v(null, 'Verkeerslichten: tijdelijke lichten'), ['hinder', 'temporaryTrafficLights']);
  assert.deepEqual(v('Zijberm', 'Alternerend verkeer via borden;Snelheidsbeperking'), ['hinder', 'singleAlternateLineTraffic']);
  assert.deepEqual(v('Mobiele werf;Zijberm', 'Doorgang: 1 rijstroken versmald'), ['hinder', 'narrowLanes']);
  assert.deepEqual(v('Zijberm', 'Tijdelijke bypass: 2 rijstroken'), ['hinder', 'narrowLanes']);
  assert.deepEqual(v('Pechstrook', 'Omleidingen: >3,5t (2), >7,5t (2)'), ['hinder', 'followDiversionSigns']);
});

test('measures that only keep things reachable change nothing: the hard shoulder stays "geen"', () => {
  assert.deepEqual(verdictOfInname('Pechstrook;Zijberm', 'Doorgang: 3 rijstroken;Handelaars bereikbaar;Omleidingen: fietsers'), { imp: 'geen', sub: 'roadsideWork', closed: false, open: 3, unknown: [] });
  assert.equal(verdictOfInname(null, 'Plaatselijk verkeer toegelaten;Kruispunten maximaal bereikbaar').imp, 'onbekend');
});

test('hindrance for cyclists or buses only becomes hindrance for everyone when a measure applies to all', () => {
  assert.deepEqual(verdictOfInname('Fietspad', 'Doorgang: 1 rijstroken;fietsers op de rijweg'), { imp: 'hinder', sub: 'cyclePathWorks', closed: false, veh: ['bicycle'], open: 1, unknown: [] });
  assert.deepEqual(verdictOfInname('Fietspad', 'Snelheidsbeperking'), { imp: 'hinder', sub: 'speedRestrictionInOperation', closed: false, open: undefined, unknown: [] });
});

test('lane closures keep their own sub type and count next to a speed limit', () => {
  assert.deepEqual(verdictOfInname('Rijstrook 2,1;Mobiele werf', 'Doorgang: 1 rijstroken;Snelheidsbeperking'), { imp: 'hinder', sub: 'laneClosures', closed: false, lc: 2, open: 1, unknown: [] });
});

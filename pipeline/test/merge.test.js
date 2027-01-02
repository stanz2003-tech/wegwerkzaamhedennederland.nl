import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clean, mergeSituation } from '../src/merge.js';
import { parseFixture } from './helpers.js';

test('RWS planning: parent supplies period/source/status, children supply lanes/speed', async () => {
  const m = mergeSituation(await parseFixture('rws_plan.xml'));
  assert.equal(m.mainType, 'MaintenanceWorks');
  assert.equal(m.start, '2026-08-28T09:05:31Z');
  assert.equal(m.end, '2026-09-18T14:00:00Z');
  assert.equal(m.src, 'NN-W [RWS Noord-Nederland District West]');
  assert.equal(m.status, 'running');
  assert.equal(m.prob, 'certain');
  assert.equal(m.works, 'resurfacingWork');
  assert.deepEqual(m.lanes, { closed: 0, open: 1, total: 1 });
  assert.equal(m.speed, 30);
  assert.equal(m.delay, 'upToTenMinutes');
  assert.equal(m.delaySec, 300);
  assert.equal(m.queueM, undefined);
  assert.deepEqual(m.alertC, { p: '10139', s: '10139', dir: 'negative', pOff: 100, sOff: 100 });
  assert.equal(m.periods, undefined);
  assert.equal(m.comment, undefined);
  assert.equal(m.upd, '2026-08-28T09:05:35Z');
  assert.ok(m.locations.length >= 2);
  assert.equal(m.locations[0].kind, 'line');
  // what the impact verdict reads: every record, reduced, in record order, without locations
  assert.deepEqual(m.measures, [
    { type: 'MaintenanceWorks' },
    { type: 'SpeedManagement', speedType: 'speedRestrictionInOperation', speed: 30 },
    { type: 'RoadOrCarriagewayOrLaneManagement', lane: 'laneClosures', lanesRestricted: 0 },
    { type: 'RoadOrCarriagewayOrLaneManagement', lane: 'lanesDeviated' },
  ]);
  assert.equal(m.detourRoutes, undefined);
});

test('Melvin: warning comment → title input, other comments → desc, urls, detours, hindrance', async () => {
  const m = mergeSituation(await parseFixture('melvin_multi.xml'));
  assert.equal(m.comment, 'Weg dicht in een richting');
  assert.equal(m.desc, 'Contactinformatie: Jan Jansen, Voorbeeld Infra BV, jan.jansen@example.nl');
  assert.equal(m.causeDesc, 'Asfalteringswerkzaamheden, , PCMN-Z');
  assert.equal(m.hind, 'C');
  assert.equal(m.status, 'published');
  assert.equal(m.url, 'https://melvin.ndw.nu/attachment/0f1b1f15-b435-4955-a4a2-08768810c47d');
  assert.equal(m.detour, 'Omleiding 1\nOmleiding 2');
  assert.equal(m.works, 'resurfacingWork');
  // raw pass-through of sit:roadOrJunctionNumber; roads.js decides whether it is a usable road number
  assert.equal(m.roadNr, '002 Rijksweg 2');
  assert.ok(!JSON.stringify(m).includes('internalNote'));
  // rerouting record locations are not part of the item geometry
  assert.ok(m.locations.every((l) => l.kind !== 'alertc' || l.alertC));
});

test('single period equal to the overall window is dropped; distinct periods kept sorted', async () => {
  const and01 = mergeSituation(await parseFixture('and01.xml'));
  assert.equal(and01.periods, undefined);
  assert.equal(and01.comment?.startsWith('Vanuit het Raamcontract'), true);
  assert.equal(and01.desc, undefined);
  assert.equal(and01.speed, 30);
  assert.equal(and01.hind, 'E');
  assert.equal(and01.works, 'installationWork');
  const s = {
    id: 'P',
    recs: [
      {
        id: 'P_1',
        type: 'MaintenanceWorks',
        start: '2026-09-01T00:00:00Z',
        end: '2026-09-30T00:00:00Z',
        periods: [
          ['2026-09-20T20:00:00Z', '2026-09-21T05:00:00Z'],
          ['2026-09-10T20:00:00Z', '2026-09-11T05:00:00Z'],
        ],
        locs: [],
      },
    ],
  };
  assert.deepEqual(mergeSituation(s).periods, [
    ['2026-09-10T20:00:00Z', '2026-09-11T05:00:00Z'],
    ['2026-09-20T20:00:00Z', '2026-09-21T05:00:00Z'],
  ]);
});

test('repeated identical validPeriods collapse; two copies of the whole window are no sub-periods', async () => {
  // real Almelo record: the whole window published twice as validPeriod → no periods, so `per` stays off
  const almelo = mergeSituation(await parseFixture('fiets_dicht.xml'));
  assert.equal(almelo.periods, undefined);
  const rec = (periods) => ({ id: 'P', recs: [{ id: 'P_1', type: 'MaintenanceWorks', start: '2026-09-01T00:00:00Z', end: '2026-09-30T00:00:00Z', periods, locs: [] }] });
  const night = ['2026-09-10T20:00:00Z', '2026-09-11T05:00:00Z'];
  assert.deepEqual(mergeSituation(rec([night, night, night])).periods, [night]);
  assert.deepEqual(mergeSituation(rec([night, ['2026-09-10T20:00:00Z', undefined], night])).periods, [night, ['2026-09-10T20:00:00Z', undefined]]);
  assert.equal(mergeSituation(rec([[undefined, '2026-09-11T05:00:00Z']])).periods, undefined);
});

test('an umbrella validPeriod over the whole window does not erase the real blocks', () => {
  // Real shape from the Alexander de Grotelaan in Utrecht (feed of 2026-09-19): the municipality
  // publishes one validPeriod covering the entire window plus the two days it actually works.
  // Sorted first, the umbrella made `coversWholeWindow` report "continuous" and every real block
  // was discarded — the site then reported the street shut from 9 March to 2 October. This
  // silently flattened 101 published measures, 58 of them `dicht`.
  const rec = (periods, start = '2026-09-01T00:00:00Z', end = '2026-09-30T00:00:00Z') => ({
    id: 'P',
    recs: [{ id: 'P_1', type: 'MaintenanceWorks', start, end, periods, locs: [] }],
  });
  const heel = ['2026-09-01T00:00:00Z', '2026-09-30T00:00:00Z'];
  const dagA = ['2026-09-22T05:00:00Z', '2026-09-22T14:00:00Z'];
  const dagB = ['2026-09-24T05:00:00Z', '2026-09-24T14:00:00Z'];

  assert.deepEqual(mergeSituation(rec([heel, dagA, dagB])).periods, [dagA, dagB]);
  // …also when the umbrella is only nearly exact: publishers round to the minute.
  const bijna = ['2026-09-01T00:00:30Z', '2026-09-29T23:59:30Z'];
  assert.deepEqual(mergeSituation(rec([bijna, dagA])).periods, [dagA]);

  // Nothing but umbrellas is still "valid for its whole window", so `per` stays off.
  assert.equal(mergeSituation(rec([heel])).periods, undefined);
  assert.equal(mergeSituation(rec([heel, bijna])).periods, undefined);

  // And real phases that genuinely run back to back are still treated as continuous.
  const fase1 = ['2026-09-01T00:00:00Z', '2026-09-15T00:00:00Z'];
  const fase2 = ['2026-09-15T00:00:00Z', '2026-09-30T00:00:00Z'];
  assert.equal(mergeSituation(rec([fase1, fase2])).periods, undefined);
});

test('back-to-back or overlapping phases that together cover the whole window are no sub-periods either', () => {
  const rec = (periods, start = '2026-09-01T00:00:00Z', end = '2026-09-30T00:00:00Z') => ({ id: 'P', recs: [{ id: 'P_1', type: 'MaintenanceWorks', start, end, periods, locs: [] }] });
  // real Melvin patterns: fase 1 + fase 2 meeting exactly; two overlapping spans; three chained phases
  assert.equal(mergeSituation(rec([['2026-09-01T00:00:00Z', '2026-09-15T00:00:00Z'], ['2026-09-15T00:00:00Z', '2026-09-30T00:00:00Z']])).periods, undefined);
  assert.equal(mergeSituation(rec([['2026-09-01T00:00:00Z', '2026-09-03T00:00:00Z'], ['2026-09-02T00:00:00Z', '2026-09-30T00:00:00Z']])).periods, undefined);
  assert.equal(
    mergeSituation(rec([['2026-09-20T00:00:00Z', '2026-09-30T00:00:00Z'], ['2026-09-01T00:00:00Z', '2026-09-10T00:00:00Z'], ['2026-09-10T00:00:00Z', '2026-09-20T00:00:00Z']])).periods,
    undefined,
  );
  // a one-minute rounding slack is allowed at both ends …
  assert.equal(mergeSituation(rec([['2026-09-01T00:00:30Z', '2026-09-15T00:00:00Z'], ['2026-09-15T00:00:00Z', '2026-09-29T23:59:30Z']])).periods, undefined);
  // … but a real gap or a real margin keeps the phases as periods (sorted)
  const gap = [['2026-09-15T00:00:00Z', '2026-09-30T00:00:00Z'], ['2026-09-01T00:00:00Z', '2026-09-14T00:00:00Z']];
  assert.deepEqual(mergeSituation(rec(gap)).periods, [gap[1], gap[0]]);
  const margin = [['2026-09-01T00:00:00Z', '2026-09-15T00:00:00Z'], ['2026-09-15T00:00:00Z', '2026-09-28T00:00:00Z']];
  assert.deepEqual(mergeSituation(rec(margin)).periods, margin);
  // an open-ended period or an open-ended window never triggers the rule
  const open = [['2026-09-01T00:00:00Z', undefined]];
  assert.deepEqual(mergeSituation(rec(open)).periods, open);
  const noEnd = [['2026-09-01T00:00:00Z', '2026-09-15T00:00:00Z'], ['2026-09-15T00:00:00Z', '2026-09-30T00:00:00Z']];
  const openWindow = { id: 'P', recs: [{ id: 'P_1', type: 'MaintenanceWorks', start: '2026-09-01T00:00:00Z', periods: noEnd, locs: [] }] };
  assert.deepEqual(mergeSituation(openWindow).periods, noEnd);
  // unparseable timestamps fall back to the plain string comparison of the single-period rule
  assert.deepEqual(mergeSituation(rec([['x', 'y'], ['y', 'z']])).periods, [['x', 'y'], ['y', 'z']]);
});

test('files: queue/delay from the AbnormalTraffic record; open end stays open', async () => {
  const m = mergeSituation(await parseFixture('abnormal.xml'));
  assert.equal(m.queueM, 3600);
  assert.equal(m.delaySec, 555);
  assert.equal(m.delay, 'upToTenMinutes');
  assert.equal(m.end, undefined);
  assert.equal(m.alertC?.p, '10572');
});

test('start = min over records, end = max when the main record has an end; vehicles and roadNr from children', () => {
  const s = {
    id: 'S',
    ver: '2026-09-01T00:00:00Z',
    recs: [
      { id: 'S_1', type: 'MaintenanceWorks', start: '2026-09-02T00:00:00Z', end: '2026-09-03T00:00:00Z', src: 'Gemeente X', locs: [] },
      { id: 'S_2', type: 'ReroutingManagement', start: '2026-09-01T00:00:00Z', end: '2026-09-04T00:00:00Z', roadNr: 'N33', vehicles: ['lorry', 'bus'], detour: 'Volg de borden', locs: [] },
      { id: 'S_3', type: 'ReroutingManagement', vehicles: ['bus'], detour: 'Volg de borden', urls: ['https://example.org'], locs: [] },
    ],
  };
  const m = mergeSituation(s);
  assert.equal(m.start, '2026-09-01T00:00:00Z');
  assert.equal(m.end, '2026-09-04T00:00:00Z');
  assert.deepEqual(m.vehicles, ['lorry', 'bus']);
  assert.equal(m.roadNr, 'N33');
  assert.equal(m.detour, 'Volg de borden');
  assert.equal(m.url, 'https://example.org');
  assert.equal(m.src, 'Gemeente X');
  assert.equal(m.lanes, undefined);
  assert.equal(m.works, undefined);
});

test('a situation without records still merges', () => {
  const m = mergeSituation({ id: 'E', recs: [] });
  assert.equal(m.id, 'E');
  assert.equal(m.mainType, 'Unknown');
  assert.deepEqual(m.locations, []);
});

test('clean strips HTML, decodes entities, collapses whitespace, caps description', () => {
  assert.equal(clean('<p>Hallo&nbsp;<b>wereld</b></p><br/>K&amp;L  werk'), 'Hallo wereld\nK&L werk');
  assert.equal(clean('   '), undefined);
  assert.equal(clean(undefined), undefined);
  assert.equal(clean('a\r\n\n\n\nb'), 'a\nb');
  assert.equal(clean('<div>een</div><li>twee</li>'), 'een\ntwee');
  const long = mergeSituation({
    id: 'L',
    recs: [{ id: 'L_1', type: 'MaintenanceWorks', comments: [{ type: 'other', text: 'x'.repeat(3000) }], locs: [] }],
  });
  assert.equal(long.desc?.length, 2000);
  assert.ok(long.desc?.endsWith('…'));
});

test('bare numbered labels ("Omleiding 1", "Beperking 2") are not a description', () => {
  const s = {
    id: 'M',
    recs: [
      { id: 'M_1', type: 'MaintenanceWorks', comments: [{ type: 'warning', text: 'Langdurige afsluiting fietspad Merwedebrug westzijde.' }], locs: [] },
      { id: 'M_2', type: 'ReroutingManagement', comments: [{ type: 'other', text: 'Omleiding 1' }], locs: [] },
      { id: 'M_3', type: 'ReroutingManagement', comments: [{ type: 'other', text: 'Beperking 2' }, { type: 'other', text: 'Omleiding Schelluinen' }], locs: [] },
    ],
  };
  const m = mergeSituation(s);
  assert.equal(m.comment, 'Langdurige afsluiting fietspad Merwedebrug westzijde.');
  assert.equal(m.desc, 'Omleiding Schelluinen');
});

test('measures: a closure record remembers when all its locations lie on a ramp, connector or parallel carriageway', () => {
  const rec = (lane, carriageways, type = 'RoadOrCarriagewayOrLaneManagement') => ({
    id: `r-${lane}-${carriageways.join('-')}`,
    type,
    lane,
    locs: carriageways.map((carriageway) => ({ kind: 'point', point: [5, 52], ...(carriageway ? { carriageway } : {}) })),
  });
  const side = (r) => mergeSituation({ id: 'S', recs: [r] }).measures[0].side;
  assert.deepEqual(side(rec('carriagewayClosures', ['entrySlipRoad', 'entrySlipRoad'])), ['oprit']);
  assert.deepEqual(side(rec('carriagewayClosures', ['exitSlipRoad', 'entrySlipRoad'])), ['oprit', 'afrit']);
  assert.deepEqual(side(rec('carriagewayClosures', ['slipRoads'])), ['oprit', 'afrit']);
  assert.deepEqual(side(rec('roadClosed', ['connectingCarriageway'])), ['verbinding']);
  assert.deepEqual(side(rec('carriagewayClosures', ['parallelCarriageway', 'rightHandParallelCarriageway'])), ['parallel']);
  assert.equal(side(rec('carriagewayClosures', ['parallelCarriageway', undefined])), undefined, 'a location that does not say where it lies may be the road itself');
  // The main carriageway among the locations, an unknown value, or no value at all: the road itself.
  assert.equal(side(rec('carriagewayClosures', ['exitSlipRoad', 'mainCarriageway'])), undefined);
  assert.equal(side(rec('carriagewayClosures', ['serviceRoad'])), undefined);
  assert.equal(side(rec('carriagewayClosures', [undefined])), undefined);
  // Only closures: a lane closure on a ramp is a lane closure.
  assert.equal(side(rec('laneClosures', ['entrySlipRoad'])), undefined);
});

test('2026-12-24: a week of "nachtelijke afsluitingen" without working times gets its nights, unless a record closes the road itself', () => {
  const words = [{ type: 'warning', text: 'De A12 is dicht. Er is een omleiding ingesteld.' }];
  const main = { id: 'S_1', type: 'MaintenanceWorks', start: '2027-01-18T20:00:00Z', end: '2027-01-22T04:00:00Z', comments: words, causeDesc: 'Zoekvenster A12 HRR nachtelijke afsluitingen', locs: [] };
  const detour = { id: 'S_2', type: 'ReroutingManagement', start: main.start, end: main.end, locs: [] };
  const m = mergeSituation({ id: 'S', recs: [main, detour] });
  assert.equal(m.periods.length, 4);
  assert.deepEqual(m.timed.map((r) => r.periods?.length), [4, undefined], 'the timeline gives the detour the blocks of the main record');
  const closure = { id: 'S_3', type: 'RoadOrCarriagewayOrLaneManagement', lane: 'carriagewayClosures', start: main.start, end: main.end, locs: [] };
  assert.equal(mergeSituation({ id: 'S', recs: [main, closure] }).periods, undefined, 'its own closure record states the time');
});

test('2026-12-24: the merge remembers when the works themselves lie on a ramp or a connector only', () => {
  const sideOf = (carriageways) => mergeSituation({ id: 'S', recs: [{ id: 'S_1', type: 'MaintenanceWorks', locs: carriageways.map((carriageway) => ({ kind: 'point', point: [5, 52], carriageway })) }] }).mainSide;
  assert.deepEqual(sideOf(['connectingCarriageway']), ['verbinding']);
  assert.equal(sideOf(['connectingCarriageway', 'mainCarriageway']), undefined);
  assert.equal(sideOf([]), undefined);
});

test('which closure the words are about: the road itself beside its ramps, or a sign of the detour', () => {
  const other = (text) => [{ type: 'other', text }];
  const shut = (text) => ({ type: 'RoadOrCarriagewayOrLaneManagement', lane: 'carriagewayClosures', locs: [], comments: other(text) });
  const merged = (...recs) => mergeSituation({ id: 'N300', recs: [{ type: 'MaintenanceWorks', locs: [] }, ...recs] });
  assert.equal(merged(shut('Afsluiting'), shut('Afsluiting afrit')).isRoadAsWell, true);
  assert.equal(merged(shut('Beperking 1'), shut('Afsluiting afrit')).isRoadAsWell, undefined, 'a label that says nothing');
  assert.equal(merged(shut('Afsluiting afrit')).signs, undefined);
  assert.deepEqual(merged({ type: 'ReroutingManagement', locs: [], comments: other('Parallelweg dicht volg 1') }).signs, ['Parallelweg dicht volg 1']);
});

/**
 * Tests for src/long-closures.js — a main carriageway that Rijkswaterstaat files as closed for weeks
 * while the traffic is led past it. The situations are the real ones of 2026, records reduced.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildItem, finalizeItem } from '../src/item.js';
import { openLongClosures } from '../src/long-closures.js';
import { rollUpRelatedImpact } from '../src/rollup.js';
import { annotateConsistency } from '../src/consistency.js';

const NOW = Date.parse('2026-12-25T12:00:00Z');
const NO_VILD = { point: () => undefined, describe: () => undefined };
const LINE = [[5.31, 53.02], [5.33, 53.07]];

/** @param {string} type @param {object} extra */
const rec = (type, extra = {}) => ({ type, ...extra });
const work = (extra = {}) => rec('MaintenanceWorks', { src: 'NN [RWS Noord-Nederland]', delayBand: 'upToTenMinutes', ...extra });
const lane = (name, extra = {}) => rec('RoadOrCarriagewayOrLaneManagement', { lane: name, ...extra });
const speed = (kmh, extra = {}) => rec('SpeedManagement', { speedType: 'speedRestrictionInOperation', speed: kmh, ...extra });
const detourSigns = (extra = {}) => rec('ReroutingManagement', { rerouteType: 'followDiversionSigns', ...extra });

/**
 * One situation; every record gets the window and lies on the main carriageway of LINE unless it says otherwise.
 * @param {string} id @param {[string, string | undefined]} window @param {object[]} recs @param {string[]=} rel
 */
function situation(id, [start, end], recs, rel) {
  return {
    id,
    ver: start,
    ...(rel ? { rel } : {}),
    recs: recs.map(({ carriageway = 'mainCarriageway', line = LINE, ...r }, i) => ({ id: `${id}_${i}`, start, end, ...r, locs: [{ kind: 'line', line, carriageway }] })),
  };
}

const isShut = (imp) => imp === 'dicht' || imp === 'rijbaan';

/** Every situation through the steps the pipeline takes, in its order. */
function published(situations, now = NOW) {
  const items = situations.map(([s, role = 'planning']) => buildItem(s, role, { vild: NO_VILD, nowMs: now }).item).filter(Boolean);
  const stats = openLongClosures(items, now);
  for (const item of items) finalizeItem(item, undefined, now);
  rollUpRelatedImpact(items);
  annotateConsistency(items);
  return { stats, byId: Object.fromEntries(items.map((i) => [i.id, i])) };
}

const DIJK = /** @type {[string, string]} */ (['2026-11-16T16:08:15Z', '2027-01-29T15:00:00Z']);
const dijkRecs = () => [work(), speed(70), lane('laneClosures', { lanesRestricted: 1, lanesOperational: 1 }), lane('lanesDeviated'), lane('roadClosed')];
const dijkProject = () =>
  situation('RWS01_SP466568_D2', ['2026-03-02T04:00:00Z', '2027-08-30T03:00:00Z'], [
    work({ comments: [{ type: 'other', text: 'Op de A7 is 1 verschoven rijstrook per richting bij Kornwerderzand. Er is tegenverkeer bij de brug.' }] }),
  ], ['RWS01_SM1194901_D2']);

test('the Afsluitdijk: closed for ten weeks in the records, without a detour — the traffic is led past', () => {
  const { stats, byId } = published([
    [dijkProject()],
    [situation('RWS01_SM1194901_D2', DIJK, dijkRecs(), ['RWS01_SP466568_D2'])],
    [situation('RWS01_SM1194901_D2_WWA', DIJK, dijkRecs().slice(1), ['RWS01_SM1194901_D2']), 'live'],
  ]);

  assert.deepEqual(stats, { opened: 2, kept: 0 });
  for (const id of ['RWS01_SP466568_D2', 'RWS01_SM1194901_D2', 'RWS01_SM1194901_D2_WWA']) assert.equal(byId[id].props.imp, 'hinder', id);
  const measure = byId.RWS01_SM1194901_D2;
  assert.equal(measure.cat, 'werk');
  assert.equal(measure.props.cat, 'werk', 'no closure left, so not a closure on the map either');
  assert.equal(measure.props.closed, undefined);
  assert.equal(measure.props.spd, 70);
  assert.equal(measure.props.lc, 1);
  assert.ok(measure.detail.ms.some((m) => m.t === 'roadClosed'), '"Zo meldt de wegbeheerder het" keeps what was filed: a reader can check us');
  assert.deepEqual(measure.detail.chk, [{ c: 'langs-werk' }], 'the site explains why it is not closed');
  // The project is what most people open; without its measure it would read "Doorrijden mogelijk" and not a word.
  assert.deepEqual(byId.RWS01_SP466568_D2.detail.chk, [{ c: 'langs-werk-project' }]);
});

test('only a project on the same road, and not shut itself, says that its measure is led past', () => {
  const onRoad = (roadNr) => ({ ...dijkProject(), recs: dijkProject().recs.map((r) => ({ ...r, roadNr })) });
  const chkOf = (project) => published([[project], [situation('RWS01_SM1194901_D2', DIJK, dijkRecs().map((r) => ({ ...r, roadNr: 'A7' })), ['RWS01_SP466568_D2'])]]).byId.RWS01_SP466568_D2.detail.chk;
  assert.deepEqual(chkOf(onRoad('A7')), [{ c: 'langs-werk-project' }]);
  assert.equal(chkOf(onRoad('N307')), undefined, 'the works on a road that joins it');
  const shut = onRoad('A7');
  assert.equal(chkOf({ ...shut, recs: [...shut.recs, { ...shut.recs[0], id: 'X', type: 'RoadOrCarriagewayOrLaneManagement', lane: 'carriagewayClosures', start: '2026-12-24T20:00:00Z', end: '2026-12-26T04:00:00Z' }] }), undefined, 'it has a closure of its own');
});

test('a detour anywhere in the family keeps the closure: the Papendrechtsebrug really is shut', () => {
  const window = /** @type {[string, string]} */ (['2026-07-17T21:00:00Z', '2027-04-21T03:00:00Z']);
  const recs = () => [work(), speed(70), lane('laneClosures', { lanesRestricted: 2, lanesOperational: 1 }), lane('carriagewayClosures')];
  const project = (text) => situation('RWS01_SP1_D2', window, [work({ comments: [{ type: 'other', text }] })], ['RWS01_SM1120636_D2']);
  const measure = (extra = []) => situation('RWS01_SM1120636_D2', window, [...recs(), ...extra], ['RWS01_SP1_D2']);
  const closed = (...situations) => published(situations.map((s) => [s])).byId.RWS01_SM1120636_D2.props.imp === 'dicht';

  assert.ok(closed(measure([detourSigns()])), 'its own detour record');
  assert.ok(closed(measure(), project('Verkeer vanuit Dordrecht wordt omgeleid via A16/A15.')), 'the detour is in the words of the project');
  assert.ok(closed(measure(), project('Papendrechtsebrug (N3) is dicht.')), 'the project says it is shut');
  assert.ok(closed(measure(), situation('RWS01_SP1_D2', window, [work(), detourSigns()], ['RWS01_SM1120636_D2'])), 'the project carries the detour record');
  // The live copy knows nothing of its own; its planning twin does.
  const twin = published([[measure([detourSigns()])], [situation('RWS01_SM1120636_D2_WWA', window, recs().slice(1), ['RWS01_SM1120636_D2']), 'live']]);
  assert.ok(isShut(twin.byId.RWS01_SM1120636_D2_WWA.props.imp));
  assert.deepEqual(twin.stats, { opened: 0, kept: 2 }, 'both publications were judged');
});

test('another measure of the same project does not count: its detour is for its own night', () => {
  const night = situation('RWS01_SM2_D2', ['2027-01-06T18:00:00Z', '2027-01-07T04:00:00Z'], [work(), lane('roadClosed'), detourSigns()], ['RWS01_SP466568_D2']);
  const project = { ...dijkProject(), rel: ['RWS01_SM1194901_D2', 'RWS01_SM2_D2'] };
  const { byId } = published([[project], [situation('RWS01_SM1194901_D2', DIJK, dijkRecs(), ['RWS01_SP466568_D2'])], [night]]);
  assert.equal(byId.RWS01_SM1194901_D2.props.imp, 'hinder');
  assert.equal(byId.RWS01_SM2_D2.props.imp, 'dicht', 'the night closure itself stays');
});

test('only a long closure that has been running for days: an emergency closure has no detour yet either', () => {
  const imp = (window, recs = dijkRecs()) => published([[situation('RWS01_SM5_D2', window, recs)]]).byId.RWS01_SM5_D2.props.imp;
  assert.ok(isShut(imp(['2026-12-25T06:00:00Z', '2027-02-01T00:00:00Z'])), 'started this morning');
  assert.ok(isShut(imp(['2027-01-04T06:00:00Z', '2027-02-01T00:00:00Z'])), 'not started: the detour may still be filed');
  assert.ok(isShut(imp(['2026-12-18T19:00:00Z', '2026-12-27T04:00:00Z'])), 'a closure of nine days');
  assert.ok(isShut(imp(['2026-12-01T06:00:00Z', undefined])), 'no end known');
  assert.equal(imp(['2026-12-01T06:00:00Z', '2027-02-01T00:00:00Z']), 'hinder');
});

test('the limits: ten days long, two days in force', () => {
  const imp = (start, end) => published([[situation('RWS01_SM5_D2', [start, end], dijkRecs())]]).byId.RWS01_SM5_D2.props.imp;
  assert.ok(isShut(imp('2026-12-20T06:00:00Z', '2026-12-30T05:00:00Z')), 'an hour short of ten days');
  assert.equal(imp('2026-12-20T06:00:00Z', '2026-12-30T06:00:00Z'), 'hinder');
  assert.ok(isShut(imp('2026-12-23T13:00:00Z', '2027-02-01T00:00:00Z')), 'in force for 47 hours');
  assert.equal(imp('2026-12-23T12:00:00Z', '2027-02-01T00:00:00Z'), 'hinder');
});

test('closed at night only, for some vehicles, or without any measure for passing traffic: stays closed', () => {
  const window = /** @type {[string, string]} */ (['2026-12-01T20:00:00Z', '2027-01-20T04:00:00Z']);
  const nights = /** @type {[string, string][]} */ ([['2026-12-01T20:00:00Z', '2026-12-02T04:00:00Z'], ['2026-12-28T20:00:00Z', '2026-12-29T04:00:00Z']]);
  const props = (recs) => published([[situation('RWS01_SM5_D2', window, recs)]]).byId.RWS01_SM5_D2.props;
  assert.ok(isShut(props([work(), speed(70), lane('roadClosed', { periods: nights })]).imp));
  assert.deepEqual(props([work(), speed(70), lane('roadClosed', { vehicles: ['lorry'] })]).veh, ['lorry']);
  assert.ok(isShut(props([work(), lane('roadClosed')]).imp));
  assert.ok(isShut(props([work(), lane('laneClosures', { lanesRestricted: 2, lanesOperational: 0 }), lane('roadClosed')]).imp), 'no lane left');
  // The measure for passing traffic has to hold as long as the closure does.
  assert.ok(isShut(props([work(), speed(70, { end: '2026-12-10T04:00:00Z' }), lane('roadClosed')]).imp));
  // On a ramp it says nothing about the main carriageway.
  assert.ok(isShut(props([work(), speed(50, { carriageway: 'exitSlipRoad' }), lane('roadClosed')]).imp));
});

test('a closed ramp next to it stays: only the closure of the road itself is lifted', () => {
  const window = /** @type {[string, string]} */ (['2026-12-01T06:00:00Z', '2027-02-01T00:00:00Z']);
  const { byId } = published([[situation('RWS01_SM5_D2', window, [work(), lane('lanesDeviated'), lane('carriagewayClosures'), lane('carriagewayClosures', { carriageway: 'exitSlipRoad' })])]]);
  assert.equal(byId.RWS01_SM5_D2.props.imp, 'hinder');
  assert.equal(byId.RWS01_SM5_D2.props.sub, 'exitSlipRoadClosed');
});

test('only Rijkswaterstaat: a province or gemeente often files a real closure without a detour', () => {
  const window = /** @type {[string, string]} */ (['2026-12-01T06:00:00Z', '2027-02-01T00:00:00Z']);
  const { byId, stats } = published([[situation('NDW03_1_2', window, dijkRecs())], [situation('AND01_1', window, dijkRecs())]]);
  assert.ok(isShut(byId.NDW03_1_2.props.imp));
  assert.ok(isShut(byId.AND01_1.props.imp));
  assert.deepEqual(stats, { opened: 0, kept: 0 });
});

test('the A6 between Emmeloord and Lemmer: the detour is for its ramps, the words lead the traffic over the other carriageway', () => {
  const window = /** @type {[string, string]} */ (['2026-09-06T04:03:00Z', '2026-09-27T17:30:00Z']);
  const now = Date.parse('2026-09-06T06:00:00Z');
  const project = (text) => situation('RWS01_SP468083_D2', ['2026-09-05T04:00:00Z', '2026-09-27T17:30:00Z'], [work({ causeDesc: text })], ['RWS01_SM1168068_D2']);
  const measure = situation('RWS01_SM1168068_D2', window, [work(), speed(70), lane('useOfSpecifiedLanesOrCarriagewaysAllowed'), lane('carriagewayClosures'), detourSigns({ carriageway: 'entrySlipRoad', detour: 'Volg route 1' })], ['RWS01_SP468083_D2']);
  const item = (text) => published([[project(text)], [measure]], now).byId.RWS01_SM1168068_D2;

  const words = 'Het verkeer wordt over de andere rijbaan geleid';
  assert.equal(item(`${words}.`).props.imp, 'hinder', 'said in so many words: no waiting for days');
  assert.deepEqual(item(`${words}.`).detail.chk, [{ c: 'langs-werk', q: words }]);
  assert.equal(item('Het verkeer in beide richtingen wordt over deze rijbaan geleid.').props.imp, 'hinder');
  assert.ok(isShut(item('Groot onderhoud A6').props.imp));
  assert.ok(isShut(item('Fietsverkeer wordt over de andere rijbaan geleid.').props.imp));
  assert.ok(isShut(item('Het verkeer wordt niet over de andere rijbaan geleid.').props.imp));
});

const LONG = /** @type {[string, string]} */ (['2026-12-01T06:00:00Z', '2027-02-01T00:00:00Z']);
/** A long closure without a detour of its own, under a project with these words and records. */
const underProject = (project, { recs = dijkRecs(), rel = ['RWS01_SP9_D2'] } = {}) =>
  published([...(project ? [[project]] : []), [situation('RWS01_SM9_D2', LONG, recs, rel)]]).byId.RWS01_SM9_D2.props.imp;
const projectSaying = (text, extra = []) => situation('RWS01_SP9_D2', LONG, [work({ comments: [{ type: 'other', text }] }), ...extra], ['RWS01_SM9_D2']);

test('the usual words for a shut road or another way round keep the closure', () => {
  for (const text of [
    'Volledige afsluiting N3 Papendrechtsebrug.',
    'Weekendafsluiting.',
    'Er komt een nachtafsluiting.',
    'Rijbaan richting Papendrecht afgesloten.',
    'De weg is gestremd.',
    'Brug gestremd door aanvaring.',
    'Brug buiten gebruik wegens schade.',
    'A1 dicht.',
    'De brug gaat dicht op maandag.',
    'De tunnel is gesloten.',
    'Geen doorgaand verkeer mogelijk.',
    'Rijkswaterstaat leidt het verkeer om via de A15.',
    'Verkeer richting Papendrecht volgt de A16 en de A15.',
    'Verkeer richting Papendrecht volgt route 3.',
    'Volg de A16.',
    'Omrijroute via A16 en A15.',
    'De omgeleide route staat aangegeven.',
    'Rijd om via de A16.',
    // Second review, 2026-12-25: also in use at Rijkswaterstaat, spelling and all.
    'De rijbaan richting Papendrecht is afgezet.',
    'De rijbaan is geblokkeerd.',
    'Blokkade van de brug.',
    'Kranen blokkeren de brug.',
    'Oml. A16.',
    'Verkeer naar Papendrecht rijdt via de A16.',
    'Verkeer naar Papendrecht neemt een andere route.',
    'Geen doorgang.',
    'Doorrijden is niet mogelijk.',
    'De weg is niet toegankelijk.',
    'De rijbaan is opgebroken.',
    'Brug buiten bedrijf.',
    'Afslutiing N3.',
  ])
    assert.ok(isShut(underProject(projectSaying(text))), text);
  for (const text of ['Werkzaamheden Afsluitdijk.', 'Vervangen afsluitbomen brug.', 'Werk dicht bij afrit 3.', 'Kabels worden aangesloten.', 'Geen verkeershinder verwacht.'])
    assert.equal(underProject(projectSaying(text)), 'hinder', text);
});

test('a linked situation we cannot see is not silence: it may carry the detour', () => {
  assert.equal(underProject(projectSaying('Groot onderhoud.')), 'hinder');
  assert.ok(isShut(underProject(undefined)), 'not in the feed');
  const at = (start, end) => ({ ...projectSaying('Groot onderhoud.'), recs: projectSaying('Groot onderhoud.').recs.map((r) => ({ ...r, start, end })) });
  assert.ok(isShut(underProject(at('2026-10-01T06:00:00Z', '2026-11-01T06:00:00Z'))), 'its window has ended');
  assert.ok(isShut(underProject(at('2027-03-01T06:00:00Z', '2027-04-01T06:00:00Z'))), 'its window starts beyond our horizon');
  assert.equal(underProject(undefined, { rel: [] }), 'hinder', 'no project at all');
});

test('a project counts when only the project names the measure', () => {
  assert.equal(underProject(projectSaying('Groot onderhoud.'), { rel: [] }), 'hinder');
  assert.ok(isShut(underProject(projectSaying('Groot onderhoud.', [detourSigns()]), { rel: [] })));
});

test('every closure of the road has to be a long one with traffic led past it', () => {
  const week = { start: '2026-12-20T06:00:00Z', end: '2026-12-27T06:00:00Z' };
  assert.ok(isShut(underProject(undefined, { rel: [], recs: [...dijkRecs(), lane('carriagewayClosures', week)] })), 'shut for a week in between');
  const later = { start: '2026-12-10T06:00:00Z', end: '2027-02-28T00:00:00Z' };
  assert.ok(isShut(underProject(undefined, { rel: [], recs: [...dijkRecs(), lane('carriagewayClosures', later)] })), 'a second one that outlasts the measures for passing traffic');
});

test('a closure that was filed at its own start was not planned: it stays closed', () => {
  const created = (at) => dijkRecs().map((r) => ({ ...r, created: at }));
  assert.equal(underProject(undefined, { rel: [], recs: created('2026-11-20T10:00:00Z') }), 'hinder');
  assert.ok(isShut(underProject(undefined, { rel: [], recs: created('2026-12-01T06:00:00Z') })));
  assert.ok(isShut(underProject(undefined, { rel: [], recs: created('2026-12-01T09:30:00Z') })));
});

test('an open end reads the same from the feed and from the cache, where undefined has become null', () => {
  const recs = dijkRecs().map((r) => ({ ...r, periods: [[LONG[0], undefined]] }));
  assert.equal(underProject(undefined, { rel: [], recs }), 'hinder');
  assert.equal(underProject(undefined, { rel: [], recs: JSON.parse(JSON.stringify(recs)) }), 'hinder');
});

test('the traffic centre knows best: a closure it has kept up for a day at the same spot wins', () => {
  const NEAR = [[5.32, 53.0455], [5.321, 53.048]]; // beside the middle of LINE, far from its ends
  const imp = (start, recs) => {
    const measure = situation('RWS01_SM9_D2', LONG, dijkRecs());
    return published([[measure], [situation('NLRWS_0005361352', [start, undefined], recs), 'live']]).byId.RWS01_SM9_D2.props.imp;
  };
  assert.ok(isShut(imp('2026-12-20T06:00:00Z', [lane('carriagewayClosures', { line: NEAR })])));
  assert.equal(imp('2026-12-25T11:00:00Z', [lane('carriagewayClosures', { line: NEAR })]), 'hinder', 'an accident of an hour is a melding of its own');
  assert.equal(imp('2026-12-20T06:00:00Z', [lane('carriagewayClosures', { line: NEAR, vehicles: ['lorry'] })]), 'hinder', 'for lorries only');
  assert.equal(imp('2026-12-20T06:00:00Z', [lane('carriagewayClosures', { line: NEAR, carriageway: 'exitSlipRoad' })]), 'hinder', 'a ramp');
  assert.equal(imp('2026-12-20T06:00:00Z', [lane('laneClosures', { line: NEAR, lanesRestricted: 1 })]), 'hinder', 'a lane');
  assert.equal(imp('2026-12-20T06:00:00Z', [lane('carriagewayClosures', { line: [[5.4, 53.0], [5.41, 53.0]] })]), 'hinder', 'kilometres away');
  // The limits: 300 metres (north of the end of LINE; a thousandth of a degree is 111 m), one day.
  const north = (degrees) => [[5.33, 53.07 + degrees], [5.33, 53.08]];
  assert.ok(isShut(imp('2026-12-20T06:00:00Z', [lane('carriagewayClosures', { line: north(0.0023) })])), '256 m');
  assert.equal(imp('2026-12-20T06:00:00Z', [lane('carriagewayClosures', { line: north(0.0031) })]), 'hinder', '345 m');
  assert.ok(isShut(imp('2026-12-24T11:00:00Z', [lane('carriagewayClosures', { line: NEAR })])), '25 hours');
  assert.equal(imp('2026-12-24T13:00:00Z', [lane('carriagewayClosures', { line: NEAR })]), 'hinder', '23 hours');
});

test('the words about the other carriageway need lanes for the traffic as long as the closure lasts', () => {
  const led = projectSaying('Het verkeer wordt over de andere rijbaan geleid.');
  const recs = (lanesUntil) => [work(), speed(70), lane('lanesDeviated', lanesUntil && { end: lanesUntil }), lane('carriagewayClosures'), detourSigns({ carriageway: 'entrySlipRoad' })];
  assert.equal(underProject(led, { recs: recs() }), 'hinder');
  assert.ok(isShut(underProject(led, { recs: recs('2027-01-10T06:00:00Z') })), 'the last weeks have no lanes for it');
});

test('the words about the other carriageway lose from anything that shuts the road or sends traffic away', () => {
  const led = 'Het verkeer wordt over de andere rijbaan geleid';
  const shifted = [work(), speed(70), lane('lanesDeviated'), lane('carriagewayClosures'), detourSigns({ carriageway: 'entrySlipRoad' })];
  assert.equal(underProject(projectSaying(`${led}.`), { recs: shifted }), 'hinder');
  for (const text of [
    `De A6 is dicht. ${led}.`,
    `${led}. Vanaf 20 januari is de rijbaan afgesloten.`,
    `${led} tot 1 januari.`,
    `${led}, met uitzondering van vrachtverkeer.`,
    `${led}. Vrachtverkeer wordt omgeleid via de N50.`,
  ])
    assert.ok(isShut(underProject(projectSaying(text), { recs: shifted })), text);
  // One project, two places: this measure has no lanes for the traffic, and a detour of its own.
  assert.ok(isShut(underProject(projectSaying(`${led}.`), { recs: [work(), speed(70), lane('roadClosed'), detourSigns()] })));
  assert.ok(isShut(underProject(projectSaying(`${led}.`), { recs: [...shifted, work({ comments: [{ type: 'other', text: 'Het verkeer wordt omgeleid via de N50.' }] })] })));
});

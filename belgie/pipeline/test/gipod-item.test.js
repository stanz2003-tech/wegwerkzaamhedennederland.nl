import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addDiversionRows } from '../src/gipod/detour.js';
import { addZoneRows } from '../src/gipod/group.js';
import { buildDraft, describedStreetOf, finalizeDraft, geometryOf, gevolgOf, isPlaceholder, MAX_POINTS, MAX_RINGS } from '../src/gipod/item.js';
import { loadRegistries } from '../src/registries.js';
import { gipodBundle, NOW_MS } from './helpers.js';

const registries = loadRegistries();
const bundle = gipodBundle();
/** @type {Map<number, import('../src/gipod/group.js').Hindrance>} */
const hindrances = new Map();
addZoneRows(hindrances, bundle.hinder);
/** @type {Map<number, import('../src/gipod/detour.js').Diversion[]>} */
const diversions = new Map();
addDiversionRows(diversions, bundle.omleiding);
const workDescriptions = new Map(bundle.inname.map((/** @type {any} */ f) => [String(f.properties.GipodId), f.properties.Description]));
const ctx = { nowMs: NOW_MS, gemeenteOf: registries.gemeenteOf, workDescriptions, diversions };

/** @param {number} id */
function built(id) {
  const hindrance = hindrances.get(id);
  assert.ok(hindrance, `fixture has hindrance ${id}`);
  return buildDraft(hindrance, ctx);
}

/** @param {number} id @param {{ street?: string, woonplaats?: string }} [found] */
function item(id, found) {
  const result = built(id);
  assert.ok(result.draft, `hindrance ${id} is published (${result.skip})`);
  return /** @type {any} */ (finalizeDraft(result.draft, found));
}

test('a street closed for motorised traffic is an afsluiting, dicht, with the exception readable in gevolg', () => {
  const asse = item(21032898, { street: 'Brusselsesteenweg' });

  assert.equal(asse.id, 'GIPOD_21032898');
  assert.equal(asse.role, 'planning');
  assert.equal(asse.state, 'active');
  assert.equal(asse.cat, 'afsluiting');
  assert.equal(asse.provCode, 'BE-VBR');
  assert.deepEqual(Object.keys(asse.props), ['id', 'cat', 'sub', 'sev', 'title', 'roadType', 'gemeente', 'prov', 'start', 'end', 'closed', 'src', 'imp']);
  assert.equal(asse.props.imp, 'dicht');
  assert.equal(asse.props.closed, true);
  assert.equal(asse.props.sev, 3);
  assert.equal(asse.props.sub, 'roadClosed');
  assert.equal(asse.props.title, 'Brusselsesteenweg, Asse');
  assert.equal(asse.props.gemeente, 'Asse');
  assert.equal(asse.props.prov, 'Vlaams-Brabant');
  assert.equal(asse.props.start, '2026-11-26T23:00:00Z');
  assert.equal(asse.props.end, '2026-12-11T22:59:00Z');
  assert.equal(asse.props.src, 'Gemeente Asse');
  assert.equal(asse.detail.gevolg, 'Beperkte doorgang voor voetgangers; Geen doorgang voor gemotoriseerd verkeer uitgezonderd plaatselijk verkeer');
  assert.equal(asse.detail.street, 'Brusselsesteenweg');
  assert.equal(asse.detail.upd, '2026-11-23T09:11:00Z');
  assert.equal(asse.geometry.type, 'MultiLineString');
  assert.equal(asse.geometry.coordinates.length, 2, 'both outlines of the zone');
});

test('one direction closed is rijbaan, and the closed cycle path stays in gevolg', () => {
  const oudenaarde = item(19916456);

  assert.equal(oudenaarde.cat, 'afsluiting');
  assert.equal(oudenaarde.props.imp, 'rijbaan');
  assert.equal(oudenaarde.props.veh, undefined);
  assert.equal(oudenaarde.props.closed, undefined);
  assert.equal(oudenaarde.props.sev, 2);
  assert.match(oudenaarde.detail.gevolg, /Geen doorgang voor fietsers/);
  assert.match(oudenaarde.detail.gevolg, /Afgesloten in 1 rijrichting/);
});

test('without a geocoded street the street named in the description is used', () => {
  const oudenaarde = item(19916456);

  assert.equal(oudenaarde.props.title, 'Ronseweg, Oudenaarde');
  assert.equal(oudenaarde.detail.street, 'Ronseweg');
  assert.equal(oudenaarde.detail.desc, '9700 Oudenaarde, Ronseweg 5: Wegeniswerk ( met GIPODnummer )\nAanleg fietstunnel onder N8 en heraanleg Ronseweg');
  assert.deepEqual(Object.keys(oudenaarde.detail), ['id', 'desc', 'gevolg', 'street', 'src', 'upd']);
});

test('narrowed lanes are hinder for everyone, a werk', () => {
  const boechout = item(21026153);

  assert.equal(boechout.cat, 'werk');
  assert.equal(boechout.props.imp, 'hinder');
  assert.equal(boechout.props.sub, 'narrowLanes');
  assert.equal(boechout.props.sev, 1);
  assert.equal(boechout.props.gemeente, 'Boechout');
});

test('closed for cyclists only is dicht for bicycles and mopeds, not a closed road', () => {
  const dePanne = item(19662711);

  assert.equal(dePanne.cat, 'evenement');
  assert.equal(dePanne.props.imp, 'dicht');
  assert.deepEqual(dePanne.props.veh, ['bicycle', 'moped']);
  assert.equal(dePanne.props.closed, undefined);
  assert.equal(dePanne.props.sev, 2);
  assert.equal(dePanne.props.end, '2044-01-01T17:00:00Z');
});

test('a hindrance that follows from an event is an evenement, planned when it starts within 30 days', () => {
  const zedelgem = item(21070682);

  assert.equal(zedelgem.cat, 'evenement');
  assert.equal(zedelgem.state, 'upcoming');
  assert.equal(zedelgem.props.imp, 'dicht');
  assert.equal(zedelgem.props.closed, true);
  assert.equal(zedelgem.props.title, 'Notenbosdreef, Zedelgem', 'street from the description of the event');
});

test('a lorry ban is hinder for lorries', () => {
  const stekene = item(19110696);

  assert.equal(stekene.props.imp, 'hinder');
  assert.deepEqual(stekene.props.veh, ['lorry']);
  assert.equal(stekene.cat, 'evenement');
});

test('several zones give one item, verdict of the heaviest, centre in the largest zone', () => {
  const antwerpen = item(21053759);

  assert.equal(antwerpen.props.imp, 'dicht');
  assert.equal(antwerpen.geometry.coordinates.length, 3);
  assert.equal(antwerpen.props.gemeente, 'Antwerpen');
  assert.equal(antwerpen.props.title, 'Tussenfase (5+ extra inname pijlstraat)');
  for (const ring of antwerpen.geometry.coordinates) {
    for (const [lon, lat] of ring) assert.ok(String(lon).length <= 8 && String(lat).length <= 8, 'five decimals');
  }
});

test('a detour for motorised traffic becomes a sentence and a short line', () => {
  const waas = item(20953382);

  assert.equal(waas.detail.detour, 'Er is een omleiding voor gemotoriseerd verkeer.');
  assert.ok(waas.detail.detourGeom.length >= 2 && waas.detail.detourGeom.length <= 12);
  assert.deepEqual(Object.keys(waas.detail), ['id', 'desc', 'detour', 'gevolg', 'street', 'src', 'detourGeom', 'upd']);
  assert.equal(waas.props.title, 'Koeystraat, Sint-Gillis-Waas');
});

test('e-mail addresses, phone numbers and the names next to them never reach the item', () => {
  const kalmthout = JSON.stringify(item(21028672));
  const oostende = JSON.stringify(item(21008579));

  for (const text of [kalmthout, oostende]) {
    assert.ok(!/@|voorbeeld\.be|470123456|0470|Janssens|Pieters|werfleider/i.test(text), text);
  }
  assert.match(kalmthout, /onderboring/);
  assert.equal(item(21008579).props.title, 'Kruidenstraat, Oostende');
});

test('wisselend verkeer without any description gets the municipality as title', () => {
  const keerbergen = item(20963089);

  assert.equal(keerbergen.props.imp, 'hinder');
  assert.equal(keerbergen.props.title, 'Andere, vrachtwagen', 'the description of the work, for want of better');
  assert.equal(finalizeDraft({ item: { props: { id: 'x', sev: 1, gemeente: 'Keerbergen' }, detail: { id: 'x' } } }).props.title, 'Keerbergen');
  assert.equal(finalizeDraft({ item: { props: { id: 'x', sev: 1 }, detail: { id: 'x' } } }).props.title, 'Hinder');
});

// 21 Dec 2026: without a street, the first line of an applicant's note became the title, with the
// name of the person at the city who knew about it. The names below are made up.
test('a note from an applicant never becomes the title: the municipality does', () => {
  const draft = (/** @type {string} */ fallbackTitle, /** @type {string=} */ gemeente) => ({ item: { props: { id: 'x', sev: 1, ...(gemeente ? { gemeente } : {}) }, detail: { id: 'x' } }, fallbackTitle });

  assert.equal(finalizeDraft(draft('Wegeniswerken, Voor de werken van Bouwbedrijf - Jan Peeters is ervan op de hoogte', 'Leuven')).props.title, 'Leuven');
  assert.equal(finalizeDraft(draft('Kraan, Tav Els Janssens. Volgend op het plaatsbezoek, hierbij de aanvraag.', 'Leuven')).props.title, 'Leuven');
  assert.equal(finalizeDraft(draft('Beste, ik doe een nieuwe aanvraag. Mvg')).props.title, 'Hinder');
  assert.equal(finalizeDraft(draft('R4 - R4WO - SOIJKLM - Gent', 'Gent')).props.title, 'R4 - R4WO - SOIJKLM - Gent', 'a description of the work stays');
  assert.equal(finalizeDraft(draft('Wegeniswerken, Voor de werken van Bouwbedrijf - Jan Peeters is ervan op de hoogte', 'Leuven'), { street: 'Dorpsstraat', woonplaats: 'Heverlee' }).props.title, 'Dorpsstraat, Heverlee');
});

test('the geocoded place goes into the title and right after gemeente', () => {
  const overijse = item(21049990, { street: 'Brusselsesteenweg', woonplaats: 'Jezus-Eik' });

  assert.equal(overijse.props.title, 'Brusselsesteenweg, Jezus-Eik');
  assert.equal(overijse.props.woonplaats, 'Jezus-Eik');
  const keys = Object.keys(overijse.props);
  assert.equal(keys[keys.indexOf('gemeente') + 1], 'woonplaats');
  assert.equal(overijse.state, 'upcoming');
  assert.equal(overijse.props.sub, 'speedRestrictionInOperation');
});

test('a hindrance with only work zones is drawn from those', () => {
  const antwerpen = item(20957648);

  assert.equal(antwerpen.props.imp, 'hinder');
  assert.equal(antwerpen.geometry.coordinates.length, 1);
});

test('a parking ban only is not published', () => {
  assert.equal(built(20674777).skip, 'irrelevant');
});

test('a Gent placeholder of a groundwork is published as unknown, one of an event is dropped', () => {
  const groundwork = built(16213128);
  const terrace = built(13857880);

  assert.ok(isPlaceholder(/** @type {any} */ (hindrances.get(16213128))));
  assert.equal(groundwork.placeholder, 'kept');
  const published = /** @type {any} */ (finalizeDraft(/** @type {any} */ (groundwork.draft)));
  assert.equal(published.props.imp, 'onbekend');
  assert.equal(published.props.sev, 1);
  assert.equal(published.cat, 'werk');
  assert.equal(published.props.sub, undefined);
  assert.equal(published.props.title, 'R4 - R4WO - Gent');
  assert.equal(published.detail.desc, 'R4 - R4WO - Gent', 'the word "WerfZone" is not a description');
  assert.equal(terrace.skip, 'placeholder');
  assert.equal(terrace.placeholder, 'dropped');
});

test('what ended more than an hour ago, starts after the horizon or has no start is skipped', () => {
  const base = /** @type {any} */ (hindrances.get(21026153));

  assert.equal(buildDraft({ ...base, end: '2026-12-07T19:00:00Z' }, ctx).skip, 'ended');
  assert.equal(buildDraft({ ...base, end: '2026-12-07T19:45:00Z' }, ctx).draft?.item.state, 'active', 'one hour of grace');
  assert.equal(buildDraft({ ...base, start: '2027-02-01T00:00:00Z', end: '2027-03-01T00:00:00Z' }, ctx).skip, 'future');
  assert.equal(buildDraft({ ...base, start: undefined }, ctx).skip, 'invalid');
});

test('an unknown consequence is reported and published as unknown when nothing else is known', () => {
  const base = /** @type {any} */ (hindrances.get(21026153));
  const strange = { ...base, zones: base.zones.map((/** @type {any} */ zone) => ({ ...zone, labels: ['Zweefverkeer verboden'] })) };

  const result = buildDraft(strange, ctx);

  assert.deepEqual(result.unknown, ['Zweefverkeer verboden']);
  assert.equal(/** @type {any} */ (result.draft?.item).props.imp, 'onbekend');
});

test('a zone drawn outside Flanders or a hindrance without zones is skipped', () => {
  const base = /** @type {any} */ (hindrances.get(21026153));

  assert.equal(buildDraft({ ...base, zones: base.zones.map((/** @type {any} */ zone) => ({ ...zone, centroid: [0, 0] })) }, ctx).skip, 'outside');
  assert.equal(buildDraft({ ...base, zones: [] }, ctx).skip, 'irrelevant');
});

test('a zone of a few decimetres is published as a point (real rows, Gent and Zelzate 2026-12-09)', () => {
  // GIPOD 19364062: a square of 10 cm, "Versmalde rijstroken". Rounded to five decimals no outline is left.
  const tiny = { type: 'MultiPolygon', coordinates: [[[[3.80853287, 51.20261203], [3.8085343, 51.20261204], [3.80853429, 51.20261293], [3.80853286, 51.20261293], [3.80853287, 51.20261203]]]] };
  const row = { properties: { HindranceGipodId: 19364062, ZoneId: 'z', ZoneType: 'HinderZone', Consequences: 'Versmalde rijstroken', HindranceStart: '2026-01-23T05:00:00Z', HindranceEnd: '2027-01-01T19:00:00Z', HindranceOwner: 'Gemeente Zelzate' }, geometry: tiny };
  const rows = new Map();

  const stats = addZoneRows(rows, [row]);
  const built = buildDraft(rows.get(19364062), ctx);

  assert.equal(stats.noGeometry, 0);
  assert.deepEqual(/** @type {any} */ (built.draft?.item).geometry, { type: 'Point', coordinates: [3.80853, 51.20261] });
  assert.equal(/** @type {any} */ (built.draft?.item).props.gemeente, 'Zelzate');
});

test('a recurring hindrance is planned between its periods, active inside one, and lists them', () => {
  const base = /** @type {any} */ (hindrances.get(21032898));
  const market = { ...base, start: '2026-12-02T05:00:00Z', end: '2026-12-16T12:00:00Z', periods: [['2026-12-09T05:00:00Z', '2026-12-09T12:00:00Z'], ['2026-12-02T05:00:00Z', '2026-12-02T12:00:00Z'], ['2026-12-16T05:00:00Z', '2026-12-16T12:00:00Z']] };

  const between = /** @type {any} */ (finalizeDraft(/** @type {any} */ (buildDraft(market, ctx).draft), { street: 'Markt' }));
  const during = /** @type {any} */ (buildDraft(market, { ...ctx, nowMs: Date.parse('2026-12-09T08:00:00Z') }).draft?.item);

  assert.equal(between.state, 'upcoming', 'Monday evening: the market is not there');
  assert.equal(during.state, 'active');
  assert.equal(between.props.per, true);
  assert.equal(between.props.start, '2026-12-02T05:00:00Z');
  assert.equal(between.props.end, '2026-12-16T12:00:00Z');
  assert.deepEqual(between.detail.periods, [['2026-12-02T05:00:00Z', '2026-12-02T12:00:00Z'], ['2026-12-09T05:00:00Z', '2026-12-09T12:00:00Z'], ['2026-12-16T05:00:00Z', '2026-12-16T12:00:00Z']]);
  assert.deepEqual(Object.keys(between.detail), ['id', 'gevolg', 'street', 'periods', 'src', 'upd']);
  assert.equal(Object.keys(between.props).at(-1), 'per');
  assert.equal(item(21032898).props.per, undefined, 'one window: no periods');
  assert.equal(item(21032898).detail.periods, undefined);
});

test('geometryOf keeps the largest outlines and coarsens until the point limit is met', () => {
  const circle = (/** @type {number} */ lon, /** @type {number} */ radius, /** @type {number} */ n) =>
    Array.from({ length: n + 1 }, (_, i) => [lon + radius * Math.cos((2 * Math.PI * (i % n)) / n), 51 + radius * Math.sin((2 * Math.PI * (i % n)) / n)]);
  const zones = Array.from({ length: 20 }, (_, i) => ({ id: `z${String(i).padStart(2, '0')}`, type: 'HinderZone', labels: [], rings: [circle(4 + i / 100, 0.0005 + i * 0.00001, 60)], areaM2: 100 + i, centroid: /** @type {[number, number]} */ ([4 + i / 100, 51]) }));

  const drawn = geometryOf(zones);

  assert.equal(drawn?.geometry.coordinates.length, MAX_RINGS);
  assert.ok((drawn?.geometry.coordinates.reduce((sum, ring) => sum + ring.length, 0) ?? 0) <= MAX_POINTS);
  assert.deepEqual(drawn?.mid, [4.19, 51], 'centre of the largest zone');
  assert.deepEqual(geometryOf([...zones].reverse()), drawn, 'the order of the rows does not matter');
  assert.equal(geometryOf([]), undefined);
});

test('gevolgOf orders the consequences as the taxonomy does, unknown ones last', () => {
  assert.equal(gevolgOf(['Parkeerverbod', 'Zweefverkeer', 'Geen doorgang voor gemotoriseerd verkeer', 'Parkeerverbod']), 'Geen doorgang voor gemotoriseerd verkeer; Parkeerverbod; Zweefverkeer');
  assert.equal(gevolgOf([]), undefined);
});

test('describedStreetOf only reads the fixed "postcode place, street number: what" form', () => {
  assert.equal(describedStreetOf('8300 Knokke-Heist, Antoine Bréartstraat 12: Bouwwerken - korte inname'), 'Antoine Bréartstraat');
  assert.equal(describedStreetOf('9120 Beveren-Kruibeke-Zwijndrecht, Koeystraat : Nutswerken / Verlenging'), 'Koeystraat');
  assert.equal(describedStreetOf('3000 LEUVEN, BONDGENOTENLAAN 12-14: Werfzone'), 'Bondgenotenlaan');
  assert.equal(describedStreetOf('2060 Antwerpen: Osystraat - Sint-Jansplein - Riolering'), undefined);
  assert.equal(describedStreetOf('Afsluiten rijweg voor rooien boom.'), undefined);
  // Real pattern of a grid operator, 2026-12-09: what follows the comma is the kind of work, not a street.
  assert.equal(describedStreetOf('8870 IZEGEM ROESELAARSESTRAAT E Klantaansluiting, LV uitbreiding net (lengte: 247m)'), undefined);
  assert.equal(describedStreetOf('1560 HOEILAART, OVK GLADIOLENLAAN 1 2 4 5 6 7'), undefined);
  assert.equal(describedStreetOf(undefined), undefined);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { classify } from '../src/classify.js';
import { impactOf, vehicleGroup } from '../src/impact.js';
import { sentencesOf } from '../src/sentences.js';
import { mergeSituation } from '../src/merge.js';
import { parseFixture } from './helpers.js';

/** Real records of a fixture, reduced the way item.js hands them to impactOf(). */
async function measuresOf(name, roadType = 'lokaal') {
  const situation = await parseFixture(name);
  const m = mergeSituation(situation);
  const cls = classify(situation, 'planning');
  return {
    recs: m.measures,
    ctx: { cat: cls.cat, roadType, delay: m.delay, hasPeriods: m.periods !== undefined, lanes: m.lanes, speed: m.speed },
  };
}

const lane = (type, extra = {}) => ({ type: 'RoadOrCarriagewayOrLaneManagement', lane: type, ...extra });
const speed = (kmh) => ({ type: 'SpeedManagement', speedType: 'speedRestrictionInOperation', speed: kmh });
const reroute = (vehicles) => ({ type: 'ReroutingManagement', rerouteType: 'useIntersectionOrJunction', ...(vehicles ? { vehicles } : {}) });
const WORK = { type: 'MaintenanceWorks' };

test('dicht: a roadClosed for bicycles on a cycle path (real Almelo record) → dicht + veh [bicycle], no per', async () => {
  const { recs, ctx } = await measuresOf('fiets_dicht.xml');
  assert.equal(ctx.cat, 'afsluiting');
  assert.deepEqual(recs[1], lane('roadClosed', { vehicles: ['bicycle'] }));
  assert.equal(ctx.hasPeriods, false, 'the whole window published twice is not a recurring measure');
  assert.deepEqual(impactOf(recs, ctx), { imp: 'dicht', veh: ['bicycle'] });
  assert.deepEqual(impactOf(recs, { ...ctx, hasPeriods: true }), { imp: 'dicht', veh: ['bicycle'], per: true });
});

test('dicht: MaintenanceWorks parent with a roadClosed child (real Breda record) — all records count', async () => {
  const { recs, ctx } = await measuresOf('werk_roadclosed.xml');
  assert.equal(recs[0].type, 'MaintenanceWorks');
  assert.deepEqual(impactOf(recs, ctx), { imp: 'dicht' });
  // the parent alone, as a werk item with Melvin's default delay band, is only hinder
  assert.deepEqual(impactOf([recs[0]], { cat: 'werk', roadType: 'lokaal', delay: 'upToTenMinutes' }), { imp: 'hinder' });
});

test('carriagewayClosures: rijbaan on an A- or N-road, dicht on a local street, stadsroute or unknown road', async () => {
  const { recs } = await measuresOf('afsl.xml');
  assert.deepEqual(recs, [lane('carriagewayClosures')]);
  for (const roadType of ['A', 'N']) assert.equal(impactOf(recs, { cat: 'afsluiting', roadType }).imp, 'rijbaan', roadType);
  for (const roadType of ['lokaal', 'S', 'E', undefined]) assert.equal(impactOf(recs, { cat: 'afsluiting', roadType }).imp, 'dicht', String(roadType));
});

test('rijbaan: the A348 closure (real Gelderland record) with lane measures and a detour stays rijbaan', async () => {
  const { recs, ctx } = await measuresOf('rijbaan_omleiding.xml', 'A');
  assert.ok(recs.some((r) => r.lane === 'useOfSpecifiedLanesOrCarriagewaysAllowed'));
  assert.ok(recs.some((r) => r.type === 'ReroutingManagement'));
  assert.deepEqual(impactOf(recs, ctx), { imp: 'rijbaan', per: true });
});

test('hinder: laneClosures with lanes closed → hinder + lc; lanes.closed 0 gives no lc', () => {
  const out = impactOf([WORK, lane('laneClosures', { lanesRestricted: 2 })], { cat: 'werk', roadType: 'A', lanes: { closed: 2, open: 1, total: 3 } });
  assert.deepEqual(out, { imp: 'hinder', lc: 2 });
  const none = impactOf([lane('laneClosures', { lanesRestricted: 0 })], { cat: 'werk', roadType: 'A', lanes: { closed: 0, open: 1, total: 1 } });
  assert.deepEqual(none, { imp: 'hinder' });
});

test('hinder: RWS lane closure + speed limit (rws_plan) → hinder + spd 30, no lc', async () => {
  const { recs, ctx } = await measuresOf('rws_plan.xml', 'A');
  assert.deepEqual(impactOf(recs, ctx), { imp: 'hinder', spd: 30 });
});

test('hinder: a temporary speed limit alone, or verkeersregelaars (and01) → hinder + spd', async () => {
  assert.deepEqual(impactOf([speed(50)], { cat: 'overig', speed: 50 }), { imp: 'hinder', spd: 50 });
  const { recs, ctx } = await measuresOf('and01.xml');
  assert.ok(recs.some((r) => r.gnm === 'trafficBeingManuallyDirected'));
  assert.deepEqual(impactOf(recs, ctx), { imp: 'hinder', spd: 30 });
  assert.equal(impactOf([{ type: 'GeneralNetworkManagement', gnm: 'temporaryTrafficLights' }], { cat: 'werk' }).imp, 'hinder');
});

test('hinder: every lane measure type that leaves the road passable', () => {
  for (const type of ['laneClosures', 'lanesDeviated', 'narrowLanes', 'useOfSpecifiedLanesOrCarriagewaysAllowed']) {
    assert.equal(impactOf([lane(type)], { cat: 'overig', roadType: 'A' }).imp, 'hinder', type);
  }
  // an unknown lane measure says nothing
  assert.equal(impactOf([lane('other')], { cat: 'overig', roadType: 'A' }).imp, 'onbekend');
});

test('hinder: files and incidents, a signed detour without a closure, and delay bands on works', () => {
  assert.equal(impactOf([{ type: 'AbnormalTraffic' }], { cat: 'file' }).imp, 'hinder');
  assert.equal(impactOf([{ type: 'Accident' }], { cat: 'incident' }).imp, 'hinder');
  assert.equal(impactOf([WORK, reroute()], { cat: 'werk' }).imp, 'hinder');
  for (const delay of ['upToTenMinutes', 'betweenTenMinutesAndThirtyMinutes', 'betweenThirtyMinutesAndOneHour', 'longerThanThreeHours']) {
    assert.equal(impactOf([WORK], { cat: 'werk', delay }).imp, 'hinder', delay);
  }
});

test('geen: negligible delay without measures; events without any traffic measure', async () => {
  const { recs, ctx } = await measuresOf('event_geen.xml');
  assert.equal(ctx.cat, 'evenement');
  assert.equal(ctx.delay, 'negligible');
  assert.deepEqual(impactOf(recs, ctx), { imp: 'geen' });
  assert.equal(impactOf([WORK], { cat: 'werk', delay: 'negligible' }).imp, 'geen');
  // Melvin's default "up to ten minutes" on an event without a measure is still geen …
  assert.equal(impactOf([{ type: 'PublicEvent' }], { cat: 'evenement', delay: 'upToTenMinutes' }).imp, 'geen');
  assert.equal(impactOf([{ type: 'PublicEvent' }], { cat: 'evenement' }).imp, 'geen');
  // … but ten minutes or more is hinder, and so is a detour
  assert.equal(impactOf([{ type: 'PublicEvent' }], { cat: 'evenement', delay: 'betweenTenMinutesAndThirtyMinutes' }).imp, 'hinder');
  assert.equal(impactOf([{ type: 'PublicEvent' }, reroute()], { cat: 'evenement', delay: 'negligible' }).imp, 'hinder');
});

// 2026-12-25: Rijkswaterstaat leaves "spitsstrook open" in the live feed for weeks (41 at once, no end), and
// each of them read as hindrance: the Spijkenisserbrug (N492) had "Doorrijden mogelijk" for a lane more than usual.
test('geen: an extra lane that is open is no hindrance; anything beside it still counts', () => {
  const extra = lane('hardShoulderRunningInOperation');
  assert.deepEqual(impactOf([extra], { cat: 'overig', roadType: 'A' }), { imp: 'geen' });
  assert.equal(impactOf([extra, lane('laneClosures')], { cat: 'overig', roadType: 'A' }).imp, 'hinder');
  assert.deepEqual(impactOf([extra, speed(70)], { cat: 'overig', roadType: 'A', speed: 70 }), { imp: 'hinder', spd: 70 });
  assert.equal(impactOf([extra], { cat: 'incident', roadType: 'A' }).imp, 'hinder');
  assert.equal(impactOf([extra], { cat: 'overig', roadType: 'A', delay: 'betweenThirtyMinutesAndOneHour' }).imp, 'hinder');
  assert.equal(impactOf([extra, lane('carriagewayClosures')], { cat: 'afsluiting', roadType: 'A' }).imp, 'rijbaan');
});

test('onbekend: nothing applies', () => {
  assert.deepEqual(impactOf([WORK], { cat: 'werk' }), { imp: 'onbekend' });
  assert.deepEqual(impactOf([], { cat: 'overig' }), { imp: 'onbekend' });
  assert.deepEqual(impactOf([{ type: 'VehicleObstruction' }], { cat: 'overig', delay: 'unknownBand' }), { imp: 'onbekend' });
});

test('precedence: dicht > rijbaan > hinder > geen, with spd/lc still attached', () => {
  const all = [WORK, lane('roadClosed'), lane('carriagewayClosures'), lane('laneClosures', { lanesRestricted: 1 }), speed(30)];
  const ctx = { cat: 'afsluiting', roadType: 'A', delay: 'negligible', lanes: { closed: 1 }, speed: 30 };
  assert.deepEqual(impactOf(all, ctx), { imp: 'dicht', spd: 30, lc: 1 });
  assert.deepEqual(impactOf(all.slice(2), ctx), { imp: 'rijbaan', spd: 30, lc: 1 });
  assert.deepEqual(impactOf(all.slice(3), ctx), { imp: 'hinder', spd: 30, lc: 1 });
  assert.deepEqual(impactOf([WORK], { cat: 'werk', delay: 'negligible' }), { imp: 'geen' });
  // a bridge opening is dicht even without a closure record
  assert.equal(impactOf([{ type: 'GeneralNetworkManagement', gnm: 'bridgeSwingInOperation' }], { cat: 'brug' }).imp, 'dicht');
});

test('veh: union over the winning records, DATEX types mapped to groups, stable order', () => {
  const recs = [lane('roadClosed', { vehicles: ['moped', 'bicycle'] }), lane('roadClosed', { vehicles: ['heavyGoodsVehicle', 'agriculturalVehicle', 'constructionOrMaintenanceVehicle', 'bicycle'] })];
  assert.deepEqual(impactOf(recs, { cat: 'afsluiting' }).veh, ['lorry', 'bicycle', 'moped', 'agricultural', 'other']);
  assert.equal(vehicleGroup('heavyVehicle'), 'lorry');
  assert.equal(vehicleGroup('lorry'), 'lorry');
  assert.equal(vehicleGroup('car'), 'car');
  assert.equal(vehicleGroup('bus'), 'bus');
  assert.equal(vehicleGroup('anythingElse'), 'other');
});

test('veh: only the records of the winning level count, and one unrestricted record means everyone', () => {
  // a lane closure for lorries next to a roadClosed for everyone: the road is closed for everyone
  assert.equal(impactOf([lane('roadClosed'), lane('laneClosures', { vehicles: ['lorry'] })], { cat: 'afsluiting' }).veh, undefined);
  // two roadClosed records, one restricted, one not → everyone
  assert.equal(impactOf([lane('roadClosed', { vehicles: ['bicycle'] }), lane('roadClosed')], { cat: 'afsluiting' }).veh, undefined);
  // the hinder level: a restricted lane measure alone keeps its vehicles
  assert.deepEqual(impactOf([lane('laneClosures', { vehicles: ['lorry'] })], { cat: 'werk', roadType: 'A' }).veh, ['lorry']);
  // no vehicle list anywhere → absent
  assert.equal(impactOf([lane('roadClosed')], { cat: 'afsluiting' }).veh, undefined);
});

test('a closure without a vehicle list of its own is closed to everyone — the list of the detour does not narrow it (real Almere record)', async () => {
  // Until 2026-09-23 the detour's audience was taken as the closure's; on that day's feed that made
  // 225 closures, nearly all "Weg dicht in beide richtingen", read "Geldt niet voor auto's".
  const { recs, ctx } = await measuresOf('reroute_veh_only.xml');
  assert.equal(recs.find((r) => r.lane === 'carriagewayClosures')?.vehicles, undefined);
  assert.deepEqual(recs.find((r) => r.type === 'ReroutingManagement')?.vehicles, ['bicycle']);
  assert.deepEqual(impactOf(recs, ctx), { imp: 'dicht' });
  // the closure's own list wins over the detour's list
  const own = [lane('roadClosed', { vehicles: ['moped'] }), reroute(['bicycle'])];
  assert.deepEqual(impactOf(own, { cat: 'afsluiting' }).veh, ['moped']);
  // a bicycle detour next to a detour for everyone must not narrow the closure
  assert.equal(impactOf([lane('roadClosed'), reroute(['bicycle']), reroute()], { cat: 'afsluiting' }).veh, undefined);
  // a lone detour IS the measure: its list is the measure's list, no fallback involved
  assert.deepEqual(impactOf([WORK, reroute(['bicycle'])], { cat: 'werk' }), { imp: 'hinder', veh: ['bicycle'] });
  assert.deepEqual(impactOf([WORK, reroute()], { cat: 'werk' }), { imp: 'hinder' });
});

test('the published vehicle list is never rewritten from the free text', () => {
  // A heuristic that turned a bare ['car'] into ['bicycle'] whenever the description mentioned a
  // fietspad was removed on 2026-09-21. It touched 37 situations and was right for about five.
  // The commonest phrasing it hit inverts the meaning outright, so that case is locked down here.
  const closed = lane('roadClosed', { vehicles: ['car'] });

  const omgekeerd = ['Herstel lekkage stadsverwarming. | Verkeersbelemmering: Algemeen - rijbaan dicht muv fietsers en voetgangers'];
  assert.deepEqual(impactOf([WORK, closed], { cat: 'werk', texts: omgekeerd }), { imp: 'dicht', veh: ['car'] });

  // A genuine cycle-path closure that the publisher filed as ['car'] stays as published: the
  // source is the only thing that actually knows, and guessing costs more than it saves.
  const fietspad = ['Langdurige afsluiting fietspad Merwedebrug westzijde i.v.m. met de bouw van de nieuwe brug.'];
  assert.deepEqual(impactOf([WORK, closed], { cat: 'werk', texts: fietspad }), { imp: 'dicht', veh: ['car'] });

  // A list the publisher really did restrict on the closure itself is still honoured.
  assert.deepEqual(impactOf([WORK, lane('roadClosed', { vehicles: ['bicycle'] })], { cat: 'werk' }).veh, ['bicycle']);
  // …and a detour's list never narrows a closure that has none of its own.
  assert.equal(impactOf([WORK, lane('roadClosed'), reroute(['bicycle'])], { cat: 'werk' }).veh, undefined);
});

test('"De A6 is dicht" plus a detour outweighs the absence of a closure record (RWS parent situations)', () => {
  const texts = ['groot onderhoud A6 HRR Emmeloord-Lemmer nachtafsluiting fase 4A De A6 is dicht.'];
  // On a dual carriageway road the other direction stays open, so this is `rijbaan`…
  assert.deepEqual(impactOf([WORK, reroute()], { cat: 'werk', roadType: 'A', texts }), { imp: 'rijbaan', by: 'tekst' });
  // …and on a road with a single carriageway it really is shut.
  assert.deepEqual(impactOf([WORK, reroute()], { cat: 'werk', roadType: 'lokaal', texts }), { imp: 'dicht', by: 'tekst' });

  // Without a detour record there is nothing but prose; that is not enough.
  assert.equal(impactOf([WORK], { cat: 'werk', roadType: 'A', texts }).imp, 'onbekend');
  // And a real closure record still decides on its own.
  assert.equal(impactOf([WORK, lane('roadClosed'), reroute()], { cat: 'werk', roadType: 'A', texts }).imp, 'dicht');
});

test('"De A15 is afgesloten" plus a detour reads like "is dicht" (real RWS planning text)', () => {
  const texts = ['A15 Re Gorinchem-Deil', 'De A15 is afgesloten tussen Gorinchem en Deil. Verkeer wordt omgeleid via A27-A59-A2.'];
  assert.deepEqual(impactOf([WORK, reroute(), reroute()], { cat: 'werk', roadType: 'A', texts }), { imp: 'rijbaan', by: 'tekst' });
  assert.deepEqual(impactOf([WORK, reroute()], { cat: 'werk', roadType: 'lokaal', texts: ['Javastraat is afgesloten voor alle verkeer.'] }), {
    imp: 'dicht',
    by: 'tekst',
  });
});

test('"afgesloten in beide richtingen" on a motorway is dicht, not one carriageway (real A44 text)', () => {
  const texts = ['De A44 is afgesloten in beide richtingen tussen de N208 en de N206. Verkeer wordt omgeleid.'];
  assert.deepEqual(impactOf([WORK, reroute()], { cat: 'werk', roadType: 'A', texts }), { imp: 'dicht', by: 'tekst' });
});

test('a closed tunnel tube is a closed carriageway, whether it "is dicht" or "is afgesloten"', () => {
  // The "is dicht" reading of 2026-09 must not change: these RWS tunnel closures were rijbaan before.
  const dicht = ['De A2 tunnelbuis vanuit Eindhoven is dicht. Verkeer wordt door N2 tunnelbuis omgeleid.'];
  assert.equal(impactOf([WORK, reroute()], { cat: 'werk', roadType: 'A', texts: dicht }).imp, 'rijbaan');
  const afgesloten = ['De binnenbuis van de Drechttunnel richting Breda is afgesloten. Verkeer kan via de naastgelegen tunnelbuis rijden.'];
  assert.equal(impactOf([WORK, reroute()], { cat: 'werk', roadType: 'A', texts: afgesloten }).imp, 'rijbaan');
});

test('"is afgesloten" about a lane, ramp, path or car park is not a closure of the road', () => {
  const passable = [
    'De rijstrook is afgesloten, verkeer kan erlangs.',
    'De afrit Gorinchem is afgesloten.',
    'Het fietspad is afgesloten, fietsers via de rijbaan.',
    'De parkeerplaats is afgesloten.',
    'De A27 is afgesloten voor vrachtverkeer.',
  ];
  for (const text of passable) assert.equal(impactOf([WORK, reroute()], { cat: 'werk', roadType: 'A', texts: [text] }).imp, 'hinder', text);
});

test('Melvin "gevolg voor het verkeer" weg dicht wins over a lighter verdict (dropdown, not prose)', () => {
  // NDW03_615169 Delft: only SpeedManagement records, but the publisher picked "Weg dicht in beide richtingen".
  const ctx = { cat: 'werk', roadType: 'lokaal', delay: 'upToTenMinutes', speed: 30, gevolg: 'weg dicht in beide richtingen' };
  assert.deepEqual(impactOf([WORK, speed(30), speed(30)], ctx), { imp: 'dicht', by: 'gevolg', spd: 30 });
  // Without any measure record at all (the commonest shape) it still counts: the dropdown is data.
  assert.deepEqual(impactOf([WORK], { cat: 'werk', gevolg: 'weg dicht in beide richtingen' }), { imp: 'dicht', by: 'gevolg' });
  // One direction closed is `rijbaan`, on any road type.
  assert.deepEqual(impactOf([WORK], { cat: 'werk', roadType: 'lokaal', gevolg: 'weg dicht in een richting' }), { imp: 'rijbaan', by: 'gevolg' });
  // Both directions closed on a dual carriageway road outweighs a single carriagewayClosures record.
  assert.deepEqual(impactOf([WORK, lane('carriagewayClosures')], { cat: 'werk', roadType: 'N', gevolg: 'weg dicht in beide richtingen' }), {
    imp: 'dicht',
    by: 'beide',
  });
});

test('the gevolg label never narrows or overrides a closure the records publish', () => {
  // A closure the publisher restricted to bicycles stays restricted: "weg" is the cycle path there.
  const fiets = impactOf([WORK, lane('carriagewayClosures', { vehicles: ['bicycle'] })], { cat: 'werk', gevolg: 'weg dicht in beide richtingen' });
  assert.deepEqual(fiets, { imp: 'dicht', veh: ['bicycle'] });
  // One carriageway shut for lorries under "in beide richtingen" (N296, December 2026) is both of them, still for lorries only.
  const vracht = impactOf([WORK, lane('carriagewayClosures', { vehicles: ['lorry'] })], { cat: 'werk', roadType: 'N', gevolg: 'weg dicht in beide richtingen' });
  assert.deepEqual(vracht, { imp: 'dicht', veh: ['lorry'], by: 'beide' });
  // Closed in words only: there is no closed carriageway to explain.
  assert.deepEqual(impactOf([WORK, reroute()], { cat: 'werk', roadType: 'A', road: 'A6', gevolg: 'weg dicht in beide richtingen', texts: ['De A6 is dicht.'] }), { imp: 'dicht', by: 'gevolg' });
  // "Geen gevolgen" next to a closure record does not reopen the street.
  assert.deepEqual(impactOf([WORK, lane('roadClosed')], { cat: 'werk', gevolg: 'geen gevolgen voor verkeer' }), { imp: 'dicht' });
  // Other labels change nothing.
  assert.deepEqual(impactOf([WORK], { cat: 'werk', delay: 'upToTenMinutes', gevolg: 'snelheidsbeperking' }), { imp: 'hinder' });
});

test('review 2026-10-16: label "weg dicht" over a closure for every kind of traffic except cars — cars were left out', () => {
  // NDW03_630241 Mijnsherenlaan Rotterdam (asphalting) and NDW03_623782 Forel Ridderkerk: one roadClosed for
  // lorries, buses, tractors, mopeds and bicycles, label "Weg dicht in beide richtingen", detour for all traffic.
  // Works that let only cars through do not exist; the site said "Geldt niet voor auto's".
  const ctx = { cat: 'werk', roadType: 'lokaal', gevolg: 'weg dicht in beide richtingen' };
  const allButCars = lane('roadClosed', { vehicles: ['lorry', 'bus', 'agriculturalVehicle', 'moped', 'bicycle'] });
  assert.deepEqual(impactOf([WORK, allButCars], ctx), { imp: 'dicht', overruled: ['lorry', 'bicycle', 'moped', 'bus', 'agricultural'] });
  // Heavy traffic plus bicycles is enough; the detour does not have to be there.
  assert.deepEqual(impactOf([WORK, lane('roadClosed', { vehicles: ['heavyGoodsVehicle', 'bicycle'] })], ctx), { imp: 'dicht', overruled: ['lorry', 'bicycle'] });
  // Without the label the published list stands.
  assert.deepEqual(impactOf([WORK, allButCars], { cat: 'werk', roadType: 'lokaal' }), { imp: 'dicht', veh: ['lorry', 'bicycle', 'moped', 'bus', 'agricultural'] });
});

test('review 2026-10-16: label "weg dicht" + a cycle-path closure + a detour for ALL traffic → closed for everyone', () => {
  // NDW03_633892 Johan Willem Frisostraat Krabbendijke: roadClosed for bicycles, two detours without a vehicle list.
  const ctx = { cat: 'werk', roadType: 'lokaal', gevolg: 'weg dicht in beide richtingen' };
  const fiets = lane('roadClosed', { vehicles: ['bicycle'] });
  assert.deepEqual(impactOf([WORK, fiets, reroute(), reroute()], ctx), { imp: 'dicht', overruled: ['bicycle'] });
  // On a dual carriageway road the overruled carriageway closure counts as both directions, as the label says.
  const carriageway = lane('carriagewayClosures', { vehicles: ['bicycle'] });
  assert.deepEqual(impactOf([WORK, carriageway, reroute()], { ...ctx, roadType: 'N' }), { imp: 'dicht', by: 'beide', overruled: ['bicycle'] });
});

test('review 2026-10-16: a real cycle-path closure or lorry ban under the label "weg dicht" keeps its vehicle list', () => {
  const ctx = { cat: 'werk', roadType: 'lokaal', gevolg: 'weg dicht in beide richtingen' };
  // Cycle path, with a detour for cyclists (NDW03_538064 Europapad).
  assert.deepEqual(impactOf([WORK, lane('roadClosed', { vehicles: ['bicycle'] }), reroute(['bicycle'])], ctx), { imp: 'dicht', veh: ['bicycle'] });
  // Cycle path that also bans mopeds and tractors (NDW03_580394 Triathlonpad Almere): no heavy traffic in the list.
  const pad = lane('roadClosed', { vehicles: ['agriculturalVehicle', 'moped', 'bicycle'] });
  assert.deepEqual(impactOf([WORK, pad, reroute(['bicycle'])], ctx), { imp: 'dicht', veh: ['bicycle', 'moped', 'agricultural'] });
  // Lorry ban ("Fictieve afsluiting om vrachtwagens tegen te houden", NDW03_612293 Houtsberg).
  assert.deepEqual(impactOf([WORK, lane('roadClosed', { vehicles: ['lorry'] })], ctx), { imp: 'dicht', veh: ['lorry'] });
  // Heavy traffic only (NDW03_545958 N296 Roosteren), with a detour for lorries and buses.
  const zwaar = lane('roadClosed', { vehicles: ['lorry', 'bus', 'agriculturalVehicle'] });
  assert.deepEqual(impactOf([WORK, zwaar, reroute(['lorry', 'bus'])], ctx), { imp: 'dicht', veh: ['lorry', 'bus', 'agricultural'] });
});

test('"dicht bij" means NEAR in Dutch and must not read as a closure', () => {
  const texts = ['Werkzaamheden aan de rotonde, de afrit is dicht bij Hank'];
  assert.equal(impactOf([WORK, reroute()], { cat: 'werk', roadType: 'A', texts }).imp, 'hinder');
});

test('a closure read from the text is closed to everyone, whatever the detour is for', () => {
  // "De A6 is dicht" next to a detour for lorries must not become "alleen vrachtverkeer".
  assert.deepEqual(impactOf([WORK, reroute(['lorry'])], { cat: 'werk', roadType: 'lokaal', texts: ['De A6 is dicht.'] }), { imp: 'dicht', by: 'tekst' });
});

test('review 2026-10-12: "voor al het verkeer", abbreviations and line breaks', () => {
  const at = (texts, roadType = 'lokaal') => impactOf([WORK, reroute()], { cat: 'werk', roadType, texts }).imp;
  // "afgesloten voor al het verkeer" is a closure; "voor vrachtverkeer" stays one kind of traffic.
  assert.equal(at(['De Javastraat is afgesloten voor al het verkeer.']), 'dicht');
  // "t.h.v." does not end the sentence, so the lane stays the subject.
  assert.equal(at(['De rijstrook t.h.v. Vianen is afgesloten.'], 'A'), 'hinder');
  assert.deepEqual(sentencesOf('Afsluiting i.v.m. de bouw. Verkeer t.h.v. Vianen wordt omgeleid.'), ['Afsluiting i.v.m. de bouw', 'Verkeer t.h.v. Vianen wordt omgeleid']);
  // A line break inside "is dicht" keeps the reading it had before (whole text).
  assert.equal(at(['De A2 is\ndicht'], 'A'), 'rijbaan');
});

test('review 2026-10-16: the label only overrules a closure, and reads the detour over the whole situation', () => {
  const ctx = { cat: 'werk', roadType: 'lokaal', gevolg: 'weg dicht in beide richtingen' };
  // A lane closure for lorries and bicycles is no closure: the label raises it, nothing is "overruled".
  const lanes = { type: 'RoadOrCarriagewayOrLaneManagement', lane: 'laneClosures', vehicles: ['lorry', 'bicycle'] };
  assert.deepEqual(impactOf([WORK, lanes], ctx), { imp: 'dicht', by: 'gevolg' });
  // The detour for all traffic applies in another phase than this stretch: the closure still counts for everyone.
  const fiets = lane('roadClosed', { vehicles: ['bicycle'] });
  const detour = reroute();
  assert.deepEqual(impactOf([WORK, fiets], { ...ctx, allRecords: [WORK, fiets, detour] }), { imp: 'dicht', overruled: ['bicycle'] });
  assert.deepEqual(impactOf([WORK, fiets], ctx), { imp: 'dicht', veh: ['bicycle'] });
});

/* ------------------- 2026-11-12: which part of the road is closed ------------------- */

const ramp = (side, extra = {}) => lane('carriagewayClosures', { side, ...extra });

test('a closed on-ramp, off-ramp, connecting or parallel carriageway is not a closed road: hinder + part', () => {
  // Measured on the feeds of 2026-11-12: of Rijkswaterstaat's carriagewayClosures records 863 were
  // on an entry slip road, 602 on an exit, 140 on a connecting carriageway and 255 on the main one.
  // All of them read "Rijbaan dicht" while through traffic could simply drive on.
  assert.deepEqual(impactOf([WORK, ramp(['oprit'])], { cat: 'afsluiting', roadType: 'A' }), { imp: 'hinder', part: ['oprit'] });
  assert.deepEqual(impactOf([ramp(['afrit']), ramp(['oprit'])], { cat: 'afsluiting', roadType: 'A' }), { imp: 'hinder', part: ['oprit', 'afrit'] });
  assert.deepEqual(impactOf([ramp(['verbinding'])], { cat: 'afsluiting', roadType: 'A' }), { imp: 'hinder', part: ['verbinding'] });
  assert.deepEqual(impactOf([ramp(['parallel'])], { cat: 'afsluiting', roadType: 'N' }), { imp: 'hinder', part: ['parallel'] });
  // A `roadClosed` on a ramp is the ramp, not the road — also on a street, where a carriageway
  // closure otherwise shuts the street.
  assert.deepEqual(impactOf([lane('roadClosed', { side: ['oprit'] })], { cat: 'afsluiting', roadType: 'A' }), { imp: 'hinder', part: ['oprit'] });
  assert.deepEqual(impactOf([ramp(['afrit'])], { cat: 'afsluiting', roadType: 'lokaal' }), { imp: 'hinder', part: ['afrit'] });
  // The ramp's own vehicle list is kept.
  assert.deepEqual(impactOf([ramp(['afrit'], { vehicles: ['lorry'] })], { cat: 'afsluiting', roadType: 'A' }), { imp: 'hinder', veh: ['lorry'], part: ['afrit'] });
});

test('a closure of the main carriageway next to a closed ramp still decides, and names no part', () => {
  assert.deepEqual(impactOf([ramp(['afrit']), lane('carriagewayClosures')], { cat: 'afsluiting', roadType: 'A' }), { imp: 'rijbaan' });
  assert.deepEqual(impactOf([ramp(['oprit']), lane('roadClosed')], { cat: 'afsluiting', roadType: 'A' }), { imp: 'dicht' });
  // Melvin's label still makes it heavier: the publisher says one direction is shut.
  assert.deepEqual(impactOf([ramp(['oprit'])], { cat: 'afsluiting', roadType: 'N', gevolg: 'weg dicht in een richting' }), { imp: 'rijbaan', by: 'gevolg' });
});

test('"De verbindingsweg is afgesloten" plus a detour is not a closure of the road itself', () => {
  const texts = ['De verbindingsweg van de A27 naar de A59 is afgesloten. Verkeer wordt omgeleid.'];
  assert.equal(impactOf([WORK, reroute()], { cat: 'werk', roadType: 'A', texts }).imp, 'hinder');
  const parallel = ['De parallelbaan richting Utrecht is afgesloten. Verkeer rijdt over de hoofdrijbaan.'];
  assert.equal(impactOf([WORK, reroute()], { cat: 'werk', roadType: 'A', texts: parallel }).imp, 'hinder');
});

test('one carriageway in the records, "in beide richtingen afgesloten" in the text → dicht (real N57 Dampoort text)', () => {
  // Rijkswaterstaat publishes each direction as its own situation; both read "Rijbaan dicht"
  // under a title that says the road is shut both ways.
  const texts = ['SLOT | Dampoort N57 HRR dicht', 'Dampoort Aquaduct dicht. N57 in beide richtingen afgesloten. Het verkeer wordt lokaal omgeleid'];
  assert.deepEqual(impactOf([WORK, lane('carriagewayClosures'), reroute()], { cat: 'afsluiting', roadType: 'N', texts }), { imp: 'dicht', by: 'beide' });
  // The closure's own vehicle list stays: shut both ways for lorries is not shut for cars.
  assert.deepEqual(impactOf([lane('carriagewayClosures', { vehicles: ['lorry'] })], { cat: 'afsluiting', roadType: 'A', texts: ['De A9 is in beide richtingen afgesloten.'] }), {
    imp: 'dicht',
    veh: ['lorry'],
    by: 'beide',
  });
});

test('"beide richtingen" that is not about a closure of the road leaves the carriageway verdict alone', () => {
  const rec = [WORK, lane('carriagewayClosures')];
  const ctx = { cat: 'afsluiting', roadType: 'A' };
  // Real A1 Stroe text: both directions keep two lanes.
  assert.deepEqual(impactOf(rec, { ...ctx, texts: ['In beide richtingen zijn 2 rijstroken beschikbaar. Daarnaast zijn er toe en afritten bij aansluiting Stroe dicht.'] }), { imp: 'rijbaan' });
  // A path or a ramp shut both ways is not the road.
  assert.deepEqual(impactOf(rec, { ...ctx, texts: ['Het fietspad is in beide richtingen afgesloten.'] }), { imp: 'rijbaan' });
  // Real Westerscheldetunnel text: half an hour to set up contraflow, then traffic passes.
  const tunnel = ['Tussen 20.30 en 21.00 uur is de Westerscheldetunnel in beide richtingen afgesloten voor het instellen van tegenverkeer.'];
  assert.deepEqual(impactOf(rec, { ...ctx, roadType: 'N', texts: tunnel }), { imp: 'rijbaan' });
});

test('2026-11-12: "is volledig afgesloten", a closed tunnel without a verb, and a vierkantafsluiting are closures', () => {
  const work = (texts, roadType = 'A') => impactOf([WORK, reroute()], { cat: 'werk', roadType, texts });
  // Real RWS texts that read "Doorrijden mogelijk" on the site.
  assert.deepEqual(work(['Afsluiting N33 Delfzijl-Eemshaven', 'De N33 is volledig afgesloten. Er zijn omleidingen ingesteld.'], 'N'), { imp: 'dicht', by: 'tekst' });
  assert.deepEqual(work(['Schippholtunnel afgesloten van Amsterdam richting Den Haag, Schiphol bereikbaar, omleiding via A9 en A5']), { imp: 'rijbaan', by: 'tekst' });
  assert.deepEqual(work(['A22 HRR - Velsertunnel Vierkantafsluiting Test - 8 dec', 'Verkeer wordt omgeleid via de A9 Wijkertunnel']), { imp: 'rijbaan', by: 'tekst' });
  // No closure record, only the words: both ways when the text says so.
  assert.deepEqual(work(['SLOT | Dampoort N57 HRR dicht', 'Dampoort Aquaduct dicht. N57 in beide richtingen afgesloten. Het verkeer wordt lokaal omgeleid'], 'N'), { imp: 'dicht', by: 'tekst' });
  // "Volledig afgesloten" in one direction is one direction.
  assert.deepEqual(work(['De A4 is volledig afgesloten richting Den Haag.']), { imp: 'rijbaan', by: 'tekst' });
  // A cycle tunnel, a ramp, and a text without a detour record are not the road.
  assert.equal(work(['Fietstunnel afgesloten, fietsers worden omgeleid.']).imp, 'hinder');
  assert.equal(work(['Afrit Velsertunnel afgesloten.']).imp, 'hinder');
  assert.equal(impactOf([WORK], { cat: 'werk', roadType: 'A', texts: ['De N33 is volledig afgesloten.'] }).imp, 'onbekend');
});

test("2026-11-12: Melvin's own label is not read as a sentence about both directions", () => {
  // The label is weighed by the label rule: over a closure for some vehicles it means that list. Until
  // 2026-12-25 this read "one direction": then the label says both, for those same vehicles.
  const rec = [lane('carriagewayClosures', { vehicles: ['bicycle', 'moped'] })];
  const out = impactOf(rec, { cat: 'afsluiting', roadType: 'N', gevolg: 'weg dicht in beide richtingen', texts: ['Weg dicht in beide richtingen'] });
  assert.deepEqual(out, { imp: 'dicht', veh: ['bicycle', 'moped'], by: 'beide' });
  // …and over a closure for all traffic it still closes the road, as before.
  assert.deepEqual(impactOf([lane('carriagewayClosures')], { cat: 'afsluiting', roadType: 'N', gevolg: 'weg dicht in beide richtingen', texts: ['Weg dicht in beide richtingen'] }), { imp: 'dicht', by: 'beide' });
});

test('review 2026-11-12: the new closure wordings keep the guards of the old ones', () => {
  const work = (texts, roadType = 'N') => impactOf([WORK, reroute()], { cat: 'werk', roadType, texts }).imp;
  // One kind of traffic is not the road for everyone — also without a closure record to carry the list.
  assert.equal(work(['De N57 is in beide richtingen afgesloten voor vrachtverkeer.']), 'hinder');
  assert.equal(impactOf([lane('carriagewayClosures')], { cat: 'afsluiting', roadType: 'N', texts: ['De N57 is in beide richtingen afgesloten voor vrachtverkeer.'] }).imp, 'rijbaan');
  assert.equal(work(['De N57 is in beide richtingen afgesloten voor al het verkeer.']), 'dicht');
  assert.equal(work(['Aquaduct afgesloten voor fietsers']), 'hinder');
  assert.equal(work(['Maastunnel dicht voor gevaarlijke stoffen']), 'hinder');
  // "Dicht bij" is near.
  assert.equal(work(['Tunnel dicht bij Hank']), 'hinder');
  // A path named after the match.
  assert.equal(work(['Totaalafsluiting van de fietstunnel']), 'hinder');
  // A time without minutes is still a time: the records know the hours better.
  assert.equal(impactOf([lane('carriagewayClosures')], { cat: 'afsluiting', roadType: 'N', texts: ['In beide richtingen afgesloten tussen 21 en 5 uur.'] }).imp, 'rijbaan');
});

test('2026-11-12: all traffic sent over another motorway means this road is closed to it (real A22 Velsertunnel text)', () => {
  const texts = ['A22 HRL - Velsertunnel', 'Verkeer richting het Zuiden wordt omgeleid via de A9 links Wijkertunnel'];
  // Rijkswaterstaat files the tunnel closure as a closed entry slip road; the parent has a detour only.
  assert.deepEqual(impactOf([WORK, reroute()], { cat: 'werk', roadType: 'A', road: 'A22', texts }), { imp: 'rijbaan', by: 'tekst' });
  // A detour that stays on the road itself is the traffic of a closed ramp (real A27 Oosterhout text).
  const ramp = ['Het verkeer wordt omgeleid via de A27 en via het onderliggend wegennet'];
  assert.equal(impactOf([WORK, reroute()], { cat: 'werk', roadType: 'A', road: 'A27', texts: ramp }).imp, 'hinder');
  assert.equal(impactOf([WORK, reroute()], { cat: 'werk', roadType: 'A', road: 'A15', texts: ['Verkeer wordt omgeleid via A27-A59-A2-A15.'] }).imp, 'hinder');
  // No numbered road, a ramp as the subject, no road number of our own, or no detour record: no closure.
  assert.equal(impactOf([WORK, reroute()], { cat: 'werk', roadType: 'A', road: 'A58', texts: ['Het verkeer wordt via het onderliggend wegennet omgeleid.'] }).imp, 'hinder');
  assert.equal(impactOf([WORK, reroute()], { cat: 'werk', roadType: 'A', road: 'A22', texts: ['Verkeer vanaf de oprit wordt omgeleid via de A9.'] }).imp, 'hinder');
  assert.equal(impactOf([WORK, reroute()], { cat: 'werk', roadType: 'lokaal', texts }).imp, 'hinder');
  assert.equal(impactOf([WORK], { cat: 'werk', roadType: 'A', road: 'A22', texts }).imp, 'onbekend');
});

test('2026-12-24: the road named by its own number as shut is closed, also when the detour is only in words', () => {
  // Real RWS texts that read "Doorrijden mogelijk" under a title that says the opposite.
  const at = (recs, road, texts) => impactOf([WORK, ...recs], { cat: 'werk', roadType: road[0], road, texts, delay: 'betweenTenMinutesAndThirtyMinutes' });
  const closed = { imp: 'rijbaan', by: 'tekst' };
  assert.deepEqual(at([], 'A10', ['WK 02 - A10 Rechts Z->W dicht - wknd', 'De A10 is dicht. Er is een omleiding ingesteld.']), closed);
  assert.deepEqual(at([reroute()], 'A2', ['Vierkant nachtafsluiting A2 HRL Urmond - Born', 'A2 dicht tussen Urmond en Born. Er is een omleiding ingesteld.']), closed);
  assert.deepEqual(at([reroute()], 'A2', ['A2 richting Eindhoven dicht tussen knooppunt het Vonderen en Kelpen Oler. Verkeer wordt omgeleid.']), closed);
  assert.deepEqual(at([], 'N7', ['De hoofdrijbaan is dicht. Er is een lokale omleiding ingesteld.']), closed);
  assert.deepEqual(at([], 'A50', ['Nachtafsluiting A50HRL, verkeer wordt lokaal en via het hoofdwegennet omgeleid']), closed);
  // The A7 is called N7 around Groningen: one road, two letters.
  assert.deepEqual(at([], 'A7', ['Stremming N7 Westerbroek-knp Euvelgunne', 'De N7 is dicht. Er is een omleiding ingesteld.']), closed);
});

test('2026-12-24: "volledig afgesloten" on a motorway is the whole carriageway, not the other direction too', () => {
  const at = (road, texts, recs = []) => impactOf([WORK, ...recs], { cat: 'werk', roadType: road[0], road, texts });
  // RWS01_SP466960 (A37, 30 Sep 2026): every record of the family is for one direction, and towards
  // Hoogeveen one lane stayed open that night.
  assert.deepEqual(at('A37', ['De A37 is volledig afgesloten. Er is een omleiding ingesteld bij aansluiting Zwartemeer.']), { imp: 'rijbaan', by: 'tekst' });
  assert.equal(at('A12', ['De A12 is in beide richtingen volledig afgesloten. Er is een omleiding ingesteld.']).imp, 'dicht');
  // An N-road mostly has one carriageway for both directions: the stricter reading stays.
  assert.equal(at('N201', ['De N201 is volledig afgesloten. Er is een omleiding ingesteld.']).imp, 'dicht');
  // With a detour record the reading of 12 November stays (N33, A9: both ways in the records too).
  assert.equal(at('A9', ['De A9 is volledig afgesloten. Er zijn omleidingen ingesteld.'], [reroute()]).imp, 'dicht');
});

test('2026-12-24: more ways to say that this road is shut (September texts that read "Doorrijden mogelijk")', () => {
  const at = (road, texts, recs = [reroute()]) => impactOf([WORK, ...recs], { cat: 'werk', roadType: road[0], road, texts, delay: 'betweenThirtyMinutesAndOneHour' }).imp;
  assert.equal(at('A59', ['Voor deze werkzaamheden dient de rijbaan geheel afgesloten te zijn']), 'rijbaan');
  assert.equal(at('A59', ['Voor het asfalteren dient de A59 in beide richtingen te worden afgesloten tussen knooppunt Zonzeel, Hooipolder en aansluiting Waalwijk']), 'dicht');
  assert.equal(at('A50', ['De A50 wordt afgesloten tussen aansluiting Ekkersrijt en aansluiting Veghel']), 'rijbaan');
  assert.equal(at('N294', ['Verlengde weekendafsluiting N294']), 'rijbaan');
  assert.equal(at('A27', ['De A27 is ter hoogte van knooppunt Hooipolder afgesloten']), 'rijbaan');
  assert.equal(at('N2', ['Weekendafsluiting N2 kp de Hogt - kp Leenderheide']), 'rijbaan');
  assert.equal(at('A9', ['A9 tussen Haarlem en Beverwijk dicht']), 'rijbaan');
  assert.equal(at('A2', ['A2 Nachtafsluiting HRR Gronsveld - Eijsden']), 'rijbaan');
  // Not the road: a lane, a parallel road, a connection, an exit or a crossing somewhere in the sentence.
  for (const s of ['N201 tussen Loenen en Vreeland linkerrijstrook dicht', 'N201 tussen Loenen en Vreeland parallelweg dicht', 'N201 tussen Loenen en Vreeland verbinding met de N402 dicht', 'N201 tussen Loenen en Vreeland de afslag Loenen dicht', 'N201 ter hoogte van Loenen kruising met de Rijksstraatweg dicht', 'Voor het werk dient de N201 deels te worden afgesloten']) {
    assert.equal(at('N201', [s]), 'hinder', s);
  }
});

test('2026-12-24: a sentence about a ramp, a connector, a parallel carriageway or one kind of traffic closes no motorway', () => {
  const at = (road, texts, recs = [reroute()]) => impactOf([WORK, ...recs], { cat: 'werk', roadType: road[0], road, texts }).imp;
  // Real September texts; the records said 0 of 3 lanes closed and the A2 read shut for five days.
  assert.equal(at('A2', ['Afrit Urmond is dicht']), 'hinder');
  assert.equal(at('A2', ['Toerit Born ri. Maastricht is dicht']), 'hinder');
  assert.equal(at('A15', ['De parallelrijbaan van de A15 is dicht']), 'hinder');
  assert.equal(at('A35', ['De verbindingsboog van de A35 naar de A1 is dicht']), 'hinder');
  // The road named next to the ramp is the road.
  for (const s of ['Afrit Barnveld en de A30 is dicht', 'Toerit Barnveld en A30 zijn dicht', 'Toerit Barnveld en de hoofdrijbaan zijn dicht', 'Afrit Barnveld dicht, ook de A30 is dicht']) assert.equal(at('A30', [s]), 'rijbaan', s);
  // The own-road wording: made-up sentences with a detour in words only, so nothing else is reported.
  const words = (road, s) => at(road, [`${s}. Verkeer wordt omgeleid.`], []);
  for (const [road, s] of [['A1', 'A1 richting Amsterdam linkerrijstrook dicht'], ['A27', 'A27 richting Breda verbinding A58 dicht'], ['N201', 'N201 richting Hilversum afslag Loenen dicht'], ['N201', 'N201 afgesloten tussen de Randweg en de Dorpsstraat voor fietsers']]) assert.equal(words(road, s), 'onbekend', s);
  // Words that do not name another part of the road leave it shut: the melding may run for exactly that day.
  for (const s of ['N201 dicht op 3 november', 'N201 afgesloten tot 3 november', 'N201 richting Hilversum dicht, toerit Loenen ook']) assert.equal(words('N201', s), 'rijbaan', s);
});

test('review 2026-12-24: a ramp, connector or junction in any wording closes no motorway, the road between two of them does', () => {
  const at = (road, s, recs = [reroute()]) => impactOf([WORK, ...recs], { cat: 'werk', roadType: road[0], road, texts: [`${s}. Er is een omleiding ingesteld.`] }).imp;
  const passable = [
    ['A73', 'De verbindingsweg A73 vanuit Nijmegen naar de A2 richting Maastricht is dicht'], // RWS01_SP462262, September 2026
    ['A2', 'De toeritten Urmond zijn dicht'],
    ['A2', 'De toeritten Urmond zijn afgesloten'],
    ['A2', 'De verbindingswegen zijn dicht'],
    ['A17', 'Aansluiting 25 Zevenbergen is afgesloten, verkeer wordt omgeleid via de A16'],
    ['A15', 'De parallelrijbaan van de A15 van knooppunt Ridderkerk tot knooppunt Vaanplein is dicht'],
    ['A15', 'A15 richting Nijmegen toeritten dicht'],
    ['A15', 'A15 vanuit Gorinchem naar de A27 dicht'],
    ['A2', 'A2 richting Utrecht aansluiting 29 dicht'],
    ['A2', 'A2 richting Utrecht is niet meer dicht'],
    ['A2', 'A2 dicht, 1 rijstrook beschikbaar'],
    ['A2', 'A2 dicht, verkeer over 1 rijstrook'],
    ['A4', 'Nachtafsluiting A4 H-boog Badhoevedorp - Amstelveen'],
    ['A2', 'Nachtafsluiting A2 afrit Echt - Born'],
    ['A15', 'Nachtafsluiting A15 Botlekbrug'],
  ];
  for (const [road, s] of passable) assert.equal(at(road, s), 'hinder', s);
  // Never "Doorrijden mogelijk" for these: the ramp or junction is only where the closure begins or ends.
  const shut = [
    ['A2', 'Aansluiting Urmond tot aansluiting Born is dicht'],
    ['A2', 'De A2 afrit 45 tot en met 47 is dicht'],
    ['A2', 'De A2 is tussen afrit 45 en afrit 47 afgesloten'],
    ['A2', 'A2 van aansluiting Urmond tot aansluiting Born afgesloten'],
    ['A2', 'A2 ter hoogte van afrit Echt dicht'],
    ['A2', 'De A2 richting Maastricht vanaf aansluiting Urmond dicht'],
    ['A2', 'Nachtafsluiting A2 Urmond - Born'],
    ['A2', 'A2 richting Eindhoven volledig afgesloten, voor vrachtverkeer geldt een aparte route'],
    ['A27', 'A27 HRR dicht, 2 van de 2 rijstroken dicht'],
  ];
  for (const [road, s] of shut) assert.equal(at(road, s), 'rijbaan', s);
});

test('2026-12-24: a tube that takes the traffic of both directions is no closed tunnel', () => {
  const work = (texts) => impactOf([WORK, reroute()], { cat: 'werk', roadType: 'A', road: 'A10', texts }).imp;
  assert.equal(work(['Zeeburgertunnel Westbuis dicht. Tegenverkeer in de Oostbuis.']), 'hinder');
  assert.equal(work(['Zeeburgertunnel Westbuis dicht. Beide richtingen door de Oostbuis.']), 'hinder');
  assert.equal(work(['Zeeburgertunnel Westbuis dicht. Verkeer wordt omgeleid via de Coentunnel.']), 'rijbaan');
});

test('2026-10-05: a motorway of which one carriageway takes the traffic of both directions is not shut (A6 Ketelbrug)', () => {
  const measures = [reroute(), WORK];
  const ctx = { cat: 'werk', road: 'A6', roadType: 'A', delay: 'betweenTenMinutesAndThirtyMinutes' };
  const title = '4-0 systeem op het werkvak Ketelbrug - Urk';
  // The two carriageways are two situations with the same words: both read "dicht" for two times eleven days.
  for (const words of ['Verkeer rijdt door systeem op HRR . HRL is afgesloten', 'Verkeer rijdt door systeem op HRL . HRR is afgesloten']) {
    assert.deepEqual(impactOf(measures, { ...ctx, texts: [title, words] }), { imp: 'hinder' });
    // What the records and the label say still counts.
    assert.equal(impactOf([...measures, lane('carriagewayClosures')], { ...ctx, texts: [title, words] }).imp, 'rijbaan');
    assert.equal(impactOf(measures, { ...ctx, texts: [title, words], gevolg: 'weg dicht in beide richtingen' }).imp, 'dicht');
  }
  // The name of the system alone does not open the road: the N247 and the N261 were shut to build one (September 2026).
  assert.equal(impactOf(measures, { ...ctx, texts: [title, 'HRL is afgesloten'] }).imp, 'rijbaan');
  assert.equal(impactOf(measures, { ...ctx, texts: ['De A6 is afgesloten: het verkeer wordt omgezet naar een 4-0 systeem op HRL.'] }).imp, 'rijbaan');
});

test('2026-12-24: the word "omgeleid" does not back a stretch in which the detour record is not in force', () => {
  // A melding of three months whose detour, and closure, is one weekend in January.
  const ctx = { cat: 'werk', roadType: 'N', road: 'N294', texts: ['De N294 is dicht. Verkeer wordt omgeleid.'] };
  const all = [WORK, reroute()];
  assert.equal(impactOf(all, { ...ctx, allRecords: all }).imp, 'rijbaan');
  assert.notEqual(impactOf([WORK], { ...ctx, allRecords: all }).imp, 'rijbaan');
  assert.equal(impactOf([WORK], { ...ctx, allRecords: [WORK] }).imp, 'rijbaan', 'without a detour record the words are all there is');
});

test('2026-12-24: a street the publisher calls shut, next to a detour record, is shut', () => {
  const street = (texts, recs = [reroute()], road) => impactOf([WORK, ...recs], { cat: 'werk', roadType: road ? 'N' : 'lokaal', road, texts, delay: 'upToTenMinutes' });
  // Live on 24 Dec 2026 as "Doorrijden mogelijk": Kostverlorenstraat (Zandvoort), Oostvest (Haarlem), Stiens, Doorn.
  for (const s of ['Spoed afsluiting i.v.m. risico inzakken riool', 'Wegafsluiting', 'Omleiding wegens afsluiting weg', 'Afsluiting ivm rioolwerkzaamheden', 'Afsluiting van de weg voor al het verkeer']) {
    assert.deepEqual(street([s]), { imp: 'dicht', by: 'tekst' }, s);
  }
  // Another part of the street, one kind of traffic, hours, or a closure that is lifted or denied.
  for (const s of ['Afsluiting rijwielpad', 'Afsluiting vrachtverkeer Wintelre', 'Afsluiting park Beverwaard', 'Afsluiting P plaats', 'Afsluiting halve weg', 'Afsluiting oprit', 'Afsluiting voor fietsers', 'Afsluiting van 20.00 tot 05.00 uur', 'Afsluiting en rijstrookafzetting vervallen op 26 mei', 'Er is geen afsluiting van de weg']) {
    assert.equal(street([s]).imp, 'hinder', s);
  }
  assert.equal(street(['Wegafsluiting'], []).imp, 'hinder', 'words alone are not enough on a street');
  // With Melvin's label next to the words, the label is the reason the site quotes: it is the clearer one.
  const label = { cat: 'werk', roadType: 'lokaal', gevolg: 'weg dicht in beide richtingen', texts: ['Afsluiting beide richtingen'] };
  assert.deepEqual(impactOf([WORK, reroute()], label), { imp: 'dicht', by: 'gevolg' });
  assert.equal(street(['Wegafsluiting'], [reroute()], 'N201').imp, 'hinder', 'a numbered road has its own wording');
});

test('2026-12-24: a sentence that shuts another numbered road does not close this one', () => {
  // The works on the A58 lie on the connector to the closed N57 (RWS01_SP465601, 28 Sep 2026).
  const dampoort = ['Dampoort Aquaduct dicht. N57 in beide richtingen afgesloten.'];
  const at = (road, texts, mainSide) => impactOf([WORK, reroute()], { cat: 'werk', roadType: road[0], road, texts, mainSide }).imp;
  assert.equal(at('A58', dampoort, ['verbinding']), 'hinder');
  assert.equal(at('A15', ['De A24 richting Hoek van Holland is afgesloten'], ['verbinding']), 'hinder');
  assert.equal(at('N57', dampoort, ['verbinding']), 'dicht', 'its own number');
  assert.equal(at('A58', dampoort, undefined), 'dicht', 'works on the main carriageway: the stricter reading');
  // Words that name no other road stay about this one: the Velsertunnel is filed as a closed slip road.
  for (const s of ['Verkeer richting het Zuiden wordt omgeleid via de A9 links Wijkertunnel', 'Velsertunnel afgesloten', 'De hoofdrijbaan is dicht', 'De tunnel is volledig afgesloten']) assert.notEqual(at('A22', [s], ['oprit']), 'hinder', s);
});

test('2026-12-24: what the own-road wording must not close', () => {
  const at = (road, texts, recs = [reroute()]) => impactOf([WORK, ...recs], { cat: 'werk', roadType: road[0], road, texts, delay: 'upToTenMinutes' }).imp;
  // No word about a detour: "N35 HRR dicht" stood on a melding of four months of single nights.
  assert.equal(at('N35', ['N35 HRR dicht'], []), 'hinder');
  // Another road, a ramp, a connector, a parallel carriageway, one kind of traffic, "near".
  assert.equal(at('A8', ['A7 tussen Zaandam en Wijdewormer dicht, omleiding via de A8 - N246 - N244']), 'hinder');
  assert.equal(at('A2', ['A2 HRR afrit Echt (45) dicht, verkeer wordt omgeleid']), 'hinder');
  assert.equal(at('A27', ['In knooppunt Almere is de verbinding van de A27 vanuit Utrecht naar de A6 richting Lelystad dicht. Verkeer wordt omgeleid.']), 'hinder');
  assert.equal(at('A27', ['Parallelbaan A27 en Verbindingsweg richting A15 Rotterdam dicht, omleiding via af- en toerit Arkel']), 'hinder');
  assert.equal(at('A27', ['A27 dicht voor vrachtverkeer. Er is een omleiding ingesteld.']), 'hinder');
  assert.equal(at('N360', ['N360 dicht bij Bedum, verkeer wordt omgeleid']), 'hinder');
  assert.equal(at('N272', ['N272 weekendafsluiting (A73 afrit Boxmeer)']), 'hinder');
  assert.equal(at('A2', ['Nachtafsluiting A2 HRL afrit Echt, verkeer wordt omgeleid']), 'hinder');
  assert.equal(at('A2', ['A2 HRL Deil-Everdingen twee rijstroken afgesloten in WBU']), 'hinder');
  // The N2 runs beside the A2 at Eindhoven: a road of its own.
  assert.equal(at('A2', ['De N2 is dicht. Er is een omleiding ingesteld.'], []), 'hinder');
  // A clock time: the records know the hours better.
  assert.equal(at('N201', ['N201 dicht van 21.00 tot 05.00 uur, verkeer wordt omgeleid']), 'hinder');
  // The bridge is shut, the road goes on through the tunnel.
  assert.equal(at('A15', ['De Botlekbrug richting Rotterdam is gestremd voor alle verkeer. Overig verkeer wordt omgeleid via de Botlektunnel.', 'A15 Re Botlekbrug nachtafsluiting(Contra)']), 'hinder');
});

test('2026-12-24: a tunnel whose name and "dicht" have the road or the tube in between', () => {
  const work = (texts, recs = [reroute()]) => impactOf([WORK, ...recs], { cat: 'werk', roadType: 'A', road: 'A58', texts }).imp;
  assert.equal(work(['Vlaketunnel (A58) dicht.', 'SLOT | Vlaketunnel HRL dicht']), 'rijbaan');
  assert.equal(work(['Zeeburgertunnel Westbuis dicht, verkeer wordt omgeleid via de ring A10/Coentunnel']), 'rijbaan');
  assert.equal(work(['Fietstunnel Westbuis dicht, fietsers worden omgeleid']), 'hinder');
  assert.equal(work(['Vlaketunnel HRL dicht bij Kapelle']), 'hinder');
});

test('2026-12-24: a label over a whole calendar year does not say when the road is shut (s116 IJ-Tunnel)', () => {
  // Amsterdam files one melding per tunnel and per year with "Weg dicht in beide richtingen" and the
  // detour routes; the nights it is really shut come as meldingen of their own.
  const label = { cat: 'werk', roadType: 'S', gevolg: 'weg dicht in beide richtingen' };
  assert.deepEqual(impactOf([WORK, reroute()], label), { imp: 'dicht', by: 'gevolg' });
  const year = { ...label, yearNotice: true };
  assert.deepEqual(impactOf([WORK, reroute()], year), { imp: 'onbekend', by: 'jaar' });
  // Unknown, never "Doorrijden mogelijk": the label did say the road is shut at some time.
  assert.equal(impactOf([WORK, reroute(), lane('laneClosures', { lanesRestricted: 1 })], { ...year, lanes: { closed: 1 } }).imp, 'onbekend');
  // A closure in the records or in the words is one, whatever the length of the melding.
  assert.deepEqual(impactOf([lane('roadClosed'), reroute()], year), { imp: 'dicht' });
  assert.deepEqual(impactOf([lane('carriagewayClosures'), reroute()], { ...year, roadType: 'N' }), { imp: 'dicht', by: 'beide' });
  assert.equal(impactOf([WORK, reroute()], { ...year, roadType: 'N', road: 'N200', texts: ['De N200 is afgesloten'] }).imp, 'dicht');
});

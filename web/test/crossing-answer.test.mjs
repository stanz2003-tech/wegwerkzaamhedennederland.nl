/**
 * The answer on the page of a bridge or tunnel: "Is de Merwedebrug dicht?" is answered about the
 * bridge, and work on the road beside it is said to be beside it. On 24 December 2026 the page of
 * the Buitenrustbrug said "Dicht bij Haarlem" and that of the Wantijbrug "Dicht op 3 plekken".
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { agenda, answer, bridgeSelect, lasting, stripModel } from './helpers/src.mjs';

const { answerFor } = answer;
const { bridgeProfile, bridgeSubject, selectBridgeItems } = bridgeSelect;

const NOW = Date.parse('2026-11-04T12:00:00Z');
const PLACE = { slug: 'wantijbrug', name: 'Wantijbrug', road: 'N3', lon: 4.7, lat: 51.81 };
const KM_LAT = 1 / 110.574;
const KM_LON = 1 / (111.32 * Math.cos((51.81 * Math.PI) / 180));
const line = (...points) => ({ type: 'LineString', coordinates: points.map(([x, y]) => [PLACE.lon + x * KM_LON, PLACE.lat + y * KM_LAT]) });
const OVER = line([0, 2], [0, -2]);
const BESIDE = line([0, 0.4], [0, 3]);

let seq = 0;
function melding({ road = 'N3', title = 'N3 · Dordrecht', imp = 'rijbaan', geometry = OVER, start = '2026-11-02T06:00:00Z', end = '2026-11-20T16:00:00Z', sub = 'roadClosed', lc, ...d } = {}) {
  seq += 1;
  const id = `x${seq}`;
  return {
    f: { type: 'Feature', geometry, properties: { id, cat: 'afsluiting', sub, sev: 3, title, start, end, src: 'Rijkswaterstaat', imp, ...(road ? { road } : {}), ...(lc ? { lc } : {}) } },
    d: { id, ...d },
  };
}
const THERE = { dir: 'positive', from: 'Dordrecht', to: 'Papendrecht' };
const BACK = { dir: 'negative', from: 'Papendrecht', to: 'Dordrecht' };
const BOTH = { imp: 'dicht', dir: 'positive', from: 'Dordrecht', to: 'Papendrecht', gevolg: 'Weg dicht in beide richtingen' };

function pageOf(items, place = PLACE) {
  const profile = bridgeProfile(place);
  return { items: selectBridgeItems(items, profile), subject: bridgeSubject(profile) };
}
function ask(items, { place, mode = 'auto', when = { kind: 'moment', at: NOW } } = {}) {
  const page = pageOf(items, place);
  const { headline, timePhrase, subline, specifics, closedCount, closedLeft } = answerFor(page.items, mode, when, page.subject, NOW);
  return { headline, timePhrase, subline, specifics, closedCount, closedLeft };
}

describe('the crossing itself is shut', () => {
  it('the headline names it, both ways', () => {
    const a = ask([melding(BOTH)]);
    assert.equal(a.headline, 'Wantijbrug dicht, in beide richtingen');
    assert.equal(a.timePhrase, 'tot vr 20 nov 17:00');
    assert.deepEqual(a.specifics, []);
  });

  it('in one direction, with what that means', () => {
    const a = ask([melding(THERE)]);
    assert.equal(a.headline, 'Wantijbrug dicht in één richting, richting Papendrecht');
    assert.equal(a.subline, 'Rijd je richting Papendrecht, houd dan rekening met een omleiding.');
  });

  it('one melding per direction shuts it both ways; meldingen that name another end do not', () => {
    assert.equal(ask([melding(THERE), melding(BACK)]).headline, 'Wantijbrug dicht, in beide richtingen');
    const a = ask([melding(THERE), melding({ ...THERE, to: 'A15: Papendrecht' })]);
    assert.equal(a.headline, 'Wantijbrug dicht in één richting, richting Papendrecht');
    assert.equal(a.closedCount, 1);
  });

  it('each direction has its own line when they end at different moments', () => {
    const a = ask([melding(THERE), melding({ ...BACK, end: '2026-11-10T04:00:00Z' })]);
    assert.equal(a.headline, 'Wantijbrug dicht, in beide richtingen');
    assert.equal(a.timePhrase, '');
    assert.deepEqual([...a.specifics].sort(), ['Richting Dordrecht: tot di 10 nov 05:00', 'Richting Papendrecht: tot vr 20 nov 17:00']);
  });

  // The N206 in Leiden, September 2026: "in beide richtingen, tot di 20 okt 07:00, daarna weg dicht".
  it('one melding per direction, then one for both: the end is that of the whole closure', () => {
    const next = melding({ ...BOTH, start: '2026-11-20T16:00:00Z', end: '2026-12-18T16:00:00Z' });
    const a = ask([melding(THERE), melding(BACK), next]);
    assert.equal(a.headline, 'Wantijbrug dicht, in beide richtingen');
    assert.equal(a.timePhrase, 'tot vr 18 dec 17:00');
    assert.equal(ask([melding(THERE), next]).timePhrase, 'tot vr 20 nov 17:00, daarna weg dicht', 'in one direction now: that is news');
  });

  // The Buitenrustbrug, December 2026: neither direction has a name.
  it('directions without a name that end at different moments: both ways up to the first end', () => {
    const [north, south] = [melding({ dir: 'positive', end: '2026-11-10T04:00:00Z' }), melding({ dir: 'negative' })];
    // "Weg dicht" that names no direction: nobody says that the other side is open then.
    const [up, down] = [melding({ imp: 'dicht', dir: 'positive', end: '2026-11-10T04:00:00Z' }), melding({ imp: 'dicht', dir: 'negative' })];
    const cases = [
      ['tot di 10 nov 05:00, daarna dicht in één richting', [[north, south], [south, north], [up, south], [south, up]]],
      ['tot vr 20 nov 17:00', [[up, down], [down, up], [down, north], [north, down]]],
    ];
    for (const [until, pairs] of cases) {
      for (const items of pairs) {
        const a = ask(items);
        assert.equal(a.headline, 'Wantijbrug dicht, in beide richtingen');
        assert.equal(a.timePhrase, until);
        assert.deepEqual(a.specifics, []);
      }
    }
    const longer = melding({ dir: 'positive', end: '2026-11-14T04:00:00Z' });
    assert.equal(ask([north, south, longer]).timePhrase, 'tot za 14 nov 05:00, daarna dicht in één richting', 'the direction that opens first is shut twice');
  });

  it('a bridge is never shut in part', () => {
    assert.equal(ask([melding(BOTH), melding({ ...BOTH, end: '2026-12-18T16:00:00Z' })]).timePhrase, 'tot vr 18 dec 17:00');
    assert.equal(ask([melding({ ...BOTH, geometry: BESIDE }), melding({ ...BOTH, geometry: BESIDE, end: '2026-12-18T16:00:00Z' })]).timePhrase, 'een deel tot vr 18 dec 17:00', 'the road beside it can be');
  });

  it('a closure that ends at the bridge is said from where it comes', () => {
    const upToIt = { dir: 'positive', from: 'Dordrecht', to: 'Wantijbrug' };
    const a = ask([melding(upToIt)]);
    assert.equal(a.headline, 'Wantijbrug dicht in één richting, vanuit Dordrecht');
    assert.equal(a.subline, 'Rijd je vanuit Dordrecht, houd dan rekening met een omleiding.');
    assert.equal(ask([melding({ ...upToIt, from: undefined })]).headline, 'Wantijbrug dicht in één richting');
    assert.equal(ask([melding({ ...upToIt, geometry: BESIDE }), melding(BACK)]).specifics[0], 'Vlak bij de brug: vanuit Dordrecht, tot vr 20 nov 17:00');
  });

  it('a bridge without a name of its own is "Brug", and a tunnel is a tunnel', () => {
    assert.equal(ask([melding(BOTH)], { place: { ...PLACE, slug: 'schipbeek', name: 'Brug over de Schipbeek' } }).headline, 'Brug dicht, in beide richtingen');
    assert.equal(ask([melding(BOTH)], { place: { ...PLACE, slug: 'merwedebrug-bij-papendrecht', name: 'Merwedebrug bij Papendrecht' } }).headline, 'Merwedebrug dicht, in beide richtingen');
    assert.equal(ask([melding(THERE)], { place: { ...PLACE, slug: 'noordtunnel', name: 'Noordtunnel' } }).headline, 'Noordtunnel dicht in één richting, richting Papendrecht');
  });
});

describe('the road beside it is shut', () => {
  it('says so, and names the road', () => {
    const a = ask([melding({ ...THERE, geometry: BESIDE })]);
    assert.equal(a.headline, 'N3 dicht in één richting vlak bij de brug, richting Papendrecht');
    const afterTheTunnel = melding({ ...BOTH, geometry: line([0, 0.7], [0, 3]) });
    assert.equal(ask([afterTheTunnel], { place: { ...PLACE, slug: 'noordtunnel', name: 'Noordtunnel' } }).headline, 'N3 dicht vlak bij de tunnel, in beide richtingen');
  });

  it('several stretches beside it are one answer', () => {
    const a = ask([melding({ ...THERE, geometry: BESIDE }), melding({ ...THERE, to: 'De Staart', geometry: line([0, -0.3], [0, -0.9]), end: '2026-11-25T16:00:00Z' })]);
    assert.equal(a.headline, 'N3 dicht in één richting vlak bij de brug, richting Papendrecht');
    assert.equal(a.timePhrase, 'een deel tot wo 25 nov 17:00');
    assert.equal(a.closedCount, 1);
  });

  it('a street of the town is named, and never called the numbered road', () => {
    const street = melding({ road: null, title: 'Sluisdijk, Dordrecht', imp: 'dicht', desc: 'Werk bij de Wantijbrug.', geometry: line([0.1, 0.1], [0.4, 0.1]), street: 'Sluisdijk' });
    assert.equal(ask([street]).headline, 'Sluisdijk dicht vlak bij de brug');
  });
});

describe('one tube or side is shut, and the traffic goes through the other', () => {
  const TUNNEL = { ...PLACE, slug: 'drechttunnel', name: 'Drechttunnel', road: 'A16' };
  const tube = (d = {}) => melding({ road: 'A16', title: 'A16 · De buitenbuis van de Drechttunnel richting Breda is afgesloten. Verkeer kan via de naastgelegen tunnelbuis rijden.', ...THERE, ...d });

  it('the road is shut there, never "the tunnel"', () => {
    assert.equal(ask([tube()], { place: TUNNEL }).headline, 'A16 dicht in één richting in de tunnel, richting Papendrecht');
    assert.equal(ask([tube(), tube(BACK)], { place: TUNNEL }).headline, 'A16 dicht in de tunnel, in beide richtingen');
    assert.equal(ask([tube()], { place: TUNNEL }).timePhrase, 'tot vr 20 nov 17:00');
    const whole = melding({ road: 'A16', title: 'A16 · Dordrecht', ...BOTH });
    assert.equal(ask([tube(), whole], { place: TUNNEL }).headline, 'Drechttunnel dicht, in beide richtingen', 'another melding shuts all of it');
  });

  it('also in the agenda and the description', () => {
    const page = pageOf([tube()], TUNNEL);
    assert.deepEqual(agenda.agendaRows(page.items, 'auto', page.subject, NOW).slice(0, 1).map((r) => r.text), ['A16 in de tunnel richting Papendrecht']);
    assert.deepEqual(lasting.lastingClosures(page.items, 'auto', page.subject, NOW).named, [{ name: 'A16 in de tunnel richting Papendrecht', when: 'tot vr 20 nov' }]);
    // Beside the tunnel there is no other tube to tell apart.
    const beside = pageOf([{ ...tube(), f: { ...tube().f, geometry: line([0, 1], [0, 3]) } }], TUNNEL);
    assert.deepEqual(agenda.agendaRows(beside.items, 'auto', beside.subject, NOW).slice(0, 1).map((r) => r.text), ['vlak bij de tunnel richting Papendrecht']);
  });
});

describe('a street or a path beside the crossing', () => {
  const street = (title, d = {}) => melding({ road: null, title: `${title}, Dordrecht`, imp: 'dicht', desc: 'Werk bij de Wantijbrug.', geometry: line([0.1, 0.1], [0.4, 0.1]), street: title, ...d });
  const own = melding({ ...THERE, geometry: BESIDE, end: '2026-11-05T05:00:00Z' });

  // The Nieuwe Roversbrug, 30 September 2026: "N206 dicht vlak bij de brug, in beide richtingen, tot
  // wo 11 nov 06:30". The N206 was shut one way until the next morning; the rest was the Zeeweg.
  it('is another place than the road itself: each has its own direction and end', () => {
    const a = ask([own, street('Zeeweg', { gevolg: 'Weg dicht in beide richtingen' })]);
    assert.equal(a.headline, 'Dicht op 2 plekken');
    assert.deepEqual([...a.specifics].sort(), ['Vlak bij de brug: richting Papendrecht, tot do 5 nov 06:00', 'Zeeweg vlak bij de brug: tot vr 20 nov 17:00']);
    assert.equal(a.closedCount, 2);
    const two = ask([street('Zeeweg'), street('Sluisdijk')]);
    assert.equal(two.headline, 'Dicht op 2 plekken');
    assert.deepEqual([...two.specifics].sort(), ['Sluisdijk vlak bij de brug', 'Zeeweg vlak bij de brug']);
  });

  it('the bridge itself is still the answer when that is shut too', () => {
    const a = ask([melding(BOTH), street('Zeeweg', { end: '2026-12-18T16:00:00Z' })]);
    assert.equal(a.headline, 'Wantijbrug dicht, in beide richtingen');
    assert.deepEqual(a.specifics, ['Zeeweg vlak bij de brug: tot vr 18 dec 17:00']);
  });

  // /brug/julianasluis/: "Kan ik over de Julianasluis (N207)? Afgesloten: vlak bij de sluis in beide
  // richtingen (tot vr 22 jan)", for the Sluisdijk.
  it('is named in the agenda and the description, where nothing else says which road it is', () => {
    const page = pageOf([street('Sluisdijk', { gevolg: 'Weg dicht in beide richtingen' })]);
    assert.deepEqual(agenda.agendaRows(page.items, 'auto', page.subject, NOW).slice(0, 1).map((r) => r.text), ['Sluisdijk vlak bij de brug']);
    assert.deepEqual(lasting.lastingClosures(page.items, 'auto', page.subject, NOW).named, [{ name: 'Sluisdijk vlak bij de brug', when: 'tot vr 20 nov' }]);
    const oneWay = pageOf([street('Sluisdijk', { imp: 'rijbaan' })]);
    assert.deepEqual(agenda.agendaRows(oneWay.items, 'auto', oneWay.subject, NOW).slice(0, 1).map((r) => r.text), ['Sluisdijk vlak bij de brug in één richting']);
  });

  // The Haringvlietbrug, 7 October 2026: "Omleidingsroute", which the geocoder put on the A29 itself.
  it('without a name it is "een weg", unless it lies on the road of the page', () => {
    const nameless = (d) => street('Werkzaamheden', { street: undefined, ...d });
    assert.equal(ask([nameless()]).headline, 'Weg dicht vlak bij de brug');
    const page = pageOf([nameless()]);
    assert.deepEqual(agenda.agendaRows(page.items, 'auto', page.subject, NOW).slice(0, 1).map((r) => r.text), ['een weg vlak bij de brug']);
    assert.deepEqual([...ask([nameless(), street('Zeeweg', { end: '2026-12-18T16:00:00Z' })]).specifics].sort(), ['Een weg vlak bij de brug: tot vr 20 nov 17:00', 'Zeeweg vlak bij de brug: tot vr 18 dec 17:00']);
    const onIt = ask([own, nameless({ street: 'Provincialeweg N3' })]);
    assert.equal(onIt.closedCount, 1, 'the same road');
    assert.match(onIt.headline, /^N3 dicht/);
  });

  it('a cycle path says that it is one, and on which side', () => {
    const path = melding({ road: null, title: 'Langdurige afsluiting fietspad Wantijbrug westzijde i.v.m. de bouw van de nieuwe brug., Dordrecht', imp: 'dicht', from: 'Wantijbrug' });
    const a = ask([path], { mode: 'fiets' });
    assert.equal(a.headline, 'Fietspad aan de westzijde dicht vlak bij de brug');
    assert.equal(a.timePhrase, 'tot vr 20 nov 17:00');
    const page = pageOf([path]);
    assert.deepEqual(agenda.agendaRows(page.items, 'fiets', page.subject, NOW).slice(0, 1).map((r) => r.text), ['Fietspad aan de westzijde vlak bij de brug']);
    assert.equal(ask([path]).headline, 'Geen hinder gemeld', 'nothing for a car');
  });
});

describe('one direction of the crossing is shut now, the other one later', () => {
  // The Keizersveerbrug, 29 September 2026: "richting Hooipolder tot wo 30 sep 05:00 (elke nacht
  // 21:00–05:00, t/m vr 2 okt)", while the later nights were those towards Gorinchem.
  it('the nights of the other direction are not told as a return of this one', () => {
    const tonight = { start: '2026-11-04T06:00:00Z', end: '2026-11-05T04:00:00Z' };
    const next = { start: '2026-11-05T20:00:00Z', end: '2026-11-06T04:00:00Z' };
    assert.equal(ask([melding({ ...THERE, ...tonight }), melding({ ...BACK, ...next })]).timePhrase, 'tot do 5 nov 05:00');
    assert.equal(ask([melding({ ...THERE, ...tonight }), melding({ ...THERE, ...next })]).timePhrase, 'tot do 5 nov 05:00, daarna weer dicht do 5 nov 21:00–05:00');
    assert.equal(ask([melding({ ...THERE, ...tonight }), melding({ ...BOTH, ...next })]).timePhrase, 'tot do 5 nov 05:00, daarna weg dicht do 5 nov 21:00–05:00');
  });
});

describe('the crossing and the road beside it', () => {
  // The Buitenrustbrug, 24 December 2026: the road beside it is shut since August, the bridge since October.
  it('the description answers for the crossing first, whichever was shut first', () => {
    const page = pageOf([melding({ ...BOTH, geometry: BESIDE, start: '2026-08-13T05:00:00Z', end: '2026-12-18T16:00:00Z' }), melding(BOTH)]);
    assert.deepEqual(lasting.lastingClosures(page.items, 'auto', page.subject, NOW).named.map((c) => c.name), ['op de brug in beide richtingen', 'vlak bij de brug in beide richtingen']);
  });

  it('the crossing is the answer; the road beside it is a line when it adds something', () => {
    const later = melding({ ...BOTH, geometry: BESIDE, end: '2026-12-18T16:00:00Z' });
    const a = ask([melding(BOTH), later]);
    assert.equal(a.headline, 'Wantijbrug dicht, in beide richtingen');
    assert.equal(a.timePhrase, 'tot vr 20 nov 17:00');
    assert.deepEqual(a.specifics, ['Vlak bij de brug: beide richtingen, tot vr 18 dec 17:00']);
    assert.equal(a.closedCount, 2);
  });

  it('and nothing when it says the same', () => {
    assert.deepEqual(ask([melding(BOTH), melding({ ...THERE, geometry: BESIDE })]).specifics, []);
    // The other direction is news, also with the same end.
    assert.deepEqual(ask([melding(THERE), melding({ ...BACK, geometry: BESIDE })]).specifics, ['Vlak bij de brug: richting Dordrecht, tot vr 20 nov 17:00']);
  });

  it('hindrance is placed the same way', () => {
    const a = ask([melding({ ...THERE, imp: 'hinder', sub: 'laneClosures', lc: 1 })]);
    assert.equal(a.headline, 'Doorrijden mogelijk');
    assert.match(a.specifics[0], /^Op de brug: 1 rijstrook dicht/);
  });

  it('two spots with the same end say it once', () => {
    const further = melding({ dir: 'positive', from: 'Dordrecht', to: 'Wantijbrug', title: 'N3 · Dordrecht → Wantijbrug', geometry: line([0, 5], [0, 9]) });
    const a = ask([melding({ ...THERE, geometry: BESIDE }), further]);
    assert.equal(a.headline, 'Dicht in één richting op 2 plekken');
    assert.equal(a.timePhrase, 'tot vr 20 nov 17:00');
    assert.deepEqual([...a.specifics].sort(), ['Dordrecht → Wantijbrug', 'Vlak bij de brug: richting Papendrecht']);
  });

  it('a closure further on that names the bridge keeps its own stretch', () => {
    const a = ask([melding({ dir: 'positive', from: 'Dordrecht', to: 'Wantijbrug', title: 'N3 · Dordrecht → Wantijbrug', geometry: line([0, 5], [0, 9]) })]);
    assert.equal(a.headline, 'Dicht in één richting tussen Dordrecht en Wantijbrug, vanuit Dordrecht');
  });
});

describe('the coming days on the page of a crossing', () => {
  const NIGHT = { start: '2026-11-13T21:00:00Z', end: '2026-11-14T04:00:00Z' };

  it('the agenda says on the bridge, or beside it', () => {
    const rows = (items, place) => {
      const page = pageOf(items, place);
      return agenda.agendaRows(page.items, 'auto', page.subject, NOW).map((r) => r.text);
    };
    assert.deepEqual(rows([melding(BOTH)]).slice(0, 1), ['op de brug in beide richtingen']);
    assert.deepEqual(rows([melding({ ...THERE, geometry: BESIDE })]).slice(0, 1), ['vlak bij de brug richting Papendrecht']);
    assert.match(rows([melding({ ...THERE, ...NIGHT })]).at(-1), /^vr 13 nov 22:00–05:00: op de brug richting Papendrecht$/);
    // The bridge first, also when the road beside it is shut both ways.
    assert.deepEqual(rows([melding({ ...BOTH, geometry: BESIDE }), melding(THERE)]).slice(0, 1), ['op de brug richting Papendrecht en vlak bij de brug in beide richtingen']);
    assert.deepEqual(rows([melding({ ...THERE, to: 'Wantijbrug' })]).slice(0, 1), ['op de brug vanuit Dordrecht']);
    assert.match(rows([melding({ ...THERE, ...NIGHT })], { ...PLACE, slug: 'noordtunnel', name: 'Noordtunnel' }).at(-1), /in de tunnel richting Papendrecht$/);
  });

  it('the day strip says it to a screen reader', () => {
    const page = pageOf([melding({ ...THERE, ...NIGHT })]);
    const day = stripModel.buildStripModel(page.items, 'auto', NOW, page.subject).cells.find((c) => c.level === 'rijbaan');
    assert.match(day.aria, /dicht in één richting op de brug 22:00/);
  });

  it('the meta description names the bridge the same way', () => {
    const page = pageOf([melding(BOTH)]);
    assert.deepEqual(lasting.lastingClosures(page.items, 'auto', page.subject, NOW).named, [{ name: 'op de brug in beide richtingen', when: 'tot vr 20 nov' }]);
  });
});

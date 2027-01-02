/**
 * Unit tests for web/src/data/answer.ts with the fixture roads (web/fixtures/data/roads/*.json):
 * the headline a driver can act on, the specifics, the area sentence and the hidden-count line.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { fixtureFiles, loadFixtureData, readJson } from './helpers/fixtures.mjs';
import { answer as answerMod, answerCard, closedWays, filter, forecast, time, verdict, wayName } from './helpers/src.mjs';

const { answerFor, areaSentence, hiddenSentence, specificLine } = answerMod;
const { placeLabel } = closedWays;
const { itemName, itemSection } = wayName;

const data = loadFixtureData();
const NOW = data.now;
const road = (slug) => readJson(`roads/${slug}.json`).items;
const nowMoment = { kind: 'moment', at: NOW };

// The map panel asks for all 6,600 meldingen in view after every pan and only reads the counts
// (ui/panel-answer.ts); wording a line for each of them took half of that time (2026-12-24).
describe('the words of an answer are made when they are read', () => {
  it('a melding whose line nobody reads is not worded', () => {
    let reads = 0;
    const counted = (i) => {
      const properties = { id: `X${i}`, cat: 'afsluiting', sev: 3, imp: 'dicht', src: 'NDW', gemeente: 'Utrecht', start: '2020-01-01T00:00:00Z', end: '2099-01-01T00:00:00Z' };
      Object.defineProperty(properties, 'title', { enumerable: true, get: () => (reads++, `Straat ${i}, Utrecht`) });
      return { f: { type: 'Feature', geometry: { type: 'Point', coordinates: [5.1, 52.1] }, properties }, d: null };
    };
    const a = answerFor(Array.from({ length: 50 }, (_, i) => counted(i)), 'auto', nowMoment, { kind: 'gebied', name: '' });
    assert.equal(a.counts.dicht, 50);
    assert.equal(a.items.length, 50);
    assert.ok(reads <= 50, `counting the streets reads each title once (${reads})`);
    const forCounts = reads;
    assert.equal(a.closedRoads, 50);
    assert.equal(reads, forCounts);
    assert.equal(a.specifics.length, 3);
    assert.equal(a.moreCount, 47);
    assert.match(a.headline, /dicht/i);
    const once = reads;
    assert.equal(a.specifics.length + a.moreCount, 50);
    assert.equal(reads, once, 'worded once');
  });
});

describe('answerFor on the fixture roads', () => {
  it('A2 for cars right now: the rijbaan closure leads, the resurfacing work follows as a specific', () => {
    const a = answerFor(road('a2'), 'auto', nowMoment, { kind: 'road', name: 'A2' });
    assert.equal(a.level, 'rijbaan');
    assert.equal(a.headline, 'Dicht in één richting tussen Hintham en Vught, richting Vught');
    assert.equal(a.timePhrase, 'tot do 10 sep 04:00');
    assert.equal(a.subline, 'Rijd je richting Vught, houd dan rekening met een omleiding.');
    assert.deepEqual(a.specifics, ['Vinkeveen → Holendrecht: 1 rijstrook dicht · max 70 km/u · 8 min vertraging'], 'the headline says the closure, the line what else is going on');
    assert.equal(a.closedCount, 1);
    assert.equal(a.moreCount, 0);
    assert.equal(a.counts.rijbaan, 1);
    assert.equal(a.counts.hinder, 1);
    assert.equal(a.hidden.length, 0);
    assert.equal(a.closedRoads, 1);
  });

  it('A12 for cars: the lorry-only measure is hidden; for lorries it is a specific', () => {
    const auto = answerFor(road('a12'), 'auto', nowMoment, { kind: 'road', name: 'A12' });
    assert.equal(auto.level, 'hinder');
    assert.equal(auto.headline, 'Doorrijden mogelijk');
    assert.deepEqual(auto.hidden.map((x) => x.item.f.properties.id), ['NDW03_2100004']);
    assert.equal(auto.hidden[0].verdict.label, "Geldt niet voor auto's");
    assert.equal(auto.hidden[0].verdict.detail, 'alleen vrachtverkeer');
    const vracht = answerFor(road('a12'), 'vracht', nowMoment, { kind: 'road', name: 'A12' });
    assert.equal(vracht.hidden.length, 0);
    assert.ok(vracht.specifics.some((s) => s === 'Bij Duiven: max 90 km/u'), vracht.specifics.join(' | '));
  });

  it('the nightly A12 work is dicht inside a period and geen outside it', () => {
    const items = road('a12');
    const night = items.find((it) => it.f.properties.id === 'NDW03_2200001');
    const [first] = night.d.periods[0];
    const inside = Date.parse(first) + 60 * 60_000;
    const a = answerFor(items, 'auto', { kind: 'moment', at: inside }, { kind: 'road', name: 'A12' });
    assert.equal(a.level, 'dicht');
    assert.equal(a.headline, 'Dicht tussen Bunnik en Driebergen, richting Driebergen');
    assert.match(a.timePhrase, /^tot zo 13 sep 05:00 \(elke nacht 21:00–05:00, t\/m .+\)$/, 'the end of this night, and that it comes back');
    const noon = Date.parse(first) + 18 * 60 * 60_000; // 15:00 the next day: inside the span, between two nightly periods
    const b = answerFor(items, 'auto', { kind: 'moment', at: noon }, { kind: 'road', name: 'A12' });
    const nightly = b.items.find((x) => x.item.f.properties.id === 'NDW03_2200001');
    assert.ok(nightly, 'the item is active in its span');
    assert.equal(nightly.verdict.level, 'geen');
    assert.match(nightly.verdict.detail, /^buiten werktijden/);
  });

  it('a window answer includes what starts inside the window', () => {
    const a = answerFor(road('a9'), 'auto', { kind: 'window', from: NOW, to: NOW + 3 * 86_400_000 }, { kind: 'road', name: 'A9' });
    assert.equal(a.level, 'dicht');
    assert.equal(a.headline, 'Dicht ter hoogte van Badhoevedorp');
    const none = answerFor(road('a9'), 'auto', nowMoment, { kind: 'road', name: 'A9' });
    assert.equal(none.level, null);
    assert.equal(none.headline, 'Geen hinder gemeld');
  });

  it('a gemeente subject names the street', () => {
    const items = readJson('gemeenten/rotterdam.json').items;
    const a = answerFor(items, 'auto', nowMoment, { kind: 'gemeente', name: 'Rotterdam' });
    assert.equal(a.level, 'dicht');
    assert.equal(a.headline, 'Coolsingel dicht');
    const utrecht = answerFor(readJson('gemeenten/utrecht.json').items, 'auto', nowMoment, { kind: 'gemeente', name: 'Utrecht' });
    assert.ok(utrecht.hidden.some((x) => x.item.f.properties.id === 'AND01_2100016'), 'the closed cycle path is hidden for cars');
    const fiets = answerFor(readJson('gemeenten/utrecht.json').items, 'fiets', nowMoment, { kind: 'gemeente', name: 'Utrecht' });
    assert.equal(fiets.level, 'dicht');
    assert.equal(fiets.headline, 'Fietspad Vechtdijk dicht dicht'.replace(' dicht dicht', ' dicht'));
  });
});

describe('wording helpers', () => {
  const x = (props, d = null, level = 'hinder', detail = '1 rijstrook dicht') => ({
    item: { f: { type: 'Feature', geometry: { type: 'Point', coordinates: [5, 52] }, properties: { id: 'x', cat: 'werk', sev: 1, start: '2026-09-01T00:00:00Z', src: 's', imp: 'hinder', title: 'A27 · Lunetten → Utrecht-Noord', road: 'A27', ...props } }, d },
    verdict: { level, label: level === 'dicht' ? 'Weg dicht' : 'Doorrijden mogelijk', detail },
  });

  it('a generic title ("Overige") never becomes the headline', () => {
    const generic = x({ title: 'Overige', road: undefined, imp: 'dicht', woonplaats: 'Vleuten', gemeente: 'Utrecht' }).item;
    const a = answerFor([generic], 'auto', nowMoment, { kind: 'gemeente', name: 'Utrecht' });
    assert.equal(a.headline, 'Weg dicht in Vleuten');
    assert.equal(a.timePhrase, 'einde niet opgegeven');
    assert.deepEqual(a.specifics, []);
    const noPlace = x({ title: 'Met name hinder', road: undefined, imp: 'dicht', woonplaats: 'Utrecht', gemeente: 'Utrecht' }).item;
    const b = answerFor([noPlace], 'auto', nowMoment, { kind: 'gemeente', name: 'Utrecht' });
    assert.equal(b.headline, 'Weg dicht in Utrecht');
  });

  it('itemName / itemSection', () => {
    assert.equal(itemName(x({}).item), 'A27');
    assert.equal(itemName(x({ title: 'Croeselaan, Utrecht', road: undefined }).item), 'Croeselaan');
    assert.equal(itemSection(x({}).item), 'Lunetten → Utrecht-Noord');
    assert.equal(itemSection(x({ title: 'Los werk', road: undefined }).item), 'Los werk');
  });

  it('placeLabel prefers from–to, then the section with its arrow, then the woonplaats', () => {
    const roadS = { kind: 'road', name: 'A27' };
    assert.equal(placeLabel(x({}, { from: 'Hank', to: 'Werkendam' }), roadS), 'Hank → Werkendam', 'the arrow says which way');
    assert.equal(placeLabel(x({ woonplaats: 'Hank' }), roadS), 'Lunetten → Utrecht-Noord', 'the arrow says where and which way');
    assert.equal(placeLabel(x({ woonplaats: 'Hank', title: 'A27 · Hank' }), roadS), 'Bij Hank');
    assert.equal(placeLabel(x({}), roadS), 'Lunetten → Utrecht-Noord');
    assert.equal(placeLabel(x({ woonplaats: 'Hank' }), { kind: 'gebied', name: '' }), 'A27 Lunetten → Utrecht-Noord');
    assert.equal(placeLabel(x({ woonplaats: 'Hank', title: 'A27 · Hank' }), { kind: 'gebied', name: '' }), 'A27 bij Hank');
  });

  it('specificLine puts the place first, capitalises a bare line and says nothing twice', () => {
    assert.equal(specificLine(x({ woonplaats: 'Hank', title: 'A27 · Hank' }), { kind: 'road', name: 'A27' }), 'Bij Hank: 1 rijstrook dicht');
    assert.equal(specificLine(x({ title: 'x', road: undefined }, null, 'hinder', 'max 50 km/u'), { kind: 'road', name: 'A27' }), 'Max 50 km/u');
    const bare = x({}, null, 'hinder', '');
    assert.equal(specificLine(bare, { kind: 'road', name: 'A27' }), 'Lunetten → Utrecht-Noord: doorrijden mogelijk');
    assert.equal(specificLine(bare, { kind: 'road', name: 'A27' }, 'Doorrijden mogelijk'), '', 'the headline says so already');
    assert.equal(specificLine(x({}, null, 'hinder', 'elke nacht 21:00–05:00'), { kind: 'road', name: 'A27' }), 'Lunetten → Utrecht-Noord: hinder elke nacht 21:00–05:00', 'the hours of the work, not of the open road');
  });
});

describe('answer order, direction and time (zoek-11, overzicht-9, taal-1, vooruit-4)', () => {
  const subject = { kind: 'road', name: 'A27' };
  const feat = (id, props) => ({
    f: { type: 'Feature', geometry: { type: 'Point', coordinates: [5, 52] }, properties: { id, cat: 'werk', sev: 3, src: 's', road: 'A27', imp: 'rijbaan', start: '2026-09-09T10:00:00Z', end: '2026-09-10T04:00:00Z', ...props } },
    d: null,
  });
  const items = [
    feat('a', { title: 'A27 · Rijnsweerd → Eemnes', woonplaats: 'De Bilt' }),
    feat('b', { title: 'A27 · Werkendam → Gorinchem', woonplaats: 'Werkendam', sev: 4 }),
    feat('c', { title: 'A27 · Eemnes', woonplaats: 'Eemnes', start: '2026-09-09T11:00:00Z' }),
    feat('d', { title: 'A27 · Hilversum', woonplaats: 'Hilversum' }),
    feat('e', { title: 'A27 · Houten', woonplaats: 'Houten', imp: 'hinder', lc: 1 }),
  ];

  it('the same items in another input order give the same headline, specifics and order', () => {
    const forward = answerFor(items, 'auto', nowMoment, subject, NOW);
    const backward = answerFor([...items].reverse(), 'auto', nowMoment, subject, NOW);
    assert.equal(forward.level, 'rijbaan');
    assert.equal(backward.level, 'rijbaan');
    assert.equal(forward.headline, backward.headline);
    assert.deepEqual(forward.specifics, backward.specifics);
    assert.equal(forward.timePhrase, backward.timePhrase);
    assert.deepEqual(forward.items.map((x) => x.item.f.properties.id), backward.items.map((x) => x.item.f.properties.id));
  });

  it('several closed places: the headline says so, the card counts what the specifics leave out', () => {
    const a = answerFor(items, 'auto', nowMoment, subject, NOW);
    // 'b' has the highest impact score among the four rijbaan items, so it leads.
    assert.equal(a.headline, 'Dicht in één richting op 4 plekken');
    assert.equal(a.subline, '', 'one direction would suggest the other places are open');
    assert.equal(a.timePhrase, 'tot do 10 sep 06:00', 'the same end for all of them is said once');
    assert.deepEqual(a.specifics, ['Werkendam → Gorinchem', 'Rijnsweerd → Eemnes', 'Bij Hilversum']);
    assert.equal(a.closedLeft, 1);
    assert.equal(a.moreCount, 2, 'the fourth closure and the lane at Houten');
  });

  it('on the map (d: null) the direction comes from the title arrow, never "niet gemeld"', () => {
    const one = answerFor([items[0]], 'auto', nowMoment, subject, NOW);
    assert.equal(one.headline, 'Dicht in één richting tussen Rijnsweerd en Eemnes, richting Eemnes');
    assert.equal(one.subline, 'Rijd je richting Eemnes, houd dan rekening met een omleiding.');
    const noArrow = answerFor([items[2]], 'auto', nowMoment, subject, NOW);
    assert.equal(noArrow.headline, 'Dicht in één richting bij Eemnes');
    assert.equal(noArrow.subline, '', 'without the detail the direction may simply not be loaded');
    const loaded = answerFor([{ ...items[2], d: { from: 'Eemnes' } }], 'auto', nowMoment, subject, NOW);
    assert.equal(loaded.subline, 'De richting is niet gemeld; houd rekening met een omleiding.');
  });

  it('a window answer phrases the stretches inside the window', () => {
    const day = { kind: 'window', from: Date.parse('2026-09-09T22:00:00Z'), to: Date.parse('2026-09-10T21:59:59Z') };
    const a = answerFor([items[0]], 'auto', day, subject, NOW);
    assert.equal(a.timePhrase, 'tot do 10 sep 06:00');
  });

  it('the order never makes a level lighter: on every fixture road the first item carries the worst level', () => {
    const files = fixtureFiles().filter((f) => f.startsWith('roads/'));
    let checked = 0;
    for (const file of files) {
      const list = readJson(file).items;
      for (const mode of ['auto', 'vracht', 'fiets']) {
        for (const when of [nowMoment, { kind: 'window', from: NOW, to: NOW + 7 * 86_400_000 }]) {
          const a = answerFor(list, mode, when, subject, NOW);
          const b = answerFor([...list].reverse(), mode, when, subject, NOW);
          assert.equal(a.level, b.level, `${file} ${mode}`);
          assert.equal(a.headline, b.headline, `${file} ${mode}: same headline whatever the input order`);
          if (a.items.length === 0) continue;
          assert.equal(a.items[0].verdict.level, a.level, `${file} ${mode}: the headline item is the worst one`);
          checked += 1;
        }
      }
    }
    assert.ok(checked > 20, `enough answers were compared (${checked})`);
  });

  it('no time line when the headline names no closure', () => {
    const a = answerFor([items[4]], 'auto', nowMoment, subject, NOW);
    assert.equal(a.level, 'hinder');
    assert.equal(a.timePhrase, '');
    assert.equal(a.subline, '');
  });
});

describe('sentences', () => {
  it('areaSentence names every number, and leaves the hidden ones to the switch line (taal-8)', () => {
    const a = answerFor(readJson('roads/a2.json').items, 'auto', nowMoment, { kind: 'gebied', name: '' });
    assert.equal(areaSentence(a), 'In beeld: 1 weg dicht, 1 plek met hinder');
    const b = answerFor(readJson('roads/a12.json').items, 'auto', nowMoment, { kind: 'gebied', name: '' });
    assert.equal(b.hidden.length, 1, 'the fixture has one item for other traffic');
    assert.equal(areaSentence(b), 'In beeld: 1 plek met hinder');
    assert.equal(hiddenSentence(b.hidden, 'auto').endsWith('verborgen'), true, 'said once, under the switch');
    assert.equal(areaSentence(answerFor([], 'auto', nowMoment, { kind: 'gebied', name: '' })), 'In beeld: geen meldingen');
  });

  it('hiddenSentence names who the hidden items are for', () => {
    const b = answerFor(readJson('roads/a12.json').items, 'auto', nowMoment, { kind: 'gebied', name: '' });
    assert.equal(hiddenSentence(b.hidden, 'auto'), '1 melding alleen voor vrachtverkeer verborgen');
    const u = answerFor(readJson('gemeenten/utrecht.json').items, 'auto', nowMoment, { kind: 'gebied', name: '' });
    assert.match(hiddenSentence(u.hidden, 'auto'), /^\d+ meldingen alleen voor fietsers verborgen$/);
    assert.equal(hiddenSentence([], 'auto'), '');
  });

  // 24 Dec 2026: a road shut for cars, lorries and buses was "alleen voor ander verkeer" to a
  // cyclist, under a green "Geen hinder gemeld". The record says nothing about cyclists.
  it('a closure that names cars but not you is said in the card and is not "for other traffic"', () => {
    const [first] = road('a12');
    const closure = (id, props) => ({ f: { ...first.f, properties: { ...first.f.properties, id, cat: 'afsluiting', imp: 'dicht', per: undefined, start: '2026-09-01T06:00:00Z', end: '2026-12-01T06:00:00Z', ...props } }, d: null });
    const card = (items, mode, hiddenNote) => {
      const answer = answerFor(items, mode, nowMoment, { kind: 'straat', name: 'Dorpsweg' });
      return answerCard.renderAnswerCard({ subject: 'de Dorpsweg', whenLabel: 'nu', questionWhen: 'nu', mode, answer, total: items.length, exit: false, hiddenNote }).replace(/<[^>]+>/g, ' ').replace(/&#39;/g, "'").replace(/\s+/g, ' ');
    };
    const cars = closure('C1', { veh: ['car', 'lorry', 'bus'] });
    const lorries = closure('L1', { veh: ['lorry'] });
    const lanes = closure('H1', { veh: ['car'], imp: 'hinder' });
    assert.match(card([cars, lorries, lanes], 'fiets', false), /Geen hinder gemeld Let op: 1 afsluiting noemt auto's, maar geen fietsers\. Of je er met de fiets langs kunt, is niet gemeld\./);
    assert.match(card([cars, closure('C2', { veh: ['car'] })], 'fiets', false), /Let op: 2 afsluitingen noemen auto's, maar geen fietsers\./);
    assert.match(card([closure('C3', { veh: ['car', 'bicycle'] })], 'vracht', false), /Let op: 1 afsluiting noemt auto's, maar geen vrachtverkeer\. Of je er met een vrachtwagen langs kunt, is niet gemeld\./);
    assert.doesNotMatch(card([lorries, lanes], 'fiets', false), /Let op/);
    assert.doesNotMatch(card([closure('F1', { veh: ['bicycle'] })], 'auto', false), /Let op/);
    // The line about what is left out, and the one under the switch of the map.
    assert.match(card([cars, lorries], 'fiets', true), /2 meldingen noemen geen fietsers en zijn verborgen\./);
    assert.match(card([lorries], 'fiets', true), /1 melding geldt niet voor fietsers en is verborgen\./);
    const hiddenOf = (items) => answerFor(items, 'fiets', nowMoment, { kind: 'gebied', name: '' }).hidden;
    assert.equal(hiddenSentence(hiddenOf([cars, lorries]), 'fiets'), '2 meldingen die geen fietsers noemen, verborgen');
    assert.equal(hiddenSentence(hiddenOf([cars]), 'fiets'), '1 melding die geen fietsers noemt, verborgen');
    assert.equal(hiddenSentence(hiddenOf([lorries]), 'fiets'), '1 melding alleen voor vrachtverkeer verborgen');
  });
});

describe('data horizon', () => {
  it('a question about a date the dataset does not reach is answered "nog niet bekend", never "geen hinder"', () => {
  // The pipeline drops measures starting more than Meta.horizon.days ahead. Before this, a date
  // six weeks out produced "Geen hinder gemeld" — the wording of a genuinely quiet road — while
  // the closures for that period simply were not published yet.
  const horizon = Date.parse('2026-10-21T18:00:00Z');
  const buiten = Date.parse('2026-11-20T13:00:00Z');
  const binnen = Date.parse('2026-10-01T13:00:00Z');
  const subject = { kind: 'road', name: 'A27' };

  const leegBuiten = answerMod.answerFor([], 'auto', { kind: 'moment', at: buiten }, subject, buiten, horizon);
  assert.equal(leegBuiten.level, 'onbekend');
  assert.equal(leegBuiten.headline, answerMod.BEYOND_HORIZON_HEADLINE);
  assert.match(leegBuiten.specifics[0], /reikt nu tot 21 oktober/);

  // Inside the horizon an empty result really does mean nothing is going on.
  const leegBinnen = answerMod.answerFor([], 'auto', { kind: 'moment', at: binnen }, subject, binnen, horizon);
  assert.equal(leegBinnen.level, null);
  assert.equal(leegBinnen.headline, 'Geen hinder gemeld');

  // Without a horizon (older data files) nothing changes.
  const zonder = answerMod.answerFor([], 'auto', { kind: 'moment', at: buiten }, subject, buiten);
  assert.equal(zonder.level, null);

  // A window that starts beyond the horizon counts as beyond it too.
  const venster = answerMod.answerFor([], 'auto', { kind: 'window', from: buiten, to: buiten + 86400000 }, subject, buiten, horizon);
  assert.equal(venster.level, 'onbekend');
  });
});

describe('beyond the horizon (vooruit-5)', () => {
  const ROADS = fixtureFiles().filter((f) => f.startsWith('roads/'));
  const MODES = ['auto', 'vracht', 'fiets'];

  it('a question past the horizon flags beyondHorizon but keeps the level and headline of a non-empty answer', () => {
    // A horizon one hour before NOW puts NOW itself past it: same items, same moment.
    const horizon = NOW - 3_600_000;
    let nonEmpty = 0;
    for (const file of ROADS) {
      const items = readJson(file).items;
      const subject = { kind: 'road', name: file.slice('roads/'.length, -'.json'.length).toUpperCase() };
      for (const mode of MODES) {
        const without = answerFor(items, mode, nowMoment, subject, NOW);
        const past = answerFor(items, mode, nowMoment, subject, NOW, horizon);
        assert.equal(past.beyondHorizon, true, `${file} ${mode}`);
        assert.equal(without.beyondHorizon, false);
        if (without.items.length === 0) continue;
        nonEmpty += 1;
        assert.equal(past.level, without.level, `${file} ${mode}: the level must not change`);
        assert.equal(past.headline, without.headline, `${file} ${mode}: the headline must not change`);
        assert.deepEqual(past.specifics, without.specifics);
        assert.equal(past.horizonMs, horizon);
      }
    }
    assert.ok(nonEmpty > 10, `enough non-empty fixture answers were compared (${nonEmpty})`);
  });

  it('a date well past the horizon: the A27 answer is unchanged and the card adds the warning line', () => {
    const items = road('a27');
    const horizon = Date.parse(data.meta.horizon.until);
    const at = horizon + 40 * 86_400_000;
    const when = { kind: 'moment', at };
    const subject = { kind: 'road', name: 'A27' };
    const without = answerFor(items, 'auto', when, subject, NOW);
    const past = answerFor(items, 'auto', when, subject, NOW, horizon);
    assert.equal(past.beyondHorizon, true);
    assert.equal(past.level, without.items.length === 0 ? 'onbekend' : without.level);
    if (without.items.length > 0) assert.equal(past.headline, without.headline);
    const html = answerCard.renderAnswerCard({ road: 'A27', whenLabel: 'x', mode: 'auto', answer: past, total: items.length });
    if (past.headline === answerMod.BEYOND_HORIZON_HEADLINE) {
      assert.doesNotMatch(html, /answer__caution/, 'the empty case keeps its own note');
    } else {
      assert.match(html, /class="answer__caution"/);
      assert.match(html, new RegExp(`Let op: werk vanaf ${answerMod.horizonDateLabel(horizon)} is nog niet allemaal aangemeld`));
    }
  });

  it('the card shows the warning for a non-empty answer past the horizon, and never inside it', () => {
    const subject = { kind: 'road', name: 'A2' };
    const inside = answerFor(road('a2'), 'auto', nowMoment, subject, NOW, NOW + 86_400_000);
    const past = answerFor(road('a2'), 'auto', nowMoment, subject, NOW, NOW - 1);
    const card = (answer) => answerCard.renderAnswerCard({ road: 'A2', whenLabel: 'nu', mode: 'auto', answer, total: 2 });
    assert.doesNotMatch(card(inside), /answer__caution/);
    assert.match(card(past), /answer__caution/);
    assert.equal(past.level, inside.level);
  });

  // The data end halfway a day (run time + 30 days). With a horizon on 15 January at 14:52 the A27 said
  // "Doorrijden mogelijk" for that day, while it shuts at 21:00 (25 December 2026).
  it('the day on which the planning ends is only half known: the card says so, and an empty one stays "geen hinder"', () => {
    const subject = { kind: 'road', name: 'A2' };
    const wholeDay = { kind: 'window', from: NOW - 3_600_000, to: NOW + 6 * 3_600_000 };
    const card = (answer, total) => answerCard.renderAnswerCard({ road: 'A2', whenLabel: 'x', mode: 'auto', answer, total });
    const half = answerFor(road('a2'), 'auto', wholeDay, subject, NOW, NOW + 3_600_000);
    assert.equal(half.beyondHorizon, true);
    assert.match(card(half, 2), new RegExp(`Let op: werk vanaf ${answerMod.horizonDateLabel(NOW)} is nog niet allemaal aangemeld`));
    const empty = answerFor([], 'auto', wholeDay, subject, NOW, NOW + 3_600_000);
    assert.equal(empty.level, null);
    assert.match(card(empty, 0), /answer__caution/);
    assert.equal(answerFor(road('a2'), 'auto', wholeDay, subject, NOW, NOW + 7 * 3_600_000).beyondHorizon, false);
  });

  it('horizonDateLabel names the day and month in Dutch', () => {
    assert.equal(answerMod.horizonDateLabel(Date.parse('2026-10-21T18:00:00Z')), '21 oktober');
  });
});

describe('the card points to the list with the number of meldingen, with or without detail (review 2026-10-16)', () => {
  const subject = { kind: 'road', name: 'A2' };
  const at = Date.parse('2026-10-16T20:00:00Z');
  const when = { kind: 'moment', at };
  const feat = (id, props, d = null) => ({
    f: { type: 'Feature', geometry: { type: 'Point', coordinates: [5.8, 51] }, properties: { id, cat: 'werk', sev: 3, src: 's', road: 'A2', title: 'A2', imp: 'hinder', start: '2026-10-16T06:00:00Z', end: '2026-10-20T06:00:00Z', ...props } },
    d,
  });
  // The road page has the detail of every item; the map has none (d: null). Without it two
  // stretches near Born are both "Bij Born" — one line — so the old "+ nog N plekken" differed.
  const page = [
    feat('w1', { imp: 'dicht', woonplaats: 'Weert' }, { from: 'Budel', to: 'Weert' }),
    feat('b1', { woonplaats: 'Born' }, { from: 'Sint Joost', to: 'Urmond' }),
    feat('b2', { woonplaats: 'Born' }, { from: 'Urmond', to: 'Het Vonderen' }),
    feat('u1', { woonplaats: 'Utrecht' }),
    feat('e1', { woonplaats: 'Everdingen' }),
  ];
  const map = page.map((x) => ({ ...x, d: null }));
  const more = (answer) => {
    const html = answerCard.renderAnswerCard({ road: 'A2', whenLabel: 'nu', mode: 'auto', answer, total: answer.items.length });
    return /<p class="answer__more">[\s\S]*?<\/p>/.exec(html)?.[0] ?? '';
  };

  it('map and road page say the same number for the same items, and it is the number of meldingen', () => {
    const onMap = answerFor(map, 'auto', when, subject, at);
    const onPage = answerFor(page, 'auto', when, subject, at);
    assert.notEqual(onMap.moreCount, onPage.moreCount, 'the distinct lines differ with the detail: the cause of the review finding');
    assert.match(more(onMap), />5 meldingen in de lijst/);
    assert.equal(more(onPage), more(onMap));
    assert.doesNotMatch(more(onPage), /plek/);
    assert.doesNotMatch(more(onPage), /Alle/, 'a page list also holds "Gepland": no claim to be all of it');
  });

  it('no list link while the card can name every melding', () => {
    assert.equal(more(answerFor(page.slice(0, 3), 'auto', when, subject, at)), '');
    assert.equal(more(answerFor(map.slice(0, 3), 'auto', when, subject, at)), '');
  });
});

describe('text filter prefix (zoek-3)', () => {
  it('areaSentence says what it is about', () => {
    const empty = answerFor([], 'auto', nowMoment, { kind: 'gebied', name: '' });
    assert.equal(areaSentence(empty, 'Met “x”'), 'Met “x”: geen meldingen');
    assert.equal(areaSentence(empty), 'In beeld: geen meldingen');
    const a = answerFor(road('a2'), 'auto', nowMoment, { kind: 'gebied', name: '' });
    assert.equal(areaSentence(a, 'Met “A2”'), 'Met “A2”: 1 weg dicht, 1 plek met hinder');
  });
});

describe('stale data in the answer card (mobiel-8, taal-10)', () => {
  const a = answerFor(road('a2'), 'auto', nowMoment, { kind: 'road', name: 'A2' });
  it('"nu" names the moment of the data while it is stale', () => {
    const html = answerCard.renderAnswerCard({ road: 'A2', whenLabel: 'nu', mode: 'auto', answer: a, total: 2, dataAsOf: '20:17' });
    assert.ok(html.includes('voor auto&#39;s · nu (gegevens van 20:17)'), html);
  });
  it('a chosen moment keeps its own label, and current data adds nothing', () => {
    const later = answerCard.renderAnswerCard({ road: 'A2', whenLabel: 'za 3 okt 08:00', mode: 'auto', answer: a, total: 2, dataAsOf: '20:17' });
    assert.doesNotMatch(later, /gegevens van/);
    const fresh = answerCard.renderAnswerCard({ road: 'A2', whenLabel: 'nu', mode: 'auto', answer: a, total: 2 });
    assert.doesNotMatch(fresh, /gegevens van/);
  });
});

describe('answerOrder with each start parsed once (INP)', () => {
  // The original comparator, which parsed the start dates and scored both items on every
  // comparison. The faster order must be the same item for item.
  const startMs = (p) => {
    const s = time.toMs(p.start);
    return Number.isNaN(s) ? Number.POSITIVE_INFINITY : s;
  };
  const byImpact = (a, b, now) =>
    filter.impactScore(b, now) - filter.impactScore(a, now) ||
    filter.CATEGORY_PRIORITY[a.cat] - filter.CATEGORY_PRIORITY[b.cat] ||
    startMs(a) - startMs(b) ||
    a.id.localeCompare(b.id);
  const reference = (items, when, now) => {
    const asked = when.kind === 'moment' ? when.at : when.from;
    const startOf = (x) => {
      const s = time.toMs(x.item.f.properties.start);
      return Number.isFinite(s) ? Math.max(s, asked) : asked;
    };
    return [...items].sort(
      (a, b) =>
        verdict.VERDICT_SEVERITY.indexOf(a.verdict.level) - verdict.VERDICT_SEVERITY.indexOf(b.verdict.level) ||
        startOf(a) - startOf(b) ||
        byImpact(a.item.f.properties, b.item.f.properties, now) ||
        a.item.f.properties.id.localeCompare(b.item.f.properties.id),
    );
  };

  it('gives the order of the original comparator on every fixture road and gemeente', () => {
    const all = fixtureFiles()
      .filter((f) => /^(roads|gemeenten)\/.+\.json$/.test(f))
      .flatMap((f) => readJson(f).items);
    const whens = [
      nowMoment,
      { kind: 'moment', at: NOW + 30 * 3600_000 },
      { kind: 'window', from: NOW, to: NOW + 86_400_000 },
      { kind: 'window', from: NOW + 2 * 86_400_000, to: NOW + 4 * 86_400_000 },
    ];
    let compared = 0;
    for (const mode of ['auto', 'vracht', 'fiets']) {
      for (const when of whens) {
        const sel = forecast.selectWhen(all, mode, when, NOW).items;
        const ids = (xs) => xs.map((x) => x.item.f.properties.id);
        assert.deepEqual(ids(answerMod.answerOrder(sel, when, NOW)), ids(reference(sel, when, NOW)), `${mode} ${JSON.stringify(when)}`);
        compared += sel.length;
      }
    }
    assert.ok(compared > 100, `compared ${compared} items`);
  });
});

describe('2026-11-12: a closed ramp in the specifics', () => {
  it('names the ramp instead of only its speed limit', () => {
    const subject = { kind: 'road', name: 'A27' };
    const ramp = {
      item: { f: { type: 'Feature', geometry: { type: 'Point', coordinates: [4.9, 51.8] }, properties: { id: 'r', cat: 'afsluiting', sub: 'entrySlipRoadClosed', sev: 2, title: 'A27 · Industriegebied Avelingen', road: 'A27', roadType: 'A', woonplaats: 'Gorinchem', start: '2026-09-01T00:00Z', src: 'x', imp: 'hinder', spd: 70 } }, d: null },
      verdict: { level: 'hinder', label: 'Oprit dicht', detail: 'max 70 km/u' },
    };
    assert.equal(specificLine(ramp, subject), 'Bij Gorinchem: oprit dicht · max 70 km/u');
    const plain = { ...ramp, verdict: { level: 'hinder', label: 'Doorrijden mogelijk', detail: 'max 70 km/u' } };
    assert.equal(specificLine(plain, subject), 'Bij Gorinchem: max 70 km/u');
  });
});

describe('2026-11-12: a road that is closed both ways', () => {
  const subject = { kind: 'road', name: 'N57' };
  const half = (id, from, to) => ({
    f: { type: 'Feature', geometry: { type: 'Point', coordinates: [3.6, 51.5] }, properties: { id, cat: 'afsluiting', sub: 'carriagewayClosures', sev: 3, title: `N57 · ${from} → ${to}`, road: 'N57', roadType: 'N', start: '2026-09-01T00:00Z', end: '2026-09-20T00:00Z', src: 'x', imp: 'dicht' } },
    d: { id, src: 'x', upd: '2026-09-01T00:00Z', from, to, dir: 'positive', chk: [{ c: 'paar-beide', q: 'other' }] },
  });

  it('the headline says both directions, and no line repeats the pair', () => {
    const now = Date.parse('2026-09-09T12:00:00Z');
    const a = answerFor([half('a', 'Harmsenbrug', 'Hellevoetsluis'), half('b', 'Hellevoetsluis', 'Harmsenbrug')], 'auto', { kind: 'moment', at: now }, subject, now);
    assert.equal(a.level, 'dicht');
    assert.match(a.headline, /^Dicht tussen .+, in beide richtingen$/);
    assert.equal(a.closedCount, 1, 'both directions of one stretch are one place');
    assert.deepEqual(a.specifics, []);
  });
});

describe('review 2026-11-12: only a closed ramp puts its label in the specifics', () => {
  it('"Werktijden nog niet bekend" keeps its one line', () => {
    const subject = { kind: 'road', name: 'A27' };
    const x = {
      item: { f: { type: 'Feature', geometry: { type: 'Point', coordinates: [4.9, 51.8] }, properties: { id: 'w', cat: 'werk', sev: 2, title: 'A27 · Hank', road: 'A27', roadType: 'A', woonplaats: 'Hank', start: '2026-09-01T00:00Z', src: 'x', imp: 'hinder' } }, d: null },
      verdict: { level: 'onbekend', label: 'Werktijden nog niet bekend', detail: 'de werktijden zijn bekend tot 5 maart' },
    };
    assert.equal(specificLine(x, subject), 'Bij Hank: de werktijden zijn bekend tot 5 maart');
  });
});

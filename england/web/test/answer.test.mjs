/**
 * Unit tests for web/src/data/answer.ts with the England fixtures (web/fixtures/data/): the
 * headline a driver can act on ("Can I get through?"), the specifics, the area sentence and the
 * hidden-count line, for National Highways, Street Manager and TfL titles.
 * Fixture time: Wed 9 Sep 2026 12:00 UTC (13:00 BST).
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { fixtureFiles, loadFixtureData, readJson } from './helpers/fixtures.mjs';
import { answer as answerMod, answerCard, filter, forecast, street, time, verdict } from './helpers/src.mjs';

const { answerFor, areaSentence, directionOf, hiddenSentence, itemName, itemPlaceName, itemSection, placeLabel, specificLine, titleParts, wherePhrase, NOTHING_LISTED_HEADLINE } = answerMod;

const data = loadFixtureData();
const NOW = data.now;
const DAY = 86_400_000;
const MODES = ['car', 'lorry', 'bicycle'];
const road = (slug) => readJson(`roads/${slug}.json`).items;
const area = (slug) => readJson(`gemeenten/${slug}.json`).items;
const nowMoment = { kind: 'moment', at: NOW };
const nextWeek = { kind: 'window', from: NOW, to: NOW + 7 * DAY };

/** A feature with a title, for the title and wording helpers. */
const feature = (props, d = null) => ({
  f: { type: 'Feature', geometry: { type: 'Point', coordinates: [0.26, 51.39] }, properties: { id: 'x', cat: 'werk', sev: 2, start: '2026-09-01T00:00:00Z', src: 's', imp: 'hinder', title: 'M25 clockwise Jct 2 to Jct 3', road: 'M25', ...props } },
  d,
});
const answered = (props, d = null, level = 'hinder', detail = '1 lane closed') => ({
  item: feature(props, d),
  verdict: { level, label: verdict.VERDICT_META[level].label, detail },
});

describe('answerFor on the fixture roads', () => {
  it('nothing listed: says so, and never that the road is open', () => {
    const a = answerFor(road('m4'), 'car', nowMoment, { kind: 'road', name: 'M4' }, NOW);
    assert.equal(a.level, null);
    assert.equal(a.headline, 'No closures or roadworks listed');
    assert.equal(a.headline, NOTHING_LISTED_HEADLINE);
    assert.doesNotMatch(a.headline, /open/i);
    assert.deepEqual(a.specifics, []);
  });

  it('a window answer includes what starts inside the window (M4 westbound, Sun night)', () => {
    const a = answerFor(road('m4'), 'car', nextWeek, { kind: 'road', name: 'M4' }, NOW);
    assert.equal(a.level, 'rijbaan');
    assert.equal(a.headline, 'Closed westbound between Jct 21 and Jct 23');
    assert.equal(a.subline, "If you're travelling westbound, expect a diversion.");
    assert.equal(a.specifics[0], 'Westbound Jct 21 to Jct 23: closed in one direction · Sun 13 Sep 22:00–05:00');
  });

  it('the M25 overnight closure is closed one way inside a night and no disruption at noon', () => {
    const items = road('m25');
    const m25 = items.find((it) => it.f.properties.id === 'NH-00512001-004-M25');
    const [start] = m25.d.periods.find(([from]) => Date.parse(from) > NOW);
    const inside = Date.parse(start) + 60 * 60_000;
    const a = answerFor(items, 'car', { kind: 'moment', at: inside }, { kind: 'road', name: 'M25' }, NOW);
    assert.equal(a.level, 'rijbaan');
    assert.equal(a.headline, 'Closed clockwise between Jct 2 and Jct 3');
    assert.equal(a.subline, "If you're travelling clockwise, expect a diversion.");
    assert.equal(a.timePhrase, 'until Thu 10 Sep 06:00', 'the end of this night, not of the whole works');
    assert.match(a.specifics[0], /^Clockwise Jct 2 to Jct 3: closed in one direction · .*20:00–06:00 · until Thu 10 Sep 06:00$/);
    const noon = Date.parse(start) + 18 * 60 * 60_000; // 14:00 the next day: inside the span, between two nights
    const b = answerFor(items, 'car', { kind: 'moment', at: noon }, { kind: 'road', name: 'M25' }, NOW);
    const night = b.items.find((x) => x.item.f.properties.id === 'NH-00512001-004-M25');
    assert.equal(night.verdict.level, 'geen');
    assert.match(night.verdict.detail, /^outside the closure times/);
  });

  it('two one-way closures on the M25 in the next week: "in several places", no direction', () => {
    const a = answerFor(road('m25'), 'car', nextWeek, { kind: 'road', name: 'M25' }, NOW);
    assert.equal(a.level, 'rijbaan');
    assert.equal(a.headline, 'Closed in one direction in several places, including between Jct 2 and Jct 3');
    assert.equal(a.subline, '', 'one direction would suggest the other places are open');
    assert.equal(a.counts.rijbaan, 2);
    assert.equal(a.closedRoads, 1);
    assert.match(a.specifics[1], /^Anticlockwise Jct 5 to Jct 4: closed in one direction · Fri 11 Sep 21:00 to Mon 14 Sep 05:00$/);
  });

  it('the A14 closed both ways says so once, in the headline and the line (NH-00533410-002-A14)', () => {
    const a = answerFor(road('a14'), 'car', nextWeek, { kind: 'road', name: 'A14' }, NOW);
    assert.equal(a.level, 'dicht');
    assert.equal(a.headline, 'Closed in both directions between Jct 55 and Jct 57');
    assert.match(a.specifics[0], /^Jct 55 to Jct 57: road closed · both directions · /);
    assert.equal(a.subline, '');
  });

  it('a closed slip road is named in the line (M20 coastbound Jct 9)', () => {
    const a = answerFor(road('m20'), 'car', nowMoment, { kind: 'road', name: 'M20' }, NOW);
    assert.equal(a.level, 'hinder');
    assert.equal(a.headline, 'Open, delays possible');
    assert.equal(a.specifics[0], 'Coastbound Jct 9: exit slip road closed');
  });

  it('a TfL notice on a road page names its street (A2, Old Kent Road)', () => {
    const a = answerFor(road('a2'), 'car', nowMoment, { kind: 'road', name: 'A2' }, NOW);
    assert.ok(a.specifics.includes('Old Kent Road, Southwark: open, delays possible'), a.specifics.join(' | '));
  });
});

describe('answerFor on the fixture areas, places and streets', () => {
  it('an area names the street and the town (Shropshire, Wyle Cop until the end of Friday)', () => {
    const a = answerFor(area('shropshire'), 'car', nowMoment, { kind: 'gemeente', name: 'Shropshire' }, NOW);
    assert.equal(a.level, 'dicht');
    assert.equal(a.headline, 'Wyle Cop closed in Shrewsbury');
    assert.equal(a.timePhrase, 'until the end of Fri 11 Sep');
    assert.equal(a.specifics[0], 'Wyle Cop: road closed · until the end of Fri 11 Sep');
  });

  it('a place page leaves its own name out; a street page names the street', () => {
    const shrewsbury = area('shropshire').filter((x) => x.f.properties.woonplaats === 'Shrewsbury');
    assert.equal(answerFor(shrewsbury, 'car', nowMoment, { kind: 'woonplaats', name: 'Shrewsbury' }, NOW).headline, 'Wyle Cop closed');
    const wyleCop = shrewsbury.filter((x) => x.f.properties.title.startsWith('Wyle Cop'));
    assert.equal(answerFor(wyleCop, 'car', nowMoment, { kind: 'street', name: 'Wyle Cop' }, NOW).headline, 'Wyle Cop closed');
  });

  it('an NH closure on an area page names the road (Suffolk, A14)', () => {
    const a = answerFor(area('suffolk'), 'car', nextWeek, { kind: 'gemeente', name: 'Suffolk' }, NOW);
    assert.equal(a.headline, 'A14 closed in both directions between Jct 55 and Jct 57');
    assert.match(a.specifics[0], /^A14 Jct 55 to Jct 57: road closed · both directions/);
  });

  it('a TfL closure in both directions (Westminster, Whitehall)', () => {
    const a = answerFor(area('westminster'), 'car', nowMoment, { kind: 'gemeente', name: 'Westminster' }, NOW);
    assert.equal(a.level, 'dicht');
    assert.equal(a.headline, 'Whitehall closed in both directions');
    assert.match(a.specifics[0], /^Whitehall: road closed · both directions · until /);
  });

  it('Leeds: the closed footpath is hidden in every mode; the recent overrun still counts as closed', () => {
    for (const mode of MODES) {
      const a = answerFor(area('leeds'), mode, nowMoment, { kind: 'gemeente', name: 'Leeds' }, NOW);
      assert.deepEqual(a.hidden.map((x) => x.item.f.properties.id), ['SM-YW001-7731204-01'], mode);
      assert.equal(a.hidden[0].verdict.label, 'Footpath closed');
      // Kirkstall Road is a day past its end: the pipeline keeps it closed, marked probable, and
      // the answer says the same as the map (9 Dec 2026).
      assert.equal(a.level, 'dicht', mode);
      assert.equal(hiddenSentence(a.hidden, mode), '1 notice for pedestrians only hidden');
    }
    const a = answerFor(area('leeds'), 'car', nowMoment, { kind: 'gemeente', name: 'Leeds' }, NOW);
    const overrun = a.specifics.find((s) => s.startsWith('Kirkstall Road'));
    assert.equal(overrun, 'Kirkstall Road: road closed · was due to finish on Tue 8 Sep at 17:00, no completion notice yet');
  });

  it('a lorry-only closure is hidden for cars and cyclists and closes the road for lorries', () => {
    const lorries = feature({ id: 'weight', title: 'Bridge Street, Bewdley', road: undefined, imp: 'dicht', veh: ['lorry'], woonplaats: 'Bewdley', gemeente: 'Wyre Forest' });
    const car = answerFor([lorries], 'car', nowMoment, { kind: 'woonplaats', name: 'Bewdley' }, NOW);
    assert.equal(car.level, null);
    assert.equal(car.hidden[0].verdict.label, "Doesn't apply to you");
    assert.equal(car.hidden[0].verdict.detail, 'lorries only');
    assert.equal(hiddenSentence(car.hidden, 'car'), '1 notice for lorries only hidden');
    assert.equal(answerFor([lorries], 'bicycle', nowMoment, { kind: 'woonplaats', name: 'Bewdley' }, NOW).hidden.length, 1);
    const lorry = answerFor([lorries], 'lorry', nowMoment, { kind: 'woonplaats', name: 'Bewdley' }, NOW);
    assert.equal(lorry.level, 'dicht');
    assert.equal(lorry.headline, 'Bridge Street closed');
  });
});

describe('titles: National Highways, Street Manager, TfL', () => {
  const parts = (title, road = 'M25') => titleParts(feature({ title, road }));

  it('titleParts reads the direction and the stretch of an NH title', () => {
    assert.deepEqual(parts('M25 clockwise Jct 2 to Jct 3'), { dir: 'clockwise', from: 'Jct 2', to: 'Jct 3' });
    assert.deepEqual(parts('M25 Anti-Clockwise Jct 5 to Jct 4'), { dir: 'anticlockwise', from: 'Jct 5', to: 'Jct 4' });
    assert.deepEqual(parts('A38 northbound Haldon Hill', 'A38'), { dir: 'northbound', spot: 'Haldon Hill' });
    assert.deepEqual(parts('M20 coastbound Jct 9', 'M20'), { dir: 'coastbound', spot: 'Jct 9' });
    assert.deepEqual(parts('A1(M) northbound Jct 61 to Jct 62', 'A1(M)'), { dir: 'northbound', from: 'Jct 61', to: 'Jct 62' });
    assert.deepEqual(parts('A47 Wansford to Sutton', 'A47'), { dir: null, from: 'Wansford', to: 'Sutton' });
    assert.deepEqual(parts('A1M junction 48 northbound', 'A1(M)'), { dir: 'northbound', spot: 'junction 48' });
  });

  it('every wording of both directions is "both" (real titles, run of 1 Dec 2026)', () => {
    assert.deepEqual(parts('M60 both directions J24 to J25', 'M60'), { dir: 'both', from: 'J24', to: 'J25' });
    assert.deepEqual(parts('A19/A183 North and Southbound Chester Road interchange', 'A19'), { dir: 'both', spot: 'Chester Road interchange' });
    assert.equal(parts('M6 Northbound and Southbound Jct 36', 'M6').dir, 'both');
    assert.equal(parts('M621 clockwise and anticlockwise Jct 27 to Jct 1', 'M621').dir, 'both');
  });

  it('two roads or two stretches in one title make one spot, not a stretch', () => {
    const p = parts('M18 northbound and southbound Jct 4 to Jct 6 and M180 eastbound and westbound Jct 5 to Jct 1', 'M18');
    assert.equal(p.dir, 'both');
    assert.equal(p.from, undefined);
    assert.ok(p.spot.startsWith('Jct 4 to Jct 6 and M180'));
  });

  it('a street title is not an NH title: "<street>, <place>", with or without a road number', () => {
    assert.equal(parts('Wyle Cop, Shrewsbury', undefined), null);
    assert.equal(parts('King William Street, City of London', 'A3'), null);
    assert.equal(parts('A28 Canterbury Road, Ashford', 'A28'), null);
  });

  it('itemName / itemPlaceName / itemSection', () => {
    assert.equal(itemName(feature({})), 'M25');
    assert.equal(itemName(feature({ title: 'A19/A183 North and Southbound Chester Road interchange', road: 'A19' })), 'A19/A183');
    assert.equal(itemName(feature({ title: 'Wyle Cop, Shrewsbury', road: undefined })), 'Wyle Cop');
    assert.equal(itemName(feature({ title: 'King William Street, City of London', road: undefined })), 'King William Street');
    assert.equal(itemName(feature({ title: 'Week Street closed for resurfacing', road: undefined })), 'Week Street');
    assert.equal(itemName(feature({ title: 'A28 Canterbury Road, Ashford', road: 'A28' })), 'A28 Canterbury Road');
    assert.equal(itemPlaceName(feature({ title: 'Unnamed road, Otley', road: undefined })), null);
    assert.equal(itemPlaceName(feature({ title: 'Roadworks', road: undefined })), null);
    assert.equal(itemSection(feature({})), 'clockwise Jct 2 to Jct 3');
    assert.equal(itemSection(feature({ title: 'A28 Canterbury Road, Ashford', road: 'A28' })), 'Canterbury Road, Ashford');
    assert.equal(itemSection(feature({ title: 'Wyle Cop, Shrewsbury', road: undefined })), 'Wyle Cop, Shrewsbury');
  });

  it('directionOf: "towards X" from the detail, the NH bound word, the TfL "(Southbound)"', () => {
    const at = (props, d = null) => ({ item: feature(props, d), verdict: { level: 'rijbaan', label: 'Closed in one direction' } });
    assert.equal(directionOf(at({}, { id: 'x', src: 's', upd: 'u', to: 'Leeds' })), 'towards Leeds');
    assert.equal(directionOf(at({})), 'clockwise');
    assert.equal(directionOf(at({ title: 'A14 both directions Jct 55', road: 'A14' })), null, 'both is not one direction');
    // TIMS-200007, run of 1 Dec 2026: rijbaan, carriagewayClosures.
    const kws = at({ title: 'King William Street, City of London', road: undefined }, { id: 'TIMS-200007', src: 'TfL', upd: 'u', desc: 'King William Street (Southbound) at the junction of Lombard Street - Road closed to facilitate highway authority works.' });
    assert.equal(directionOf(kws), 'southbound');
    assert.equal(directionOf(at({ title: 'Wyle Cop, Shrewsbury', road: undefined })), null);
  });
});

describe('wording helpers', () => {
  it('a generic title ("Unnamed road", "Roadworks") never becomes the headline', () => {
    const generic = feature({ title: 'Unnamed road, Otley', road: undefined, imp: 'dicht', woonplaats: 'Otley', gemeente: 'Leeds' });
    const a = answerFor([generic], 'car', nowMoment, { kind: 'gemeente', name: 'Leeds' }, NOW);
    assert.equal(a.headline, 'Road closed in Otley');
    assert.equal(a.specifics[0], 'Otley: road closed · no end date given');
    const noPlace = feature({ title: 'Roadworks', road: undefined, imp: 'dicht', woonplaats: 'Leeds', gemeente: 'Leeds' });
    const b = answerFor([noPlace], 'car', nowMoment, { kind: 'gemeente', name: 'Leeds' }, NOW);
    assert.equal(b.headline, 'Road closed in Leeds');
    assert.equal(b.specifics[0], 'Road closed · no end date given');
  });

  it('placeLabel: from–to, then the title after the road, then "Near" the town', () => {
    const roadS = { kind: 'road', name: 'M25' };
    assert.equal(placeLabel(answered({}, { from: 'Swanley', to: 'Sevenoaks' }), roadS), 'Swanley–Sevenoaks');
    assert.equal(placeLabel(answered({ woonplaats: 'Swanley' }), roadS), 'Clockwise Jct 2 to Jct 3', 'says where and which way');
    assert.equal(placeLabel(answered({ title: 'A28 Canterbury Road, Ashford', road: 'A28', woonplaats: 'Ashford' }), { kind: 'road', name: 'A28' }), 'Canterbury Road, Ashford');
    assert.equal(placeLabel(answered({ title: 'Old Kent Road, Southwark', road: 'A2', woonplaats: 'Southwark' }), { kind: 'road', name: 'A2' }), 'Old Kent Road, Southwark');
    assert.equal(placeLabel(answered({ title: 'Unnamed road, Ashford', road: 'A28', woonplaats: 'Ashford' }), { kind: 'road', name: 'A28' }), 'Near Ashford');
    const inView = { kind: 'gebied', name: '' };
    assert.equal(placeLabel(answered({ woonplaats: 'Swanley' }), inView), 'M25 clockwise Jct 2 to Jct 3');
    assert.equal(placeLabel(answered({ title: 'Wyle Cop, Shrewsbury', road: undefined }), inView), 'Wyle Cop');
    assert.equal(placeLabel(answered({ title: 'Unnamed road, Ashford', road: 'A28', woonplaats: 'Ashford' }), inView), 'A28 near Ashford');
    assert.equal(placeLabel(answered({ title: 'Unnamed road, Otley', road: undefined, woonplaats: 'Otley' }), { kind: 'gemeente', name: 'Leeds' }), 'Otley');
  });

  // 14 Dec 2026: a notice with only its council area read "near Kent", as if Kent were a town.
  it('a notice with only its area says "in" the area, a town keeps "near"', () => {
    const roadS = { kind: 'road', name: 'A28' };
    const areaOnly = answered({ title: 'Unnamed road', road: 'A28', woonplaats: undefined, gemeente: 'Kent' });
    assert.equal(placeLabel(areaOnly, roadS), 'In Kent');
    assert.equal(wherePhrase(areaOnly, roadS), 'in Kent');
    assert.equal(specificLine(areaOnly, roadS), 'In Kent: 1 lane closed');
    const town = answered({ title: 'Unnamed road', road: 'A28', woonplaats: 'Ashford', gemeente: 'Kent' });
    assert.equal(wherePhrase(town, roadS), 'near Ashford');
  });

  it('specificLine puts the place first and capitalises a bare line', () => {
    const roadS = { kind: 'road', name: 'A28' };
    assert.equal(specificLine(answered({ title: 'Unnamed road', road: 'A28', woonplaats: 'Ashford' }), roadS), 'Near Ashford: 1 lane closed');
    assert.equal(specificLine(answered({ title: 'Roadworks', road: undefined }, null, 'hinder', '30mph speed limit'), roadS), '30mph speed limit');
    assert.equal(specificLine(answered({ title: 'Roadworks', road: undefined }, null, 'hinder', 'temporary traffic lights'), roadS), 'Temporary traffic lights');
    assert.equal(specificLine(answered({}, null, 'rijbaan', null), { kind: 'road', name: 'M25' }, 'until Thu 10 Sep 06:00'),'Clockwise Jct 2 to Jct 3: closed in one direction · until Thu 10 Sep 06:00');
  });
});

describe('answer order, direction and time', () => {
  const subject = { kind: 'road', name: 'M25' };
  const feat = (id, props) => ({
    f: { type: 'Feature', geometry: { type: 'Point', coordinates: [0.2, 51.4] }, properties: { id, cat: 'werk', sev: 3, src: 's', road: 'M25', imp: 'rijbaan', start: '2026-09-09T10:00:00Z', end: '2026-09-10T04:00:00Z', ...props } },
    d: null,
  });
  const items = [
    feat('a', { title: 'M25 clockwise Jct 2 to Jct 3', woonplaats: 'Swanley' }),
    feat('b', { title: 'M25 anticlockwise Jct 5 to Jct 4', woonplaats: 'Sevenoaks', sev: 4 }),
    feat('c', { title: 'M25 Jct 9', woonplaats: 'Leatherhead', start: '2026-09-09T11:00:00Z' }),
    feat('d', { title: 'M25 anticlockwise Jct 16', woonplaats: 'Denham' }),
    feat('e', { title: 'M25 clockwise Jct 10', woonplaats: 'Wisley', imp: 'hinder', lc: 1 }),
  ];

  it('the same items in another input order give the same headline, specifics and order', () => {
    const forward = answerFor(items, 'car', nowMoment, subject, NOW);
    const backward = answerFor([...items].reverse(), 'car', nowMoment, subject, NOW);
    assert.equal(forward.level, 'rijbaan');
    assert.equal(backward.level, 'rijbaan');
    assert.equal(forward.headline, backward.headline);
    assert.deepEqual(forward.specifics, backward.specifics);
    assert.equal(forward.timePhrase, backward.timePhrase);
    assert.deepEqual(forward.items.map((x) => x.item.f.properties.id), backward.items.map((x) => x.item.f.properties.id));
  });

  it('several closed places: the headline says so, the card counts what the specifics leave out', () => {
    const a = answerFor(items, 'car', nowMoment, subject, NOW);
    // 'b' has the highest impact score among the four one-way closures, so it leads.
    assert.equal(a.headline, 'Closed in one direction in several places, including between Jct 5 and Jct 4');
    assert.equal(a.subline, '', 'one direction would suggest the other places are open');
    assert.equal(a.timePhrase, 'until Thu 10 Sep 05:00');
    assert.equal(a.specifics[0], 'Anticlockwise Jct 5 to Jct 4: closed in one direction · until Thu 10 Sep 05:00');
    assert.equal(a.specifics.length, 3);
    assert.equal(a.moreCount, 2);
  });

  it('on the map (d: null) the direction comes from the title, never "doesn\'t say"', () => {
    const one = answerFor([items[0]], 'car', nowMoment, subject, NOW);
    assert.equal(one.headline, 'Closed clockwise between Jct 2 and Jct 3');
    assert.equal(one.subline, "If you're travelling clockwise, expect a diversion.");
    const noDirection = answerFor([items[2]], 'car', nowMoment, subject, NOW);
    assert.equal(noDirection.headline, 'Closed in one direction at Jct 9');
    assert.equal(noDirection.subline, '', 'without the detail the direction may simply not be loaded');
    const loaded = answerFor([{ ...items[2], d: { id: 'c', src: 's', upd: 'u' } }], 'car', nowMoment, subject, NOW);
    assert.equal(loaded.subline, "The notice doesn't say which direction is closed; expect a diversion.");
  });

  it('a window answer phrases the stretches inside the window', () => {
    const day = { kind: 'window', from: Date.parse('2026-09-09T23:00:00Z'), to: Date.parse('2026-09-10T22:59:59Z') };
    const a = answerFor([items[0]], 'car', day, subject, NOW);
    assert.equal(a.timePhrase, 'until Thu 10 Sep 05:00');
  });

  it('the order never makes a level lighter: on every fixture road the first item carries the worst level', () => {
    const files = fixtureFiles().filter((f) => f.startsWith('roads/'));
    let checked = 0;
    for (const file of files) {
      const list = readJson(file).items;
      for (const mode of MODES) {
        for (const when of [nowMoment, nextWeek]) {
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
    const a = answerFor([items[4]], 'car', nowMoment, subject, NOW);
    assert.equal(a.level, 'hinder');
    assert.equal(a.headline, 'Open, delays possible');
    assert.equal(a.timePhrase, '');
    assert.equal(a.subline, '');
  });
});

describe('sentences', () => {
  const inView = { kind: 'gebied', name: '' };

  it('areaSentence names every number, and leaves the hidden ones to the switch line', () => {
    assert.equal(areaSentence(answerFor(area('kent'), 'car', nextWeek, inView, NOW)), 'In view: 3 closures, 5 open with delays');
    assert.equal(areaSentence(answerFor(road('m25'), 'car', nextWeek, inView, NOW)), 'In view: 1 road closed');
    const leeds = answerFor(area('leeds'), 'car', nowMoment, inView, NOW);
    assert.equal(leeds.hidden.length, 1, 'the fixture has one closed footpath');
    // Kirkstall Road, a day past its end, still counts as a closure (9 Dec 2026).
    assert.equal(areaSentence(leeds), 'In view: 1 closure, 2 open with delays');
    assert.equal(areaSentence(answerFor(road('a5'), 'car', nowMoment, inView, NOW)), 'In view: 1 with no disruption');
    assert.equal(areaSentence(answerFor([], 'car', nowMoment, inView)), 'In view: no notices');
  });

  it('areaSentence with a text filter says what it is about', () => {
    assert.equal(areaSentence(answerFor([], 'car', nowMoment, inView), 'Matching “x”'), 'Matching “x”: no notices');
    assert.equal(areaSentence(answerFor(road('m25'), 'car', nextWeek, inView, NOW), 'Matching “M25”'), 'Matching “M25”: 1 road closed');
  });

  it('hiddenSentence names who the hidden notices are for', () => {
    const hiddenFor = (veh) => ({ item: feature({ veh }), verdict: { level: 'nvt', label: "Doesn't apply to you" } });
    assert.equal(hiddenSentence([hiddenFor(['bicycle']), hiddenFor(['moped'])], 'car'), '2 notices for cyclists only hidden');
    assert.equal(hiddenSentence([hiddenFor(['lorry']), hiddenFor(['pedestrian'])], 'car'), '2 notices for other road users only hidden');
    assert.equal(hiddenSentence([hiddenFor(['car'])], 'bicycle'), '1 notice for cars only hidden');
    assert.equal(hiddenSentence([], 'car'), '');
  });
});

describe('data horizon', () => {
  it('a question about a date the dataset does not reach is "nothing published yet", never "nothing listed"', () => {
    // The pipeline drops measures starting more than Meta.horizon.days ahead. On the Dutch sister
    // site a date six weeks out got the wording of a genuinely quiet road, while the closures for
    // that period simply were not published yet.
    const horizon = Date.parse('2026-10-21T18:00:00Z');
    const outside = Date.parse('2026-11-20T13:00:00Z');
    const inside = Date.parse('2026-10-01T13:00:00Z');
    const subject = { kind: 'road', name: 'M25' };

    const emptyOutside = answerFor([], 'car', { kind: 'moment', at: outside }, subject, outside, horizon);
    assert.equal(emptyOutside.level, 'onbekend');
    assert.equal(emptyOutside.headline, answerMod.BEYOND_HORIZON_HEADLINE);
    assert.equal(emptyOutside.headline, 'Nothing published for this date yet');
    assert.match(emptyOutside.specifics[0], /our listings now run to 21 October\. Check again closer to the date\.$/);

    // Inside the horizon an empty result means nothing is listed.
    const emptyInside = answerFor([], 'car', { kind: 'moment', at: inside }, subject, inside, horizon);
    assert.equal(emptyInside.level, null);
    assert.equal(emptyInside.headline, 'No closures or roadworks listed');

    // Without a horizon nothing changes.
    assert.equal(answerFor([], 'car', { kind: 'moment', at: outside }, subject, outside).level, null);

    // A window that starts beyond the horizon counts as beyond it too.
    const window = answerFor([], 'car', { kind: 'window', from: outside, to: outside + DAY }, subject, outside, horizon);
    assert.equal(window.level, 'onbekend');
  });

  it('horizonDateLabel names the day and month in English, in London time', () => {
    assert.equal(answerMod.horizonDateLabel(Date.parse('2026-10-21T18:00:00Z')), '21 October');
    assert.equal(answerMod.horizonDateLabel(Date.parse('2026-10-21T23:30:00Z')), '22 October', '00:30 BST is the next day');
    assert.equal(answerMod.horizonDateLabel(Date.parse(data.meta.horizon.until)), '9 October');
  });
});

describe('beyond the horizon', () => {
  const ROADS = fixtureFiles().filter((f) => f.startsWith('roads/'));

  it('a question past the horizon flags beyondHorizon but keeps the level and headline of a non-empty answer', () => {
    // A horizon one hour before NOW puts NOW itself past it: same items, same moment.
    const horizon = NOW - 3_600_000;
    let nonEmpty = 0;
    for (const file of ROADS) {
      const { items, key } = readJson(file);
      const subject = { kind: 'road', name: key };
      for (const mode of MODES) {
        for (const when of [nowMoment, nextWeek]) {
          const without = answerFor(items, mode, when, subject, NOW);
          const past = answerFor(items, mode, when, subject, NOW, horizon);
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
    }
    assert.ok(nonEmpty > 10, `enough non-empty fixture answers were compared (${nonEmpty})`);
  });

  // The card wording itself is ui/answer-card.ts's; these only pin that the answer fields drive it.
  const cardSkip = answerCard ? false : 'ui/answer-card.ts does not load yet';

  it('the card shows the horizon note for a non-empty answer past the horizon, and never inside it', { skip: cardSkip }, () => {
    const subject = { kind: 'road', name: 'M25' };
    const inside = answerFor(road('m25'), 'car', nextWeek, subject, NOW, NOW + DAY);
    const past = answerFor(road('m25'), 'car', nextWeek, subject, NOW, NOW - 1);
    const card = (answer) => answerCard.renderAnswerCard({ road: 'M25', whenLabel: 'now', mode: 'car', answer, total: 2 });
    assert.doesNotMatch(card(inside), /answer__horizon/);
    assert.match(card(past), /class="answer__horizon"/);
    assert.equal(past.level, inside.level);
    const empty = answerFor([], 'car', { kind: 'moment', at: NOW + 60 * DAY }, subject, NOW, NOW);
    assert.doesNotMatch(card(empty), /answer__horizon/, 'the empty case keeps its own note');
  });

  it('map and road page point to the list with the same number of notices', { skip: cardSkip }, () => {
    // The road page has the detail of every item; the map has none (d: null). The distinct lines
    // differ with the detail, so the card counts items, not lines.
    const subject = { kind: 'road', name: 'A2' };
    const feat = (id, props, d = null) => ({
      f: { type: 'Feature', geometry: { type: 'Point', coordinates: [0.4, 51.4] }, properties: { id, cat: 'werk', sev: 3, src: 's', road: 'A2', title: 'Unnamed road', imp: 'hinder', start: '2026-09-09T06:00:00Z', end: '2026-09-20T06:00:00Z', ...props } },
      d,
    });
    const page = [
      feat('w1', { imp: 'dicht', woonplaats: 'Dartford' }, { id: 'w1', src: 's', upd: 'u', from: 'Bean', to: 'Cobham' }),
      feat('b1', { woonplaats: 'Gravesend' }, { id: 'b1', src: 's', upd: 'u', from: 'Cobham', to: 'Strood' }),
      feat('b2', { woonplaats: 'Gravesend' }, { id: 'b2', src: 's', upd: 'u', from: 'Strood', to: 'Rochester' }),
      feat('u1', { woonplaats: 'Canterbury' }),
      feat('e1', { woonplaats: 'Dover' }),
    ];
    const map = page.map((x) => ({ ...x, d: null }));
    const more = (answer) => {
      const html = answerCard.renderAnswerCard({ road: 'A2', whenLabel: 'now', mode: 'car', answer, total: answer.items.length });
      return /<p class="answer__more">[\s\S]*?<\/p>/.exec(html)?.[0] ?? '';
    };
    const onMap = answerFor(map, 'car', nowMoment, subject, NOW);
    const onPage = answerFor(page, 'car', nowMoment, subject, NOW);
    assert.notEqual(onMap.moreCount, onPage.moreCount, 'the distinct lines differ with the detail');
    assert.match(more(onMap), />5 /);
    assert.equal(more(onPage), more(onMap));
    assert.equal(more(answerFor(page.slice(0, 3), 'car', nowMoment, subject, NOW)), '', 'no list link while the card can name every notice');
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

  it('gives the order of the original comparator on every fixture road and area', () => {
    const all = fixtureFiles()
      .filter((f) => /^(roads|gemeenten)\/.+\.json$/.test(f))
      .flatMap((f) => readJson(f).items);
    const whens = [
      nowMoment,
      { kind: 'moment', at: NOW + 30 * 3600_000 },
      { kind: 'window', from: NOW, to: NOW + DAY },
      { kind: 'window', from: NOW + 2 * DAY, to: NOW + 4 * DAY },
    ];
    let compared = 0;
    for (const mode of MODES) {
      for (const when of whens) {
        const sel = forecast.selectWhen(all, mode, when, NOW).items;
        const ids = (xs) => xs.map((x) => x.item.f.properties.id);
        assert.deepEqual(ids(answerMod.answerOrder(sel, when, NOW)), ids(reference(sel, when, NOW)), `${mode} ${JSON.stringify(when)}`);
        compared += sel.length;
      }
    }
    assert.ok(compared > 40, `compared ${compared} items`);
  });
});

describe('a closed slip road in the specifics', () => {
  it('names the slip road instead of only its speed limit', () => {
    const subject = { kind: 'road', name: 'A14' };
    const ramp = {
      item: feature({ id: 'r', cat: 'afsluiting', sub: 'entrySlipRoadClosed', title: 'A14 westbound Jct 52', road: 'A14', roadType: 'A', woonplaats: 'Bury St Edmunds', spd: 40 }),
      verdict: { level: 'hinder', label: 'Entry slip road closed', detail: '40mph speed limit' },
    };
    assert.equal(specificLine(ramp, subject), 'Westbound Jct 52: entry slip road closed · 40mph speed limit');
    const plain = { ...ramp, verdict: { level: 'hinder', label: 'Open, delays possible', detail: '40mph speed limit' } };
    assert.equal(specificLine(plain, subject), 'Westbound Jct 52: 40mph speed limit');
  });

  it('"Times not known yet" keeps its one line', () => {
    const x = { item: feature({ title: 'A14 westbound Jct 52', road: 'A14' }), verdict: { level: 'onbekend', label: 'Times not known yet', detail: 'times known until 5 March' } };
    assert.equal(specificLine(x, { kind: 'road', name: 'A14' }), 'Westbound Jct 52: times known until 5 March');
  });
});

describe('a road closed both ways', () => {
  const subject = { kind: 'road', name: 'A2' };
  const half = (id, from, to) => ({
    f: { type: 'Feature', geometry: { type: 'Point', coordinates: [0.4, 51.4] }, properties: { id, cat: 'afsluiting', sub: 'carriagewayClosures', sev: 3, title: 'Unnamed road', road: 'A2', roadType: 'A', start: '2026-09-01T00:00Z', end: '2026-09-20T00:00Z', src: 'x', imp: 'dicht' } },
    d: { id, src: 'x', upd: '2026-09-01T00:00Z', from, to, dir: 'both' },
  });

  it('two notices for one stretch: the headline says both directions, and the pair is one line', () => {
    const a = answerFor([half('a', 'Bean', 'Cobham'), half('b', 'Cobham', 'Bean')], 'car', nowMoment, subject, NOW);
    assert.equal(a.level, 'dicht');
    assert.match(a.headline, /^Closed in both directions between .+$/);
    assert.equal(a.specifics.length, 1);
    assert.match(a.specifics[0], /^Bean–Cobham: road closed · both directions/);
  });

  it('National Highways "M60 both directions J24 to J25", roadClosed (run of 1 Dec 2026)', () => {
    const m60 = feature({ id: 'NH-M60', cat: 'afsluiting', title: 'M60 both directions J24 to J25', road: 'M60', imp: 'dicht', end: '2026-09-20T00:00:00Z' });
    const a = answerFor([m60], 'car', nowMoment, { kind: 'road', name: 'M60' }, NOW);
    assert.equal(a.headline, 'Closed in both directions between J24 and J25');
    assert.match(a.specifics[0], /^J24 to J25: road closed · both directions · until /);
  });

  it('TfL "(Both directions)" in the description: Albert Bridge Road, Wandsworth (run of 1 Dec 2026)', () => {
    const bridge = feature(
      { id: 'TIMS-ABR', cat: 'afsluiting', title: 'Albert Bridge Road, Wandsworth', road: undefined, imp: 'dicht', woonplaats: 'Wandsworth', gemeente: 'Wandsworth', end: '2026-09-20T00:00:00Z' },
      { id: 'TIMS-ABR', src: 'TfL', upd: '2026-09-01T00:00Z', desc: 'A3031 Albert Bridge Road (Both directions) at the junction of A3212 Chelsea Embankment - The bridge is closed to facilitate local borough works.' },
    );
    const a = answerFor([bridge], 'car', nowMoment, { kind: 'gemeente', name: 'Wandsworth' }, NOW);
    assert.equal(a.headline, 'Albert Bridge Road closed in both directions');
  });

  it('TfL one direction: King William Street, City of London (TIMS-200007, run of 1 Dec 2026)', () => {
    const kws = feature(
      { id: 'TIMS-200007', cat: 'afsluiting', sub: 'carriagewayClosures', title: 'King William Street, City of London', road: undefined, imp: 'rijbaan', woonplaats: 'City of London', end: '2026-09-20T00:00:00Z' },
      { id: 'TIMS-200007', src: 'TfL', upd: '2026-09-01T00:00Z', desc: 'King William Street (Southbound) at the junction of Lombard Street - Road closed to facilitate highway authority works.', dir: 'negative' },
    );
    const a = answerFor([kws], 'car', nowMoment, { kind: 'street', name: 'King William Street' }, NOW);
    assert.equal(a.headline, 'King William Street closed southbound');
    assert.equal(a.subline, "If you're travelling southbound, expect a diversion.");
  });
});

describe('Street Manager cases from the run of 1 Dec 2026', () => {
  const at = Date.parse('2026-12-01T10:00:00Z');

  it('an overrunning permit is "Impact unclear" with its due date, never closed (SM-5B100EVC169747-03, Cobbold Street, Ipswich)', () => {
    // Three days past its end the pipeline writes it as `onbekend`, without an end (street-manager.js).
    const permit = feature(
      { id: 'SM-5B100EVC169747-03', title: 'Cobbold Street, Ipswich', road: undefined, imp: 'onbekend', woonplaats: 'Ipswich', gemeente: 'Ipswich', start: '2026-11-16T00:00:00Z', end: undefined },
      { id: 'SM-5B100EVC169747-03', src: 'Anglian Water', upd: '2026-11-28T09:00:00Z', street: 'Cobbold Street', overrun: true, due: '2026-11-28T00:00:00Z' },
    );
    const a = answerFor([permit], 'car', { kind: 'moment', at }, { kind: 'woonplaats', name: 'Ipswich' }, at);
    assert.equal(a.level, 'onbekend');
    assert.equal(a.headline, 'Impact unclear');
    assert.equal(a.specifics[0], 'Cobbold Street: was due to finish on Fri 27 Nov, no completion notice yet');
    assert.doesNotMatch(`${a.headline} ${a.specifics.join(' ')}`, /closed|open/i);
  });

  it('a closed footpath leaves the street open to drivers (SM-AD022-SPA-07339-212-02, Market Deeping Footpath 1/2)', () => {
    const footpath = feature(
      { id: 'SM-AD022-SPA-07339-212-02', title: 'Market Deeping Footpath 1/2, Market Deeping', road: undefined, imp: 'dicht', veh: ['pedestrian'], woonplaats: 'Market Deeping', start: '2026-11-30T00:00:00Z', end: '2026-12-12T00:00:00Z' },
      { id: 'SM-AD022-SPA-07339-212-02', src: 'Lincolnshire County Council', upd: '2026-11-30T08:00:00Z' },
    );
    const a = answerFor([footpath], 'car', { kind: 'moment', at }, { kind: 'woonplaats', name: 'Market Deeping' }, at);
    assert.equal(a.level, null);
    assert.equal(a.headline, 'No closures or roadworks listed');
    assert.equal(hiddenSentence(a.hidden, 'car'), '1 notice for pedestrians only hidden');
  });
});

describe('street.ts: the street of a street page and its answer', () => {
  const NOW_STREET = Date.parse('2026-12-04T12:00:00Z');
  const p = (over = {}) => ({ cat: 'werk', imp: 'dicht', start: '2026-12-01T06:00:00Z', end: '2026-12-31T16:00:00Z', ...over });

  it('a closed footpath never earns its street a page (SM-AD022-SPA-07339-212-02, 1 Dec 2026)', () => {
    assert.equal(street.isCarClosure({ imp: 'dicht', veh: ['pedestrian'] }), false);
    assert.equal(street.earnsStreetPage(p({ veh: ['pedestrian'] }), NOW_STREET), false);
    assert.equal(street.isCarClosure({ imp: 'dicht' }), true);
    assert.equal(street.isCarClosure({ imp: 'rijbaan', veh: ['car', 'lorry'] }), true);
    assert.equal(street.isCarClosure({ imp: 'hinder' }), false);
    assert.equal(street.STREET_MIN_CLOSURE_DAYS, 14);
    assert.equal(street.earnsStreetPage(p(), NOW_STREET), true);
  });

  it('English street names take no article, and the slug is the street alone: /street/<place>/<street>/', () => {
    assert.equal(street.streetWithArticle('Wyle Cop'), 'Wyle Cop');
    assert.equal(street.streetWithArticle('London Road'), 'London Road');
    assert.equal(street.streetSlug('London Road'), 'london-road');
  });

  it('a notice counts for a street when its title names it: "<street>, <place>"', () => {
    const it = feature({ title: 'Wyle Cop, Shrewsbury', road: undefined, woonplaats: 'Shrewsbury' }, { id: 'x', src: 's', upd: 'u', street: 'Wyle Cop' });
    assert.equal(street.streetOf(it), 'Wyle Cop');
    assert.equal(street.onStreet('Wyle Cop', 'Shrewsbury')(it), true);
    assert.equal(street.onStreet('Wyle Cop', 'Ludlow')(it), false);
    assert.equal(street.onStreet('Frankwell', 'Shrewsbury')(it), false);
  });
});

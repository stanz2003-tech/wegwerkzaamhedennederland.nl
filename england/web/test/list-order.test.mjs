/**
 * Order and summary blocks of the lists: road pages follow the road inside each verdict level,
 * the window pages ("today", "this weekend") lead with the closures and the motorways, and the
 * map panel names the closed motorways at national zoom. Only the order and the wording change;
 * every assertion that touches a level checks that it is exactly the level of the row it came from.
 *
 * The first block is the data layer (data/entity.ts). The others test UI modules
 * (ui/list-summary.ts, ui/motorway-block.ts, ui/closed-roads.ts, ui/copy.ts) with the England
 * expectations: motorways are roadType 'M' (A1(M) included), times are Europe/London (BST in
 * October), road pages live under /road/ with `?day=`. Where docs/style-guide.md does not fix a
 * sentence, the wording is matched loosely.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { closedRoads, copy, entity, listSummary, motorwayBlock, verdict } from './helpers/src.mjs';

const { alongRoad, orderAlongRoad } = entity;
const { VERDICT_SEVERITY } = verdict;
const rank = (level) => VERDICT_SEVERITY.indexOf(level);

describe('alongRoad / orderAlongRoad', () => {
  // The M1 runs north–south: Leeds (53.8) … Sheffield (53.4) … Leicester (52.6) … London (51.6).
  const rows = [
    { id: 'london', lon: -0.27, lat: 51.6, level: 'rijbaan' },
    { id: 'leeds', lon: -1.5, lat: 53.76, level: 'rijbaan' },
    { id: 'leicester', lon: -1.2, lat: 52.63, level: 'hinder' },
    { id: 'sheffield', lon: -1.38, lat: 53.38, level: 'rijbaan' },
    { id: 'nopoint', lon: 0, lat: 0, level: 'rijbaan' },
  ];

  it('projects a north–south road from north to south', () => {
    const pos = alongRoad(rows);
    assert.ok(pos.get('leeds') < pos.get('sheffield'));
    assert.ok(pos.get('sheffield') < pos.get('london'));
    assert.equal(pos.get('nopoint'), Number.POSITIVE_INFINITY);
  });

  it('projects an east–west road from west to east', () => {
    const m4 = [
      { id: 'reading', lon: -0.97, lat: 51.45 },
      { id: 'bristol', lon: -2.55, lat: 51.52 },
      { id: 'heathrow', lon: -0.45, lat: 51.49 },
    ];
    const pos = alongRoad(m4);
    assert.deepEqual([...m4].sort((a, b) => pos.get(a.id) - pos.get(b.id)).map((r) => r.id), ['bristol', 'reading', 'heathrow']);
  });

  it('places a point on the Greenwich meridian: only (0, 0) means "no point"', () => {
    // England straddles longitude 0; the Blackwall Tunnel (A102) sits at about lon 0.0. A check
    // on `lon === 0` alone would push every item on the meridian to the end of the list.
    const a102 = [
      { id: 'blackwall', lon: 0, lat: 51.51 },
      { id: 'kidbrooke', lon: 0.03, lat: 51.46 },
    ];
    const pos = alongRoad(a102);
    assert.ok(Number.isFinite(pos.get('blackwall')));
    assert.ok(pos.get('blackwall') < pos.get('kidbrooke'), 'north to south');
  });

  it('keeps the verdict level first and follows the road inside a level', () => {
    const ordered = orderAlongRoad(rows, (r) => r.level);
    assert.deepEqual(ordered.map((r) => r.id), ['leeds', 'sheffield', 'london', 'nopoint', 'leicester']);
    for (let i = 1; i < ordered.length; i++) assert.ok(rank(ordered[i - 1].level) <= rank(ordered[i].level), 'never a lighter level above a heavier one');
  });

  it('orders by direction at the same position', () => {
    const same = [
      { id: 'b', lon: -1.2, lat: 52.6, level: 'rijbaan', to: 'Southbound' },
      { id: 'a', lon: -1.2, lat: 52.6, level: 'rijbaan', to: 'Northbound' },
    ];
    assert.deepEqual(orderAlongRoad(same, (r) => r.level, (r) => r.to).map((r) => r.id), ['a', 'b']);
  });
});

describe('windowOrder (the "today" and "this weekend" pages)', () => {
  const rows = [
    { id: 'maidstone', roadType: 'lokaal', start: '2026-10-02T06:00:00Z', level: 'dicht' },
    { id: 'b-hinder', roadType: 'B', start: '2026-10-02T06:00:00Z', level: 'hinder' },
    { id: 'm20', roadType: 'M', start: '2026-10-03T20:00:00Z', level: 'rijbaan' },
    { id: 'm25', roadType: 'M', start: '2026-10-02T20:00:00Z', level: 'dicht' },
    { id: 'a14', roadType: 'A', start: '2026-10-02T20:00:00Z', level: 'dicht' },
    { id: 'geen', roadType: 'M', start: '2026-10-02T20:00:00Z', level: 'geen' },
  ];
  const ordered = () => listSummary.windowOrder(rows, (r) => r.level);

  it('leads with closures on the biggest roads', () => {
    assert.deepEqual(ordered().map((r) => r.id), ['m25', 'm20', 'a14', 'maidstone', 'b-hinder', 'geen']);
  });

  it('never puts a lighter level than a closure above a closure', () => {
    const list = ordered();
    const firstOpen = list.findIndex((r) => r.level !== 'dicht' && r.level !== 'rijbaan');
    assert.ok(list.slice(firstOpen).every((r) => r.level !== 'dicht' && r.level !== 'rijbaan'));
    const open = list.slice(firstOpen);
    for (let i = 1; i < open.length; i++) assert.ok(rank(open[i - 1].level) <= rank(open[i].level));
  });

  it('renames the weekend groups to what they mean', () => {
    assert.match(listSummary.LIST_TITLES.weekend.active, /already/i);
    assert.match(listSummary.LIST_TITLES.weekend.active, /this weekend/i);
    assert.match(listSummary.LIST_TITLES.weekend.upcoming, /^Start(?:s|ing) this weekend$/i);
  });
});

describe('Motorways this weekend', () => {
  // Weekend of Fri 2 Oct 20:00 – Mon 5 Oct 06:00 London (BST).
  const window = { from: Date.parse('2026-10-02T19:00:00Z'), to: Date.parse('2026-10-05T05:00:00Z') };
  const row = (id, road, roadType, level, start, end, extra = {}) => ({ id, road, roadType, woonplaats: 'Swanley', gemeente: null, start, end, per: false, level, ...extra });
  const rows = [
    row('m25-1', 'M25', 'M', 'rijbaan', '2026-10-03T20:00:00Z', '2026-10-04T08:00:00Z'),
    row('m25-2', 'M25', 'M', 'dicht', '2026-10-04T20:00:00Z', '2026-10-05T03:00:00Z', { woonplaats: 'Dartford' }),
    row('m4', 'M4', 'M', 'rijbaan', '2026-09-01T00:00:00Z', '2026-12-01T00:00:00Z', { woonplaats: 'Reading' }),
    row('m20', 'M20', 'M', 'hinder', '2026-10-03T20:00:00Z', '2026-10-04T08:00:00Z'),
    row('a14', 'A14', 'A', 'dicht', '2026-10-03T20:00:00Z', '2026-10-04T08:00:00Z'),
  ];
  const lines = () => motorwayBlock.motorwayLines(rows, (r) => r.level, window, 'all weekend');

  it('names every motorway with a closure once, with its worst level', () => {
    assert.deepEqual(lines().map((l) => `${l.road}:${l.level}`), ['M25:dicht', 'M4:rijbaan']);
    for (const l of lines()) {
      const levels = rows.filter((r) => r.road === l.road).map((r) => r.level);
      assert.equal(l.level, levels.reduce((a, b) => (rank(b) < rank(a) ? b : a)), 'worst member level');
    }
  });

  it('counts A1(M) as a motorway', () => {
    const a1m = [row('a1m', 'A1(M)', 'M', 'dicht', '2026-10-03T20:00:00Z', '2026-10-04T05:00:00Z', { woonplaats: 'Stevenage' })];
    assert.deepEqual(motorwayBlock.motorwayLines(a1m, (r) => r.level, window, 'all weekend').map((l) => l.road), ['A1(M)']);
  });

  it('says where and when inside the window, and links to the road page', () => {
    const m25 = lines().find((l) => l.road === 'M25');
    assert.equal(m25.place, 'near Dartford');
    assert.match(m25.when, /^Sun 4 Oct 21:00 (?:to|–) Mon 5 Oct 04:00$/);
    assert.equal(m25.more, true);
    // The road page opens on the day the named closure starts (Sun 4 Oct).
    assert.equal(m25.href, '/road/m25/?day=2026-10-04');
    // Never a day before today: the road page's strip starts today.
    const later = motorwayBlock.motorwayLines(rows, (r) => r.level, window, 'all weekend', Date.parse('2026-10-05T08:00:00Z'));
    assert.equal(later.find((l) => l.road === 'M25').href, '/road/m25/?day=2026-10-05');
    assert.equal(lines().find((l) => l.road === 'M4').when, 'all weekend');
  });

  it('a row with only its area says "in Kent", never "near Kent"', () => {
    // National Highways rows carry the area (a county or district) and no town (fixture M25, 9 Sep 2026).
    const kent = [row('m25-k', 'M25', 'M', 'rijbaan', '2026-10-03T20:00:00Z', '2026-10-04T05:00:00Z', { woonplaats: null, gemeente: 'Kent' })];
    assert.equal(motorwayBlock.motorwayLines(kent, (r) => r.level, window, 'all weekend')[0].place, 'in Kent');
    const none = [row('m25-n', 'M25', 'M', 'rijbaan', '2026-10-03T20:00:00Z', '2026-10-04T05:00:00Z', { woonplaats: null })];
    assert.equal(motorwayBlock.motorwayLines(none, (r) => r.level, window, 'all weekend')[0].place, '');
  });

  it('is left out without a closed motorway, rather than claiming they are open', () => {
    assert.equal(motorwayBlock.renderMotorwayBlock('Motorways this weekend', []), '');
    assert.match(motorwayBlock.renderMotorwayBlock('Motorways this weekend', lines()), /Motorways this weekend/);
  });

  it('marks recurring work', () => {
    const when = motorwayBlock.whenInWindow({ start: rows[0].start, end: rows[0].end, per: true }, window.from, window.to, 'x');
    assert.match(when, /^Sat 3 Oct 21:00 (?:to|–) Sun 4 Oct 09:00, \S/);
  });
});

describe('Closed now on motorways (map panel)', () => {
  const answered = (road, level, roadType = 'M') => ({ item: { f: { properties: { road, roadType } } }, verdict: { level } });
  it('names the motorways with a closure, "Road closed" first, at most the limit', () => {
    const items = [answered('M25', 'rijbaan'), answered('M20', 'hinder'), answered('M1', 'dicht'), answered('A14', 'dicht', 'A'), answered('M25', 'dicht'), answered('M4', 'rijbaan')];
    assert.deepEqual(closedRoads.closedMotorways(items).map((r) => `${r.road}:${r.level}`), ['M1:dicht', 'M25:dicht', 'M4:rijbaan']);
    const many = Array.from({ length: 12 }, (_, i) => answered(`M${i + 1}`, 'rijbaan'));
    assert.equal(closedRoads.closedMotorways(many).length, closedRoads.MAX_CLOSED_ROADS);
  });

  it('words the lead for the chosen moment', () => {
    for (const moment of ['now', 'this weekend', 'Sat 3 Oct 14:00']) {
      const lead = copy.closedMotorwaysLead(moment);
      assert.match(lead, /closed/i, lead);
      assert.match(lead, /motorways/i, lead);
      assert.ok(lead.includes(moment) || lead.toLowerCase().includes(moment), `${lead} names "${moment}"`);
      assert.match(lead, /:$/, lead);
    }
  });

  it('uses one word list for the relevance switch', () => {
    assert.match(copy.relevanceLabel('car'), /cars|drivers/i);
    assert.match(copy.relevanceLabel('lorry'), /lorr/i);
    assert.match(copy.relevanceLabel('bicycle'), /cycl|bicycle/i);
  });
});

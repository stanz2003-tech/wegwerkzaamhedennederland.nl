/**
 * Unit tests for web/src/data/forecast.ts: period-aware moment/window selection, the day strip,
 * and the England cases (both directions, overrunning permits, closed footpaths, TfL incidents).
 * Times are UTC in the data and London wall-clock in the comments (BST in September).
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { fixtureFiles, readJson } from './helpers/fixtures.mjs';
import { forecast, periods as periodsMod, time, verdict } from './helpers/src.mjs';

const { dayStrip, isActiveAtMoment, itemsForCell, relativeDayLabel, selectAtMoment, selectInWindow, touchesWindow, STRIP_DAYS } = forecast;
const { parsePeriods } = periodsMod;
const { startOfDay, MS } = time;

const NOW = Date.parse('2026-09-09T12:00:00Z'); // Wednesday 13:00 BST
const MODES = ['car', 'lorry', 'bicycle'];

function item(id, over = {}, d = null) {
  return {
    f: {
      type: 'Feature',
      id,
      geometry: { type: 'Point', coordinates: [0.26, 51.39] },
      properties: { id, cat: 'werk', sev: 2, title: id, start: '2026-09-01T00:00:00Z', end: '2026-09-30T00:00:00Z', src: 'x', imp: 'hinder', ...over },
    },
    d,
  };
}

/** Wed, Thu and Fri night, 20:00–04:00 BST. */
const nightly = [
  ['2026-09-09T19:00:00Z', '2026-09-10T03:00:00Z'],
  ['2026-09-10T19:00:00Z', '2026-09-11T03:00:00Z'],
  ['2026-09-11T19:00:00Z', '2026-09-12T03:00:00Z'],
];

describe('isActiveAtMoment / touchesWindow', () => {
  const span = { start: '2026-09-01T00:00:00Z', end: '2026-09-30T00:00:00Z' };
  const p = parsePeriods(nightly);

  it('without periods only the span counts', () => {
    assert.equal(isActiveAtMoment(span, [], NOW), true);
    assert.equal(isActiveAtMoment(span, [], Date.parse('2026-10-01T00:00:00Z')), false);
  });

  it('with periods the moment must fall inside one of them', () => {
    assert.equal(isActiveAtMoment(span, p, NOW), false);
    assert.equal(isActiveAtMoment(span, p, Date.parse('2026-09-09T22:00:00Z')), true);
  });

  it('a window touches when a period overlaps it', () => {
    const from = startOfDay(NOW, 4);
    assert.equal(touchesWindow(span, p, from, startOfDay(NOW, 5) - 1), false, 'no night on day +4 (the Friday night still covers Saturday until 04:00)');
    assert.equal(touchesWindow(span, p, startOfDay(NOW), startOfDay(NOW, 1) - 1), true);
    assert.equal(touchesWindow(span, [], from, from + MS.hour), true);
  });
});

describe('selectAtMoment / selectInWindow', () => {
  const items = [
    item('closed', { imp: 'dicht' }),
    item('cycle', { imp: 'dicht', veh: ['bicycle'] }),
    item('night', { imp: 'dicht', per: true }, { id: 'night', src: 'x', upd: '2026-09-01T00:00:00Z', periods: nightly }),
    item('later', { start: '2026-09-20T00:00:00Z' }),
  ];

  it('at noon: the closure counts, the cycle path is hidden, the overnight closure is geen', () => {
    const sel = selectAtMoment(items, 'car', NOW);
    assert.deepEqual(sel.items.map((x) => x.item.f.properties.id), ['closed', 'night']);
    assert.equal(sel.items[1].verdict.level, 'geen');
    assert.equal(sel.worst, 'dicht');
    assert.deepEqual(sel.hidden.map((x) => x.item.f.properties.id), ['cycle']);
  });

  it('at night the overnight closure is dicht; for cyclists the cycle path counts too', () => {
    const night = Date.parse('2026-09-09T22:00:00Z');
    assert.equal(selectAtMoment(items, 'car', night).items.find((x) => x.item.f.properties.id === 'night').verdict.level, 'dicht');
    const cyclists = selectAtMoment(items, 'bicycle', NOW);
    assert.ok(cyclists.items.some((x) => x.item.f.properties.id === 'cycle'));
    assert.equal(cyclists.hidden.length, 0);
  });

  it('a window includes the item that starts inside it', () => {
    const sel = selectInWindow(items, 'car', NOW, Date.parse('2026-09-21T00:00:00Z'));
    assert.ok(sel.items.some((x) => x.item.f.properties.id === 'later'));
    assert.equal(sel.items[0].verdict.level, 'dicht', 'worst first');
  });
});

describe('live snapshots', () => {
  const { liveAppliesAt, LIVE_CATEGORIES, LIVE_HORIZON_MS } = forecast;
  const incident = item('inc', { cat: 'incident', sub: 'laneClosures', imp: 'hinder', start: '2026-09-09T11:30:00Z', end: undefined });

  it('England publishes only incidents live (TfL collisions, breakdowns, hazards)', () => {
    assert.deepEqual([...LIVE_CATEGORIES], ['incident']);
  });

  it('an open-ended incident counts now and within the horizon, not tomorrow', () => {
    assert.equal(liveAppliesAt(incident.f.properties, NOW, NOW), true);
    assert.equal(liveAppliesAt(incident.f.properties, NOW + LIVE_HORIZON_MS, NOW), true);
    assert.equal(liveAppliesAt(incident.f.properties, NOW + MS.day, NOW), false);
    assert.deepEqual(selectAtMoment([incident], 'car', NOW, NOW).items.map((x) => x.item.f.properties.id), ['inc']);
    assert.deepEqual(selectAtMoment([incident], 'car', NOW + MS.day, NOW).items, []);
    assert.deepEqual(selectInWindow([incident], 'car', startOfDay(NOW, 1), startOfDay(NOW, 2) - 1, NOW).items, []);
  });

  it('an incident with an end date and every planned item follow their span', () => {
    const ended = item('end', { cat: 'incident', imp: 'hinder', start: '2026-09-09T11:00:00Z', end: '2026-09-10T13:00:00Z' });
    assert.equal(liveAppliesAt(ended.f.properties, NOW + MS.day, NOW), true);
    assert.equal(liveAppliesAt(item('w').f.properties, NOW + 20 * MS.day, NOW), true);
    // Without `now` nothing is excluded (pure callers that only know the asked moment).
    assert.equal(selectAtMoment([incident], 'car', NOW + MS.day).items.length, 1);
  });

  it('the fixture TfL incidents in live.geojson count today and not next week', () => {
    const live = readJson('live.geojson').features.map((f) => ({ f, d: null }));
    const fixtureNow = Date.parse(readJson('meta.json').generated);
    const ids = selectAtMoment(live, 'car', fixtureNow, fixtureNow).items.map((x) => x.item.f.properties.id);
    assert.ok(ids.includes('TIMS-241388') && ids.includes('TIMS-241391'), ids.join(', '));
    assert.deepEqual(selectAtMoment(live, 'car', fixtureNow + 7 * MS.day, fixtureNow).items, []);
  });
});

describe('dayStrip', () => {
  const items = [
    item('a', { imp: 'hinder' }),
    item('b', { imp: 'dicht', start: '2026-09-11T06:00:00Z', end: '2026-09-11T20:00:00Z' }),
    item('c', { imp: 'dicht', veh: ['bicycle', 'moped'] }),
    item('n', { imp: 'dicht', per: true }, { id: 'n', src: 'x', upd: '2026-09-01T00:00:00Z', periods: nightly }),
  ];

  it('produces seven cells from today with calendar bounds', () => {
    const cells = dayStrip(items, 'car', NOW);
    assert.equal(cells.length, STRIP_DAYS);
    assert.equal(cells[0].from, startOfDay(NOW));
    assert.equal(cells[0].from, Date.parse('2026-09-08T23:00:00Z'), 'midnight in London (BST)');
    assert.equal(cells[1].from, startOfDay(NOW, 1));
    assert.equal(cells[0].to, cells[1].from - 1);
  });

  it('the worst verdict per day ignores items that do not apply to the mode', () => {
    const car = dayStrip(items, 'car', NOW);
    assert.equal(car[0].worst, 'dicht', 'overnight closure tonight');
    assert.equal(car[2].worst, 'dicht', 'Friday closure');
    assert.equal(car[4].worst, 'hinder', 'only the lane closure remains');
    assert.equal(car[4].counts.hinder, 1);
    assert.equal(car[4].counts.nvt, 0);
    const cyclists = dayStrip(items, 'bicycle', NOW);
    assert.equal(cyclists[4].worst, 'dicht', 'the cycle path counts for cyclists');
  });

  it('itemsForCell returns the items of a cell in input order', () => {
    const cells = dayStrip(items, 'car', NOW);
    assert.deepEqual(itemsForCell(items, cells[2]).map((x) => x.f.properties.id), ['a', 'b', 'n']);
  });

  it('relativeDayLabel says today / tomorrow and otherwise the fallback or the short date', () => {
    const cells = dayStrip(items, 'car', NOW);
    assert.equal(relativeDayLabel(cells[0], NOW, 'Wed 9'), 'today');
    assert.equal(relativeDayLabel(cells[1], NOW, 'Thu 10'), 'tomorrow');
    assert.equal(relativeDayLabel(cells[2], NOW, 'Fri 11'), 'Fri 11');
    assert.equal(relativeDayLabel(cells[2], NOW), 'Fri 11 Sep');
  });
});

describe('a picked strip day lists the same items as its cell, worst first', () => {
  // forecast-block.ts lists a day with selectInWindow(items, mode, max(cell.from, now), cell.to, now):
  // the call dayStrip makes for the cell. This pins both halves of that promise on every fixture
  // road: the set equals cell.ids, and no row is lighter than the one after it.
  const ROADS = fixtureFiles().filter((f) => f.startsWith('roads/'));
  const FIXTURE_NOW = Date.parse(readJson('meta.json').generated);
  const { VERDICT_SEVERITY } = verdict;

  for (const mode of MODES) {
    it(`${mode}: every cell of every fixture road`, () => {
      let checked = 0;
      for (const file of ROADS) {
        const items = readJson(file).items;
        const cells = dayStrip(items, mode, FIXTURE_NOW);
        for (const cell of cells) {
          const sel = selectInWindow(items, mode, Math.max(cell.from, FIXTURE_NOW), cell.to, FIXTURE_NOW);
          const ids = sel.items.map((x) => x.item.f.properties.id);
          assert.deepEqual([...ids].sort(), [...cell.ids].sort(), `${file} ${mode} ${new Date(cell.from).toISOString()}`);
          const ranks = sel.items.map((x) => VERDICT_SEVERITY.indexOf(x.verdict.level));
          for (let i = 1; i < ranks.length; i++) assert.ok(ranks[i - 1] <= ranks[i], `${file}: row ${i} is heavier than row ${i - 1}`);
          if (sel.items.length > 0) assert.equal(sel.items[0].verdict.level, cell.worst, 'the first row carries the cell verdict');
          checked += sel.items.length;
        }
      }
      assert.ok(checked > 0);
    });
  }
});

/* ------------------------------------------------------------------ 14 days, day parts */

const { constantIds, dayParts, PAGE_STRIP_DAYS } = forecast;
const RANK = (level) => (level === null ? Infinity : verdict.VERDICT_SEVERITY.indexOf(level));

/** Every night from 2026-09-01 for 40 nights, 20:00–04:00 BST. */
const everyNight = Array.from({ length: 40 }, (_, i) => {
  const start = Date.parse('2026-09-01T19:00:00Z') + i * MS.day;
  return [new Date(start).toISOString(), new Date(start + 8 * MS.hour).toISOString()];
});

/** An M25 situation: one carriageway closure without an end makes every day "Closed in one direction". */
const m25Items = () => [
  item('swanley', { imp: 'rijbaan', start: '2026-08-01T00:00:00Z', end: null, woonplaats: 'Swanley', road: 'M25' }),
  item('long', { imp: 'hinder', start: '2026-08-01T00:00:00Z', end: '2026-12-01T00:00:00Z', woonplaats: 'Dartford', road: 'M25' }),
  item('j3', { imp: 'dicht', per: true, woonplaats: 'Swanley', road: 'M25' }, { id: 'j3', src: 'x', upd: '2026-09-01T00:00:00Z', periods: nightly }),
  item('nights', { imp: 'dicht', per: true, end: '2026-11-01T00:00:00Z', woonplaats: 'Sevenoaks', road: 'M25' }, { id: 'nights', src: 'x', upd: '2026-09-01T00:00:00Z', periods: everyNight }),
  item('fri', { imp: 'hinder', start: '2026-09-11T06:00:00Z', end: '2026-09-11T20:00:00Z', woonplaats: 'Westerham', road: 'M25' }),
  item('cycle', { imp: 'dicht', veh: ['bicycle'], start: '2026-08-01T00:00:00Z', end: null, woonplaats: 'Swanley', road: 'M25' }),
];

describe('the 14-day strip', () => {
  it('has 14 cells from today, two weeks of calendar days', () => {
    const cells = dayStrip(m25Items(), 'car', NOW, PAGE_STRIP_DAYS);
    assert.equal(PAGE_STRIP_DAYS, 14);
    assert.equal(cells.length, 14);
    assert.equal(cells[13].from, startOfDay(NOW, 13));
    assert.equal(STRIP_DAYS, 7, 'other callers keep their 7');
  });
});

describe('constantIds: the measures that are the same every day, all day', () => {
  it('lifts out the open-ended closure and the long hinder, heaviest first', () => {
    const items = m25Items();
    const cells = dayStrip(items, 'car', NOW, PAGE_STRIP_DAYS);
    assert.deepEqual(constantIds(cells, items, 'car', NOW), [
      { id: 'swanley', level: 'rijbaan' },
      { id: 'long', level: 'hinder' },
    ]);
  });

  it('an overnight closure on every day is NOT constant: it is not there all day', () => {
    const items = m25Items();
    const cells = dayStrip(items, 'car', NOW, PAGE_STRIP_DAYS);
    assert.ok(cells.every((c) => c.ids.includes('nights')), 'it touches every day');
    assert.ok(!constantIds(cells, items, 'car', NOW).some((c) => c.id === 'nights'));
  });

  it('a measure that ends inside the strip is not constant; one cell is no strip', () => {
    const items = [item('short', { imp: 'rijbaan', start: '2026-08-01T00:00:00Z', end: '2026-09-15T00:00:00Z' })];
    const cells = dayStrip(items, 'car', NOW, PAGE_STRIP_DAYS);
    assert.deepEqual(constantIds(cells, items, 'car', NOW), []);
    assert.deepEqual(constantIds(cells.slice(0, 1), items, 'car', NOW), []);
  });

  it('for cyclists the cycle-path closure is the constant one', () => {
    const items = m25Items();
    const cells = dayStrip(items, 'bicycle', NOW, PAGE_STRIP_DAYS);
    assert.ok(constantIds(cells, items, 'bicycle', NOW).some((c) => c.id === 'cycle' && c.level === 'dicht'));
  });
});

describe('dayParts', () => {
  const items = m25Items();
  const cells = dayStrip(items, 'car', NOW, PAGE_STRIP_DAYS);
  const constants = new Set(constantIds(cells, items, 'car', NOW).map((c) => c.id));

  it('today: parts that are over are not judged; the evening carries the overnight closure', () => {
    const parts = dayParts(items, 'car', cells[0], NOW, constants);
    assert.deepEqual(parts.map((p) => p.part), ['night', 'morning', 'afternoon', 'evening']);
    assert.deepEqual(parts.map((p) => p.ahead), [false, false, true, true]);
    assert.equal(parts[0].worst, null);
    assert.equal(parts[3].worst, 'dicht');
  });

  it('without the constants the parts differ between days', () => {
    const fri = dayParts(items, 'car', cells[2], NOW, constants).map((p) => p.worst);
    assert.deepEqual(fri, ['dicht', 'hinder', 'hinder', 'dicht']);
    const later = dayParts(items, 'car', cells[10], NOW, constants).map((p) => p.worst);
    assert.deepEqual(later, ['dicht', null, null, 'dicht']);
  });
});

describe('no day or day part is ever lighter than an item in it', () => {
  // Independent recomputation straight from itemVerdict: the heaviest level of the items that
  // touch the window (the inclusion rule of selectInWindow), against what the strip draws.
  const heaviestIn = (items, mode, from, to, now) => {
    let worst = null;
    for (const x of selectInWindow(items, mode, from, to, now).items) {
      const level = forecast.itemVerdict(x.item, mode, undefined, { from, to }).level;
      if (RANK(level) < RANK(worst)) worst = level;
    }
    return worst;
  };
  const ROADS = fixtureFiles().filter((f) => f.startsWith('roads/') || f.startsWith('gemeenten/'));
  const FIXTURE_NOW = Date.parse(readJson('meta.json').generated);
  const SETS = [
    { name: 'm25', items: m25Items(), now: NOW },
    ...ROADS.map((file) => ({ name: file, items: readJson(file).items, now: FIXTURE_NOW })),
  ];

  for (const mode of MODES) {
    it(`${mode}: cell headline, parts and the constant edge`, () => {
      let parts = 0;
      for (const { name, items, now } of SETS) {
        const cells = dayStrip(items, mode, now, PAGE_STRIP_DAYS);
        const constants = constantIds(cells, items, mode, now);
        const excluded = new Set(constants.map((c) => c.id));
        const edge = constants[0]?.level ?? null;
        for (const cell of cells) {
          const label = `${name} ${mode} ${new Date(cell.from).toISOString()}`;
          assert.equal(cell.worst, heaviestIn(items, mode, Math.max(cell.from, now), cell.to, now), `${label}: the cell headline is its heaviest item`);
          const all = dayParts(items, mode, cell, now);
          const shown = dayParts(items, mode, cell, now, excluded);
          all.forEach((part, i) => {
            if (!part.ahead) return;
            const from = Math.max(part.from, now);
            const truth = heaviestIn(items, mode, from, part.to, now);
            assert.equal(part.worst, truth, `${label} ${part.part}: the part is its heaviest item`);
            assert.ok(RANK(cell.worst) <= RANK(part.worst), `${label} ${part.part}: the cell is never lighter than a part`);
            // Exclusion may only remove: the bar without the constants is never heavier...
            assert.ok(RANK(shown[i].worst) >= RANK(part.worst), `${label} ${part.part}: exclusion only removes`);
            // ...and bar plus top edge together are never lighter than what is really there.
            const drawn = RANK(shown[i].worst) <= RANK(edge) ? shown[i].worst : edge;
            assert.ok(RANK(drawn) <= RANK(truth), `${label} ${part.part}: bar + edge ${drawn} lighter than ${truth}`);
            parts += 1;
          });
        }
      }
      assert.ok(parts > 0);
    });
  }
});

describe('a picked date on the map: list pills are judged like the answer card', () => {
  // main.ts judges map features (no detail, d: null) with verdictFor(p, mode, { window }) for a
  // ?day= window; the card uses selectInWindow on the same features. Same level for every item.
  const data = ['werk-actueel.geojson', 'werk-gepland.geojson', 'live.geojson'].flatMap((f) => readJson(f).features);
  const features = data.map((f) => ({ f, d: null }));
  const FIXTURE_NOW = Date.parse(readJson('meta.json').generated);

  for (const mode of MODES) {
    it(`${mode}: no pill is lighter than the card verdict for that item, on every strip day`, () => {
      let checked = 0;
      for (let i = 0; i < PAGE_STRIP_DAYS; i++) {
        const w = time.windowFromNow(time.dayWindow(time.localDateKey(startOfDay(FIXTURE_NOW, i))), FIXTURE_NOW);
        const sel = selectInWindow(features, mode, w.from, w.to, FIXTURE_NOW);
        for (const x of [...sel.items, ...sel.hidden]) {
          const pill = verdict.verdictFor(x.item.f.properties, mode, { window: w }).level;
          assert.ok(RANK(pill) <= RANK(x.verdict.level), `${x.item.f.properties.id}: pill ${pill} vs card ${x.verdict.level}`);
          checked += 1;
        }
      }
      assert.ok(checked > 0);
    });
  }
});

describe('closed both ways, as National Highways and TfL say it (run of 1 Dec 2026)', () => {
  const { closedBothWays, itemVerdict } = forecast;
  const detail = (over = {}) => ({ id: 'x', src: 's', upd: '2026-12-01T10:00:00Z', ...over });

  it('reads the direction, the TfL description and the NH title', () => {
    assert.equal(closedBothWays(detail({ dir: 'both' })), true);
    // TIMS-… "Albert Bridge Road, Wandsworth": roadClosed, dicht.
    assert.equal(closedBothWays(detail({ desc: 'A3031 Albert Bridge Road (Both directions) at the junction of A3212 Chelsea Embankment - The bridge is closed to facilitate local borough works.' })), true);
    // NH title "M60 both directions J24 to J25", roadClosed, dicht.
    assert.equal(closedBothWays(detail(), 'M60 both directions J24 to J25'), true);
    assert.equal(closedBothWays(detail(), 'A19/A183 North and Southbound Chester Road interchange'), true);
    assert.equal(closedBothWays(null, 'M60 both directions J24 to J25'), true, 'the title alone is enough');
  });

  it('one direction, or no direction at all, is not both', () => {
    // TIMS-200007 "King William Street, City of London": rijbaan, carriagewayClosures.
    assert.equal(closedBothWays(detail({ dir: 'negative', desc: 'King William Street (Southbound) at the junction of Lombard Street - Road closed to facilitate highway authority works.' })), false);
    assert.equal(closedBothWays(detail(), 'M25 Clockwise Jct 2 to Jct 3'), false);
    assert.equal(closedBothWays(detail(), 'A34 northbound Speen to Donnington'), false);
    // A Street Manager permit has no direction and no text.
    assert.equal(closedBothWays(detail({ street: 'Cobbold Street' }), 'Cobbold Street, Ipswich'), false);
    assert.equal(closedBothWays(null), false);
  });

  it('a closed road in both directions says "both directions" (A14 fixture NH-00533410-002-A14)', () => {
    const a14 = readJson('roads/a14.json').items.find((x) => x.f.properties.id === 'NH-00533410-002-A14');
    const nightIn = a14.d.periods[0];
    const at = Date.parse(nightIn[0]) + MS.hour;
    const v = itemVerdict(a14, 'car', at);
    assert.equal(v.level, 'dicht');
    assert.equal(v.label, 'Road closed');
    assert.match(v.detail, /^both directions/);
  });

  it('a one-way closure stays one way, whatever the title says', () => {
    const d = detail({ dir: 'both' });
    const v = itemVerdict(item('a', { cat: 'afsluiting', imp: 'rijbaan', title: 'A14 both directions Jct 55' }, d), 'car', NOW);
    assert.equal(v.label, 'Closed in one direction');
    assert.equal(v.detail, undefined);
  });
});

describe('England: overrunning permits and closed footpaths through itemVerdict', () => {
  const { itemVerdict } = forecast;
  const FIXTURE_NOW = Date.parse(readJson('meta.json').generated);
  const byId = (file, id) => readJson(file).items.find((x) => x.f.properties.id === id);

  it('an overrunning permit is "Impact unclear" with its due date (fixture after SM-5B100EVC169747-03, Ipswich, 1 Dec 2026)', () => {
    const stale = byId('gemeenten/norfolk.json', 'SM-AW050-8823401-02');
    const v = itemVerdict(stale, 'car', FIXTURE_NOW);
    assert.equal(v.level, 'onbekend');
    assert.equal(v.label, 'Impact unclear');
    assert.match(v.detail, /^was due to finish on \w{3} \d{1,2} \w{3}.*, no completion notice yet$/);
  });

  it('a recent overrun says the same in the panel as on the map and in the list (9 Dec 2026)', () => {
    const recent = byId('gemeenten/leeds.json', 'SM-NG030-4410293-03');
    assert.equal(recent.f.properties.imp, 'dicht');
    const v = itemVerdict(recent, 'car', FIXTURE_NOW);
    // Without the detail (the map, the index) only the item's own impact is known: the panel must agree.
    assert.equal(v.level, itemVerdict({ f: recent.f, d: null }, 'car', FIXTURE_NOW).level);
    assert.equal(v.level, 'dicht');
  });

  it('a closed footpath is hidden from drivers, never a red day (fixture SM-YW001-7731204-01, Otley)', () => {
    const items = readJson('gemeenten/leeds.json').items;
    const footpath = items.find((x) => x.f.properties.id === 'SM-YW001-7731204-01');
    assert.deepEqual(footpath.f.properties.veh, ['pedestrian']);
    const sel = selectAtMoment(items, 'car', FIXTURE_NOW);
    assert.ok(sel.hidden.some((x) => x.item.f.properties.id === 'SM-YW001-7731204-01'));
    assert.ok(!sel.items.some((x) => x.item.f.properties.id === 'SM-YW001-7731204-01'));
    assert.equal(sel.hidden.find((x) => x.item.f.properties.id === 'SM-YW001-7731204-01').verdict.label, 'Footpath closed');
    const cells = dayStrip([footpath], 'car', FIXTURE_NOW);
    assert.ok(cells.every((c) => c.worst === null && c.ids.length === 0));
  });

  it('an NH overnight closure is closed at night and not at noon (fixture NH-00512001-004-M25)', () => {
    const m25 = byId('roads/m25.json', 'NH-00512001-004-M25');
    const [start] = m25.d.periods.find(([from]) => Date.parse(from) > FIXTURE_NOW);
    const at = Date.parse(start) + MS.hour;
    assert.equal(itemVerdict(m25, 'car', at).level, 'rijbaan');
    const noon = Date.parse(start) - 6 * MS.hour;
    assert.equal(itemVerdict(m25, 'car', noon).level, 'geen');
    assert.match(itemVerdict(m25, 'car', noon).detail, /^outside the closure times/);
  });
});

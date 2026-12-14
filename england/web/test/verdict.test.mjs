/**
 * Unit tests for web/src/data/verdict.ts: every impact level, the vehicle gate (`nvt`, a closed
 * footpath), overrunning permits, recurring periods and the specifics line. Wording:
 * docs/style-guide.md "Verdicts".
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { verdict } from './helpers/src.mjs';

const {
  VERDICT_META, VERDICT_SEVERITY, appliesToMode, cleanVehicles, countLevels, countsLine, isImpact, isRelevantFor,
  isVehicle, isVehicleMode, modeNoun, onlyForLabel, othersNoun, periodHint, verdictFor, worseLevel,
} = verdict;

const NOW = Date.parse('2026-09-09T12:00:00Z');
const item = (over = {}) => ({ cat: 'werk', imp: 'hinder', ...over });

describe('vehicle gate', () => {
  it('a measure without vehicle groups applies to everyone', () => {
    for (const mode of ['car', 'lorry', 'bicycle']) assert.equal(appliesToMode(undefined, mode), true, mode);
    assert.equal(appliesToMode([], 'car'), true);
  });

  it('maps the modes to their groups: car / lorry / bicycle+moped', () => {
    assert.equal(appliesToMode(['car'], 'car'), true);
    assert.equal(appliesToMode(['car'], 'lorry'), false);
    assert.equal(appliesToMode(['lorry'], 'lorry'), true);
    assert.equal(appliesToMode(['lorry'], 'car'), false);
    assert.equal(appliesToMode(['bicycle'], 'bicycle'), true);
    assert.equal(appliesToMode(['moped'], 'bicycle'), true);
    assert.equal(appliesToMode(['bicycle', 'moped'], 'car'), false);
    assert.equal(appliesToMode(['bus'], 'car'), false);
  });

  it('returns nvt with a label naming the mode and a detail naming who it IS for', () => {
    const cycle = verdictFor(item({ imp: 'dicht', veh: ['bicycle', 'moped'] }), 'car');
    assert.deepEqual(cycle, { level: 'nvt', label: "Doesn't apply to you", detail: 'cyclists only' });
    assert.equal(verdictFor(item({ imp: 'dicht', veh: ['bicycle'] }), 'lorry').label, "Doesn't apply to you");
    assert.equal(verdictFor(item({ veh: ['lorry'] }), 'car').detail, 'lorries only');
    assert.equal(verdictFor(item({ veh: ['agricultural'] }), 'car').detail, 'farm vehicles only');
    assert.equal(onlyForLabel(['bus', 'agricultural']), 'buses and farm vehicles only');
    assert.equal(onlyForLabel(['bus', 'lorry', 'agricultural']), 'buses, lorries and farm vehicles only');
  });

  it('the same measure is a real verdict for the mode it applies to', () => {
    assert.equal(verdictFor(item({ imp: 'dicht', veh: ['bicycle', 'moped'] }), 'bicycle').level, 'dicht');
    assert.equal(verdictFor(item({ imp: 'hinder', veh: ['lorry'], spd: 50 }), 'lorry').detail, '50mph speed limit');
  });

  it('isRelevantFor mirrors the gate', () => {
    assert.equal(isRelevantFor(item({ veh: ['bicycle'] }), 'car'), false);
    assert.equal(isRelevantFor(item({ veh: ['bicycle'] }), 'bicycle'), true);
    assert.equal(isRelevantFor(item(), 'lorry'), true);
  });
});

describe('impact levels', () => {
  it('dicht → "Road closed", with the direction when known', () => {
    assert.deepEqual(verdictFor(item({ imp: 'dicht' }), 'car'), { level: 'dicht', label: 'Road closed', detail: undefined });
    assert.equal(verdictFor(item({ imp: 'dicht' }), 'car', { to: 'Guildford' }).detail, 'towards Guildford');
  });

  it('rijbaan → "Closed in one direction" + towards', () => {
    const v = verdictFor(item({ imp: 'rijbaan' }), 'car', { to: 'Dover' });
    assert.equal(v.level, 'rijbaan');
    assert.equal(v.label, 'Closed in one direction');
    assert.equal(v.detail, 'towards Dover');
  });

  it('hinder → "Open, delays possible" with lanes, speed and delay', () => {
    assert.equal(verdictFor(item({ lc: 1, spd: 40 }), 'car', { delay: 'upToTenMinutes' }).detail, '1 lane closed · 40mph speed limit · up to 10 min delay');
    assert.equal(verdictFor(item({ lc: 2 }), 'car').detail, '2 lanes closed');
    assert.equal(verdictFor(item({}), 'car', { delaySec: 480 }).detail, '8 min delay');
    assert.equal(verdictFor(item({}), 'car', { delay: 'negligible' }).detail, undefined);
    assert.equal(verdictFor(item({}), 'car').label, 'Open, delays possible');
  });

  it('a queue reads "queue, <miles>, <min> min" (no England feed sends queues yet; the contract keeps it)', () => {
    const v = verdictFor(item({ cat: 'file', imp: 'hinder' }), 'car', { queueM: 4200, delaySec: 1140 });
    assert.equal(v.detail, 'queue, 2.6 miles, 19 min');
    assert.equal(verdictFor(item({ cat: 'file', imp: 'hinder' }), 'car', { queueM: 150 }).detail, 'queue, 160 yards');
  });

  it('geen and onbekend', () => {
    assert.deepEqual(verdictFor(item({ imp: 'geen' }), 'car'), { level: 'geen', label: 'No disruption', detail: undefined });
    assert.equal(verdictFor(item({ imp: 'onbekend' }), 'car').label, 'Impact unclear');
    // v2 data: no imp at all.
    assert.equal(verdictFor({ cat: 'werk' }, 'car').level, 'onbekend');
    assert.equal(verdictFor(item({ imp: 'gesloten' }), 'car').level, 'onbekend');
  });
});

describe('recurring periods', () => {
  const periods = [
    ['2026-09-09T19:00:00Z', '2026-09-10T03:00:00Z'],
    ['2026-09-10T19:00:00Z', '2026-09-11T03:00:00Z'],
    ['2026-09-11T19:00:00Z', '2026-09-12T03:00:00Z'],
  ];

  it('without loaded periods `per` only adds the hint', () => {
    assert.equal(verdictFor(item({ imp: 'dicht', per: true }), 'car').detail, 'not all the time; times in the details');
    assert.equal(verdictFor(item({ imp: 'dicht', per: 1 }), 'car', { now: NOW }).level, 'dicht');
  });

  it('with periods and a moment: dicht inside, geen outside', () => {
    const inside = Date.parse('2026-09-09T22:00:00Z');
    const v = verdictFor(item({ imp: 'dicht', per: true }), 'car', { periods, now: inside });
    assert.equal(v.level, 'dicht');
    assert.equal(v.detail, 'only Wed–Fri 20:00–04:00');
    const outside = verdictFor(item({ imp: 'dicht', per: true }), 'car', { periods, now: NOW });
    assert.equal(outside.level, 'geen');
    assert.equal(outside.detail, 'outside the closure times (Wed–Fri 20:00–04:00)');
  });

  it('without a moment the pattern is appended, never a false "geen"', () => {
    const v = verdictFor(item({ imp: 'rijbaan', per: true }), 'car', { periods, to: 'Dover' });
    assert.equal(v.level, 'rijbaan');
    assert.equal(v.detail, 'towards Dover · only Wed–Fri 20:00–04:00');
  });

  it('periodHint falls back to the generic hint for an irregular list', () => {
    assert.equal(periodHint([['2026-09-09T19:00:00Z', '2026-09-10T03:00:00Z']], NOW), 'not all the time; times in the details');
    assert.equal(periodHint(null, NOW), 'not all the time; times in the details');
  });
});

describe('helpers', () => {
  it('worseLevel follows the severity order and nvt never wins', () => {
    assert.equal(worseLevel(null, 'geen'), 'geen');
    assert.equal(worseLevel('geen', 'hinder'), 'hinder');
    assert.equal(worseLevel('hinder', 'rijbaan'), 'rijbaan');
    assert.equal(worseLevel('rijbaan', 'dicht'), 'dicht');
    assert.equal(worseLevel('dicht', 'geen'), 'dicht');
    assert.equal(worseLevel('onbekend', 'geen'), 'onbekend');
    assert.equal(worseLevel('geen', 'nvt'), 'geen');
    assert.deepEqual(VERDICT_SEVERITY, ['dicht', 'rijbaan', 'hinder', 'onbekend', 'geen', 'nvt']);
  });

  it('countLevels / countsLine', () => {
    const counts = countLevels(['dicht', 'hinder', 'hinder', 'nvt', 'geen']);
    assert.equal(counts.hinder, 2);
    assert.equal(countsLine(counts), '1 closed · 2 open with delays · 1 no disruption');
    assert.equal(countsLine(countLevels(['rijbaan', 'onbekend'])), '1 closed one way · 1 unclear');
    assert.equal(countsLine(countLevels([])), '');
  });

  it('type guards and labels', () => {
    assert.equal(isImpact('rijbaan'), true);
    assert.equal(isImpact('closed'), false);
    assert.equal(isVehicleMode('bicycle'), true);
    assert.equal(isVehicleMode('fiets'), false, 'the Dutch mode ids are gone');
    assert.equal(isVehicleMode('boat'), false);
    assert.equal(isVehicle('pedestrian'), true);
    assert.deepEqual(cleanVehicles(['car', 'tank', 'car']), ['car']);
    assert.equal(cleanVehicles(['tank']), null);
    assert.equal(cleanVehicles('car'), null);
    assert.equal(modeNoun('lorry'), 'lorries');
    assert.equal(modeNoun('car'), 'drivers');
    assert.equal(othersNoun(['pedestrian']), 'pedestrians');
    assert.equal(othersNoun(['bicycle', 'moped']), 'cyclists');
    assert.equal(othersNoun(null), 'other road users');
    for (const level of VERDICT_SEVERITY) {
      assert.ok(VERDICT_META[level].label.length > 0);
      assert.match(VERDICT_META[level].color, /^--v-/);
    }
  });
});

describe('2026-11-12: what exactly is closed', () => {
  const base = { cat: 'afsluiting', imp: 'hinder' };

  it('a closed ramp, connector or parallel carriageway names itself in the pill and stays passable', () => {
    const cases = {
      entrySlipRoadClosed: 'Entry slip road closed',
      exitSlipRoadClosed: 'Exit slip road closed',
      slipRoadsClosed: 'Entry and exit slip roads closed',
      connectingCarriagewayClosed: 'Link road closed',
      parallelCarriagewayClosed: 'Parallel carriageway closed',
      sideCarriagewayClosed: 'Slip road closed',
    };
    for (const [sub, label] of Object.entries(cases)) {
      const v = verdictFor({ ...base, sub }, 'car');
      assert.equal(v.level, 'hinder', sub);
      assert.equal(v.label, label, sub);
    }
  });

  it('the part only shows while the verdict is "Open, delays possible"', () => {
    assert.equal(verdictFor({ ...base, sub: 'laneClosures' }, 'car').label, 'Open, delays possible');
    assert.equal(verdictFor({ ...base, sub: 'toString' }, 'car').label, 'Open, delays possible', 'an inherited key is not a sub type');
    // A related situation closed the carriageway: the heavier verdict speaks.
    assert.equal(verdictFor({ cat: 'afsluiting', imp: 'rijbaan', sub: 'entrySlipRoadClosed' }, 'car').label, 'Closed in one direction');
    // A ramp closed for lorries does not concern a car.
    assert.equal(verdictFor({ ...base, sub: 'exitSlipRoadClosed', veh: ['lorry'] }, 'car').level, 'nvt');
    assert.equal(verdictFor({ ...base, sub: 'exitSlipRoadClosed', veh: ['lorry'] }, 'lorry').label, 'Exit slip road closed');
  });

  it('a ramp closure keeps its own detail', () => {
    const v = verdictFor({ ...base, sub: 'exitSlipRoadClosed', spd: 50 }, 'car');
    assert.equal(v.label, 'Exit slip road closed');
    assert.equal(v.detail, '50mph speed limit');
  });

  it('"Road closed" for both directions says so instead of naming one direction', () => {
    assert.equal(verdictFor({ cat: 'afsluiting', imp: 'dicht' }, 'car', { to: 'Guildford', both: true }).detail, 'both directions');
    assert.equal(verdictFor({ cat: 'afsluiting', imp: 'dicht' }, 'car', { to: 'Guildford' }).detail, 'towards Guildford');
    // One direction stays one direction, whatever the flag says.
    assert.equal(verdictFor({ cat: 'afsluiting', imp: 'rijbaan' }, 'car', { to: 'Guildford', both: true }).detail, 'towards Guildford');
  });
});

describe('verdictMeaning: the verdict in one plain sentence (detail view)', () => {
  const { verdictMeaning } = verdict;
  const closure = (imp, sub) => ({ cat: 'afsluiting', imp, ...(sub ? { sub } : {}) });

  it('a closed slip road: only the slip road, the road itself stays usable', () => {
    const item = closure('hinder', 'entrySlipRoadClosed');
    assert.equal(
      verdictMeaning(verdictFor(item, 'car'), item, {}, 'A34'),
      'Only the entry slip road is closed. You can still use the A34 itself, unless another notice says otherwise.',
    );
    const both = closure('hinder', 'slipRoadsClosed');
    assert.match(verdictMeaning(verdictFor(both, 'car'), both, {}, 'M62'), /^Only the entry and exit slip roads are closed\./);
    const connector = closure('hinder', 'connectingCarriagewayClosed');
    assert.match(verdictMeaning(verdictFor(connector, 'car'), connector, {}, null), /^Only the link road is closed\. You can still use the main road itself/);
  });

  it('one direction: which one, and that the other way is open unless it has its own notice', () => {
    const item = closure('rijbaan');
    assert.equal(
      verdictMeaning(verdictFor(item, 'car', { to: 'Guildford' }), item, { to: 'Guildford' }, 'A3'),
      'The A3 is closed towards Guildford. The other way is open unless it has its own notice.',
    );
    assert.match(verdictMeaning(verdictFor(item, 'car'), item, {}, 'A3'), /^One direction is closed\./);
    assert.match(verdictMeaning(verdictFor(item, 'car', { to: 'Guildford' }), item, { to: 'Guildford' }, null), /^The road is closed towards Guildford\./);
  });

  it('closed: nobody gets through, and both directions when the data says so', () => {
    const item = closure('dicht');
    assert.equal(verdictMeaning(verdictFor(item, 'car'), item, {}, 'A21'), "You can't get through; follow the diversion.");
    assert.match(verdictMeaning(verdictFor(item, 'car', { both: true }), item, { both: true }, 'A21'), /^The road is closed in both directions\./);
  });

  it('says nothing where the pill already says it all', () => {
    const work = { cat: 'werk', imp: 'hinder' };
    assert.equal(verdictMeaning(verdictFor(work, 'car'), work), '');
    // A ramp closed for lorries does not concern a car: no sentence about the ramp.
    const lorries = { ...closure('hinder', 'exitSlipRoadClosed'), veh: ['lorry'] };
    assert.equal(verdictMeaning(verdictFor(lorries, 'car'), lorries, {}, 'M42'), '');
  });
});

describe('England: footpaths and overrunning permits', () => {
  const { FOOTPATH_CLOSED_LABEL, overrunDetail, verdictMeaning } = verdict;

  it('a closed footpath never blocks a driver (SM-AD022-SPA-07339-212-02, Market Deeping Footpath 1/2, 1 Dec 2026)', () => {
    // The pipeline writes a footpath closure as a road_closure with veh ['pedestrian'] and no `closed`.
    const footpath = { cat: 'werk', sub: 'road_closure', imp: 'dicht', veh: ['pedestrian'] };
    const v = verdictFor(footpath, 'car');
    assert.deepEqual(v, { level: 'nvt', label: FOOTPATH_CLOSED_LABEL, detail: 'pedestrians only' });
    assert.equal(FOOTPATH_CLOSED_LABEL, 'Footpath closed');
    assert.equal(verdictMeaning(v, footpath), 'Only the footpath is closed. This notice does not close the road.');
    assert.equal(isRelevantFor(footpath, 'car'), false);
    // Lighter works on a footpath are simply "doesn't apply".
    assert.equal(verdictFor({ ...footpath, imp: 'hinder' }, 'car').label, "Doesn't apply to you");
    // It never wins a worst-of-the-day count over a real closure.
    assert.equal(worseLevel('hinder', v.level), 'hinder');
  });

  it('an overrunning permit is "Impact unclear": due to finish, no completion notice (SM-5B100EVC169747-03, Cobbold Street, Ipswich, due 28 Nov 2026)', () => {
    // due 2026-11-28T00:00Z is a date-only end: the works were due to finish by the end of Fri 27 Nov.
    const permit = { cat: 'werk', sub: 'road_closure', imp: 'onbekend' };
    const v = verdictFor(permit, 'car', { overrun: true, due: '2026-11-28T00:00:00Z' });
    assert.equal(v.level, 'onbekend');
    assert.equal(v.label, 'Impact unclear');
    assert.equal(v.detail, 'was due to finish on Fri 27 Nov, no completion notice yet');
    assert.equal(overrunDetail(null), 'past its end date, no completion notice yet');
  });

  it('a recent overrun reads the same with and without the detail: the pipeline decides (9 Dec 2026)', () => {
    // The pipeline keeps a permit at most OVERRUN_STATED_DAYS (2) past its end at its own impact,
    // marked probable; after that it writes `onbekend`. The panel used to turn the first kind into
    // "Impact unclear" while the list and the map said "Road closed" for the same works.
    // The due date is the time phrase's to say ("was due to finish on …"), not the verdict's.
    const item = { cat: 'afsluiting', sub: 'road_closure', imp: 'dicht', prob: 'probable' };
    const recent = verdictFor(item, 'car', { overrun: true, due: '2026-12-08T17:00:00Z' });
    assert.deepEqual(recent, verdictFor(item, 'car'));
    assert.equal(recent.label, 'Road closed');
    const both = verdictFor(item, 'car', { overrun: true, due: '2026-12-08T17:00:00Z', both: true });
    assert.equal(both.detail, 'both directions');
    // Lighter works overrunning stay what they were.
    assert.equal(verdictFor({ ...item, cat: 'werk', sub: 'multi_way_signals', imp: 'hinder' }, 'car', { overrun: true, due: '2026-12-08T17:00:00Z' }).level, 'hinder');
  });

  it('an NH overnight closure reads its nights (NH-00532305-001-A38, 4 nights 20:00–06:00 UTC, Dec 2026)', () => {
    // Winter: London = UTC.
    const nights = [
      ['2026-12-08T20:00:00Z', '2026-12-09T06:00:00Z'],
      ['2026-12-09T20:00:00Z', '2026-12-10T06:00:00Z'],
      ['2026-12-10T20:00:00Z', '2026-12-11T06:00:00Z'],
      ['2026-12-11T20:00:00Z', '2026-12-12T06:00:00Z'],
    ];
    const closure = { cat: 'afsluiting', sub: 'exitSlipRoadClosed', imp: 'dicht', per: true };
    const inside = verdictFor(closure, 'car', { periods: nights, now: Date.parse('2026-12-09T23:00:00Z') });
    assert.equal(inside.level, 'dicht');
    assert.equal(inside.detail, 'only Wed–Fri 20:00–06:00', 'the night of Tue 8 Dec is over');
    const day = verdictFor(closure, 'car', { periods: nights, now: Date.parse('2026-12-09T12:00:00Z') });
    assert.equal(day.level, 'geen');
    assert.equal(day.detail, 'outside the closure times (Wed–Fri 20:00–06:00)');
  });

  it('every verdict label and meaning is the style-guide wording', () => {
    assert.deepEqual(Object.fromEntries(VERDICT_SEVERITY.map((l) => [l, VERDICT_META[l].label])), {
      dicht: 'Road closed',
      rijbaan: 'Closed in one direction',
      hinder: 'Open, delays possible',
      onbekend: 'Impact unclear',
      geen: 'No disruption',
      nvt: "Doesn't apply to you",
    });
    assert.equal(VERDICT_META.onbekend.meaning, "The notice doesn't say clearly whether you can get through. Don't assume you can.");
  });
});

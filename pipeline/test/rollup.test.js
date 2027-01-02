/**
 * Tests for src/rollup.js — the pass that lifts a parent situation's verdict to that of the
 * children carrying its actual closure records.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rollUpRelatedImpact } from '../src/rollup.js';

/** @param {string} id @param {string} imp @param {object} extra */
const item = (id, imp, extra = {}) => ({ id, rel: extra.rel, props: { imp, ...(extra.veh ? { veh: extra.veh } : {}) } });

test('a parent that only carries the description inherits the closure of its children', () => {
  // The real shape of RWS01_SP468092_D2: a detour + a description, two children with the closures.
  const parent = item('SP468092', 'hinder', { rel: ['SM1171623', 'SM1171624'] });
  const items = [parent, item('SM1171623', 'rijbaan'), item('SM1171624', 'hinder')];

  const stats = rollUpRelatedImpact(items);

  assert.equal(parent.props.imp, 'rijbaan');
  assert.deepEqual(stats, { raised: 1, byImpact: { rijbaan: 1 } });
});

test('the pass only ever raises: a lighter child never softens the parent', () => {
  const parent = item('P', 'dicht', { rel: ['C'] });
  rollUpRelatedImpact([parent, item('C', 'hinder')]);
  assert.equal(parent.props.imp, 'dicht');
});

test('the vehicle restriction of the winning child travels with the verdict', () => {
  // A closure that only bans lorries must not turn the parent into a closure for everyone.
  const parent = item('P', 'hinder', { rel: ['C'] });
  rollUpRelatedImpact([parent, item('C', 'dicht', { veh: ['lorry'] })]);
  assert.equal(parent.props.imp, 'dicht');
  assert.deepEqual(parent.props.veh, ['lorry']);

  // …and an unrestricted closure clears a narrower restriction the parent already had.
  const parent2 = item('P2', 'hinder', { rel: ['C2'], veh: ['bicycle'] });
  rollUpRelatedImpact([parent2, item('C2', 'dicht')]);
  assert.equal(parent2.props.imp, 'dicht');
  assert.equal('veh' in parent2.props, false);
});

test('the winning child is copied, not shared: later edits cannot leak between items', () => {
  const parent = item('P', 'hinder', { rel: ['C'] });
  const child = item('C', 'dicht', { veh: ['lorry'] });
  rollUpRelatedImpact([parent, child]);
  parent.props.veh.push('car');
  assert.deepEqual(child.props.veh, ['lorry']);
});

test('the result does not depend on the order of the list', () => {
  // `rel` is symmetric in the feed, so without a snapshot a verdict could cascade differently
  // depending on iteration order — and the output is byte-compared to decide what to upload.
  const build = () => [
    item('A', 'hinder', { rel: ['B', 'C'] }),
    item('B', 'dicht', { rel: ['A'] }),
    item('C', 'geen', { rel: ['A'] }),
  ];
  const forward = build();
  rollUpRelatedImpact(forward);
  const reversed = build().reverse();
  rollUpRelatedImpact(reversed);

  const verdicts = (list) => Object.fromEntries(list.map((i) => [i.id, i.props.imp]));
  // C rises to A's *original* 'hinder', not to the 'dicht' A itself just inherited from B: the
  // snapshot stops one closure from washing through a whole chain of related situations.
  assert.deepEqual(verdicts(forward), { A: 'dicht', B: 'dicht', C: 'hinder' });
  assert.deepEqual(verdicts(forward), verdicts([...reversed].reverse()));
});

test('a rel pointing outside the feed is ignored rather than fatal', () => {
  // 109 of the 245 parents on 2026-09-16 point at a child that is not in the current window.
  const parent = item('P', 'hinder', { rel: ['bestaat-niet', 'C'] });
  const stats = rollUpRelatedImpact([parent, item('C', 'dicht')]);
  assert.equal(parent.props.imp, 'dicht');
  assert.equal(stats.raised, 1);
});

test('items without rel are left alone and cost nothing', () => {
  const solo = item('S', 'hinder');
  const stats = rollUpRelatedImpact([solo, item('X', 'dicht')]);
  assert.equal(solo.props.imp, 'hinder');
  assert.deepEqual(stats, { raised: 0, byImpact: {} });
});

test('an unknown verdict never outranks a known one', () => {
  const parent = item('P', 'hinder', { rel: ['C'] });
  rollUpRelatedImpact([parent, item('C', 'onbekend')]);
  assert.equal(parent.props.imp, 'hinder');
});

test('the timeline is raised with the verdict: a chosen moment must not fall back to "doorrijden mogelijk"', () => {
  // Contract v4 answers a chosen moment from `detail.tl`. Raising only `props.imp` would leave the
  // parent's night segments at 'hinder' — the exact contradiction this pass exists to remove.
  const parent = {
    id: 'P',
    rel: ['C'],
    props: { imp: 'hinder' },
    detail: {
      tl: [
        ['2026-09-21T20:00:00Z', '2026-09-22T04:00:00Z', 'hinder'],
        ['2026-09-22T20:00:00Z', '2026-09-23T04:00:00Z', 'geen'],
      ],
    },
  };
  const child = { id: 'C', props: { imp: 'rijbaan', veh: ['lorry'] } };

  rollUpRelatedImpact([parent, child]);

  assert.equal(parent.props.imp, 'rijbaan');
  assert.deepEqual(parent.detail.tl, [
    ['2026-09-21T20:00:00Z', '2026-09-22T04:00:00Z', 'rijbaan', ['lorry']],
    ['2026-09-22T20:00:00Z', '2026-09-23T04:00:00Z', 'rijbaan', ['lorry']],
  ]);
  // The child's own list was copied, not shared.
  parent.detail.tl[0][3].push('car');
  assert.deepEqual(child.props.veh, ['lorry']);
});

test('segments already heavier than the family verdict keep their own', () => {
  const parent = { id: 'P', rel: ['C'], props: { imp: 'hinder' }, detail: { tl: [['2026-09-21T20:00:00Z', '2026-09-22T04:00:00Z', 'dicht']] } };
  rollUpRelatedImpact([parent, { id: 'C', props: { imp: 'rijbaan' } }]);
  assert.deepEqual(parent.detail.tl[0], ['2026-09-21T20:00:00Z', '2026-09-22T04:00:00Z', 'dicht']);
});

test('2026-11-12: an item whose own closure is a ramp or a connector keeps its own verdict', () => {
  // The Dampoort parent closes the N57 both ways; the ramp on the A58 that leads to it is a ramp.
  const parent = { id: 'P', rel: ['R'], props: { imp: 'dicht' }, detail: {} };
  const ramp = { id: 'R', rel: ['P'], props: { imp: 'hinder', sub: 'entrySlipRoadClosed' }, detail: {} };
  const result = rollUpRelatedImpact([parent, ramp]);
  assert.equal(ramp.props.imp, 'hinder');
  assert.equal(parent.props.imp, 'dicht');
  assert.equal(result.raised, 0);
});

test('2026-12-24: a closure of another road is not a closure of this one', () => {
  // RWS01_SM1202414, the A59 at Oosterhout: 2 lanes closed and 2 open, in the family of "De A27 is
  // afgesloten". The A59 read shut for a whole weekend in January. September had 30 of these.
  const on = (id, road, imp, rel) => ({ id, rel, props: { imp, road } });
  const a27 = on('SP468541', 'A27', 'rijbaan', ['SM1202414', 'SM1202415']);
  const a59 = on('SM1202414', 'A59', 'hinder', ['SP468541']);
  const ownChild = on('SM1202415', 'A27', 'hinder', ['SP468541']);
  assert.equal(rollUpRelatedImpact([a27, a59, ownChild]).raised, 1);
  assert.equal(a59.props.imp, 'hinder');
  assert.equal(ownChild.props.imp, 'rijbaan');
});

test('2026-12-24: the A50 and the N50 are one route, the A2 and the N2 beside it are two; no number at all is no other road', () => {
  const raisedTo = (road, parentRoad) => {
    const child = { id: 'C', rel: ['P'], props: { imp: 'hinder', ...(road ? { road } : {}) } };
    rollUpRelatedImpact([child, { id: 'P', props: { imp: 'rijbaan', ...(parentRoad ? { road: parentRoad } : {}) } }]);
    return child.props.imp;
  };
  // "De N50 is dicht" (RWS01_SP467314) is filed on the A50, its children on the N50.
  assert.equal(raisedTo('N50', 'A50'), 'rijbaan');
  assert.equal(raisedTo('A2', 'N2'), 'hinder');
  assert.equal(raisedTo('N33', 'N7'), 'hinder');
  assert.equal(raisedTo('S100', 'A10'), 'hinder');
  assert.equal(raisedTo(undefined, 'N2'), 'rijbaan');
  assert.equal(raisedTo('N2', undefined), 'rijbaan');
});

test('2026-12-25: a linked closure for some vehicles does not take the place of one that holds for others too', () => {
  // Two invented meldingen on the N207: a carriageway shut for everybody, and one for cyclists with "Weg dicht in beide richtingen".
  const all = item('A', 'rijbaan', { rel: ['B'] });
  rollUpRelatedImpact([all, item('B', 'dicht', { veh: ['bicycle'] })]);
  assert.deepEqual(all.props, { imp: 'rijbaan' });

  const both = item('C', 'rijbaan', { rel: ['D'], veh: ['bicycle', 'lorry'] });
  rollUpRelatedImpact([both, item('D', 'dicht', { veh: ['bicycle'] })]);
  assert.deepEqual(both.props, { imp: 'rijbaan', veh: ['bicycle', 'lorry'] });

  // It does when it names everyone the own closure is for.
  const bikes = item('E', 'rijbaan', { rel: ['F'], veh: ['bicycle'] });
  rollUpRelatedImpact([bikes, item('F', 'dicht', { veh: ['bicycle', 'moped'] })]);
  assert.deepEqual(bikes.props, { imp: 'dicht', veh: ['bicycle', 'moped'] });
});

test('a project takes the closure for everybody among its measures, in whatever order it names them', () => {
  for (const rel of [['H', 'I'], ['I', 'H']]) {
    const project = item('G', 'hinder', { rel });
    rollUpRelatedImpact([project, item('H', 'dicht', { veh: ['bicycle'] }), item('I', 'rijbaan')]);
    assert.deepEqual(project.props, { imp: 'rijbaan' });
  }
});

test('nor does it open a phase of the timeline', () => {
  const parent = { ...item('P', 'hinder', { rel: ['Q'] }), detail: { tl: [['2026-12-01', '2026-12-05', 'rijbaan'], ['2026-12-05', '2026-12-09', 'hinder']] } };
  rollUpRelatedImpact([parent, item('Q', 'dicht', { veh: ['bicycle'] })]);
  assert.deepEqual(parent.detail.tl, [['2026-12-01', '2026-12-05', 'rijbaan'], ['2026-12-05', '2026-12-09', 'dicht', ['bicycle']]]);
});

test('an opened measure that names its opened twin is not the project of it', () => {
  // The two measures on the A15 (September 2026): with this note beside its own, each said "Waarom niet dicht?" twice.
  const measure = (id, twin) => ({ ...item(id, 'hinder', { rel: [twin] }), qa: { ledPast: {} } });
  const [a, b] = [measure('SM1180822', 'SM1180811'), measure('SM1180811', 'SM1180822')];
  const project = { ...item('SP', 'hinder', { rel: ['SM1180811'] }), qa: {} };
  rollUpRelatedImpact([a, b, project]);
  assert.deepEqual([a.qa, b.qa, project.qa], [{ ledPast: {} }, { ledPast: {} }, { ledPastRelative: true }]);
});

test('2027-01-02: a road that the words shut takes only a closure from its family', () => {
  const inWords = (rel) => ({ ...item('P', 'onbekend', { rel }), qa: { words: { kind: 'sluit', q: 'Molenbrug dicht' } } });
  const parent = inWords(['C']);
  rollUpRelatedImpact([parent, item('C', 'hinder')]);
  assert.equal(parent.props.imp, 'onbekend', 'no "Doorrijden mogelijk"');
  const shut = inWords(['C', 'D']);
  rollUpRelatedImpact([shut, item('C', 'hinder'), item('D', 'rijbaan')]);
  assert.equal(shut.props.imp, 'rijbaan');
  const silent = item('P', 'onbekend', { rel: ['C'] });
  rollUpRelatedImpact([silent, item('C', 'hinder')]);
  assert.equal(silent.props.imp, 'hinder', 'as before');
});

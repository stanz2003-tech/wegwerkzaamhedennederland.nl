import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { CONSEQUENCE_RULES, flattenTaxonomy, matchesRelevancePattern, MOTOR_DIVERSION, ruleOf } from '../src/gipod/taxonomy.js';
import { splitConsequences, verdictOf } from '../src/gipod/verdict.js';

/** The real response of the consequencetypes endpoint, fetched 2026-12-07. */
const TAXONOMY = flattenTaxonomy(JSON.parse(readFileSync(new URL('./fixtures/taxonomy.json', import.meta.url), 'utf8')));

test('the published taxonomy has 122 concepts in two branches', () => {
  const roots = TAXONOMY.filter((c) => c.path.length === 0).map((c) => c.label);

  assert.equal(TAXONOMY.length, 122);
  assert.deepEqual(roots, ['Hinderzones', 'Weggebruikers']);
});

test('every label of the published taxonomy has an explicit rule', () => {
  const missing = TAXONOMY.filter((c) => ruleOf(c.label) === undefined).map((c) => c.label);

  assert.deepEqual(missing, []);
});

test('the rule table holds no label the published taxonomy does not have', () => {
  const published = new Set(TAXONOMY.map((c) => c.label));
  const extra = Object.keys(CONSEQUENCE_RULES).filter((label) => !published.has(label));

  assert.deepEqual(extra, []);
});

test('every concept under "Gemotoriseerd verkeer" concerns motorised traffic and has a verdict', () => {
  const motor = TAXONOMY.filter((c) => c.path.includes('Gemotoriseerd verkeer'));

  assert.equal(motor.length, 105);
  for (const c of motor) {
    const rule = ruleOf(c.label);
    assert.ok(rule && (rule.who === 'motor' || rule.who === 'lorry'), c.label);
    assert.ok(rule.imp === 'dicht' || rule.imp === 'rijbaan' || rule.imp === 'hinder', c.label);
  }
});

test('pedestrians, parking, shops and detour audiences never make an item', () => {
  const quiet = TAXONOMY.filter((c) => c.path.includes('Voetgangers') || c.path.includes('Weggebruikers') || ['Parkeerverbod', 'Handelaars moeilijk bereikbaar'].includes(c.label));

  assert.equal(quiet.length, 10);
  for (const c of quiet) assert.equal(ruleOf(c.label)?.who, 'none', c.label);
  assert.equal(ruleOf(MOTOR_DIVERSION)?.who, 'none');
});

test('the server-side filter lets through every label that can make an item and no other hindrance label', () => {
  for (const c of TAXONOMY) {
    const relevant = ruleOf(c.label)?.who !== 'none';
    if (relevant) assert.equal(matchesRelevancePattern(c.label), true, c.label);
    else if (c.path[0] === 'Hinderzones') assert.equal(matchesRelevancePattern(c.label), false, c.label);
  }
});

test('ruleOf does not mistake an object property for a label', () => {
  assert.equal(ruleOf('constructor'), undefined);
  assert.equal(ruleOf('Iets nieuws'), undefined);
});

test('splitConsequences splits on the semicolon, trims and removes repeats and empties', () => {
  assert.deepEqual(splitConsequences('Versmalde rijstroken; Parkeerverbod;Versmalde rijstroken;'), ['Versmalde rijstroken', 'Parkeerverbod']);
  assert.deepEqual(splitConsequences(''), []);
  assert.deepEqual(splitConsequences(null), []);
  assert.deepEqual(splitConsequences('Breedtebeperking: max 3,0 m'), ['Breedtebeperking: max 3,0 m']);
});

test('a road closed for motorised traffic is dicht for everyone, in every variant', () => {
  const variants = TAXONOMY.filter((c) => c.label.startsWith('Geen doorgang voor gemotoriseerd verkeer')).map((c) => c.label);

  assert.equal(variants.length, 4);
  for (const label of variants) assert.deepEqual(verdictOf([label]), { relevant: true, imp: 'dicht', sub: 'roadClosed', unknown: [] }, label);
});

test('closed in one direction is rijbaan, in every variant', () => {
  const variants = TAXONOMY.filter((c) => c.label.startsWith('Afgesloten in 1 rijrichting')).map((c) => c.label);

  assert.equal(variants.length, 3);
  for (const label of variants) assert.deepEqual(verdictOf([label]), { relevant: true, imp: 'rijbaan', sub: 'carriagewayClosures', unknown: [] }, label);
});

test('fewer or narrower lanes, alternating traffic, a speed limit and changed directions are hinder for everyone', () => {
  const labels = [
    'Beperkte doorgang voor gemotoriseerd verkeer',
    'Vermindering van rijstroken',
    'Versmalde rijstroken',
    'Wisselend verkeer',
    'Wisselend verkeer via verkeerslichten',
    'Wisselend verkeer via verkeersborden',
    'Snelheidsbeperking',
    'Rijrichting omgekeerd',
    'Tijdelijk tweerichtingsverkeer',
  ];

  for (const label of labels) {
    const verdict = verdictOf([label]);
    assert.equal(verdict.imp, 'hinder', label);
    assert.equal(verdict.veh, undefined, label);
    assert.equal(verdict.relevant, true, label);
  }
});

test('a height, width or weight limit is hinder for lorries only', () => {
  const limits = TAXONOMY.filter((c) => ['Hoogtebeperking', 'Breedtebeperking', 'Gewichtsbeperking'].some((p) => c.label === p || c.path.includes(p))).map((c) => c.label);

  assert.equal(limits.length, 89);
  for (const label of limits) {
    const verdict = verdictOf([label]);
    assert.equal(verdict.imp, 'hinder', label);
    assert.deepEqual(verdict.veh, ['lorry'], label);
  }
});

test('a cycle path that is closed or narrowed, with nothing for motorised traffic, is for cyclists and mopeds', () => {
  assert.deepEqual(verdictOf(['Geen doorgang voor fietsers', 'Parkeerverbod']), { relevant: true, imp: 'dicht', veh: ['bicycle', 'moped'], unknown: [] });
  assert.deepEqual(verdictOf(['Beperkte doorgang voor fietsers', 'Geen doorgang voor voetgangers']), { relevant: true, imp: 'hinder', veh: ['bicycle', 'moped'], unknown: [] });
});

test('the heaviest consequence for motorised traffic wins, whatever the order', () => {
  const labels = ['Versmalde rijstroken', 'Afgesloten in 1 rijrichting', 'Geen doorgang voor gemotoriseerd verkeer uitgezonderd plaatselijk verkeer', 'Snelheidsbeperking'];

  assert.equal(verdictOf(labels).imp, 'dicht');
  assert.equal(verdictOf([...labels].reverse()).imp, 'dicht');
  assert.equal(verdictOf(labels.slice(0, 2)).imp, 'rijbaan');
});

test('what holds for all motorised traffic goes before a closed cycle path or a lorry limit', () => {
  const verdict = verdictOf(['Geen doorgang voor fietsers', 'Versmalde rijstroken', 'Verboden voor + 3,5 ton']);

  assert.deepEqual(verdict, { relevant: true, imp: 'hinder', sub: 'narrowLanes', unknown: [] });
});

test('a lorry limit next to a cycle path consequence of the same weight names both groups', () => {
  const same = verdictOf(['Hoogtebeperking: max 4,2 m', 'Beperkte doorgang voor fietsers']);
  const heavier = verdictOf(['Hoogtebeperking: max 4,2 m', 'Geen doorgang voor fietsers']);

  assert.deepEqual(same.veh, ['lorry', 'bicycle', 'moped']);
  assert.equal(same.imp, 'hinder');
  assert.deepEqual(heavier.veh, ['bicycle', 'moped']);
  assert.equal(heavier.imp, 'dicht');
});

test('only a parking ban, pedestrians or hard-to-reach shops is not relevant', () => {
  const verdict = verdictOf(['Parkeerverbod', 'Beperkte doorgang voor voetgangers', 'Handelaars moeilijk bereikbaar']);

  assert.equal(verdict.relevant, false);
  assert.equal(verdictOf([]).relevant, false);
});

test('a label the table does not know makes the item onbekend and is reported', () => {
  const alone = verdictOf(['Brug gestremd', 'Parkeerverbod']);
  const withKnown = verdictOf(['Brug gestremd', 'Versmalde rijstroken']);

  assert.deepEqual(alone, { relevant: true, imp: 'onbekend', unknown: ['Brug gestremd'] });
  assert.equal(withKnown.imp, 'hinder');
  assert.deepEqual(withKnown.unknown, ['Brug gestremd']);
});

test('a bare category node says who but not what: onbekend', () => {
  assert.deepEqual(verdictOf(['Gemotoriseerd verkeer']), { relevant: true, imp: 'onbekend', unknown: [] });
  assert.deepEqual(verdictOf(['Fietsers']), { relevant: true, imp: 'onbekend', veh: ['bicycle', 'moped'], unknown: [] });
});

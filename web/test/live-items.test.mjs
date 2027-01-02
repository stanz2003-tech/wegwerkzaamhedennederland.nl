/**
 * What the live feed has on the page of a road or a place (data/live-items.ts): what passes within the hour (a queue,
 * an accident, an open bridge) and a closure of the traffic centre. The files of a road and a gemeente are only
 * uploaded when the planning changed: on 2 January 2027 an open bridge stood in them for up to half an hour after it
 * had closed, and one that had just opened was missing.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { dataLoad, entityFile, liveItems } from './helpers/src.mjs';

const { belongsTo, rowsWithLive, withLive } = liveItems;
const { indexItemFromFeature } = entityFile;

const feature = (id, cat, over = {}) => ({
  type: 'Feature',
  geometry: { type: 'Point', coordinates: [6.31, 53.25] },
  properties: { id, cat, sev: 2, title: id, road: 'N388', gemeente: 'Westerkwartier', start: '2027-01-02T08:41:00Z', src: 'x', ...over },
});
const detail = (id, over = {}) => ({ id, src: 'x', upd: '2027-01-02T08:41:00Z', ...over });
const ids = (items) => items.map((it) => it.f.properties.id);
const onRoad = (f) => f.properties.road === 'N388';
const liveFile = (features, over = {}) => ({ generated: '2027-01-02T08:50:10Z', features, closures: [], ...over });

describe('withLive', () => {
  const works = { f: feature('works', 'werk'), d: detail('works') };
  const queue = { f: feature('queue', 'file'), d: detail('queue', { queueM: 2000 }) };
  const shutAgain = { f: feature('shut again', 'brug'), d: detail('shut again') };
  const file = [works, queue, shutAgain];

  it('has what is going on now, and not what is over', () => {
    const live = liveFile([
      { ...feature('queue', 'file', { sev: 3 }), d: detail('queue', { queueM: 5000 }) },
      { ...feature('just open', 'brug'), d: detail('just open') },
      { ...feature('elsewhere', 'incident', { road: 'A7' }), d: detail('elsewhere') },
    ]);
    const items = withLive(file, live, onRoad);
    assert.deepEqual(ids(items), ['works', 'queue', 'just open']);
    assert.equal(items[1].f.properties.sev, 3);
    assert.equal(items[1].d.queueM, 5000);
    assert.equal('d' in items[1].f, false, 'the feature is that of the file of a road');
    assert.deepEqual(ids(file), ['works', 'queue', 'shut again'], 'nothing is changed in place');
  });

  // In a quiet hour nothing newer stands in the live file than the bridge that has closed: by the time of the file
  // itself it is over, and not by the newest melding in it.
  it('has no bridge that is shut again when nothing else has happened since', () => {
    assert.deepEqual(ids(withLive(file, liveFile([]), onRoad)), ['works']);
    const before = { ...feature('elsewhere', 'incident', { road: 'A7' }), d: detail('elsewhere', { upd: '2027-01-02T07:30:00Z' }) };
    assert.deepEqual(ids(withLive(file, liveFile([before]), onRoad)), ['works']);
  });

  // The live file is held for a minute on the way: a file of the road that was just uploaded can know more.
  it('keeps what the file of the road has newer than the live file', () => {
    const opened = (id, upd) => ({ f: feature(id, 'brug'), d: detail(id, { upd }) });
    const items = withLive([...file, opened('after it', '2027-01-02T08:52:00Z'), opened('while it was made', '2027-01-02T08:49:00Z')], liveFile([]), onRoad);
    assert.deepEqual(ids(items), ['works', 'after it', 'while it was made']);
  });

  it('leaves the items alone when the live file did not load', () => {
    assert.deepEqual(withLive(file, null, () => true), file);
  });

  it('keeps the detail of the file for a live item that has none (data of before this change)', () => {
    const dated = { ...feature('elsewhere', 'incident'), d: detail('elsewhere') };
    const live = liveFile([feature('queue', 'file'), feature('just open', 'brug'), { ...feature('odd', 'file'), d: 'x' }, dated], { generated: null });
    const items = withLive(file, live, () => true);
    assert.deepEqual(ids(items), ['works', 'queue', 'just open', 'odd', 'elsewhere']);
    assert.deepEqual(items.map((it) => it.d?.queueM ?? null), [null, 2000, null, null, null]);
    assert.equal(items[2].d, null);
    assert.equal(items[3].d, null);
  });
});

// The N282 on 23 September 2026: shut in one direction on the map, "Geen hinder gemeld" on its page.
describe('withLive: a closure of the traffic centre', () => {
  const closure = (id, over = {}, props = {}) => ({ ...feature(id, 'afsluiting', { imp: 'dicht', ...props }), d: detail(id, over) });
  const works = { f: feature('works', 'werk'), d: detail('works') };
  const planned = { f: feature('planned', 'afsluiting', { imp: 'dicht' }), d: detail('planned') };

  it('stands on the page before the file of the road has it', () => {
    const live = liveFile([], { closures: [closure('shut'), closure('elsewhere', {}, { road: 'A7' })] });
    const items = withLive([works], live, onRoad);
    assert.deepEqual(ids(items), ['works', 'shut']);
    assert.equal(items[1].d.id, 'shut');
    assert.equal('d' in items[1].f, false);
  });

  it('takes the place of the planned melding it is the same as, as in the file of the road later on', () => {
    const live = liveFile([], { closures: [closure('shut', { related: ['planned'] })] });
    assert.deepEqual(ids(withLive([works, planned], live, onRoad)), ['works', 'shut']);
    assert.deepEqual(ids(withLive([works, planned], liveFile([], { closures: [closure('elsewhere', { related: ['planned'] }, { road: 'A7' })] }), onRoad)), ['works', 'planned'], 'not when it goes to another page');
  });

  it('stands there once, as the newest of the two files has it', () => {
    const inFile = (upd) => ({ f: feature('shut', 'afsluiting', { imp: 'rijbaan' }), d: detail('shut', { upd }) });
    const live = liveFile([], { closures: [closure('shut', { upd: '2027-01-02T08:45:00Z' })] });
    const impOf = (upd) => withLive([inFile(upd)], live, onRoad).map((it) => it.f.properties.imp);
    assert.deepEqual(impOf('2027-01-02T08:41:00Z'), ['dicht']);
    assert.deepEqual(impOf('2027-01-02T08:52:00Z'), ['rijbaan']);
  });

  // Dropping it is for the next file: the planned melding it stood for is not in this one.
  it('stays when the live file no longer has it', () => {
    const over = { f: feature('over', 'afsluiting', { imp: 'dicht' }), d: detail('over') };
    assert.deepEqual(ids(withLive([works, over], liveFile([]), onRoad)), ['works', 'over']);
  });
});

describe('the live file as it is published', () => {
  const { liveFileOf } = dataLoad;
  const queue = feature('queue', 'file');

  it('has its time and the closures', () => {
    const shut = feature('shut', 'afsluiting');
    assert.deepEqual(liveFileOf({ type: 'FeatureCollection', generated: '2027-01-02T08:50:10Z', features: [queue], closures: [shut] }), {
      generated: '2027-01-02T08:50:10Z',
      features: [queue],
      closures: [shut],
    });
  });

  it('has neither in data of before this change, and holds nothing malformed', () => {
    assert.deepEqual(liveFileOf({ type: 'FeatureCollection', features: [queue] }), { generated: null, features: [queue], closures: [] });
    assert.deepEqual(liveFileOf({ type: 'FeatureCollection', generated: 5, features: [queue, null], closures: [null, { type: 'Feature' }] }), { generated: null, features: [queue], closures: [] });
    assert.deepEqual(liveFileOf({ type: 'FeatureCollection', features: [], closures: 'x' }).closures, []);
  });
});

// A page with its own file waited for the live file as long as that took, 20 seconds at most.
describe('within', () => {
  const { within } = dataLoad;
  const after = (ms, value) => new Promise((resolve) => setTimeout(() => resolve(value), ms));

  it('gives what came in time, and null for what did not', async () => {
    assert.equal(await within(after(1, 'live'), 2_000), 'live');
    assert.equal(await within(after(200, 'live'), 5), null);
    assert.equal(await within(Promise.resolve(null), 2_000), null);
  });

  it('passes on what went wrong', async () => {
    await assert.rejects(within(Promise.reject(new Error('HTTP 503')), 2_000), /HTTP 503/);
  });
});

describe('belongsTo', () => {
  it('knows the road by its number, also with a carriageway behind it, and the gemeente by its slug', () => {
    const onA12 = belongsTo({ kind: 'road', key: 'A12', slug: 'a12' });
    assert.ok(onA12(feature('a', 'file', { road: 'A12' })));
    assert.ok(onA12(feature('b', 'file', { road: 'A12 hrb' })));
    assert.ok(!onA12(feature('c', 'file', { road: 'N12' })));
    assert.ok(!onA12(feature('d', 'file', { road: undefined })));
    const inGemeente = belongsTo({ kind: 'gemeente', key: "'s-Gravenhage", slug: 's-gravenhage' });
    assert.ok(inGemeente(feature('e', 'brug', { gemeente: "'s-Gravenhage" })));
    assert.ok(!inGemeente(feature('f', 'brug', { gemeente: 'Delft' })));
    assert.ok(!inGemeente(feature('g', 'brug', { gemeente: undefined })));
  });
});

describe('rowsWithLive: the list of every melding', () => {
  const row = (id, cat, over = {}) => ({ ...indexItemFromFeature(feature(id, cat)), prov: 'Groningen', ...over });

  it('has what goes on now once, and nothing of what was over', () => {
    const live = [feature('queue', 'file', { prov: 'Groningen' }), feature('elsewhere', 'file', { prov: 'Zeeland' })];
    const rows = [row('works', 'werk'), row('queue', 'file'), row('closed again', 'brug')];
    assert.deepEqual(rowsWithLive(rows, live, () => true).map((it) => it.id), ['works', 'queue', 'elsewhere']);
    assert.deepEqual(rowsWithLive(rows, live, (it) => it.prov === 'Groningen').map((it) => it.id), ['works', 'queue'], 'the page of a province');
    assert.equal(rows.length, 3, 'nothing is changed in place');
  });
});

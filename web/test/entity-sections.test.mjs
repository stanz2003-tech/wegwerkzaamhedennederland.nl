/**
 * The order of a road or place page (ui/entity-sections.ts): what is shut now, what shuts in the
 * coming 30 days, and the rest folded. On 24 Dec 2026, 403 of the 447 running rows on the road
 * pages were no closure; on the A27 page eleven closures stood between forty "Doorrijden mogelijk".
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { entityFile, entityList, entitySections as mod } from './helpers/src.mjs';

const { entitySections } = mod;
const NOW = Date.parse('2026-12-21T12:00:00Z'); // ma 21 dec 13:00
let n = 0;

function item(props = {}, detail = {}) {
  n += 1;
  const id = props.id ?? `T${n}`;
  return {
    f: {
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [6 + n / 100, 52.5] },
      properties: { id, cat: 'werk', sub: 'roadworks', sev: 3, title: `Straat ${n}, Zwolle`, gemeente: 'Zwolle', woonplaats: 'Zwolle', start: '2026-12-10T06:00:00Z', end: '2027-01-29T15:00:00Z', imp: 'dicht', src: 'Zwolle', ...props },
    },
    d: { id, src: 'Zwolle', ...detail },
  };
}

const OPEN = { imp: 'hinder' };
const PLANNED = { start: '2027-01-04T06:00:00Z' };
const RAMP = { imp: 'hinder', sub: 'exitSlipRoadClosed', road: 'A28', roadType: 'A' };
/** Runs since November, shut one weekend in January. */
const WEEKEND = [{ start: '2026-11-02T06:00:00Z', end: '2027-01-29T15:00:00Z', per: true }, {
  tl: [['2026-12-20T23:00Z', '2027-01-15T20:00Z', 'geen'], ['2027-01-15T20:00Z', '2027-01-18T04:00Z', 'dicht'], ['2027-01-18T04:00Z', '2027-01-29T15:00Z', 'geen']],
}];

function sections(items, { kind = 'gemeente', mode = 'auto' } = {}) {
  const rows = items.map((it) => entityFile.indexItemFromFeature(it.f, NOW));
  const details = new Map(items.map((it) => [it.f.properties.id, it.d]));
  const listOpts = { mode, at: NOW, details, coming: true, disclosure: true };
  const list = entitySections({ subjectKind: kind, mode, active: rows.filter((r) => r.active), upcoming: rows.filter((r) => !r.active), now: NOW, listOpts });
  return { list: list.filter((s) => s.items.length > 0), listOpts };
}
const shape = (list) => list.map((s) => `${s.title}${s.collapsed ? ' [dicht gevouwen]' : ''}: ${s.items.length}`);
const text = (html) => html.replace(/<[^>]+>/g, ' ').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();

describe('entitySections', () => {
  it('leads with what is shut now, then what shuts soon; what you can pass is folded', () => {
    const { list } = sections([
      item(OPEN), item(OPEN), item(OPEN), item({ ...OPEN, ...PLANNED }),
      item(PLANNED), item({ imp: 'onbekend' }), item(), item({ imp: 'rijbaan' }), item({ veh: ['bicycle'] }),
    ]);
    assert.deepEqual(shape(list), [
      'Nu dicht: 2',
      'Gevolgen onduidelijk: 1',
      'Binnenkort dicht (komende 30 dagen): 1',
      'Doorrijden mogelijk [dicht gevouwen]: 4',
      "Geldt niet voor auto's [dicht gevouwen]: 1",
    ]);
  });

  // 24 Dec 2026, Kudelstaartseweg for cyclists: a road shut for cars was folded away as "Geldt niet
  // voor fietsers … alleen voor ander verkeer (bijvoorbeeld een fietspad)".
  it('a closure that names cars but not you has a section of its own, and says what is not known', () => {
    const { list } = sections([item({ veh: ['car', 'lorry'] }), item({ veh: ['lorry'] })], { mode: 'fiets' });
    assert.deepEqual(shape(list), ['Fietsers niet genoemd: 1', 'Geldt niet voor fietsers [dicht gevouwen]: 1']);
    assert.equal(list[0].note, "De wegbeheerder noemt hier auto's, maar geen fietsers. Of je er met de fiets langs kunt, is niet gemeld.");
    assert.equal(list[1].note, 'Deze melding geldt alleen voor ander verkeer (bijvoorbeeld vrachtwagens).');
    const vracht = sections([item({ veh: ['car', 'bicycle'] }), item({ veh: ['car'] }), item({ veh: ['bicycle'] })], { mode: 'vracht' }).list;
    assert.deepEqual(shape(vracht), ['Vrachtverkeer niet genoemd: 2', 'Geldt niet voor vrachtverkeer [dicht gevouwen]: 1']);
    assert.equal(vracht[0].note, "De wegbeheerder noemt hier auto's, maar geen vrachtverkeer. Of je er met een vrachtwagen langs kunt, is niet gemeld.");
    assert.equal(vracht[1].note, 'Deze melding geldt alleen voor ander verkeer (bijvoorbeeld een fietspad).');
  });

  it('a running measure that shuts the road later stands under "Binnenkort dicht", with that date', () => {
    const { list, listOpts } = sections([item(...WEEKEND), item()]);
    assert.deepEqual(shape(list), ['Nu dicht: 1', 'Binnenkort dicht (komende 30 dagen): 1']);
    const html = entityList.renderSectionsHtml(list.slice(1), NOW, listOpts).html;
    const row = text(html.slice(html.indexOf('<summary class="item"'), html.indexOf('</summary>')));
    assert.match(row, /^Weg dicht .*vr 15 jan 21:00 – ma 18 jan 05:00/);
    assert.doesNotMatch(row, /buiten werktijden/);
  });

  it('orders the coming closures by the moment they start, not by the start of the works', () => {
    const { list } = sections([item({ id: 'later', start: '2027-01-16T06:00:00Z' }), item({ ...WEEKEND[0], id: 'weekend' }, WEEKEND[1]), item({ id: 'eerst', ...PLANNED })]);
    assert.deepEqual(list[0].items.map((it) => it.id), ['eerst', 'weekend', 'later']);
  });

  it('a planned closure says from when to when, not only when it starts', () => {
    const { list, listOpts } = sections([item({ start: '2026-12-26T05:00:00Z', end: '2026-12-26T17:00:00Z' })]);
    assert.match(text(entityList.renderSectionsHtml(list, NOW, listOpts).html), /za 26 dec 06:00–18:00/);
  });

  it('ramps have a section of their own: the road itself is open, but not for who needs that exit', () => {
    const { list } = sections([item({ road: 'A28', roadType: 'A' }), item(RAMP), item({ ...RAMP, ...PLANNED }), item({ ...RAMP, sub: 'entrySlipRoadClosed' })], { kind: 'road' });
    assert.deepEqual(shape(list), ['Nu dicht: 1', 'Op- en afritten: 3']);
    assert.equal(list[1].items.at(-1).start, PLANNED.start, 'the planned one last');
  });

  it('queues and incidents are never folded away', () => {
    const { list } = sections([item({ road: 'A28', roadType: 'A' }), ...[1, 2, 3, 4].map(() => item({ ...OPEN, road: 'A28', roadType: 'A' })), item({ ...OPEN, cat: 'file', sub: 'stationaryTraffic', road: 'A28', roadType: 'A' }), item({ ...OPEN, cat: 'incident', sub: null, road: 'A28', roadType: 'A' })], { kind: 'road' });
    assert.deepEqual(shape(list), ['Nu dicht: 1', 'Files en incidenten: 2', 'Doorrijden mogelijk [dicht gevouwen]: 4']);
  });

  it('folds nothing for fewer than four rows', () => {
    assert.deepEqual(shape(sections([item(), item(OPEN), item(OPEN), item(OPEN)]).list), ['Nu dicht: 1', 'Doorrijden mogelijk: 3']);
  });

  it('with nothing shut, now or soon, the two sections by time stay open', () => {
    assert.deepEqual(shape(sections([item(OPEN), item(OPEN), item(OPEN), item(OPEN), item({ ...OPEN, ...PLANNED })]).list), ['Nu actief: 4', 'Gepland (komende 30 dagen): 1']);
  });

  it('an unclear closure still to come is unclear, not "soon shut"', () => {
    assert.deepEqual(shape(sections([item({ imp: 'onbekend', ...PLANNED }), item()]).list), ['Nu dicht: 1', 'Gevolgen onduidelijk: 1']);
  });

  it('loses no melding and shows none twice', () => {
    const kinds = [OPEN, {}, { imp: 'rijbaan' }, { imp: 'onbekend' }, { imp: 'geen' }, RAMP, { veh: ['bicycle'] }, { cat: 'file', ...OPEN }];
    const all = kinds.flatMap((k) => [item(k), item({ ...k, ...PLANNED })]);
    all.push(item(...WEEKEND));
    for (const mode of ['auto', 'vracht', 'fiets']) {
      const ids = sections(all, { kind: 'road', mode }).list.flatMap((s) => s.items.map((it) => it.id));
      assert.equal(ids.length, all.length, mode);
      assert.equal(new Set(ids).size, all.length, mode);
    }
  });

  it('shows a limited number of rows and says how many more closures there are', () => {
    const { list } = sections([...Array.from({ length: 20 }, () => item()), ...Array.from({ length: 11 }, () => item(PLANNED))]);
    assert.deepEqual(list.map((s) => s.batch), [15, 8]);
    assert.deepEqual(list.map((s) => s.key), ['dicht', 'straks'], 'each has a name to be known by when the list is built again');
    assert.deepEqual(list.map((s) => s.noun?.[1]), ['afsluitingen', 'geplande afsluitingen']);
  });
});

/**
 * Folding list rows (web/src/ui/list-group.ts, overzicht-3). A folded row must never read
 * lighter than any of its members, never mix two clock windows, and never make a melding
 * unreachable: every member stays in the group and in the expansion under the row.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { fixtureFiles, readJson } from './helpers/fixtures.mjs';
import { entityFile, entityList, listGroup, listGroupRow, verdict } from './helpers/src.mjs';

const { groupSeries, memberCount, seriesWhen, groupToggleLabel, partsNote } = listGroup;
const { VERDICT_SEVERITY } = verdict;
const NOW = Date.parse('2026-09-27T10:00:00Z');
const rank = (level) => VERDICT_SEVERITY.indexOf(level);
const worstOf = (levels) => levels.reduce((a, b) => (rank(b) < rank(a) ? b : a));

/** A night block 20:00–05:00 Amsterdam (CEST: 18:00Z–03:00Z) starting on 2026-09-<day>. */
function night(id, day, extra = {}) {
  const d = String(day).padStart(2, '0');
  const next = String(day + 1).padStart(2, '0');
  return {
    id,
    road: 'A27',
    title: 'A27 · Lunetten → Nieuwegein',
    start: `2026-09-${d}T18:00:00Z`,
    end: `2026-09-${next}T03:00:00Z`,
    to: 'Nieuwegein',
    level: 'rijbaan',
    pos: [5.15, 52.05],
    ...extra,
  };
}

const levelOf = (r) => r.level;
const fieldsOf = (r) => r;
const group = (rows) => groupSeries(rows, levelOf, fieldsOf);
const ids = (rows) => rows.map((r) => r.id).sort();

describe('groupSeries: the sections of one closure on a numbered road', () => {
  const section = (id, title, extra = {}) => ({ id, road: 'A27', title: `A27 · ${title}`, start: '2027-01-15T20:00:00Z', end: '2027-01-18T04:00:00Z', dir: 'negative', level: 'rijbaan', pos: [5, 51.8], ...extra });

  it('folds the same road, dates, verdict and direction', () => {
    const groups = group([section('a', 'Noordeloos → Gorinchem'), section('b', 'Gorinchem → Werkendam', { pos: [4.9, 51.6] })]);
    assert.equal(groups.length, 1);
    assert.equal(groups[0].kind, 'sections');
    assert.equal(groupToggleLabel(groups[0], (m) => m), 'Alle 2 wegvakken');
    assert.equal(listGroup.groupNote(groups[0]), '2 wegvakken');
  });

  it('keeps apart what differs in direction, verdict, begin or end, and what gives no direction', () => {
    const a = section('a', 'Noordeloos → Gorinchem');
    for (const other of [{ dir: 'positive' }, { level: 'dicht' }, { start: '2027-01-15T21:00:00Z' }, { end: '2027-01-18T05:00:00Z' }, { road: 'A2' }, { dir: undefined }]) {
      assert.equal(group([a, section('b', 'Gorinchem → Werkendam', other)]).length, 2, JSON.stringify(other));
    }
    assert.equal(group([section('a', 'x', { dir: undefined }), section('b', 'y', { dir: undefined })]).length, 2);
  });

  it('only closures: two lane closures or two ramps are two pieces of news', () => {
    assert.equal(group([section('a', 'x', { level: 'hinder' }), section('b', 'y', { level: 'hinder' })]).length, 2);
  });

  it('streets without a number are never folded this way', () => {
    assert.equal(group([section('a', 'x', { road: null, title: 'Dorpsstraat' }), section('b', 'y', { road: null, title: 'Kerkstraat' })]).length, 2);
  });
});

describe('groupSeries: a nightly series becomes one row', () => {
  it('folds four nights of the same stretch, direction, verdict and clock window', () => {
    const rows = [night('ma', 28), night('di', 29), night('wo', 30)];
    rows.push({ ...night('do', 30), id: 'do', start: '2026-10-01T18:00:00Z', end: '2026-10-02T03:00:00Z' });
    const groups = group(rows);
    assert.equal(groups.length, 1);
    assert.equal(groups[0].kind, 'series');
    assert.deepEqual(ids(groups[0].members), ['di', 'do', 'ma', 'wo']);
    assert.equal(seriesWhen(groups[0].members), 'ma 28 sep – do 1 okt, 4 nachten · 20:00–05:00');
    assert.equal(groupToggleLabel(groups[0], (m) => m), 'Alle 4 nachten');
  });

  it('lists the real dates when a night is missing, and never says "elke nacht"', () => {
    const rows = [night('ma', 28), night('di', 29), { ...night('do', 28), id: 'do', start: '2026-10-01T18:00:00Z', end: '2026-10-02T03:00:00Z' }];
    const text = seriesWhen(group(rows)[0].members);
    assert.equal(text, 'ma 28, di 29 sep, do 1 okt · nachts 20:00–05:00');
    assert.equal(/elke/.test(text), false);
  });

  it('says "niet elke nacht" for a long series with a gap', () => {
    const days = [1, 2, 3, 4, 6, 7, 8];
    const rows = days.map((d) => night(`n${d}`, d));
    const text = seriesWhen(group(rows)[0].members);
    assert.match(text, /^di 1 sep – di 8 sep, 7 nachten, niet elke nacht · nachts 20:00–05:00$/);
  });

  it('a daytime series has no "nachts"', () => {
    const day = (id, d) => ({ ...night(id, d), start: `2026-09-${d}T07:00:00Z`, end: `2026-09-${d}T13:00:00Z` });
    assert.equal(seriesWhen([day('a', 28), day('b', 29)]), 'ma 28 sep – di 29 sep, 2 dagen · 09:00–15:00');
  });
});

describe('groupSeries: safety', () => {
  it('never merges different verdict levels', () => {
    const rows = [night('a', 28), night('b', 29, { level: 'hinder' }), night('c', 30, { level: 'dicht' })];
    const groups = group(rows);
    assert.equal(groups.length, 3);
    for (const g of groups) assert.equal(new Set(g.members.map(levelOf)).size, 1);
  });

  it('never merges different clock windows', () => {
    const rows = [night('a', 28), night('b', 29), { ...night('c', 30), start: '2026-09-30T19:00:00Z' }];
    const groups = group(rows);
    const c = groups.find((g) => g.members.some((m) => m.id === 'c'));
    assert.equal(c.members.length, 1, '21:00–05:00 is not the 20:00–05:00 series');
    for (const g of groups) {
      const windows = new Set(g.members.map((m) => `${new Date(m.start).getUTCHours()}-${new Date(m.end).getUTCHours()}`));
      assert.equal(windows.size, 1);
    }
  });

  it('never merges different directions or stretches', () => {
    const rows = [night('a', 28), night('b', 29, { to: 'Utrecht' }), night('c', 30, { title: 'A27 · Houten → Lunetten', to: undefined })];
    assert.equal(group(rows).length, 3);
  });

  it('never folds the two directions of a road as parts', () => {
    const base = { road: 'A27', title: 'A27 vanuit Breda', start: '2026-10-12T18:00:00Z', end: '2026-11-20T04:00:00Z', level: 'rijbaan', pos: [4.9, 51.7] };
    const rows = [{ ...base, id: 'n', to: 'Utrecht' }, { ...base, id: 's', to: 'Breda', pos: [4.901, 51.701] }];
    assert.equal(group(rows).filter((g) => g.kind !== 'single').length, 0);
  });

  // N370, 11 and 12 January 2027: "Oprit dicht … 2 nachten", while on the second night it is the
  // exit that is shut and the entrance is open (24 Dec 2026).
  it('never folds an entrance with an exit: the row would call an open one shut', () => {
    const entrance = { level: 'hinder', sub: 'entrySlipRoadClosed' };
    assert.equal(group([night('a', 28, entrance), night('b', 29, { ...entrance, sub: 'exitSlipRoadClosed' })]).length, 2);
    assert.equal(group([night('a', 28, entrance), night('b', 29, { ...entrance, sub: 'laneClosures' })]).length, 2);
    assert.equal(group([night('a', 28, entrance), night('b', 29, entrance)]).length, 1);
    // Another word for the same pill is no other news.
    assert.equal(group([night('a', 28, { level: 'hinder', sub: 'laneClosures' }), night('b', 29, { level: 'hinder', sub: 'roadworks' })]).length, 1);
    const part = { road: null, title: 'Dorpsstraat', start: '2026-09-20T06:00:00Z', end: '2026-10-09T15:00:00Z', level: 'hinder', pos: [5, 52] };
    assert.equal(group([{ ...part, id: 'x', sub: 'entrySlipRoadClosed' }, { ...part, id: 'y', sub: 'exitSlipRoadClosed' }]).length, 2);
  });

  // Vredebestlaan, Poeldijk (24 Dec 2026): "tot vr 25 dec 16:00 · 2 delen van deze straat", while
  // the other part stays shut until 31 March.
  it('the part that is shut longest speaks for a street in parts', () => {
    const part = { road: null, title: 'Vredebestlaan, Poeldijk', start: '2026-08-24T06:00:00Z', end: '2027-03-31T14:00:00Z', level: 'dicht', pos: [4.2, 52] };
    const rows = [{ ...part, id: 'overdag', until: 1 }, { ...part, id: 'steeds', until: 3 }, { ...part, id: 'nachts', until: 2 }];
    const [g, ...others] = groupSeries(rows, levelOf, fieldsOf, (r) => ({ from: 0, until: r.until }));
    assert.equal(others.length, 0);
    assert.equal(g.lead.id, 'steeds');
    assert.deepEqual(g.members.map((r) => r.id), ['overdag', 'steeds', 'nachts'], 'the order stays');
    assert.equal(groupSeries(rows, levelOf, fieldsOf, () => ({ from: 0, until: 5 }))[0].lead.id, 'overdag', 'all the same: the first');
    const series = [night('a', 28), night('b', 29)];
    assert.equal(groupSeries(series, levelOf, fieldsOf, (r) => ({ from: 0, until: r.id === 'b' ? 2 : 1 }))[0].lead.id, 'a', 'a series lists its nights from the first on');
  });

  // Maartensheem, Hillegom (25 December 2026): one row with the dates of the part that shuts longest,
  // while another part shuts a week earlier.
  it('parts that shut in different weeks are two rows, each with its own dates', () => {
    const part = { road: null, title: 'Maartensheem, Hillegom', start: '2027-01-04T06:00:00Z', end: '2027-03-31T14:00:00Z', level: 'dicht', pos: [4.6, 52.3] };
    const rows = [{ ...part, id: 'a' }, { ...part, id: 'b' }, { ...part, id: 'c' }];
    const from = { a: '2027-01-11T06:00:00Z', b: '2027-01-18T06:00:00Z', c: '2027-01-11T08:00:00Z' };
    const groups = groupSeries(rows, levelOf, fieldsOf, (r) => ({ from: Date.parse(from[r.id]), until: 9e12 }));
    assert.deepEqual(groups.map((g) => g.members.map((r) => r.id)), [['a', 'c'], ['b']]);
  });

  it('two blocks on the same day are not a series', () => {
    const rows = [night('a', 28), night('b', 28, { id: 'b' })];
    assert.equal(group(rows).filter((g) => g.kind === 'series').length, 0);
  });

  it('a group shows its worst member level, and every member stays reachable', () => {
    const rows = [
      night('a', 28),
      night('b', 29),
      night('c', 30, { level: 'hinder' }),
      { id: 'p1', road: null, title: 'Olivier van Noortweg, Venlo', start: '2026-09-20T06:00:00Z', end: '2026-10-09T15:00:00Z', level: 'dicht', pos: [6.17, 51.37] },
      { id: 'p2', road: null, title: 'Olivier van Noortweg, Venlo', start: '2026-09-20T06:00:00Z', end: '2026-10-09T15:00:00Z', level: 'dicht', pos: [6.171, 51.372] },
      { id: 'p3', road: null, title: 'Olivier van Noortweg, Venlo', start: '2026-09-21T06:00:00Z', end: '2026-10-09T15:00:00Z', level: 'dicht', pos: [6.173, 51.374] },
    ];
    const groups = group(rows);
    for (const g of groups) {
      assert.equal(g.level, worstOf(g.members.map(levelOf)), 'group level is the worst member level');
      assert.equal(levelOf(g.lead), g.level, 'the row shows a member with that level');
    }
    assert.deepEqual(ids(groups.flatMap((g) => g.members)), ids(rows), 'no id lost or doubled');
    assert.equal(memberCount(groups), rows.length);
    const parts = groups.find((g) => g.kind === 'parts');
    assert.deepEqual(ids(parts.members), ['p1', 'p2', 'p3']);
    assert.equal(partsNote(parts.members.length, false), '3 delen van deze straat');
  });

  it('does not fold parts of a street that lie far apart, or without a position', () => {
    const base = { road: null, title: 'Hoofdstraat', start: '2026-09-20T06:00:00Z', end: '2026-10-09T15:00:00Z', level: 'dicht' };
    const rows = [
      { ...base, id: 'x', pos: [5.0, 52.0] },
      { ...base, id: 'y', pos: [6.0, 52.5] },
      { ...base, id: 'z', pos: null },
    ];
    assert.equal(group(rows).filter((g) => g.kind !== 'single').length, 0);
  });

  it('keeps the input order: a group stands where its first member stood', () => {
    const rows = [night('a', 28), { ...night('x', 28), id: 'x', title: 'A27 · Hooipolder → Gorinchem', to: 'Gorinchem' }, night('b', 29)];
    const groups = group(rows);
    assert.deepEqual(groups.map((g) => g.lead.id), ['a', 'x']);
  });
});

describe('group rows in the page lists', () => {
  it('render every member as its own link under the lead row', () => {
    const rows = [night('ma', 28), night('di', 29), night('wo', 30)];
    const g = group(rows)[0];
    const html = listGroupRow.renderGroupHtml(g, (m, extra) => `<a class="item" data-id="${m.id}" href="/?id=${m.id}">${extra.whenText ?? ''}</a>`);
    assert.match(html, /<details class="item-group__more">/);
    for (const r of rows) assert.ok(html.includes(`href="/?id=${r.id}"`), r.id);
    assert.ok(html.includes('ma 28 sep – wo 30 sep, 3 nachten · 20:00–05:00'));
  });

  it('on every fixture entity file: groups carry the worst pill and keep every row', () => {
    const files = fixtureFiles().filter((f) => f.startsWith('roads/') || f.startsWith('gemeenten/'));
    for (const file of files) {
      const items = readJson(file).items;
      const details = new Map(items.map((it) => [it.f.properties.id, it.d]));
      const rows = items.map((it) => entityFile.indexItemFromFeature(it.f));
      for (const mode of ['auto', 'vracht', 'fiets']) {
        for (const at of [NOW, Date.parse(readJson('meta.json').generated)]) {
          const opts = { mode, at, details };
          const groups = entityList.groupRows(rows, at, opts);
          assert.deepEqual(ids(groups.flatMap((g) => g.members)), ids(rows), `${file} ${mode}`);
          for (const g of groups) {
            const levels = g.members.map((m) => entityList.rowVerdict(m, at, opts).level);
            assert.equal(g.level, worstOf(levels), `${file} ${mode}: group level`);
            assert.equal(entityList.rowVerdict(g.lead, at, opts).level, g.level, `${file}: the row shows the worst pill`);
          }
        }
      }
    }
  });
});

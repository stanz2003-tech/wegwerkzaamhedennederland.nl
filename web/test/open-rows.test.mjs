/**
 * What a reader has opened stays open when the list is rebuilt (ui/open-rows.ts): the live list
 * replaces the one of the build a second after the page opens, and a tap in that second was lost.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { openRows as mod } from './helpers/src.mjs';

const { linkableDetails, openFirstRow, rememberOpen, restoreOpen } = mod;

/** A stand-in for one `<details>`: a row with its id, a folded section with its key, or a fold `inside` a row. */
function fold({ id, section, inside = null, open = false }) {
  const summary = { focused: false, focus() { this.focused = true; } };
  return {
    open,
    summary,
    dataset: section ? { section } : {},
    parentElement: { closest: (sel) => (sel === 'details.item-row' ? inside : null) },
    querySelector: (sel) => (sel === ':scope > summary[data-id]' && id ? { ...summary, dataset: { id }, focus: () => summary.focus() } : null),
  };
}

/** A stand-in for a section: its name, the rows the reader asked for with "Toon nog 20", its fold of lines. */
const group = (section, { shown, lines } = {}) => ({
  dataset: { section, ...(shown ? { shown: String(shown) } : {}) },
  querySelector: (sel) => (sel === ':scope > details.entity-list__rest[open]' && lines === 'open' ? {} : null),
});

const list = (...folds) => ({ querySelectorAll: (sel) => (sel === '[data-section]' ? [] : folds) });
const page = (...groups) => ({ querySelectorAll: (sel) => (sel === '[data-section]' ? groups : []) });

describe('rememberOpen / restoreOpen', () => {
  it('opens the same rows and sections again in the new list', () => {
    const saved = rememberOpen(list(fold({ id: 'A1', open: true }), fold({ id: 'A2' }), fold({ section: 'door', open: true })), null);
    const next = [fold({ id: 'A2' }), fold({ id: 'A1' }), fold({ section: 'door' }), fold({ section: 'nvt' })];
    restoreOpen(list(...next), saved);
    assert.deepEqual(next.map((f) => f.open), [false, true, true, false]);
  });

  // The four stretches of the A27 stand as one row, which carries the id of its first stretch. After
  // a tap on "Vracht" that stretch stood open inside it too (24 Dec 2026).
  it('a part inside a group row is not the group row, though both carry the same melding', () => {
    const group = (open, partsOpen, partOpen) => {
      const row = fold({ id: 'A1', open });
      return [row, fold({ inside: row, open: partsOpen }), fold({ id: 'A1', inside: row, open: partOpen }), fold({ id: 'A2', inside: row })];
    };
    for (const was of [[true, false, false], [true, true, false], [true, true, true], [false, false, false]]) {
      const next = group(false, false, false);
      restoreOpen(list(...next), rememberOpen(list(...group(...was)), null));
      assert.deepEqual(next.map((f) => f.open), [...was, false]);
    }
  });

  it('gives the keyboard focus back to the row that had it, and only to that one', () => {
    const saved = rememberOpen(list(fold({ id: 'A1' })), 'A1');
    const next = [fold({ id: 'A2' }), fold({ id: 'A1' })];
    restoreOpen(list(...next), saved);
    assert.deepEqual(next.map((f) => f.summary.focused), [false, true]);
    const none = [fold({ id: 'A1' })];
    restoreOpen(list(...none), rememberOpen(list(fold({ id: 'A1' })), null));
    assert.equal(none[0].summary.focused, false);
  });

  // Open a row, look at "Morgen", go back to "Nu": the row had closed, because the list of tomorrow
  // did not have it (25 Dec 2026).
  it('a row the list in between did not show is open again when it comes back; one closed there is not', () => {
    const today = rememberOpen(list(fold({ id: 'A1', open: true }), fold({ id: 'B1', open: true })), null);
    const tomorrow = [fold({ id: 'B1' }), fold({ id: 'C1' })];
    restoreOpen(list(...tomorrow), today);
    tomorrow[0].open = false;
    const back = [fold({ id: 'A1' }), fold({ id: 'B1' })];
    restoreOpen(list(...back), rememberOpen(list(...tomorrow), null, today));
    assert.deepEqual(back.map((f) => f.open), [true, false]);
  });

  // /gemeente/groningen/, 24 Dec 2026: "Toon nog 20 geplande afsluitingen", open a row there, tap
  // "Vracht": the page shrank by 1,500 pixels and the row was gone.
  it('knows how many rows of a section the reader asked for', () => {
    const { rows } = rememberOpen(page(group('dicht'), group('straks', { shown: 28 })), null);
    assert.deepEqual([...rows], [['straks', 28]]);
  });

  it('the lines of the build, unfolded before the live list came, mean all rows', () => {
    const { rows } = rememberOpen(page(group('dicht', { lines: 'open' }), group('straks', { lines: 'closed' })), null);
    assert.deepEqual([...rows], [['dicht', Infinity]]);
  });

  it('a list with fewer rows, or without the section, does not make it forget', () => {
    const first = rememberOpen(page(group('straks', { shown: 68 }), group('dicht', { lines: 'open' })), null);
    const second = rememberOpen(page(group('straks', { shown: 12 })), null, first);
    assert.deepEqual([...second.rows].sort(), [['dicht', Infinity], ['straks', 68]]);
  });

  it('a melding that ended leaves nothing behind', () => {
    const next = [fold({ id: 'B1' })];
    restoreOpen(list(...next), rememberOpen(list(fold({ id: 'A1', open: true })), 'A1'));
    assert.deepEqual([next[0].open, next[0].summary.focused], [false, false]);
  });
});

describe('a street page', () => {
  // The page is about one closure: until when and which detour must not take a tap.
  it('opens its first row, unless the reader already has one open', () => {
    const rows = [fold({ id: 'A1' }), fold({ id: 'B1' })];
    openFirstRow(list(...rows));
    assert.deepEqual(rows.map((r) => r.open), [true, false]);
    const other = [fold({ id: 'A1' }), fold({ id: 'B1', open: true })];
    openFirstRow(list(...other));
    assert.deepEqual(other.map((r) => r.open), [false, true]);
    assert.doesNotThrow(() => openFirstRow(list()));
  });
});

describe('the address bar', () => {
  // Opening a row wrote "#palestrinalaan-zwolle-…" over the "#melding=<id>" someone came with.
  it('only the questions of the page get an address of their own, not the rows of the list', () => {
    const inside = { closest: (sel) => (sel === '#entity-list' ? {} : null) };
    const faq = { closest: () => null };
    assert.deepEqual(linkableDetails([inside, faq]), [faq]);
  });
});

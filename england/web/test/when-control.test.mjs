/**
 * Unit tests for the pure part of src/ui/when-control.ts: the words of the folded "When?" line
 * that replaces the chips and the date row on a phone once a road or place is chosen, so the
 * answer card starts higher on the screen. Times are London time.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { whenControl } from './helpers/src.mjs';

const { whenSummaryText } = whenControl;

describe('the folded "When?" line names the chosen moment', () => {
  it('a chip in its own word', () => {
    assert.equal(whenSummaryText('now', null), 'now');
    assert.equal(whenSummaryText('today', null), 'today');
    assert.equal(whenSummaryText('tonight', null), 'tonight');
    assert.equal(whenSummaryText('tomorrow', null), 'tomorrow');
    assert.equal(whenSummaryText('weekend', null), 'this weekend');
  });

  it('a date, a date with a day part, or an exact moment as the date field says it', () => {
    assert.equal(whenSummaryText('now', { kind: 'day', date: '2026-10-18', part: null }), 'Sun 18 Oct');
    assert.equal(whenSummaryText('now', { kind: 'day', date: '2026-10-18', part: 'morning' }), 'Sun 18 Oct, morning');
    // 07:00Z is 08:00 BST in October, 08:00Z is 08:00 GMT in December.
    assert.equal(whenSummaryText('today', { kind: 'moment', at: Date.parse('2026-10-18T07:00:00Z') }), 'Sun 18 Oct 08:00');
    assert.equal(whenSummaryText('today', { kind: 'moment', at: Date.parse('2026-12-18T08:00:00Z') }), 'Fri 18 Dec 08:00');
  });
});

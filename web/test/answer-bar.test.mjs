/**
 * The bar at the bottom of a long page on a phone (ui/answer-bar.ts). Until 2 January 2027 its button
 * "Andere dag" went to the top of the answer, and with a day picked the buttons of the days then
 * started below a screen of 664 px: the reader saw the answer that was there already.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { answerBar } from './helpers/src.mjs';

const { dayScrollTop } = answerBar;

describe('"Andere dag"', () => {
  it('goes to the top of the answer when the days are on the screen from there', () => {
    assert.equal(dayScrollTop({ blockTop: 300, daysBottom: 800, viewport: 664 }), 300);
  });

  it('goes on until the days stand above the bottom edge', () => {
    // /weg/a27/?dag=2027-01-16: the days ran from 700 to 767 px under the top of the block.
    assert.equal(dayScrollTop({ blockTop: 300, daysBottom: 1067, viewport: 664 }), 1067 + 16 - 664);
  });

  it('a page without day buttons keeps the top of the answer', () => {
    assert.equal(dayScrollTop({ blockTop: 300, daysBottom: undefined, viewport: 664 }), 300);
  });
});

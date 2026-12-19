/**
 * One scrolling panel: the panel is one scroll container with a sticky question, the filters sit
 * behind one honest disclosure, and no focus move scrolls the page.
 *   - one scroll container, the list is not a nested scroller any more;
 *   - "Filters · …" always states what is filtered;
 *   - "All" chip, isolate-then-toggle, pressed state, neutral chips;
 *   - the chosen window in words under the chips (London time);
 *   - focus({ preventScroll: true }) in the panel code;
 *   - panel before the map, skip links, list heading.
 * Pure functions and markup only; the layout itself is verified in a browser.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { answerCard, categories, chips, panelLayout, time, whenControl } from './helpers/src.mjs';

const { filtersSummaryText, filtersActive } = panelLayout;
const { toggleCategory, categoryPressed } = chips;
const { whenRangeLabel } = whenControl;
const ALL = categories.ALL_CATEGORIES;

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');

describe('filters summary states the real filter state', () => {
  it('default: all kinds, relevance on with hidden items', () => {
    assert.equal(filtersSummaryText({ cats: null, hideNvt: true, hidden: 12 }), 'Filters · all kinds · 12 notices for other road users hidden');
    assert.equal(filtersSummaryText({ cats: null, hideNvt: true, hidden: 1 }), 'Filters · all kinds · 1 notice for other road users hidden');
  });

  it('default without anything hidden says just that', () => {
    assert.equal(filtersSummaryText({ cats: null, hideNvt: true, hidden: 0 }), 'Filters · all kinds');
    assert.equal(filtersActive({ cats: null, hideNvt: true, hidden: 0 }), false);
  });

  it('"Road closures" isolated', () => {
    const s = { cats: new Set(['afsluiting']), hideNvt: true, hidden: 0 };
    assert.equal(filtersSummaryText(s), 'Filters · road closures only');
    assert.equal(filtersActive(s), true);
  });

  it('several kinds give their count', () => {
    assert.equal(filtersSummaryText({ cats: new Set(['werk', 'incident']), hideNvt: true, hidden: 3 }), 'Filters · 2 kinds · 3 notices for other road users hidden');
  });

  it('relevance off: nothing is hidden, and the line says other traffic is shown too', () => {
    const s = { cats: null, hideNvt: false, hidden: 0 };
    assert.equal(filtersSummaryText(s), 'Filters · all kinds · also for other road users');
    assert.equal(filtersActive(s), true);
  });

  it('never says "all kinds" while a kind is filtered out, and never leaves hidden items out', () => {
    for (const cat of ALL) {
      const text = filtersSummaryText({ cats: new Set([cat]), hideNvt: true, hidden: 5 });
      assert.doesNotMatch(text, /all kinds|everything/, cat);
      assert.match(text, /5 notices for other road users hidden/, cat);
    }
    assert.doesNotMatch(filtersSummaryText({ cats: null, hideNvt: true, hidden: 2 }), /everything shown/);
  });
});

describe('category chips: "All", isolate, then toggle', () => {
  it('from "All" a click isolates that kind', () => {
    assert.deepEqual([...toggleCategory(null, 'afsluiting')], ['afsluiting']);
  });

  it('then clicks add and remove kinds', () => {
    const two = toggleCategory(new Set(['afsluiting']), 'incident');
    assert.deepEqual([...two].sort(), ['afsluiting', 'incident']);
    assert.deepEqual([...toggleCategory(two, 'incident')], ['afsluiting']);
  });

  it('switching off the last kind, or selecting all of them, is "All" again', () => {
    assert.equal(toggleCategory(new Set(['afsluiting']), 'afsluiting'), null);
    const allButOne = new Set(ALL.slice(1));
    assert.equal(toggleCategory(allButOne, ALL[0]), null);
  });

  it('does not change the selection it was given', () => {
    const sel = new Set(['werk']);
    toggleCategory(sel, 'incident');
    assert.deepEqual([...sel], ['werk']);
  });

  it('in the "All" state no category chip is pressed', () => {
    for (const cat of ALL) assert.equal(categoryPressed(null, cat), false, cat);
    assert.equal(categoryPressed(new Set(['evenement']), 'evenement'), true);
    assert.equal(categoryPressed(new Set(['evenement']), 'werk'), false);
  });

  it('the chips are neutral: no category colour in their markup', () => {
    const src = read('../src/ui/chips.ts');
    assert.doesNotMatch(src, /--chip-color|meta\.color/);
    assert.match(src, /ICONS\.check/);
    assert.match(src, /data-cat-all/);
  });
});

describe('the chosen window in words', () => {
  // Monday 28 Sep 2026 12:00 in London.
  const MON = time.zonedToMs(2026, 9, 28, 12, 0);
  // Saturday 3 Oct 2026 14:00: inside the weekend.
  const SAT = time.zonedToMs(2026, 10, 3, 14, 0);

  it('nothing for "Now"', () => {
    assert.equal(whenRangeLabel('now', MON), '');
  });

  it('tomorrow is the whole next day', () => {
    assert.equal(whenRangeLabel('tomorrow', MON), 'Tomorrow: Tue 29 Sep, all day');
  });

  it('today runs from now to midnight', () => {
    assert.equal(whenRangeLabel('today', MON), 'Today: Mon 28 Sep, from now to midnight');
  });

  it('tonight runs 18:00 to 06:00', () => {
    assert.equal(whenRangeLabel('tonight', MON), 'Tonight: Mon 28 Sep 18:00 to Tue 29 Sep 06:00');
  });

  it('the coming weekend runs Friday 20:00 to Monday 06:00', () => {
    assert.equal(whenRangeLabel('weekend', MON), 'Weekend: Fri 2 Oct 20:00 to Mon 5 Oct 06:00');
  });

  it('inside the weekend it starts now, like the answer does', () => {
    assert.equal(whenRangeLabel('weekend', SAT), 'Weekend: now to Mon 5 Oct 06:00');
  });

  it('the chips carry no title tooltip any more', () => {
    assert.doesNotMatch(read('../src/ui/when-control.ts'), /data-time="\$\{w\.id\}"[^`]*title=/);
  });
});

describe('one scroll container with a sticky question', () => {
  const css = read('../src/styles/panel.css');
  const rule = (sel) => {
    const i = css.indexOf(`\n${sel} {`);
    assert.ok(i >= 0, sel);
    return css.slice(i, css.indexOf('}', i));
  };

  it('.panel__scroll scrolls and contains the overscroll', () => {
    const r = rule('.panel__scroll');
    assert.match(r, /overflow-y: auto/);
    assert.match(r, /overscroll-behavior: contain/);
  });

  it('the list body is no nested scroller any more', () => {
    const r = rule('.panel__body');
    assert.match(r, /overflow: visible/);
    assert.doesNotMatch(r, /overflow-y: auto/);
  });

  it('the header with search and "When?" is sticky, and has no vehicle switch (drivers only)', () => {
    assert.match(rule('.panel__sticky'), /position: sticky/);
    const html = read('../index.html');
    const sticky = html.slice(html.indexOf('data-panel-sticky'), html.indexOf('data-stale'));
    for (const hook of ['data-search', 'data-when']) assert.ok(sticky.includes(hook), hook);
    assert.ok(!html.includes('data-mode'), 'no vehicle switch');
  });

  it('the grip is a 44 px target and the only place with touch-action: none', () => {
    assert.match(rule('.panel__handle'), /min-height: var\(--touch\)/);
    assert.equal(css.match(/touch-action: none/g)?.length, 1);
  });
});

describe('markup order and landmarks', () => {
  const html = read('../index.html');

  it('the panel comes before the map in the DOM', () => {
    assert.ok(html.indexOf('<aside class="panel"') < html.indexOf('<section class="map"'));
  });

  it('skip links go to the search box and the list heading', () => {
    assert.match(html, /<a class="skip-link" href="#search-input"[^>]*>Skip to search<\/a>/);
    assert.match(html, /<a class="skip-link" href="#list-heading"[^>]*>Skip to the notices<\/a>/);
    assert.match(html, /<h2 class="sr-only" id="list-heading" tabindex="-1">Notices<\/h2>/);
    assert.match(html, /<h2 class="sr-only" id="panel-heading">Can I get through\?<\/h2>/);
  });

  it('the answer comes before the filters, and the filters sit in one disclosure', () => {
    assert.ok(html.indexOf('data-answer') < html.indexOf('data-filters'));
    assert.ok(html.indexOf('data-summary') < html.indexOf('data-filters'));
    const details = html.slice(html.indexOf('<details class="panel__filters"'), html.indexOf('</details>'));
    for (const hook of ['data-cats', 'data-relevant', 'data-hidden']) assert.ok(details.includes(hook), hook);
  });

  it('the list region is named by the heading', () => {
    assert.match(read('../src/ui/list.ts'), /aria-labelledby', 'list-heading'/);
  });

  it('the answer card is labelled by question and answer together', () => {
    const card = answerCard.renderAnswerCard({
      road: 'M25',
      whenLabel: 'now',
      mode: 'car',
      total: 1,
      answer: { level: 'dicht', headline: 'Road closed near Godstone', specifics: [], hidden: [], beyondHorizon: false, horizonMs: null },
    });
    assert.match(card, /aria-labelledby="answer-q answer-title"/);
    assert.match(card, /<p class="answer__kicker" id="answer-q">Can I get through on the M25\? <span class="answer__mode">for drivers · now<\/span>/);
    assert.match(card, /aria-label="Show all roads"/);
  });
});

describe('no focus move in the panel scrolls the page', () => {
  // The search box (sticky header) and the legend's own button may take a plain focus(); every
  // other focus move in the panel code uses preventScroll and scrolls only the panel.
  const ALLOWED = /\b(search|btn|input)\.focus\(\)/;
  for (const file of ['../src/main.ts', '../src/ui/list.ts', '../src/ui/panel-layout.ts', '../src/ui/legend.ts']) {
    it(`${file.split('/').pop()}`, () => {
      const bare = read(file)
        .split('\n')
        .filter((l) => /\.focus\(\)/.test(l) && !ALLOWED.test(l));
      assert.deepEqual(bare, []);
    });
  }
});

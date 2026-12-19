/**
 * "Is the M25 closed this weekend?": the weekend on the generated pages. On the Dutch sister site
 * (PR #29, 30 Nov 2026) the weekend page named its motorways in title and description, and road and
 * place pages answered the weekend question under the answer card.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { pageContext } from '../scripts/lib/pages.mjs';
import { DESCRIPTION_MAX, TITLE_MAX, weekendLabel, weekendListDescription, weekendListTitle } from '../scripts/lib/text.mjs';
import { model, render } from './helpers/gen.mjs';
import { motorwayBlock } from './helpers/src.mjs';

const line = (road, level, place) => ({ road, level, place: place ? `near ${place}` : '', when: 'all weekend', more: false, href: `/road/${road.toLowerCase()}/` });
const WEEKEND = [
  line('M1', 'dicht', 'Leicester'),
  line('M4', 'dicht', 'Reading'),
  line('M25', 'dicht', 'Dartford'),
  line('M6', 'rijbaan', 'Stoke-on-Trent'),
  line('M62', 'rijbaan', 'Huddersfield'),
];

describe('title and description of /this-weekend/ from the motorways', () => {
  it('put the search term and the weekend first, then as many motorways as fit', () => {
    const title = weekendListTitle(WEEKEND, '4–7 Dec');
    assert.equal(title, 'Road closures this weekend (4–7 Dec): M1, M4 and M25');
    assert.ok(title.length <= TITLE_MAX);
    assert.equal(weekendListTitle(WEEKEND.slice(0, 1), '4–7 Dec'), 'Road closures this weekend (4–7 Dec): M1');
    const long = weekendListTitle(WEEKEND, 'Fri 11–Mon 14 Dec');
    assert.ok(long.length <= TITLE_MAX, long);
    assert.match(long, /^Road closures this weekend \(Fri 11–Mon 14 Dec\): M1 and M4$/);
  });

  it("fall back to the page's own title without motorways or without a usable date", () => {
    assert.equal(weekendListTitle([], '4–7 Dec'), '');
    assert.equal(weekendListTitle(null, '4–7 Dec'), '');
    assert.equal(weekendListTitle(WEEKEND, ''), '');
  });

  it('describe where, how many more and the moment of the data', () => {
    const d = weekendListDescription(WEEKEND, '4–7 Dec', 'Mon 30 Nov 17:04');
    assert.match(d, /^Road closures this weekend \(4–7 Dec\) on the M1 near Leicester, /);
    assert.match(d, / and [23] other motorways\./, 'the roads it cannot name are counted');
    assert.match(d, /As of Mon 30 Nov 17:04\.$/);
    assert.ok(d.length <= DESCRIPTION_MAX, `${d.length} characters`);
    assert.equal(weekendListDescription([], '4–7 Dec', 'Mon 30 Nov 17:04'), '');
    assert.equal(weekendListDescription(WEEKEND, '4–7 Dec', ''), '', 'never without the moment: Google shows it for days');
  });
});

describe('the generated pages', () => {
  const now = new Date('2026-11-30T16:09:00Z');
  const weekendAnswer = 'Yes. Closed in several places, including near Dartford (Fri 4 Dec 21:00–06:00).';
  const snapshotFor = (page) => {
    const base = { count: 3, lasting: 1, answerHtml: '<p>Answer</p>', listHtml: '<p>List</p>', questionsHtml: '<dl></dl>', questions: [], authorities: [], roads: [], headline: 'Closed', todayAnswer: '', asOf: 'Mon 30 Nov 17:04' };
    if (page.type === 'road') return { ...base, weekend: { q: `Is the ${page.entity.road} closed this weekend?`, a: weekendAnswer } };
    if (page.type === 'place') return { ...base, weekend: { q: `Is a road closed in ${page.entity.name} this weekend?`, a: 'No, no closure is listed there for this weekend.' } };
    if (page.type === 'list' && (page.list === 'weekend' || page.list === 'today')) {
      return { summary: '12 notices', listHtml: '<p>List</p>', asOf: 'Mon 30 Nov 17:04', motorways: WEEKEND, motorwayAnswer: motorwayBlock.motorwaySentence(WEEKEND, page.list === 'weekend' ? 'this weekend' : 'today') };
    }
    return null;
  };
  const live = model({ snapshotFor, now });
  const bare = model({ now });

  it('/this-weekend/ names the motorways in its title and description', () => {
    const ctx = pageContext(live.byPath.get('/this-weekend/'), live);
    assert.match(ctx.title, new RegExp(`^Road closures this weekend \\(${weekendLabel(now.getTime())}\\): M1`));
    assert.ok(ctx.title.length <= TITLE_MAX, ctx.title);
    assert.match(ctx.description, /As of Mon 30 Nov 17:04\.$/);
    assert.doesNotMatch(pageContext(live.byPath.get('/today/'), live).title, /: M1/, 'only the weekend page');
  });

  it('/this-weekend/ opens with the sentence, right under its heading and before its introduction', () => {
    const doc = render(live, '/this-weekend/');
    const at = doc.indexOf('id="list-answer"');
    assert.ok(at > doc.indexOf('<h1>') && at < doc.indexOf('id="list-items"'), 'between the heading and the list');
    assert.ok(at < doc.indexOf('class="page-head__lead"'), 'before the introduction');
    assert.match(doc, /<p class="page-head__answer" id="list-answer">This weekend 3 motorways have a fully closed stretch: M1, M4 and M25\./);
    assert.match(render(live, '/today/'), /id="list-answer">Today 3 motorways/);
  });

  it('without data /this-weekend/ keeps its own title and an empty, hidden sentence the script can fill', () => {
    const ctx = pageContext(bare.byPath.get('/this-weekend/'), bare);
    assert.match(ctx.title, /^Road closures this weekend \(.+\): what's closed\?$/);
    assert.match(render(bare, '/this-weekend/'), /<p class="page-head__answer" id="list-answer" hidden><\/p>/);
    assert.doesNotMatch(render(live, '/road-closures/'), /id="list-answer"/, 'only the pages with a motorway block');
  });

  for (const [kind, path] of [['road', '/road/m25/'], ['area', '/area/kent/'], ['place', '/roadworks/maidstone/']]) {
    it(`${kind}: the weekend question and answer under the answer card, with a link to /this-weekend/`, () => {
      const doc = render(live, path);
      const block = /<p class="weekend-line"[\s\S]*?<\/p>/.exec(doc)?.[0] ?? '';
      assert.ok(block, `${path} has the line`);
      assert.match(block, /this weekend/);
      assert.match(block, /<span data-weekend-answer>(Yes\.|No,)/);
      assert.match(block, /<a [^>]*href="\/this-weekend\/"[^>]*>All closures this weekend<\/a>/);
      const at = doc.indexOf('class="weekend-line"');
      assert.ok(doc.indexOf('id="entity-forecast"') < at, 'under the answer');
      assert.ok(at < doc.indexOf('class="entity-live"'), 'above the map and the list');
    });

    it(`${kind}: no weekend line without an answer from the data`, () => {
      assert.doesNotMatch(render(bare, path), /class="weekend-line"/);
    });
  }

  it('"This weekend" is in the main menu of the generated pages', () => {
    const nav = /<nav class="topbar__nav"[\s\S]*?<\/nav>/.exec(readFileSync(new URL('../templates/partials/header.html', import.meta.url), 'utf8'))?.[0] ?? '';
    assert.match(nav, /<li><a href="\/this-weekend\/">This weekend<\/a><\/li>/);
  });
});

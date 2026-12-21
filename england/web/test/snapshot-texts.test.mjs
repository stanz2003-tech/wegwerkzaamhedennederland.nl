/**
 * The texts of the server-visible content of road and place pages (ui/entity-snapshot.ts,
 * ui/road-questions.ts): what crawlers that run no script read. The build side that feeds them is
 * test/entity-snapshot.test.mjs. Pinned with the fixture roads and areas at the fixture's "now"
 * (Wednesday 9 September 2026, 13:00 in London).
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { loadFixtureData, readJson } from './helpers/fixtures.mjs';
import { entityFile, entityList, entitySections, entitySnapshot, roadQuestions, time } from './helpers/src.mjs';

const NOW = loadFixtureData().now;
const road = (slug) => readJson(`roads/${slug}.json`).items;
const area = (slug) => readJson(`gemeenten/${slug}.json`).items;
const text = (html) => html.replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

const { entitySnapshot: snapshotOf, SNAPSHOT_ROWS } = entitySnapshot;
const { roadQuestions: questionsOf, placeQuestions, renderRoadQuestions, nightWindow } = roadQuestions;
const AS_OF = 'Wed 9 Sep 13:00';

describe('entitySnapshot', () => {
  it('a road: the answer card for now, the stamp with the count and the roadworks as text', () => {
    const snap = snapshotOf({ items: road('m25'), subject: { kind: 'road', name: 'M25' }, roadType: 'M', now: NOW, asOf: AS_OF, mapHref: '/?b=1' });
    assert.equal(snap.count, 2);
    // At 13:00 the overnight closure (20:00–06:00) is not in force.
    assert.equal(snap.headline, 'No disruption');
    assert.match(text(snap.answerHtml), /Can I get through on the M25 now\?/);
    assert.match(text(snap.answerHtml), /data as of Wed 9 Sep 13:00/);
    assert.match(text(snap.answerHtml), /outside the closure times \(Wed–Sat 20:00–06:00\)/);
    const list = text(snap.listHtml);
    assert.match(list, /^As of Wed 9 Sep 13:00: 2 notices on the M25, now and in the next 30 days\./);
    assert.match(list, /clockwise Jct 2 to Jct 3/);
    assert.match(list, /Active now/);
  });

  it('an area: at most SNAPSHOT_ROWS rows, then "And N more" with a link to the map', () => {
    const snap = snapshotOf({ items: area('leeds'), subject: { kind: 'gemeente', name: 'Leeds' }, now: NOW, asOf: 'x', mapHref: '/?c=-1.55,53.8&z=11', limit: 3 });
    assert.equal(snap.count, 5);
    assert.equal((snap.listHtml.match(/<a class="item[" ]/g) ?? []).length, 3);
    assert.match(snap.listHtml, /And 2 more notices: <a href="\/\?c=-1\.55,53\.8&amp;z=11">view them on the map<\/a>\./);
    assert.ok(SNAPSHOT_ROWS >= 10 && SNAPSHOT_ROWS <= 20);
  });

  it('nothing reported: says so for that moment, never as a timeless fact', () => {
    const snap = snapshotOf({ items: [], subject: { kind: 'woonplaats', name: 'Otley' }, now: NOW, asOf: AS_OF, mapHref: '/' });
    assert.equal(snap.count, 0);
    assert.equal(text(snap.listHtml), 'As of Wed 9 Sep 13:00: no roadworks or closures were listed in Otley for now or the next 30 days.');
    assert.match(text(snap.answerHtml), /Nothing listed/);
  });

  it('lists the same sections, in the same order, as the page script', () => {
    const rows = road('m25').map((it) => entityFile.indexItemFromFeature(it.f, NOW));
    const sections = entitySections.entitySections({ subjectKind: 'road', mode: 'car', active: rows, upcoming: [], now: NOW, listOpts: {} });
    assert.deepEqual(sections.map((s) => s.title), ['Active now', 'Planned (next 30 days)']);
    const { html, more } = entityList.renderSectionsHtml(sections, NOW, {}, 1);
    assert.equal((html.match(/<a class="item[" ]/g) ?? []).length, 1);
    assert.equal(more, 1);
  });
});

describe('roadQuestions', () => {
  it('answers today, tonight, the weekend and how long, from the same answers as the card', () => {
    const qs = questionsOf(road('m25'), 'M25', NOW);
    assert.deepEqual(qs.map((q) => q.id), ['today', 'tonight', 'weekend', 'howlong']);
    assert.deepEqual(qs.map((q) => q.q), ['Is the M25 closed today?', 'Is the M25 closed tonight?', 'Is the M25 closed this weekend?', 'How long is the M25 closed?']);
    const by = Object.fromEntries(qs.map((q) => [q.id, q.a]));
    // National Highways closes the M25 clockwise between Jct 2 and Jct 3 every night, 20:00–06:00.
    assert.equal(by.today, 'Yes. Closed clockwise between Jct 2 and Jct 3 (Wed 9 Sep 20:00–06:00).');
    // 21 Dec 2026, as on the Dutch sister site: the same closure sentence stood several times on a
    // page (card, weekend line, answers), much of the page the same text as other pages. Said once,
    // then referred to.
    assert.equal(by.tonight, 'Yes, the same closure as today.');
    assert.match(by.weekend, /^Yes\. Closed in one direction in several places, including between Jct 2 and Jct 3 \(Fri 11 Sep 20:00–06:00, Sat 12 Sep 20:00–06:00\)\.$/);
    assert.match(by.howlong, /^The M25 isn't closed now\. Next closure: /);
  });

  it('a road with delays only says no, but names the delays', () => {
    const by = Object.fromEntries(questionsOf(road('a2'), 'A2', NOW).map((q) => [q.id, q.a]));
    assert.equal(by.today, "No, the A2 isn't closed today, but delays are possible.");
    assert.equal(by.howlong, "The A2 isn't closed now, and no closure is listed for the next 30 days.");
  });

  it('a road without anything says no, and how long names the next closure or none', () => {
    const qs = questionsOf([], 'A999', NOW);
    assert.equal(qs[0].a, 'No, nothing is listed that closes the A999 today.');
    assert.equal(qs[3].a, "The A999 isn't closed now, and no closure is listed for the next 30 days.");
  });

  it('"tonight" is 18:00–06:00 London time, from now on', () => {
    const w = nightWindow(NOW); // 13:00 BST
    assert.equal(time.wallClockKey(w.from), '18:00');
    assert.equal(time.wallClockKey(w.to + 1), '06:00');
    const early = Date.parse('2026-09-10T03:00:00Z'); // 04:00 BST
    assert.equal(nightWindow(early).from, early);
    assert.equal(time.wallClockKey(nightWindow(early).to + 1), '06:00');
  });

  it('an area: today, tomorrow, the weekend and the next closure, naming the road', () => {
    const qs = placeQuestions(road('m25'), { kind: 'gemeente', name: 'Kent' }, NOW);
    assert.deepEqual(qs.map((q) => q.id), ['today', 'tomorrow', 'weekend', 'next']);
    assert.deepEqual(qs.map((q) => q.q), [
      'Are any roads closed in Kent today?',
      'Are any roads closed in Kent tomorrow?',
      'Are any roads closed in Kent this weekend?',
      'When is the next road closure in Kent?',
    ]);
    const by = Object.fromEntries(qs.map((q) => [q.id, q.a]));
    assert.equal(by.today, 'Yes. M25 closed clockwise between Jct 2 and Jct 3 (Wed 9 Sep 20:00–06:00).');
    assert.equal(by.tomorrow, 'Yes, the same closure as today (until Thu 10 Sep 06:00, Thu 10 Sep 20:00–06:00).', 'only the times are new');
    assert.match(by.next, /^Closed in one direction in several places, including M25 \(Wed 9 Sep 20:00–06:00/);
  });

  it('an overrunning permit is "in place now", with the date it was due to finish', () => {
    // Kirkstall Road, Leeds: due 8 Sep 17:00, no completion notice by 9 Sep (fixture SM-NG030-4410293-03).
    const by = Object.fromEntries(placeQuestions(area('leeds'), { kind: 'gemeente', name: 'Leeds' }, NOW).map((q) => [q.id, q.a]));
    // The next closure is a new one, not the one of today again.
    assert.match(by.next, /^One is in place now \(see today\)/);
    assert.doesNotMatch(by.next, /Kirkstall Road closed/);
    // The date it was due to finish stands on the answer card above the questions.
    const card = text(snapshotOf({ items: area('leeds'), subject: { kind: 'gemeente', name: 'Leeds' }, now: NOW, asOf: AS_OF, mapHref: '/' }).answerHtml);
    assert.match(card, /Kirkstall Road closed Was due to finish on Tue 8 Sep at 17:00, no completion notice yet/);
    assert.doesNotMatch(Object.values(by).join(' '), /not confirmed/i);
  });

  it('the next closure is the first one that starts later, with its time', () => {
    const items = area('leeds');
    const later = items.filter((x) => Date.parse(x.f.properties.start) > NOW);
    const next = placeQuestions(items, { kind: 'gemeente', name: 'Leeds' }, NOW).find((q) => q.id === 'next').a;
    if (later.length > 0) assert.match(next, /^One is in place now \(see today\)(\. After that: .+\.|; no new one is listed for the next 30 days\.)$/);
    else assert.equal(next, 'One is in place now (see today); no new one is listed for the next 30 days.');
  });

  it('a closed footpath is no road closure for drivers', () => {
    const otley = area('leeds').filter((it) => it.f.properties.woonplaats === 'Otley');
    assert.equal(otley.length, 1, 'Otley Footpath 47, closed for pedestrians');
    assert.equal(placeQuestions(otley, { kind: 'woonplaats', name: 'Otley' }, NOW)[0].a, 'No, none are listed in Otley for today.');
  });

  it('nothing reported is a no for every question', () => {
    const qs = placeQuestions([], { kind: 'gemeente', name: 'Tandridge' }, NOW);
    assert.equal(qs[0].q, 'Are any roads closed in Tandridge today?');
    assert.equal(qs[0].a, 'No, none are listed in Tandridge for today.');
    assert.equal(qs[1].a, 'No, none are listed in Tandridge for tomorrow.');
    assert.equal(qs[3].a, 'None is listed in Tandridge for the next 30 days.');
  });

  it('renders a definition list with the moment of the data', () => {
    const html = renderRoadQuestions([{ id: 'today', q: 'Is the M25 closed today?', a: 'No & nothing.' }], 'as of Wed 9 Sep 13:00');
    assert.equal(
      html,
      '<dl class="road-questions__list"><div class="road-questions__item" data-q="today"><dt>Is the M25 closed today?</dt><dd>No &amp; nothing.</dd></div></dl><p class="road-questions__meta">For drivers · as of Wed 9 Sep 13:00</p>',
    );
  });
});

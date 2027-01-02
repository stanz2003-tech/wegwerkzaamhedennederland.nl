/**
 * "Dit weekend" served for real (2026-11-30, docs/groei-onderzoek-2026-11.md §2.3). The weekend
 * earns half of a weekday (AdSense €2.80 against €5.60 a day in week 48) and people search
 * "wegafsluitingen dit weekend" from Thursday on. The answer existed, but on road and place pages
 * it stood under the list, five to nine phone screens down, and /dit-weekend/ opened with counts.
 * Now: one sentence that names the motorways at the top of /dit-weekend/ (and /vandaag/), the
 * motorways in its title and description, "Dit weekend" in the main menu and at the foot of every
 * road and place page. The weekend of the page itself is a row of its coming days (agenda.test.mjs).
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { PAGE_TYPES, buildModel, pageContext, renderPage } from '../scripts/lib/pages.mjs';
import { loadPartials, loadTemplates } from '../scripts/lib/render.mjs';
import { DESCRIPTION_MAX, TITLE_MAX, weekendLabel, weekendListDescription, weekendListTitle } from '../scripts/lib/text.mjs';
import { motorwayBlock } from './helpers/src.mjs';

const WEB_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const quiet = () => {};

const line = (road, level, place) => ({ road, level, place: place ? `bij ${place}` : '', when: 'het hele weekend', more: false, href: `/weg/${road.toLowerCase()}/` });
const WEEKEND = [
  line('A2', 'dicht', 'Utrecht'),
  line('A7', 'dicht', 'Súdwest-Fryslân'),
  line('A15', 'dicht', 'Europoort Rotterdam'),
  line('A1', 'rijbaan', 'Muiden'),
  line('A4', 'rijbaan', 'Haarlemmermeer'),
];

describe('motorwaySentence: the motorways in one sentence', () => {
  const say = (lines, when = 'dit weekend') => motorwayBlock.motorwaySentence(lines, when);

  // The index rows have no direction. For the weekend of 15 January 2027 it read "Op 4 andere snelwegen is één richting
  // dicht: A2, …" while nobody got past Maastricht either way, and on 4 January "een stuk helemaal dicht" of the A58, which
  // was open one way: Rijkswaterstaat files "weg dicht" for one carriageway too.
  it('names the motorways that are shut somewhere, and leaves the direction to their pages', () => {
    assert.equal(say(WEEKEND), 'Dit weekend is op 5 snelwegen een stuk dicht, in één of beide richtingen: A2, A7, A15, A1 en A4.');
    assert.equal(say([WEEKEND[3], WEEKEND[4]]), 'Dit weekend is op 2 snelwegen een stuk dicht, in één of beide richtingen: A1 en A4.');
  });

  it('reads right for one road', () => {
    for (const only of [WEEKEND[0], WEEKEND[3]]) assert.equal(say([only]), `Dit weekend is op de ${only.road} een stuk dicht, in één of beide richtingen.`);
  });

  it('works for today as well', () => {
    assert.match(say([WEEKEND[0]], 'vandaag'), /^Vandaag is op de A2 /);
  });

  it('names at most ten roads and counts the rest', () => {
    const many = Array.from({ length: 13 }, (_, i) => line(`A${i + 1}`, 'dicht', ''));
    const s = say(many);
    assert.match(s, /^Dit weekend is op 13 snelwegen een stuk dicht, in één of beide richtingen: A1, A2, .*A10 en 3 andere\.$/);
  });

  it('says nothing without a closed motorway, rather than claiming they are open', () => {
    assert.equal(say([]), '');
  });
});

describe('title and description of /dit-weekend/ from the motorways', () => {
  it('put the search term and the weekend first, then the first three motorways', () => {
    const title = weekendListTitle(WEEKEND, '4–7 dec');
    assert.equal(title, 'Wegafsluitingen dit weekend (4–7 dec): A2, A7 en A15');
    assert.ok(title.length <= TITLE_MAX);
    assert.equal(weekendListTitle(WEEKEND.slice(0, 1), '4–7 dec'), 'Wegafsluitingen dit weekend (4–7 dec): A2');
  });

  it('fall back to the page\'s own title without motorways or without a usable date', () => {
    assert.equal(weekendListTitle([], '4–7 dec'), '');
    assert.equal(weekendListTitle(WEEKEND, ''), '');
  });

  it('describe where, how many more and the moment of the data', () => {
    const d = weekendListDescription(WEEKEND, '4–7 dec', 'ma 30 nov 17:04');
    assert.match(d, /^Wegafsluitingen dit weekend \(4–7 dec\) op de A2 bij Utrecht, /);
    assert.match(d, / en [23] andere snelwegen\./, 'the roads it cannot name are counted');
    assert.match(d, /Stand ma 30 nov 17:04\.$/);
    assert.ok(d.length <= DESCRIPTION_MAX, `${d.length} characters`);
    assert.equal(weekendListDescription([], '4–7 dec', 'ma 30 nov 17:04'), '');
    assert.equal(weekendListDescription(WEEKEND, '4–7 dec', ''), '', 'never without the moment: Google shows it for days');
  });
});

describe('the generated pages', () => {
  const partials = loadPartials(join(WEB_ROOT, 'templates'), { warn: quiet });
  const { templates } = loadTemplates(join(WEB_ROOT, 'templates'), partials, PAGE_TYPES);
  const now = new Date('2026-11-30T16:09:00Z');
  const snapshotFor = (page) => {
    if (page.type === 'road' || page.type === 'place') return { count: 3, answerHtml: '<p>Antwoord</p>', agendaHtml: '<h2>Wanneer</h2>', listHtml: '<p>Lijst</p>', asOf: 'ma 30 nov 17:04' };
    if (page.type === 'list' && (page.list === 'weekend' || page.list === 'vandaag')) {
      return { summary: '12 meldingen', listHtml: '<p>Lijst</p>', asOf: 'ma 30 nov 17:04', motorways: WEEKEND, motorwayAnswer: motorwayBlock.motorwaySentence(WEEKEND, page.list === 'weekend' ? 'dit weekend' : 'vandaag') };
    }
    return null;
  };
  const live = buildModel({ webRoot: WEB_ROOT, repoRoot: dirname(WEB_ROOT), snapshotFor, now, warn: quiet });
  const bare = buildModel({ webRoot: WEB_ROOT, repoRoot: dirname(WEB_ROOT), now, warn: quiet });
  const html = (model, path) => renderPage(model.byPath.get(path), model, templates);
  const firstPath = (model, prefix) => [...model.byPath.keys()].find((p) => p.startsWith(prefix));

  it('/dit-weekend/ names the motorways in its title and description', () => {
    const ctx = pageContext(live.byPath.get('/dit-weekend/'), live);
    assert.equal(ctx.title, `Wegafsluitingen dit weekend (${weekendLabel(now.toISOString())}): A2, A7 en A15`);
    assert.match(ctx.description, /Stand ma 30 nov 17:04\.$/);
  });

  it('/dit-weekend/ opens with the sentence, right under its heading', () => {
    const doc = html(live, '/dit-weekend/');
    const at = doc.indexOf('id="list-answer"');
    assert.ok(at > doc.indexOf('<h1>') && at < doc.indexOf('id="list-items"'), 'between the heading and the list');
    assert.match(doc, /<p class="page-head__answer" id="list-answer">Dit weekend is op 5 snelwegen een stuk dicht, in één of beide richtingen: A2, A7, A15, A1 en A4\./);
    assert.match(html(live, '/vandaag/'), /id="list-answer">Vandaag is op 5 snelwegen/);
  });

  it('without data /dit-weekend/ keeps its own title and an empty, hidden sentence the script can fill', () => {
    const ctx = pageContext(bare.byPath.get('/dit-weekend/'), bare);
    assert.match(ctx.title, /^Afsluitingen dit weekend \(.+\): wat is dicht\?$/);
    assert.match(html(bare, '/dit-weekend/'), /<p class="page-head__answer" id="list-answer" hidden><\/p>/);
    assert.doesNotMatch(html(live, '/afsluitingen/'), /id="list-answer"/, 'only the pages with a motorway block');
  });

  // Until 2026-12-24 a line of its own said it under the answer, right above the coming days.
  for (const [kind, prefix] of [['road', '/weg/a'], ['gemeente', '/gemeente/'], ['place', '/plaats/']]) {
    it(`${kind}: the way to /dit-weekend/ at the foot, and no weekend line beside the coming days`, () => {
      const doc = html(live, firstPath(live, prefix));
      const content = doc.slice(doc.indexOf('<main'), doc.indexOf('</main>'));
      assert.doesNotMatch(content, /class="weekend-line"/);
      assert.equal((content.match(/href="\/dit-weekend\/"/g) ?? []).length, 1);
    });
  }

  it('"Dit weekend" is in the main menu, right after the map, on the map page as well', () => {
    const menu = (file) => /<nav class="topbar__nav"[\s\S]*?<\/nav>/.exec(readFileSync(join(WEB_ROOT, file), 'utf8'))?.[0].replace(/\s+/g, ' ') ?? '';
    const pages = menu(join('templates', 'partials', 'header.html'));
    assert.match(pages, /<li><a href="\/">Kaart<\/a><\/li> <li><a href="\/dit-weekend\/">Dit weekend<\/a><\/li>/);
    assert.equal(menu('index.html'), pages, 'the map and the other pages share one menu');
  });

  it('/dit-weekend/ gives the answer before its introduction', () => {
    const doc = html(live, '/dit-weekend/');
    assert.ok(doc.indexOf('id="list-answer"') < doc.indexOf('class="page-head__lead"'));
  });
});

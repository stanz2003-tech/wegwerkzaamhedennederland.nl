/**
 * "Dit weekend" served for real. On the Dutch sister site (2026-11-30) the weekend earned half of
 * a weekday and people searched for the weekend's closures from Thursday on, while the answer
 * stood under the list, five to nine phone screens down. So: one sentence that names the main
 * roads at the top of /dit-weekend/ (and /vandaag/), those roads in its title and description, a
 * weekend line under the answer of every road and place page with a link to /dit-weekend/, and
 * "Dit weekend" in the main menu.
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
const LISTS = join(WEB_ROOT, 'fixtures', 'lists');
const quiet = () => {};

const line = (road, level, place) => ({ road, level, place: place ? `bij ${place}` : '', when: 'het hele weekend', more: false, href: `/weg/${road.toLowerCase()}/` });
const WEEKEND = [
  line('E40', 'dicht', 'Aalst'),
  line('R0', 'dicht', 'Zaventem'),
  line('E17', 'dicht', 'Sint-Niklaas'),
  line('E19', 'rijbaan', 'Mechelen'),
  line('E313', 'rijbaan', 'Geel'),
];

describe('motorwaySentence: the motorways in one sentence', () => {
  const say = (lines, when = 'dit weekend') => motorwayBlock.motorwaySentence(lines, when);

  it('names the roads that are closed somewhere, then those closed in one direction', () => {
    assert.equal(
      say(WEEKEND),
      'Dit weekend is op 3 snelwegen een stuk helemaal dicht: E40, R0 en E17. Op 2 andere snelwegen is één richting dicht: E19 en E313.',
    );
  });

  it('reads right for one road of a kind', () => {
    assert.equal(say([WEEKEND[0]]), 'Dit weekend is op de E40 een stuk helemaal dicht.');
    assert.equal(say([WEEKEND[3]]), 'Dit weekend is op de E19 één richting dicht.');
    assert.equal(say([WEEKEND[0], WEEKEND[3]]), 'Dit weekend is op de E40 een stuk helemaal dicht. Op de E19 is één richting dicht.');
    assert.equal(say([WEEKEND[3], WEEKEND[4]]), 'Dit weekend is op 2 snelwegen één richting dicht: E19 en E313.');
  });

  it('works for today as well', () => {
    assert.match(say([WEEKEND[0]], 'vandaag'), /^Vandaag is op de E40 /);
  });

  it('names at most ten roads of a kind and counts the rest', () => {
    const many = Array.from({ length: 13 }, (_, i) => line(`A${i + 1}`, 'dicht', ''));
    const s = say(many);
    assert.match(s, /^Dit weekend is op 13 snelwegen een stuk helemaal dicht: A1, A2, .*A10 en 3 andere\.$/);
  });

  it('says nothing without a closed motorway, rather than claiming they are open', () => {
    assert.equal(say([]), '');
  });
});

describe('title and description of /dit-weekend/ from the main roads', () => {
  it('put the search term and the weekend first, then the first three roads', () => {
    const title = weekendListTitle(WEEKEND, '4–7 dec');
    assert.equal(title, 'Wegenwerken dit weekend (4–7 dec): E40, R0 en E17');
    assert.ok(title.length <= TITLE_MAX);
    assert.equal(weekendListTitle(WEEKEND.slice(0, 1), '4–7 dec'), 'Wegenwerken dit weekend (4–7 dec): E40');
  });

  it('name fewer roads rather than run past 60 characters', () => {
    const long = [line('E313', 'dicht', ''), line('E314', 'dicht', ''), line('E403', 'dicht', '')];
    const title = weekendListTitle(long, '30 okt – 2 nov');
    assert.ok(title.length <= TITLE_MAX, title);
    assert.match(title, /^Wegenwerken dit weekend \(30 okt – 2 nov\): E313/);
  });

  it('fall back to the page\'s own title without motorways or without a usable date', () => {
    assert.equal(weekendListTitle([], '4–7 dec'), '');
    assert.equal(weekendListTitle(WEEKEND, ''), '');
  });

  it('describe where, how many more and the moment of the data', () => {
    const d = weekendListDescription(WEEKEND, '4–7 dec', 'ma 30 nov 17:04');
    assert.match(d, /^Dit weekend \(4–7 dec\) afgesloten op de E40 bij Aalst, /);
    assert.match(d, / en [234] andere grote wegen\./, 'the roads it cannot name are counted');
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
  const weekendAnswer = 'Ja. Dicht op meerdere plekken, o.a. bij Aalst (vr 4 dec 20:00–06:00).';
  const snapshotFor = (page) => {
    const base = { count: 3, lasting: 1, answerHtml: '<p>Antwoord</p>', listHtml: '<p>Lijst</p>', questionsHtml: '<dl></dl>', todayAnswer: '', asOf: 'ma 30 nov 17:04' };
    if (page.type === 'road') return { ...base, weekend: { q: `Is de ${page.entity.road} dit weekend afgesloten?`, a: weekendAnswer } };
    if (page.type === 'place') return { ...base, weekend: { q: `Is er dit weekend een weg afgesloten in ${page.entity.naam}?`, a: 'Nee, voor dit weekend is daar geen afsluiting gemeld.' } };
    if (page.type === 'list' && (page.list === 'weekend' || page.list === 'vandaag')) {
      return { summary: '12 meldingen', listHtml: '<p>Lijst</p>', asOf: 'ma 30 nov 17:04', motorways: WEEKEND, motorwayAnswer: motorwayBlock.motorwaySentence(WEEKEND, page.list === 'weekend' ? 'dit weekend' : 'vandaag') };
    }
    return null;
  };
  const live = buildModel({ webRoot: WEB_ROOT, repoRoot: dirname(WEB_ROOT), listsDir: LISTS, snapshotFor, now, warn: quiet });
  const bare = buildModel({ webRoot: WEB_ROOT, repoRoot: dirname(WEB_ROOT), listsDir: LISTS, now, warn: quiet });
  const html = (model, path) => renderPage(model.byPath.get(path), model, templates);
  const firstPath = (model, prefix) => [...model.byPath.keys()].find((p) => p.startsWith(prefix));

  it('/dit-weekend/ names the main roads in its title and description', () => {
    const ctx = pageContext(live.byPath.get('/dit-weekend/'), live);
    assert.equal(ctx.title, `Wegenwerken dit weekend (${weekendLabel(now.toISOString())}): E40, R0 en E17`);
    assert.match(ctx.description, /^Dit weekend \(4–7 dec\) afgesloten op de E40 bij Aalst/);
    assert.match(ctx.description, /Stand ma 30 nov 17:04\.$/);
  });

  it('/dit-weekend/ opens with the sentence, right under its heading', () => {
    const doc = html(live, '/dit-weekend/');
    const at = doc.indexOf('id="list-answer"');
    assert.ok(at > doc.indexOf('<h1>') && at < doc.indexOf('id="list-items"'), 'between the heading and the list');
    assert.match(doc, /<p class="page-head__answer" id="list-answer">Dit weekend is op 3 snelwegen een stuk helemaal dicht: E40, R0 en E17\./);
    assert.match(html(live, '/vandaag/'), /id="list-answer">Vandaag is op 3 snelwegen/);
  });

  it('without data /dit-weekend/ keeps its own title and an empty, hidden sentence the script can fill', () => {
    const ctx = pageContext(bare.byPath.get('/dit-weekend/'), bare);
    assert.match(ctx.title, /^Wegenwerken dit weekend \(.+\) in Vlaanderen$/);
    assert.match(html(bare, '/dit-weekend/'), /<p class="page-head__answer" id="list-answer" hidden><\/p>/);
    assert.doesNotMatch(html(live, '/afsluitingen/'), /id="list-answer"/, 'only the pages with a motorway block');
  });

  for (const [kind, prefix] of [['road', '/weg/e'], ['gemeente', '/gemeente/'], ['place', '/plaats/']]) {
    it(`${kind}: the weekend question and answer under the answer card, with a link to /dit-weekend/`, () => {
      const path = firstPath(live, prefix);
      const doc = html(live, path);
      const block = /<p class="weekend-line"[\s\S]*?<\/p>/.exec(doc)?.[0] ?? '';
      assert.ok(block, `${path} has the line`);
      assert.match(block, /dit weekend/);
      assert.match(block, /<span data-weekend-answer>(Ja\.|Nee,)/);
      assert.match(block, /<a [^>]*href="\/dit-weekend\/"[^>]*>Alle afsluitingen dit weekend<\/a>/);
      const at = doc.indexOf('class="weekend-line"');
      assert.ok(doc.indexOf('id="entity-forecast"') < at, 'under the answer');
      assert.ok(at < doc.indexOf('class="entity-live"'), 'above the map and the list');
      assert.ok(at < doc.indexOf('data-ad-slot='), 'above the first ad');
    });

    it(`${kind}: no weekend line without an answer from the data`, () => {
      assert.doesNotMatch(html(bare, firstPath(bare, prefix)), /class="weekend-line"/);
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

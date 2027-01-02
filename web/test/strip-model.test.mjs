/**
 * Unit tests for what the 14-day strip says (web/src/ui/strip-model.ts), the question words of
 * the answer card (ui/when-words.ts, ui/answer-card.ts) and the shared "Wanneer?" hint
 * (ui/date-pick.ts). vooruit-2, taal-9, overzicht-5, vooruit-10.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { fixtureFiles, readJson } from './helpers/fixtures.mjs';
import { answerCard, datePick, forecast, stripModel, time, verdict, whenWords } from './helpers/src.mjs';

const { buildStripModel, placesPhrase } = stripModel;
const { VERDICT_META, VERDICT_SEVERITY } = verdict;
const { MS } = time;
const RANK = (level) => (level === null ? Infinity : VERDICT_SEVERITY.indexOf(level));

const NOW = Date.parse('2026-09-09T12:00:00Z'); // Wednesday 14:00 CEST
const A27 = { kind: 'road', name: 'A27' };

function item(id, over = {}, d = null) {
  return {
    f: {
      type: 'Feature',
      id,
      geometry: { type: 'Point', coordinates: [5.1, 52.1] },
      properties: { id, cat: 'werk', sev: 2, title: id, start: '2026-09-01T00:00:00Z', end: '2026-09-30T00:00:00Z', src: 'x', imp: 'hinder', road: 'A27', ...over },
    },
    d,
  };
}

const everyNight = Array.from({ length: 40 }, (_, i) => {
  const start = Date.parse('2026-09-01T19:00:00Z') + i * MS.day;
  return [new Date(start).toISOString(), new Date(start + 8 * MS.hour).toISOString()];
});

const items = [
  item('gor', { imp: 'rijbaan', start: '2026-08-01T00:00:00Z', end: null, woonplaats: 'Gorinchem' }),
  item('nights', { imp: 'dicht', per: true, end: '2026-09-20T00:00:00Z', woonplaats: 'Lexmond' }, { id: 'nights', src: 'x', upd: '2026-09-01T00:00:00Z', periods: everyNight }),
  item('hank', { imp: 'dicht', per: true, end: '2026-09-20T00:00:00Z', woonplaats: 'Hank' }, { id: 'hank', src: 'x', upd: '2026-09-01T00:00:00Z', periods: everyNight }),
  item('fri', { imp: 'hinder', start: '2026-09-11T06:00:00Z', end: '2026-09-11T20:00:00Z', woonplaats: 'Vianen' }),
];

describe('the strip with an open-ended closure (vooruit-2)', () => {
  const model = buildStripModel(items, 'auto', NOW, A27);

  // Until 24 Dec 2026 a list under the strip repeated these in full, and every cell had a second
  // line of 12 px. Which road and until when now stands in the agenda above the strip
  // (data/agenda.ts); a cell is a day, a verdict and four parts.
  it('a cell shows day, verdict and parts; the sentence is for screen readers', () => {
    const src = readFileSync(new URL('../src/ui/forecast-strip.ts', import.meta.url), 'utf8');
    const button = src.slice(src.indexOf('function dayButton'), src.indexOf('export function mountForecastStrip'));
    assert.deepEqual([...button.matchAll(/class="(forecast__day-[a-z]+)"/g)].map((m) => m[1]), ['forecast__day-name', 'forecast__day-verdict', 'forecast__day-parts']);
    assert.doesNotMatch(src, /constants/);
    assert.deepEqual(Object.keys(model).sort(), ['cells']);
    assert.deepEqual(Object.keys(model.cells[0]).sort(), ['aria', 'cell', 'headline', 'level', 'name', 'parts']);
  });

  it('every cell keeps its heaviest verdict as headline', () => {
    assert.equal(model.cells.length, 14);
    for (const c of model.cells) {
      assert.equal(c.level, c.cell.worst);
      assert.equal(c.headline, VERDICT_META[c.cell.worst].label);
    }
  });

  // Until 24 Dec 2026 a closure that is there every day was left out of the bar and drawn as a
  // coloured edge on top of the cell. 168 of 313 municipalities then read "Weg dicht" above a
  // (partly) empty bar, which looks like "open".
  it('the bar holds the closure of every day too: never empty under "dicht"', () => {
    for (const c of model.cells) for (const p of c.parts) if (p.ahead) assert.notEqual(p.worst, null, `${c.name} ${p.part}`);
    for (const file of ['../src/ui/forecast-strip.ts', '../src/styles/entity-list.css']) {
      assert.doesNotMatch(readFileSync(new URL(file, import.meta.url), 'utf8'), /has-edge|--edge-color/, file);
    }
  });

  it('cells differ in their bars and in what is read aloud', () => {
    const today = model.cells[0];
    assert.equal(today.name, 'vandaag');
    assert.equal(today.headline, 'Weg dicht');
    // The real hours of the nightly closures (21:00–05:00), not the evening part "18:00–24:00"
    // (review 2026-10-16); the morning after names where last night's closure ends.
    assert.match(today.aria, /; daarnaast weg dicht bij Lexmond en 1 andere plek 21:00–05:00$/);
    const fri = model.cells[2];
    assert.match(fri.aria, /; daarnaast weg dicht bij Lexmond en 1 andere plek tot 05:00 en 21:00–05:00$/);
    assert.deepEqual(fri.parts.map((p) => p.worst), ['dicht', 'rijbaan', 'rijbaan', 'dicht']);
    const quiet = model.cells[13];
    assert.equal(quiet.headline, 'Dicht in één richting');
    assert.match(quiet.aria, /; verder niets$/);
    assert.deepEqual(quiet.parts.map((p) => p.worst), ['rijbaan', 'rijbaan', 'rijbaan', 'rijbaan']);
    assert.doesNotMatch(model.cells[10].aria, /verder niets/);
  });

  it('every cell is a full sentence for screen readers', () => {
    assert.equal(model.cells[13].aria, 'dinsdag 22 september: dicht in één richting; verder niets');
    assert.equal(model.cells[3].aria, 'zaterdag 12 september: weg dicht; daarnaast weg dicht bij Lexmond en 1 andere plek tot 05:00 en 21:00–05:00');
  });
});

describe('strip wording never counts and never reassures (taal-9, overzicht-5)', () => {
  const COUNTS = /\d+\s*(?:×\s*)?(?:dicht|rijbaan|hinder|geen|onbekend)\b/;
  const REASSURE = /\b(?:Vrij|Erdoor|Minst afgesloten)\b/i;
  const sets = [
    { items, now: NOW, subject: A27 },
    ...fixtureFiles()
      .filter((f) => f.startsWith('roads/') || f.startsWith('gemeenten/'))
      .map((f) => ({ items: readJson(f).items, now: Date.parse(readJson('meta.json').generated), subject: { kind: f.startsWith('roads/') ? 'road' : 'gemeente', name: f } })),
  ];

  for (const mode of ['auto', 'vracht', 'fiets']) {
    it(`${mode}: headlines and aria labels`, () => {
      for (const s of sets) {
        const model = buildStripModel(s.items, mode, s.now, s.subject);
        for (const c of model.cells) {
          for (const text of [c.headline, c.aria]) {
            assert.doesNotMatch(text, COUNTS, text);
            assert.doesNotMatch(text, REASSURE, text);
          }
          if (c.level === null) {
            assert.equal(c.headline, 'Niets gemeld');
            assert.match(c.aria, /: niets gemeld$/);
          }
          // The bar is the parts of that day, nothing left out, and the headline is never lighter.
          const plain = forecast.dayParts(s.items, mode, c.cell, s.now);
          c.parts.forEach((p, i) => {
            assert.equal(p.worst, plain[i].worst, `${s.subject.name} ${c.name} ${p.part}`);
            assert.ok(RANK(c.level) <= RANK(p.worst), `${s.subject.name} ${c.name} ${p.part}: headline`);
          });
        }
      }
    });
  }

  it('places: the first is named, the rest counted as places, not as levels', () => {
    const rows = ['A', 'B', 'B', 'C'].map((w, i) => ({ item: item(`p${i}`, { woonplaats: w }), verdict: { level: 'dicht', label: 'Weg dicht' } }));
    assert.equal(placesPhrase(rows, A27), 'bij A en 2 andere plekken');
    assert.equal(placesPhrase(rows.slice(0, 1), A27), 'bij A');
    assert.equal(placesPhrase([], A27), '');
  });
});

describe('the question shows the moment (vooruit-10)', () => {
  const { dayLong, momentLong, dayQuestionWords, windowQuestionWords, questionText } = whenWords;
  const SAT_8 = Date.parse('2026-10-03T06:00:00Z');

  it('words for a moment, a day, a part and the weekend', () => {
    assert.equal(momentLong(SAT_8), 'zaterdag 3 oktober om 08:00');
    assert.equal(dayLong(Date.parse('2026-09-30T10:00:00Z')), 'woensdag 30 september');
    assert.equal(dayQuestionWords('2026-09-30', null, NOW), 'woensdag 30 september');
    assert.equal(dayQuestionWords('2026-09-09', null, NOW), 'vandaag');
    assert.equal(dayQuestionWords('2026-09-10', 'ochtend', NOW), 'morgen in de ochtend (06:00–12:00)');
    assert.equal(windowQuestionWords('weekend', NOW), 'dit weekend (vr 20:00 – ma 06:00)');
    assert.equal(windowQuestionWords('nu', NOW), 'nu');
  });

  // It read "Op morgen" and "Niets gemeld op morgen voor auto's" (24 Dec 2026).
  it('the list names the picked day or moment as people say it', () => {
    const { pickedTitle, nothingReported } = whenWords;
    assert.equal(pickedTitle('vandaag'), 'Vandaag');
    assert.equal(pickedTitle('morgen'), 'Morgen');
    assert.equal(pickedTitle('za 26 dec'), 'Op za 26 dec');
    assert.equal(pickedTitle('za 26 dec 08:00'), 'Op za 26 dec 08:00');
    assert.equal(nothingReported('morgen', 'auto'), "Niets gemeld voor auto's morgen.");
    assert.equal(nothingReported('za 26 dec', 'fiets'), 'Niets gemeld voor fietsers op za 26 dec.');
    assert.equal(nothingReported('vandaag', 'vracht'), 'Niets gemeld voor vrachtverkeer vandaag.');
  });

  it('the card asks the full question, in the display style, with "Terug naar nu"', () => {
    const answer = { level: 'rijbaan', headline: 'Dicht in één richting bij Gorinchem', specifics: [], hidden: [], beyondHorizon: false, horizonMs: null };
    const html = answerCard.renderAnswerCard({ road: 'A27', whenLabel: 'wo 30 sep', questionWhen: 'woensdag 30 september', backToNow: true, mode: 'auto', answer, total: 1 });
    assert.match(html, /class="answer__kicker answer__kicker--when" id="answer-q">Kan ik woensdag 30 september over de A27\? <span class="answer__mode">voor auto&#39;s<\/span>/);
    assert.match(html, /data-answer-now/);
    assert.match(html, /Terug naar nu/);
    const now = answerCard.renderAnswerCard({ road: 'A27', whenLabel: 'nu', questionWhen: 'nu', mode: 'fiets', answer, total: 1, dataAsOf: '20:17' });
    assert.match(now, /Kan ik nu langs de A27\? <span class="answer__mode">voor fietsers · gegevens van 20:17<\/span>/);
    assert.doesNotMatch(now, /data-answer-now/);
    assert.equal(questionText({ subject: 'Almkerk' }, 'auto', 'zaterdag 3 oktober om 08:00'), 'Kan ik zaterdag 3 oktober om 08:00 door Almkerk?');
  });

  // On Friday "Deze week" stood above Monday to Thursday of the next week.
  it('the headings over the two rows of days hold on every day of the week', () => {
    const src = readFileSync(new URL('../src/ui/forecast-strip.ts', import.meta.url), 'utf8');
    assert.match(src, /'Komende 7 dagen' : 'De 7 dagen daarna'/);
    assert.doesNotMatch(src, /Deze week|Volgende week/);
  });

  // What has ended is no longer in the data. A date field also reports the years 0002, 0020 and 0202
  // while "2026" is being typed.
  it('a day before today cannot be picked', () => {
    const { isPickable } = datePick;
    assert.equal(isPickable('2026-10-02', SAT_8), false);
    assert.equal(isPickable('2026-10-03', SAT_8), true);
    assert.equal(isPickable('2027-01-15', SAT_8), true);
    assert.equal(isPickable('0202-10-03', SAT_8), false);
    assert.equal(isPickable('', SAT_8), false);
  });

  // Chrome builds a date field anew when `min` is written, also with the day it has: a date that was
  // typed was gone after the first digit of the year (2 January 2027).
  it('the first day of the field is written only when it changes', () => {
    const writes = [];
    let min = '';
    const field = {
      get min() { return min; },
      set min(v) { writes.push(v); min = v; },
    };
    for (const at of [SAT_8, SAT_8 + 60_000, SAT_8 + 86_400_000]) datePick.keepFirstDay(field, at);
    assert.deepEqual(writes, ['2026-10-03', '2026-10-04']);
  });

  // 2 January 2027: 01-02-2027 typed over 09-01-2027 gave 9 February. With the day in, Chrome reports
  // 1 January, which is over, and the old date was put back under the hands of the reader.
  it('a date that is typed over another one is left alone until the reader leaves the field', () => {
    const { fieldStep } = datePick;
    const now = Date.parse('2027-01-02T06:00:00Z');
    const typed = ['', '2027-01-01', '', '2027-02-01', '0002-02-01', '0202-02-01'];
    assert.deepEqual(typed.map((v) => fieldStep(v, '2027-01-09', now, false)), ['wait', 'wait', 'wait', 'take', 'wait', 'wait']);
    assert.equal(fieldStep('2027-02-01', '2027-02-01', now, false), 'wait', 'the day it is about already');
    assert.equal(fieldStep('2027-01-01', '2027-01-09', now, true), 'restore', 'a day that is over');
    assert.equal(fieldStep('', '2027-01-09', now, true), 'clear');
    assert.equal(fieldStep('2027-02-01', '2027-01-09', now, true), 'take');
    assert.equal(fieldStep('', null, now, true), 'wait');
  });

  it('map and entity pages share one hint per kind of question', () => {
    const { whenHint, pickHintKind } = datePick;
    assert.equal(pickHintKind(null), 'nu');
    assert.equal(pickHintKind({ kind: 'day', date: '2026-10-06', part: null }), 'day');
    assert.equal(pickHintKind({ kind: 'day', date: '2026-10-06', part: 'ochtend' }), 'part');
    assert.equal(pickHintKind({ kind: 'moment', at: SAT_8 }), 'moment');
    assert.equal(whenHint('nu'), '');
    assert.match(whenHint('day'), /zwaarste/);
  });
});

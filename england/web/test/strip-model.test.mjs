/**
 * Unit tests for what the 14-day strip says (web/src/ui/strip-model.ts), the question words of
 * the answer card (ui/when-words.ts, ui/answer-card.ts) and the shared "When?" hint
 * (ui/date-pick.ts). Times are London time.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { fixtureFiles, readJson } from './helpers/fixtures.mjs';
import { answerCard, datePick, forecast, stripModel, time, verdict, whenWords } from './helpers/src.mjs';

const { buildStripModel, placesPhrase } = stripModel;
const { VERDICT_META, VERDICT_SEVERITY } = verdict;
const { MS } = time;
const RANK = (level) => (level === null ? Infinity : VERDICT_SEVERITY.indexOf(level));

const NOW = Date.parse('2026-09-09T12:00:00Z'); // Wednesday 13:00 BST
const M25 = { kind: 'road', name: 'M25' };

function item(id, over = {}, d = null) {
  return {
    f: {
      type: 'Feature',
      id,
      geometry: { type: 'Point', coordinates: [-0.06, 51.25] },
      properties: { id, cat: 'werk', sev: 2, title: id, start: '2026-09-01T00:00:00Z', end: '2026-09-30T00:00:00Z', src: 'x', imp: 'hinder', road: 'M25', ...over },
    },
    d,
  };
}

const everyNight = Array.from({ length: 40 }, (_, i) => {
  // 21:00–05:00 BST every night.
  const start = Date.parse('2026-09-01T20:00:00Z') + i * MS.day;
  return [new Date(start).toISOString(), new Date(start + 8 * MS.hour).toISOString()];
});

const items = [
  item('god', { imp: 'rijbaan', start: '2026-08-01T00:00:00Z', end: null, woonplaats: 'Godstone' }),
  item('nights', { imp: 'dicht', per: true, end: '2026-09-20T00:00:00Z', woonplaats: 'Reigate' }, { id: 'nights', src: 'x', upd: '2026-09-01T00:00:00Z', periods: everyNight }),
  item('merstham', { imp: 'dicht', per: true, end: '2026-09-20T00:00:00Z', woonplaats: 'Merstham' }, { id: 'merstham', src: 'x', upd: '2026-09-01T00:00:00Z', periods: everyNight }),
  item('fri', { imp: 'hinder', start: '2026-09-11T06:00:00Z', end: '2026-09-11T20:00:00Z', woonplaats: 'Oxted' }),
];

describe('the strip with an open-ended closure', () => {
  const model = buildStripModel(items, 'car', NOW, M25);

  it('names the every-day closure once, above the strip', () => {
    assert.deepEqual(model.constantLines, ['Every day, all day: closed in one direction near Godstone (end date unknown)']);
    assert.equal(model.moreConstants, 0);
  });

  it('every cell keeps its heaviest verdict as headline and gets the constant top edge', () => {
    assert.equal(model.cells.length, 14);
    for (const c of model.cells) {
      assert.equal(c.level, c.cell.worst);
      assert.equal(c.headline, VERDICT_META[c.cell.worst].label);
      assert.equal(c.edge, 'rijbaan', c.name);
    }
  });

  it('cells differ in their bars and second lines', () => {
    const today = model.cells[0];
    assert.equal(today.name, 'today');
    assert.equal(today.headline, 'Road closed');
    // The real hours of the nightly closures (21:00–05:00), not the evening part "18:00–24:00";
    // the morning after names where last night's closure ends.
    assert.equal(today.line, '+ road closed near Reigate and 1 other place · 21:00–05:00');
    const fri = model.cells[2];
    assert.equal(fri.name, 'Fri 11');
    assert.equal(fri.line, '+ road closed near Reigate and 1 other place · until 05:00 and 21:00–05:00');
    assert.deepEqual(fri.parts.map((p) => p.worst), ['dicht', 'hinder', 'hinder', 'dicht']);
    const quiet = model.cells[13];
    assert.equal(quiet.headline, 'Closed in one direction');
    assert.equal(quiet.line, 'nothing else');
    assert.deepEqual(quiet.parts.map((p) => p.worst), [null, null, null, null]);
    assert.notEqual(model.cells[10].line, quiet.line);
  });

  it('every cell is a full sentence for screen readers', () => {
    assert.equal(model.cells[13].aria, 'Tuesday 22 September: closed in one direction; nothing else');
    assert.equal(model.cells[3].aria, 'Saturday 12 September: road closed; also road closed near Reigate and 1 other place until 05:00 and 21:00–05:00');
  });
});

describe('strip wording never counts and never reassures', () => {
  const COUNTS = /\d+\s*(?:×\s*)?(?:closed|closures?|delays?|clear|unclear|dicht|rijbaan|hinder|geen|onbekend)\b/i;
  const REASSURE = /\b(?:all clear|you can get through|least closed)\b/i;
  const sets = [
    { items, now: NOW, subject: M25 },
    ...fixtureFiles()
      .filter((f) => f.startsWith('roads/') || f.startsWith('gemeenten/'))
      .map((f) => ({ items: readJson(f).items, now: Date.parse(readJson('meta.json').generated), subject: { kind: f.startsWith('roads/') ? 'road' : 'gemeente', name: f } })),
  ];

  // Drivers only: the vehicle switch is gone, 'car' is the only mode the site asks about.
  for (const mode of ['car']) {
    it(`${mode}: second lines, aria labels and the constant sentences`, () => {
      for (const s of sets) {
        const model = buildStripModel(s.items, mode, s.now, s.subject);
        for (const c of model.cells) {
          for (const text of [c.headline, c.line, c.aria]) {
            assert.doesNotMatch(text, COUNTS, text);
            assert.doesNotMatch(text, REASSURE, text);
          }
          if (c.level === null) {
            assert.equal(c.headline, 'Nothing listed');
            assert.equal(c.line, '');
          }
          // The drawn level of every part (bar or top edge, whichever is heavier) is never
          // lighter than the cell's own parts without exclusion.
          const plain = forecast.dayParts(s.items, mode, c.cell, s.now);
          c.parts.forEach((p, i) => {
            const drawn = RANK(p.worst) <= RANK(c.edge) ? p.worst : c.edge;
            assert.ok(RANK(drawn) <= RANK(plain[i].worst), `${s.subject.name} ${c.name} ${p.part}`);
            assert.ok(RANK(c.level) <= RANK(plain[i].worst), `${s.subject.name} ${c.name} ${p.part}: headline`);
          });
        }
        for (const line of model.constantLines) assert.match(line, /^Every day, all day: /);
      }
    });
  }

  it('places: the first is named, the rest counted as places, not as levels', () => {
    const rows = ['A', 'B', 'B', 'C'].map((w, i) => ({ item: item(`p${i}`, { woonplaats: w }), verdict: { level: 'dicht', label: 'Road closed' } }));
    assert.equal(placesPhrase(rows, M25), 'near A and 2 other places');
    assert.equal(placesPhrase(rows.slice(0, 1), M25), 'near A');
    assert.equal(placesPhrase([], M25), '');
  });
});

describe('the question shows the moment', () => {
  const { dayLong, momentLong, dayQuestionWords, windowQuestionWords, questionText } = whenWords;
  const SAT_8 = Date.parse('2026-10-03T07:00:00Z'); // 08:00 BST

  it('words for a moment, a day, a part and the weekend', () => {
    assert.equal(momentLong(SAT_8), 'Saturday 3 October at 08:00');
    assert.equal(dayLong(Date.parse('2026-09-30T10:00:00Z')), 'Wednesday 30 September');
    assert.equal(dayQuestionWords('2026-09-30', null, NOW), 'Wednesday 30 September');
    assert.equal(dayQuestionWords('2026-09-09', null, NOW), 'today');
    assert.equal(dayQuestionWords('2026-09-10', 'morning', NOW), 'tomorrow in the morning (06:00–12:00)');
    assert.equal(windowQuestionWords('weekend', NOW), 'this weekend (Fri 20:00 to Mon 06:00)');
    assert.equal(windowQuestionWords('tonight', NOW), 'tonight');
    assert.equal(windowQuestionWords('now', NOW), 'now');
  });

  it('the card asks the full question, in the display style, with "Back to now"', () => {
    const answer = { level: 'rijbaan', headline: 'Closed in one direction near Godstone', specifics: [], hidden: [], beyondHorizon: false, horizonMs: null };
    const html = answerCard.renderAnswerCard({ road: 'M25', whenLabel: 'Wed 30 Sep', questionWhen: 'Wednesday 30 September', backToNow: true, mode: 'car', answer, total: 1 });
    assert.match(html, /class="answer__kicker answer__kicker--when" id="answer-q">Can I get through on the M25 on Wednesday 30 September\? <span class="answer__mode">for drivers<\/span>/);
    assert.match(html, /data-answer-now/);
    assert.match(html, /Back to now/);
    const now = answerCard.renderAnswerCard({ road: 'M25', whenLabel: 'now', questionWhen: 'now', mode: 'car', answer, total: 1, dataAsOf: '20:17' });
    assert.match(now, /Can I get through on the M25 now\? <span class="answer__mode">for drivers · data as of 20:17<\/span>/);
    assert.doesNotMatch(now, /data-answer-now/);
    assert.equal(questionText({ subject: 'Otley' }, 'car', 'Saturday 3 October at 08:00'), 'Can I get through Otley on Saturday 3 October at 08:00?');
  });

  it('map and entity pages share one hint per kind of question', () => {
    const { whenHint, pickHintKind } = datePick;
    assert.equal(pickHintKind(null), 'now');
    assert.equal(pickHintKind({ kind: 'day', date: '2026-10-06', part: null }), 'day');
    assert.equal(pickHintKind({ kind: 'day', date: '2026-10-06', part: 'morning' }), 'part');
    assert.equal(pickHintKind({ kind: 'moment', at: SAT_8 }), 'moment');
    assert.equal(whenHint('now'), '');
    assert.match(whenHint('day'), /most serious/);
  });
});

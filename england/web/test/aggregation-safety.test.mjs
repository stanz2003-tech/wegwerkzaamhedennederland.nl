/**
 * Safety net for every place the site folds several item verdicts into one: a strip day, the
 * answer card headline, the card's pill. Each of them must carry the HEAVIEST member verdict —
 * a day with one closure reads "closed" even when ten other items there are harmless, and a
 * headline over a closure never reads "Open, delays possible" or "No disruption".
 *
 * The heaviest level is recomputed here independently, straight from itemVerdict per member,
 * so a future change to the aggregation (grouping, day parts, reordering) cannot quietly make
 * a level lighter without this file failing. The England fixtures hold real closures of the
 * 1 Dec 2026 run: the M25 in Kent (five nights), the A14 and A38 overnight closures, the A1(M),
 * TfL's A3211 lane closure in Westminster and Street Manager's Wyle Cop closure in Shrewsbury.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { fixtureFiles, readJson } from './helpers/fixtures.mjs';
import { answer as answerMod, answerCard, forecast, panelAnswer, placeMode, verdict } from './helpers/src.mjs';

const { answerFor } = answerMod;
const { dayStrip, itemVerdict } = forecast;
// ui/answer-card.ts, ui/place-mode.ts and ui/panel-answer.ts are read inside the tests, so a UI
// module that does not load fails its own tests and not the data-layer ones in this file.
const cardHeadline = (model) => answerCard.cardHeadline(model);
const { VERDICT_SEVERITY } = verdict;

const NOW = Date.parse(readJson('meta.json').generated);
const MODES = ['car', 'lorry', 'bicycle'];
const ENTITY_FILES = fixtureFiles().filter((f) => f.startsWith('roads/') || f.startsWith('gemeenten/'));
/** Headlines that reassure: the `hinder`/`geen` labels and the "nothing there" sentences. */
const RELIEF = /^(?:Open, delays possible|No disruption|No disruption reported|Nothing reported|Nothing listed|No closures listed)\.?$/i;
/** A closure headline names the closure: "Road closed", "Closed in one direction", "Closed towards …". */
const SAYS_CLOSED = /closed/i;

const rank = (level) => VERDICT_SEVERITY.indexOf(level);

/** The heaviest relevant (non-nvt) level among `levels`, null when there is none. */
function heaviest(levels) {
  const relevant = levels.filter((l) => l !== 'nvt');
  if (relevant.length === 0) return null;
  return relevant.reduce((a, b) => (rank(b) < rank(a) ? b : a));
}

/** `roads/a1-m.json` → road "A1-M"; `gemeenten/kent.json` → area "KENT" (the subject only labels the answer). */
function subjectFor(file) {
  const kind = file.startsWith('roads/') ? 'road' : 'gemeente';
  return { kind, name: file.replace(/^.*\//, '').replace(/\.json$/, '').toUpperCase() };
}

/** Every answer an entity page can give: each file, now and on each of the next 14 strip days. */
function* entityAnswers(mode) {
  for (const file of ENTITY_FILES) {
    const items = readJson(file).items;
    const subject = subjectFor(file);
    const questions = [{ kind: 'moment', at: NOW }];
    for (const cell of dayStrip(items, mode, NOW, 14)) questions.push({ kind: 'window', from: Math.max(cell.from, NOW), to: cell.to });
    for (const when of questions) {
      const a = answerFor(items, mode, when, subject, NOW);
      const levels = a.items.map((x) =>
        when.kind === 'moment' ? itemVerdict(x.item, mode, when.at).level : itemVerdict(x.item, mode, undefined, when).level,
      );
      yield { file, items, a, levels, label: `${file} ${mode} ${JSON.stringify(when)}` };
    }
  }
}

/** The card headline over an answer: a closure is named, never reassured away. Returns whether it was a closure. */
function assertHeadline(a, total, label) {
  const headline = cardHeadline({ answer: a, total });
  if (a.level === 'hinder') assert.doesNotMatch(headline, /^No disruption/i, label);
  if (a.level !== 'dicht' && a.level !== 'rijbaan') return false;
  assert.doesNotMatch(headline, RELIEF, `${label}: "${headline}"`);
  assert.match(headline, SAYS_CLOSED, `${label}: a closure headline says closed`);
  return true;
}

describe('aggregations carry the heaviest member verdict', () => {
  it('fixture data has closures to protect', () => {
    let closures = 0;
    for (const file of ENTITY_FILES) {
      for (const it of readJson(file).items) {
        const level = itemVerdict(it, 'car', NOW).level;
        if (level === 'dicht' || level === 'rijbaan') closures += 1;
      }
    }
    assert.ok(closures > 0, 'without a closure in the fixtures these tests prove nothing');
  });

  for (const mode of MODES) {
    it(`${mode}: every strip day equals the heaviest verdict of its items`, () => {
      let heavy = 0;
      for (const file of ENTITY_FILES) {
        const items = readJson(file).items;
        const byId = new Map(items.map((x) => [x.f.properties.id, x]));
        for (const cell of dayStrip(items, mode, NOW, 14)) {
          const window = { from: Math.max(cell.from, NOW), to: cell.to };
          const levels = cell.ids.map((id) => itemVerdict(byId.get(id), mode, undefined, window).level);
          assert.equal(cell.worst, heaviest(levels), `${file} ${mode} ${new Date(cell.from).toISOString()}`);
          if (cell.worst === 'dicht' || cell.worst === 'rijbaan') heavy += 1;
        }
      }
      if (mode === 'car') assert.ok(heavy > 0, 'at least one strip day carries a closure');
    });

    it(`${mode}: the answer level is the heaviest item, now and on every strip day`, () => {
      for (const { a, label, levels } of entityAnswers(mode)) {
        assert.equal(a.level, heaviest(levels), label);
        assert.equal(a.items[0]?.verdict.level ?? null, a.level, `${label}: the first specific is the heaviest`);
      }
    });

    it(`${mode}: a closure never gets a reassuring headline`, () => {
      for (const { items, a, label } of entityAnswers(mode)) assertHeadline(a, items.length, label);
    });
  }
});

describe('place mode on the map carries the heaviest member verdict (owner decision 3)', () => {
  // The place card ("Can I get through Shrewsbury?") answers over map features without their
  // detail (d: null), matched with the same predicate the map uses. Every place (woonplaats) in
  // the fixtures: Norwich, Shrewsbury, King's Lynn, Maidstone, Dover, Leeds, Ludlow, Ashford, …
  const features = ['werk-actueel.geojson', 'werk-gepland.geojson', 'live.geojson'].flatMap((f) => readJson(f).features);
  const names = Array.from(new Set(features.map((f) => f.properties.woonplaats).filter(Boolean)));

  it('the fixtures name places to ask about', () => {
    assert.ok(names.includes('Shrewsbury'), names.join(', '));
    assert.ok(names.length >= 5, names.join(', '));
  });

  for (const mode of MODES) {
    it(`${mode}: answer level and headline for every place, now and on every strip day`, () => {
      let closures = 0;
      for (const name of names) {
        const inPlace = placeMode.placeMatcher({ kind: 'woonplaats', slug: name.toLowerCase(), name }, null);
        const items = features.filter((f) => inPlace(f.properties)).map((f) => ({ f, d: null }));
        const subject = { kind: 'woonplaats', name };
        const questions = [{ kind: 'moment', at: NOW }];
        for (const cell of dayStrip(items, mode, NOW, 14)) questions.push({ kind: 'window', from: Math.max(cell.from, NOW), to: cell.to });
        for (const when of questions) {
          const a = answerFor(items, mode, when, subject, NOW);
          const levels = a.items.map((x) =>
            when.kind === 'moment' ? itemVerdict(x.item, mode, when.at).level : itemVerdict(x.item, mode, undefined, when).level,
          );
          const label = `${name} ${mode} ${JSON.stringify(when)}`;
          assert.equal(a.level, heaviest(levels), label);
          if (assertHeadline(a, items.length, label)) closures += 1;
        }
      }
      if (mode === 'car') assert.ok(closures > 0, 'at least one place answer carries a closure');
    });
  }
});

describe('an opened item is judged over the asked window, not at now', () => {
  const questionWindowOf = (q, now) => panelAnswer.questionWindowOf(q, now);
  const whenOf = (q, now) => panelAnswer.whenOf(q, now);
  // Wednesday 13:00 London (BST); the item is closed every night 21:00–04:00 London, the way
  // National Highways publishes an overnight motorway closure.
  const DAY_NOW = Date.parse('2026-09-09T12:00:00Z');
  const nights = Array.from({ length: 20 }, (_, i) => {
    const start = Date.parse('2026-09-01T20:00:00Z') + i * 24 * 3600 * 1000;
    return [new Date(start).toISOString(), new Date(start + 7 * 3600 * 1000).toISOString()];
  });
  const item = {
    f: {
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [0.2, 51.37] },
      properties: { id: 'n', cat: 'werk', sev: 2, title: 'M25 Clockwise Jct 2 to Jct 3', start: '2026-09-01T20:00:00Z', end: '2026-09-21T03:00:00Z', src: 'National Highways', imp: 'dicht', per: true, road: 'M25' },
    },
    d: { id: 'n', src: 'National Highways', upd: '2026-09-01T00:00:00Z', periods: nights },
  };
  const q = (over) => ({ mode: 'car', time: 'now', moment: null, day: null, part: null, road: 'M25', query: '', ...over });

  it('the chips, a picked day and a moment give the window the card answers for', () => {
    assert.equal(questionWindowOf(q({}), DAY_NOW), null);
    assert.equal(questionWindowOf(q({ time: 'tomorrow', moment: DAY_NOW + 3600e3 }), DAY_NOW), null);
    for (const time of ['today', 'tomorrow', 'weekend']) {
      const win = questionWindowOf(q({ time }), DAY_NOW);
      const when = whenOf(q({ time }), DAY_NOW);
      assert.deepEqual(when, { kind: 'window', ...win }, time);
    }
    const day = questionWindowOf(q({ time: 'tomorrow', day: '2026-09-12' }), DAY_NOW);
    assert.deepEqual(whenOf(q({ time: 'tomorrow', day: '2026-09-12' }), DAY_NOW), { kind: 'window', ...day }, 'a picked day wins over a chip');
  });

  it('a nightly closure under "Tomorrow" reads closed in the detail, as on the card', () => {
    assert.equal(itemVerdict(item, 'car', DAY_NOW).level, 'geen', 'at now (daytime) it is outside the closure times');
    for (const time of ['today', 'tomorrow', 'weekend']) {
      const win = questionWindowOf(q({ time }), DAY_NOW);
      assert.equal(itemVerdict(item, 'car', undefined, win).level, 'dicht', time);
      const a = answerFor([item], 'car', whenOf(q({ time }), DAY_NOW), { kind: 'road', name: 'M25' }, DAY_NOW);
      assert.equal(a.level, 'dicht', `${time}: card`);
    }
  });
});

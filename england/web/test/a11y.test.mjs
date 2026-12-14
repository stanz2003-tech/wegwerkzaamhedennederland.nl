/**
 * Accessibility: what a screen reader hears and what the markup says, checked without a browser.
 *   - one debounced status region instead of a live list; the spoken answer is the card's;
 *   - the closed pills differ without colour (cross vs. barrier stripe);
 *   - no category counters in the top bar or the page templates;
 *   - the 800-row cap is said under the list, not in a tooltip;
 *   - rows are buttons without aria-pressed; the detail has a visible road-mode button;
 *   - the legend shows the verdict colours, not the categories.
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { announce as announceMod, answerCard, answer as answerMod, legend, listItem, uiDetail, uiList, verdict, verdictPill } from './helpers/src.mjs';

const { createAnnouncer, ANNOUNCE_DEBOUNCE_MS } = announceMod;
const { answerAnnouncement, cardHeadline } = answerCard;

const NOW = Date.parse('2026-09-28T10:00:00Z');
/** The card escapes its text: "Doesn't apply to you" is written as Doesn&#39;t. */
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/** Manual timers: the announcer's debounce without real waiting. */
function fakeTimers() {
  let seq = 0;
  const pending = new Map();
  return {
    setTimer: (fn, ms) => {
      seq += 1;
      pending.set(seq, { fn, ms });
      return seq;
    },
    clearTimer: (h) => pending.delete(h),
    flush() {
      const due = [...pending.values()];
      pending.clear();
      for (const t of due) t.fn();
    },
    get size() {
      return pending.size;
    },
    get lastDelay() {
      return [...pending.values()].at(-1)?.ms;
    },
  };
}

function announcer() {
  const region = { textContent: '' };
  const timers = fakeTimers();
  const say = createAnnouncer({ region: () => region, setTimer: timers.setTimer, clearTimer: timers.clearTimer });
  return { region, timers, say };
}

describe('announce', () => {
  it('writes only after the debounce, and only the last text of a burst', () => {
    const { region, timers, say } = announcer();
    say('M25, for drivers, now: Closed in one direction near Godstone.');
    say('M25, for drivers, tomorrow: Road closed near Godstone.');
    assert.equal(region.textContent, '', 'nothing is spoken before the debounce');
    assert.equal(timers.size, 1, 'the earlier text of the burst is dropped');
    assert.equal(timers.lastDelay, ANNOUNCE_DEBOUNCE_MS);
    assert.equal(ANNOUNCE_DEBOUNCE_MS, 600);
    timers.flush();
    assert.equal(region.textContent, 'M25, for drivers, tomorrow: Road closed near Godstone.');
  });

  it('skips a text identical to the last one announced', () => {
    const { region, timers, say } = announcer();
    say('On the map: 3 places closed.');
    timers.flush();
    region.textContent = 'marker';
    say('On the map:   3 places closed. ');
    timers.flush();
    assert.equal(region.textContent, 'marker', 'the same answer is not repeated');
    say('On the map: nothing closed.');
    timers.flush();
    assert.equal(region.textContent, 'On the map: nothing closed.');
  });

  it('ignores empty text and a page without a region', () => {
    const { region, timers, say } = announcer();
    say('   ');
    assert.equal(timers.size, 0);
    const none = createAnnouncer({ region: () => null, setTimer: timers.setTimer, clearTimer: timers.clearTimer });
    none('something');
    assert.equal(timers.size, 0);
    assert.equal(region.textContent, '');
  });

  it('no list container or summary in the page markup is a live region any more', () => {
    const files = ['../index.html', ...readdirSync(new URL('../templates/', import.meta.url)).filter((f) => f.endsWith('.html')).map((f) => `../templates/${f}`)];
    for (const f of files) {
      const html = readFileSync(new URL(f, import.meta.url), 'utf8');
      assert.doesNotMatch(html, /aria-live/, `${f} has aria-live`);
    }
    const index = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    assert.equal(index.match(/data-announce/g)?.length, 1, 'index.html has exactly one announce region');
    assert.match(index, /<p class="sr-only" role="status" data-announce><\/p>/);
    const listSrc = readFileSync(new URL('../src/ui/list.ts', import.meta.url), 'utf8');
    assert.doesNotMatch(listSrc, /setAttribute\('aria-live'/);
  });

  it('main.ts never announces from moveend or the refresh', () => {
    const src = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8');
    const block = (start) => {
      const i = src.indexOf(start);
      assert.ok(i >= 0, start);
      return src.slice(i, src.indexOf('\n}', i) + 2);
    };
    assert.doesNotMatch(block('async function refresh('), /announce/);
    const moveEnd = src.slice(src.indexOf('onMoveEnd:'), src.indexOf('onBasemap:'));
    assert.doesNotMatch(moveEnd, /announce/);
  });
});

describe('the spoken answer is the card answer', () => {
  const answer = (level, headline) => ({ level, headline, specifics: [], hidden: [], counts: {}, closedRoads: 0, beyondHorizon: false, horizonMs: null });

  it('subject, mode, moment, then the headline', () => {
    const m = { road: 'M25', whenLabel: 'tomorrow', mode: 'car', answer: answer('rijbaan', 'Closed in one direction near Godstone'), total: 3 };
    assert.equal(answerAnnouncement(m), 'M25, for drivers, tomorrow: Closed in one direction near Godstone.');
  });

  it('uses the headline the card shows, and names stale data', () => {
    const empty = { road: 'A2', whenLabel: 'now', mode: 'car', answer: answer(null, 'x'), total: 0, dataAsOf: '20:17' };
    assert.equal(cardHeadline(empty), 'Nothing listed');
    assert.equal(answerAnnouncement(empty), 'A2, for drivers, now (data as of 20:17): Nothing listed.');
    // The subject starts the sentence with a capital.
    const place = { subject: 'the Leeds area', whenLabel: 'Sat 3 Oct', mode: 'car', answer: answer('dicht', 'Road closed near Otley.'), total: 1 };
    assert.equal(answerAnnouncement(place), 'The Leeds area, for drivers, Sat 3 Oct: Road closed near Otley.');
  });

  it('is never lighter than the card: the same headline for every level', () => {
    for (const level of verdict.VERDICT_SEVERITY) {
      const m = { road: 'A1', whenLabel: 'now', mode: 'car', answer: answer(level, `${verdict.VERDICT_META[level].label} near X`), total: 1 };
      const html = answerCard.renderAnswerCard(m);
      assert.ok(html.includes(`>${esc(cardHeadline(m))}</h2>`), level);
      assert.ok(answerAnnouncement(m).endsWith(`: ${cardHeadline(m)}.`), level);
    }
  });

  it('beyond the horizon the spoken headline is the card\'s "nothing published yet"', () => {
    const m = { road: 'A1', whenLabel: 'Sat 21 Nov', mode: 'car', answer: answer('onbekend', answerMod.BEYOND_HORIZON_HEADLINE), total: 4 };
    assert.equal(answerAnnouncement(m), 'A1, for drivers, Sat 21 Nov: Nothing published for this date yet.');
  });
});

describe('list rows and the list cap', () => {
  const props = { id: 'x1', cat: 'werk', sub: 'laneClosures', sev: 2, title: 'M25 · J6 to J7', road: 'M25', roadType: 'M', start: '2026-09-28T08:00:00Z', end: '2026-09-28T18:00:00Z', src: 'National Highways', imp: 'hinder' };

  it('a row is a plain button: no aria-pressed, aria-current only on the open one', () => {
    const m = listItem.modelFromProps(props);
    const plain = listItem.renderListItem(m, NOW);
    assert.doesNotMatch(plain, /aria-pressed/);
    assert.doesNotMatch(plain, /aria-current/);
    assert.match(listItem.renderListItem(m, NOW, { selected: true }), /aria-current="true"/);
  });

  it('says under the list that it was cut off, in words', () => {
    assert.equal(uiList.capLine(800, 1234), "You're seeing the first 800 of 1,234 notices. Zoom in or search for a road to see the rest.");
    assert.equal(uiList.capLine(40, 40), '');
    assert.equal(uiList.capLine(40, undefined), '');
  });

  it('the summary sentence no longer carries the cap in a title', () => {
    const src = readFileSync(new URL('../src/ui/panel-answer.ts', import.meta.url), 'utf8');
    assert.doesNotMatch(src, /summary\.title\s*=/);
  });
});

describe('detail: "Only show the M25"', () => {
  const fakeRoot = () => ({ innerHTML: '', querySelector: () => null });
  const props = { id: 'd1', cat: 'werk', title: 'M25 J6 to J7', road: 'M25', roadType: 'M', start: '2026-09-28T08:00:00Z', end: '2026-09-28T18:00:00Z', src: 'National Highways', imp: 'rijbaan' };
  const state = (extra = {}) => ({ props, center: [-0.06, 51.25], detail: null, loading: false, error: false, mode: 'car', ...extra });
  const cb = { onBack() {}, onShare() {}, onRetry() {}, onRoad() {} };

  it('is a visible text button whose name is its text', () => {
    const root = fakeRoot();
    uiDetail.renderDetail(root, state(), NOW, cb);
    assert.match(root.innerHTML, /<button type="button" class="btn btn--secondary detail__road" data-road="M25"><span class="detail__road-badge" aria-hidden="true">/);
    assert.match(root.innerHTML, /<span>Only show the M25<\/span><\/button>/);
    assert.doesNotMatch(root.innerHTML, /class="item__badge detail__badge"/, 'the badge itself is no longer the only (mouse-only) target');
  });

  it('is left out when the app already shows only that road, or cannot enter road mode', () => {
    const inRoad = fakeRoot();
    uiDetail.renderDetail(inRoad, state({ roadMode: 'M25' }), NOW, cb);
    assert.doesNotMatch(inRoad.innerHTML, /Only show the M25/);
    const noCb = fakeRoot();
    uiDetail.renderDetail(noCb, state(), NOW, { onBack() {}, onShare() {}, onRetry() {} });
    assert.doesNotMatch(noCb.innerHTML, /Only show the M25/);
  });
});

describe('pills differ without colour', () => {
  it('"Road closed" carries a cross, the others a dot', () => {
    const dicht = verdictPill.renderVerdictPill({ level: 'dicht', label: 'Road closed' });
    assert.match(dicht, /class="vpill__icon" aria-hidden="true"><svg/);
    assert.doesNotMatch(dicht, /vpill__dot/);
    for (const level of ['rijbaan', 'hinder', 'geen', 'nvt', 'onbekend']) {
      assert.match(verdictPill.renderVerdictPill({ level, label: 'x' }), /vpill__dot/, level);
    }
  });

  it('the static explainer pill in index.html matches, under its English alias', () => {
    const index = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    assert.match(index, /vpill--closed vpill--sm"[^>]*><span class="vpill__icon" aria-hidden="true"><svg/);
    // Every alias used in the static key is styled.
    const css = readFileSync(new URL('../src/styles/components.css', import.meta.url), 'utf8');
    const aliases = new Set([...index.matchAll(/class="vpill vpill--([a-z-]+) vpill--sm"/g)].map((m) => m[1]));
    assert.equal(aliases.size, 6);
    for (const alias of aliases) assert.ok(css.includes(`.vpill--${alias} { --vpill-color: var(--v-`), alias);
  });
});

describe('topbar without counters', () => {
  it('no page or partial has the counters container', () => {
    const files = ['../index.html', '../templates/partials/header.html', ...readdirSync(new URL('../templates/', import.meta.url)).filter((f) => f.endsWith('.html')).map((f) => `../templates/${f}`)];
    for (const f of files) assert.doesNotMatch(readFileSync(new URL(f, import.meta.url), 'utf8'), /data-counters|topbar__counters/, f);
  });
});

describe('legend speaks the verdict language', () => {
  it('lists a line swatch per verdict level, worst first, with the pill labels', () => {
    const html = legend.verdictLinesHtml();
    const labels = [...html.matchAll(/legend__vline--(\w+)/g)].map((m) => m[1]);
    assert.deepEqual(labels, [...verdict.VERDICT_SEVERITY]);
    for (const level of verdict.VERDICT_SEVERITY) {
      assert.ok(html.includes(`var(${verdict.VERDICT_META[level].color})`), `${level} uses its --v-* colour`);
      assert.ok(html.includes(esc(verdict.VERDICT_META[level].label)), `${level} label`);
    }
    assert.ok(labels.includes('onbekend'));
  });

  it('no longer lists the category colours', () => {
    const src = readFileSync(new URL('../src/ui/legend.ts', import.meta.url), 'utf8');
    assert.doesNotMatch(src, /ALL_CATEGORIES/);
  });
});

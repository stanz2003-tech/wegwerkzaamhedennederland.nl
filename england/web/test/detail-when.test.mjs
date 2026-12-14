/**
 * The detail view answered for the chosen moment: status, banner, timeline marker and "What
 * happens when" all count from `at`, the route buttons sit above the background, and the kind
 * line never contradicts the banner. Plus the two England time rules: a Street Manager permit says
 * "Working hours are not published.", and a National Highways closure lists its nights with
 * "Tonight 20:00 to 06:00" first (cases from the 1 and 14 December 2026 data).
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { uiDetail } from './helpers/src.mjs';

const NOW = Date.parse('2026-12-14T10:00:00Z'); // Mon 14 Dec 10:00 GMT
const AT = Date.parse('2026-12-21T12:00:00Z'); // Mon 21 Dec 12:00
const fakeRoot = () => ({ innerHTML: '', querySelector: () => null });
const cb = { onBack() {}, onShare() {}, onRetry() {} };

// A TfL closure with a timeline: closed to cars first, then to cars and cyclists, then only to cyclists.
const props = {
  id: 'TIMS-77', cat: 'afsluiting', sub: 'roadClosed', sev: 3, title: 'Tower Bridge Road, Southwark', road: null, roadType: 'lokaal',
  start: '2026-12-10T22:00:00Z', end: '2027-01-08T16:00:00Z', src: 'Transport for London', imp: 'dicht', veh: ['car', 'bicycle'], per: true,
};
const detail = {
  id: 'TIMS-77', src: 'Transport for London', desc: 'Resurfacing.',
  tl: [
    ['2026-12-10T22:00:00Z', '2026-12-18T05:00:00Z', 'dicht', ['car']],
    ['2026-12-18T05:00:00Z', '2026-12-19T15:00:00Z', 'dicht', ['car', 'bicycle']],
    ['2026-12-19T15:00:00Z', '2027-01-08T16:00:00Z', 'dicht', ['bicycle']],
  ],
};
const state = (extra = {}) => ({ props, center: [-0.075, 51.5], detail, loading: false, error: false, mode: 'car', ...extra });

/** What a reader sees: the text without tags and attributes (a datetime="…T00:00" is fine). */
const visible = (html) => html.replace(/<[^>]*>/g, ' ');

function render(extra, now = NOW) {
  const root = fakeRoot();
  uiDetail.renderDetail(root, state(extra), now, cb);
  return root.innerHTML;
}

describe('detail at a chosen moment', () => {
  it('names the moment instead of "Active now", in the status and above the banner', () => {
    const html = render({ at: AT });
    assert.match(html, /On Mon 21 Dec at 12:00: in progress \(until the end of Fri 8 Jan 2027\)/);
    assert.doesNotMatch(html, /Active now/);
    assert.match(html, /class="vbanner__kicker">For drivers · Mon 21 Dec 12:00</);
  });

  it('marks the chosen date on the timeline, with a faint NOW tick', () => {
    const html = render({ at: AT });
    assert.match(html, /class="timeline__now timeline__chosen"[^>]*><span>21 DEC<\/span>/);
    assert.match(html, /class="timeline__tick"/);
    const now = render({ at: NOW });
    assert.match(now, /class="timeline__now"[^>]*><span>NOW<\/span>/);
    assert.doesNotMatch(now, /timeline__chosen/);
  });

  it('lists "What happens when" from the chosen stretch on, with labels from the verdict', () => {
    const html = render({ at: AT });
    assert.match(html, /<h3 class="detail__h" id="detail-phases-h">What happens when<\/h3>/);
    // On 21 Dec only cyclists are kept out: for drivers that stretch "Doesn't apply to you".
    assert.match(html, /<li class="phase is-chosen" aria-current="true"><time[^>]*>Sat 19 Dec 15:00 to Fri 8 Jan 16:00<\/time><span class="phase__what"><span class="vpill vpill--nvt/);
    assert.match(html, /chosen time/);
    assert.doesNotMatch(html, /Fri 18 Dec 05:00/, 'stretches before the chosen moment are left out');
    const early = render({ at: NOW });
    assert.match(early, /Thu 10 Dec 22:00 to Sat 19 Dec 15:00/, 'two back-to-back "Road closed" stretches are one row');
  });

  it('the route button sits above the background', () => {
    const html = render({ at: AT });
    assert.ok(html.indexOf('data-gmaps-route') > 0);
    assert.ok(html.indexOf('data-gmaps-route') < html.indexOf('What the notice says'));
    assert.ok(html.indexOf('detail-when-h') < html.indexOf('data-gmaps-route'), '"When" comes before the route');
  });

  it('a stretch that does not concern drivers says who it is for, not "Road closure"', () => {
    const html = render({ at: AT });
    assert.match(html, /<span>Closure for cyclists<\/span>/);
    const closed = render({ at: NOW });
    assert.match(closed, /<span>Road closure<\/span>/);
  });

  it('a tlTo ends the rows with "working hours not known yet"', () => {
    const html = render({ at: NOW, detail: { ...detail, tlTo: '2027-01-08T16:00:00Z' } });
    assert.match(html, /After Fri 8 Jan 16:00: working hours not known yet/);
  });

  it('never prints Dutch time words or a nl-NL date', () => {
    const html = render({ at: AT });
    assert.doesNotMatch(html, /\b(NU|okt|Wanneer|gekozen|werktijden)\b/);
  });
});

describe('a Street Manager permit (SM-AD01869351250-01, Stanford Road, 1 Dec 2026)', () => {
  const NOW_SM = Date.parse('2026-12-01T12:00:00Z');
  // As the pipeline publishes an overrunning permit: no end, impact unknown, "probable".
  const p = {
    id: 'SM-AD01869351250-01', cat: 'afsluiting', sub: 'road_closure', sev: 1, title: 'Stanford Road, Clay Coton', road: null, roadType: 'lokaal',
    gemeente: 'West Northamptonshire', woonplaats: 'Clay Coton', start: '2026-11-11T09:40:00Z', src: 'Anglian Water', imp: 'onbekend', prob: 'probable',
  };
  const d = {
    id: p.id, street: 'Stanford Road', src: 'Anglian Water', status: 'in_progress', works: 'Utility repair and maintenance works', dateOnly: 'e',
    overrun: true, due: '2026-11-28T00:00:00Z', wc: 'immediate_urgent', ha: 'West Northamptonshire Council', loc: ['verge'], ref: 'AD01869351250-01', usrn: '10601420', upd: '2026-11-19T12:56:00Z',
  };
  const html = (() => {
    const root = fakeRoot();
    uiDetail.renderDetail(root, { props: p, center: [-1.1, 52.4], detail: d, loading: false, error: false, mode: 'car' }, NOW_SM, cb);
    return root.innerHTML;
  })();

  it('says the working hours are not published', () => {
    assert.match(html, /Working hours are not published\./);
  });

  it('an overrun reads "Was due to finish on <day>. No completion notice yet.", never "Ended" or "00:00"', () => {
    assert.match(html, /Was due to finish on Fri 27 Nov\. No completion notice yet\./);
    assert.doesNotMatch(visible(html), /Ended/);
    assert.doesNotMatch(visible(html), /00:00/);
  });

  it('never says "Start not confirmed yet" on an overrunning permit, and never "Road closed" or "open"', () => {
    assert.doesNotMatch(html, /not confirmed/i);
    assert.doesNotMatch(html, /vbanner__label">Road closed/);
    assert.match(html, /vbanner__label">Impact unclear/);
  });

  it('names the due date once in the banner', () => {
    const banner = /<p class="vbanner__detail">([^]*?)<\/p>/.exec(html)?.[1] ?? '';
    assert.equal(banner.match(/was due to finish/g)?.length, 1, banner);
  });

  it('shows who does the works, the highway authority and the permit reference', () => {
    assert.match(html, /<dt>Works by<\/dt><dd>Anglian Water<\/dd>/);
    assert.match(html, /<dt>Highway authority<\/dt><dd>West Northamptonshire Council<\/dd>/);
    assert.match(html, /<dt>Work category<\/dt><dd>Urgent works<\/dd>/);
    assert.match(html, /Permit reference <span class="detail__ref-code">AD01869351250-01<\/span> \(quote it to West Northamptonshire Council\)/);
    assert.match(html, /Source: <strong>Street Manager<\/strong>/);
  });

  it('a permit that is not overrunning but unconfirmed does say so', () => {
    const root = fakeRoot();
    const planned = { ...p, imp: 'dicht', start: '2026-12-07T00:00:00Z', end: '2026-12-12T00:00:00Z' };
    uiDetail.renderDetail(root, { props: planned, center: null, detail: { ...d, overrun: undefined, due: undefined, status: 'planned' }, loading: false, error: false, mode: 'car' }, NOW_SM, cb);
    assert.match(root.innerHTML, /<dt>Certainty<\/dt>/);
    assert.match(root.innerHTML, /Starts Mon 7 Dec/);
    assert.doesNotMatch(visible(root.innerHTML), /00:00/, 'a date-only start and end print a day');
    assert.match(root.innerHTML, /end of Fri 11 Dec/);
  });
});

describe('a National Highways night closure (NH-00306067-120-A428, 14 Dec 2026)', () => {
  const p = {
    id: 'NH-00306067-120-A428', cat: 'afsluiting', sub: 'carriagewayClosures', sev: 3, title: 'A428 Crown Roundabout to Cambourne', road: 'A428', roadType: 'A',
    start: '2026-12-08T20:00:00Z', end: '2026-12-17T06:00:00Z', src: 'National Highways', imp: 'dicht', veh: ['car'], per: true,
  };
  const d = {
    id: p.id, src: 'National Highways', works: 'Construction - Bypass/New', ref: '00306067-120', dir: 'both', upd: '2026-12-01T00:00:00Z',
    periods: [
      ['2026-12-08T20:00:00Z', '2026-12-09T06:00:00Z'],
      ['2026-12-14T20:00:00Z', '2026-12-15T06:00:00Z'],
      ['2026-12-15T21:00:00Z', '2026-12-16T06:00:00Z'],
      ['2026-12-16T21:00:00Z', '2026-12-17T06:00:00Z'],
    ],
  };
  const renderNh = (now, extra = {}) => {
    const root = fakeRoot();
    uiDetail.renderDetail(root, { props: p, center: [-0.1, 52.2], detail: d, loading: false, error: false, mode: 'car', ...extra }, now, cb);
    return root.innerHTML;
  };

  it('starts with "Tonight 20:00 to 06:00", then lists the nights still to come', () => {
    const html = renderNh(NOW);
    assert.match(html, /<strong>Tonight 20:00 to 06:00<\/strong>/);
    assert.ok(html.indexOf('Tonight 20:00 to 06:00') < html.indexOf('Mon 14 Dec 20:00 to Tue 15 Dec 06:00'));
    assert.match(html, /Tue 15 Dec 21:00 to Wed 16 Dec 06:00/);
    const nights = /<ul class="detail__periods">([^]*?)<\/ul>/.exec(html)?.[1] ?? '';
    assert.equal(nights.match(/<li/g)?.length, 3);
    assert.doesNotMatch(nights, /Tue 8 Dec/, 'a night that is over is not listed');
  });

  it('without a night tonight there is no "Tonight" line', () => {
    const html = renderNh(Date.parse('2026-12-10T10:00:00Z'));
    assert.doesNotMatch(html, /Tonight/);
    assert.match(html, /Mon 14 Dec 20:00 to Tue 15 Dec 06:00/);
  });

  it('an update at midnight prints the day, never 00:00', () => {
    const html = renderNh(NOW);
    assert.match(html, /updated <time datetime="2026-12-01T00:00:00Z">Tue 1 Dec<\/time>/);
    assert.match(html, /Reference <span class="detail__ref-code">00306067-120<\/span><\/p>/);
  });
});

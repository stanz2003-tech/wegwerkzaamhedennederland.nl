/**
 * Unit tests for web/src/ui/route-card.ts (the route card's HTML, wording and Google Maps link)
 * and for the route stops in the URL (web/src/data/url-state.ts). The route: Ashford (Kent) to
 * Maidstone along the M20, positions as postcodes.io gave them on 9 Dec 2026.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { routeCard, urlState } from './helpers/src.mjs';

const { adviceLine, besideLine, renderRouteCard, routeAnnouncement, routeHeadline, routeMapsUrl, spokenDuration, tripDistance, tripDuration } = routeCard;
const { DEFAULT_URL_STATE, formatStopParam, parseStopParam, parseUrlState, serializeUrlState } = urlState;

const FROM = { name: 'Ashford, Kent', lon: 0.87109, lat: 51.14844 };
const TO = { name: 'Maidstone', lon: 0.52213, lat: 51.2727 };
const COORDS = Array.from({ length: 11 }, (_, i) => [0.87 - i * 0.035, 51.15 + i * 0.012]);
const NOW = Date.parse('2026-12-09T12:00:00Z');
const M20 = 'M20 J9 to J8 London-bound';

const answer = (level, headline = 'x') => ({
  level, headline, timePhrase: '', subline: '', specifics: [], moreCount: 0, items: [], hidden: [],
  counts: { dicht: 0, rijbaan: 0, hinder: 0, geen: 0, nvt: 0, onbekend: 0 },
  closedPlaces: 0, closedRoads: 0, beyondHorizon: false, horizonMs: null,
});

const choice = (durationS, level, avoiding = false, headline = `${M20}: road closed`) => ({
  option: { coords: COORDS, distanceM: 30_000, durationS },
  answer: answer(level, headline),
  avoiding,
  blocked: level === 'dicht' || level === 'rijbaan',
  via: avoiding ? [[0.7, 51.2]] : [],
});

const ready = (over = {}) => ({
  status: 'ready', from: FROM, to: TO, mode: 'car', questionWhen: 'now', departAt: NOW,
  choices: [choice(1620, 'dicht'), choice(1980, 'hinder', true, 'Open, delays possible')],
  selected: 1, recommended: 1, noClearRoute: false, beside: { count: 0, closures: [] }, updating: false, ...over,
});

describe('route card wording', () => {
  it('gives trip time and distance as the style guide writes them: hr and min, miles', () => {
    assert.equal(tripDuration(2520), '42 min');
    assert.equal(tripDuration(6420), '1 hr 47 min');
    assert.equal(tripDuration(7200), '2 hr');
    assert.equal(tripDuration(10), '1 min', 'never "less than 1 min" for a trip');
    assert.equal(tripDistance(30_000), '19 miles');
    assert.equal(tripDistance(8_400), '5.2 miles');
    assert.equal(tripDistance(150), '160 yards');
    assert.equal(spokenDuration(6420), '1 hour 47 minutes');
    assert.equal(spokenDuration(3600), '1 hour');
  });

  it('never says "no disruption" when nothing was judged: an empty route says nothing is reported', () => {
    assert.equal(routeHeadline(answer(null)), 'No roadworks reported on your route');
    assert.equal(routeHeadline(answer('geen')), 'No disruption on your route');
    assert.equal(routeHeadline(answer('dicht', 'M20 closed')), 'M20 closed');
  });

  it('explains why the slower route is recommended', () => {
    assert.match(adviceLine(ready()), /fastest route has a closure.*\(\+6 min\)\.$/);
    assert.equal(adviceLine(ready({ recommended: 0, selected: 0 })), '');
    assert.match(adviceLine(ready({ noClearRoute: true })), /no route without a closure/);
  });

  it('shows the chosen route, every option, miles and the arrival time', () => {
    const html = renderRouteCard(ready());
    assert.match(html, /Open, delays possible/);
    assert.match(html, /Can I get from <span class="route-card__stop">Ashford, Kent<\/span>.*Maidstone<\/span> now\?/);
    assert.match(html, /data-route-opt="0"/);
    assert.match(html, /data-route-opt="1" aria-pressed="true"/);
    assert.match(html, /Around the closure · recommended/);
    assert.match(html, /\+6 min/);
    assert.match(html, /19 miles/);
    assert.match(html, /leave 12:00, arrive about 12:33/, 'Europe/London: 12:00 UTC is 12:00 in December');
    assert.match(html, /openstreetmap\.org\/fixthemap/);
  });

  it('offers no vehicle choice and names no vehicle: routes are planned for a car', () => {
    const html = renderRouteCard(ready());
    assert.doesNotMatch(html, /\b(lorr|bicycl|cyclist|for cars)/i);
    assert.doesNotMatch(renderRouteCard({ status: 'loading', from: FROM, to: TO, mode: 'car' }), /\bfor cars\b/);
  });

  it('escapes the stop names (they come from the URL)', () => {
    const html = renderRouteCard(ready({ to: { ...TO, name: '<img src=x onerror=alert(1)>' } }));
    assert.equal(html.includes('<img'), false);
    assert.match(html, /&lt;img/);
  });

  it('has a loading and an error state with retry', () => {
    assert.match(renderRouteCard({ status: 'loading', from: FROM, to: TO, mode: 'car' }), /Working out the route/);
    const err = renderRouteCard({ status: 'error', from: FROM, to: TO, mode: 'car', message: 'No route found between these places.' });
    assert.match(err, /data-route-retry/);
    assert.match(err, /Try again/);
    assert.match(err, /class="answer answer--onbekend route-card"/, 'the grey card of an unknown verdict');
  });

  it('names a closure beside the route instead of only counting it', () => {
    assert.equal(besideLine({ count: 0, closures: [] }), '');
    const line = besideLine({ count: 3, closures: ['M20 J8 to J9 coastbound'] });
    assert.match(line, /3 notices lie beside your route/);
    assert.match(line, /don&#39;t count|don't count/);
    assert.match(line, /Closed among them: M20 J8 to J9 coastbound\./);
    assert.match(besideLine({ count: 1, closures: [] }), /1 notice lies beside your route .* doesn(&#39;|')t count\./);
  });

  it('speaks the verdict and the travel time', () => {
    assert.equal(routeAnnouncement(ready()), 'Route to Maidstone: Open, delays possible. 33 minutes.');
    assert.equal(routeAnnouncement({ status: 'loading', from: FROM, to: TO, mode: 'car' }), 'Working out the route to Maidstone.');
  });
});

describe('routeMapsUrl', () => {
  it('sends the fastest route without via points, so Google weighs its own traffic', () => {
    const url = routeMapsUrl(FROM, TO, [], 'car');
    assert.equal(url, 'https://www.google.com/maps/dir/?api=1&origin=51.14844,0.87109&destination=51.27270,0.52213&travelmode=driving');
  });

  it('sends another route with its via points, lat first', () => {
    const url = routeMapsUrl(FROM, TO, [[0.7, 51.2], [0.6, 51.25]], 'car');
    assert.match(url, /&waypoints=51\.20000,0\.70000%7C51\.25000,0\.60000&travelmode=driving$/);
  });

  it('the card links the chosen route with its via points', () => {
    assert.match(renderRouteCard(ready()), /waypoints=51\.20000,0\.70000/);
    assert.equal(renderRouteCard(ready({ selected: 0 })).includes('waypoints='), false);
  });
});

describe('route stops in the URL', () => {
  it('round-trips both stops, names with commas included', () => {
    const route = { from: FROM, to: { ...TO, name: 'ME14 1XQ, Maidstone' } };
    const qs = serializeUrlState({ ...DEFAULT_URL_STATE, route });
    assert.match(qs, /from=0\.87109,51\.14844,Ashford/);
    assert.deepEqual(parseUrlState(`?${qs}`).route, route);
  });

  it('a route wins over road and place', () => {
    const s = parseUrlState('?road=m20&place=ashford-kent&from=0.87,51.14,A&to=0.52,51.27,B');
    assert.equal(s.road, null);
    assert.equal(s.place, null);
    assert.equal(s.route?.to.name, 'B');
    assert.equal(serializeUrlState({ ...s, road: 'M20' }).includes('road='), false);
    assert.equal(parseUrlState('?q=m2&from=0.87,51.14,A&to=0.52,51.27,B').query, '');
  });

  it('rejects malformed stops and stops far outside England', () => {
    assert.equal(parseStopParam('abc'), null);
    assert.equal(parseStopParam('0,0,Null Island'), null);
    assert.equal(parseStopParam('4.97,51.77,Almkerk'), null, 'the Netherlands');
    assert.equal(parseStopParam('0.87;51.14'), null);
    assert.equal(parseUrlState('?from=0.87,51.14,A').route, null);
  });

  it('names a stop without a name by its coordinates, and trims a long one', () => {
    assert.equal(parseStopParam('0.87,51.14')?.name, '51.1400, 0.8700');
    assert.equal(parseStopParam(`0.87,51.14,${'x'.repeat(500)}`)?.name.length, 80);
  });

  it('keeps place and address names, drops what a forged link could use to write a message', () => {
    assert.equal(parseStopParam("-2.75,52.70,King's Lynn")?.name, "King's Lynn");
    assert.equal(parseStopParam('0.52,51.27,ME14 1XQ, Maidstone')?.name, 'ME14 1XQ, Maidstone');
    assert.equal(parseStopParam('0.52,51.27,Call now: https://x.example <b>!</b>')?.name, 'Call now https//x.example b/b');
    assert.equal(formatStopParam(FROM), '0.87109,51.14844,Ashford, Kent');
  });
});

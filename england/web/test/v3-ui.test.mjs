/**
 * UI helpers that can run without a browser: the URL state (`v`, `road`, `t=<datetime-local>`
 * in Europe/London), the Google Maps diversion URL, the verdict-first list row markup, the road
 * parsing of search results, the verdict map colours vs. tokens.css, and the diversion layers.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { categories, listItem, mapLayers, uiDetail, uiSearch, urlState } from './helpers/src.mjs';

const { parseUrlState, serializeUrlState, parseLocalDateTime, formatLocalDateTime, normalizeRoadParam } = urlState;
const { detourMapsUrl, waypointIndices, GMAPS_DETOUR_NOTE } = uiDetail;
const { renderListItem, modelFromProps, sectionOf } = listItem;
const { roadFromName } = uiSearch;
const { VERDICT_HEX, DETOUR_HEX } = categories;
const { LAYERS, overlayLayers, detourCollection, verdictScale } = mapLayers;

const NOW = Date.parse('2026-09-09T12:00:00Z');

describe('url state v3', () => {
  it('reads the vehicle mode and the road, defaults to car / no road', () => {
    assert.equal(parseUrlState('?v=bicycle&road=m25').mode, 'bicycle');
    assert.equal(parseUrlState('?v=bicycle&road=m25').road, 'M25');
    assert.equal(parseUrlState('?road=M%2025').road, 'M25');
    assert.equal(parseUrlState('?v=boat&road=breda').mode, 'car');
    assert.equal(parseUrlState('?v=boat&road=breda').road, null);
  });

  it('t= is either a window or an exact Europe/London moment', () => {
    const w = parseUrlState('?t=weekend');
    assert.equal(w.time, 'weekend');
    assert.equal(w.moment, null);
    const m = parseUrlState('?t=2026-07-20T14:00');
    assert.equal(m.time, 'now');
    assert.equal(m.moment, Date.parse('2026-07-20T13:00:00Z'), '14:00 BST = 13:00Z');
    assert.equal(parseUrlState('?t=2026-12-20T14:00').moment, Date.parse('2026-12-20T14:00:00Z'), '14:00 GMT = 14:00Z');
    assert.equal(parseUrlState('?t=2026-13-40T99:00').moment, null);
    assert.equal(parseUrlState('?t=tomorrow').time, 'tomorrow');
  });

  it('round-trips mode, road and moment; omits the defaults', () => {
    const s = parseUrlState('?v=lorry&road=a14&t=2026-09-20T14:00&cat=werk');
    assert.equal(serializeUrlState(s), 'cat=werk&t=2026-09-20T14:00&v=lorry&road=a14');
    assert.equal(serializeUrlState(parseUrlState('')), '');
    assert.equal(formatLocalDateTime(parseLocalDateTime('2026-01-05T08:05')), '2026-01-05T08:05');
    assert.equal(normalizeRoadParam(' a014 '), 'A14');
  });
});

describe('Google Maps diversion link', () => {
  const coords = [[5.0, 52.0], [5.1, 52.1], [5.2, 52.2], [5.3, 52.3], [5.4, 52.4], [5.5, 52.5], [5.6, 52.6]];

  it('uses first/last as origin/destination and at most three evenly spaced waypoints', () => {
    const url = detourMapsUrl(coords);
    assert.ok(url.startsWith('https://www.google.com/maps/dir/?api=1&origin=52.00000,5.00000&destination=52.60000,5.60000&waypoints='));
    assert.ok(url.endsWith('&travelmode=driving'));
    const wp = /waypoints=([^&]+)/.exec(url)[1];
    assert.equal(wp.split('%7C').length, 3);
    assert.equal(wp.includes('|'), false, 'the separator is encoded');
    assert.equal(wp, '52.20000,5.20000%7C52.30000,5.30000%7C52.50000,5.50000');
  });

  it('a two-point detour has no waypoints; a single point is no route', () => {
    assert.equal(detourMapsUrl([[5, 52], [6, 53]]).includes('waypoints'), false);
    assert.equal(detourMapsUrl([[5, 52]]), null);
    assert.deepEqual(waypointIndices(2), []);
    assert.deepEqual(waypointIndices(4), [1, 2]);
    assert.deepEqual(waypointIndices(12), [3, 6, 8]);
  });

  it('carries no departure time and says so honestly', () => {
    assert.equal(detourMapsUrl(coords).includes('departure'), false);
    assert.match(GMAPS_DETOUR_NOTE, /Google Maps doesn't know the diversion itself/);
  });
});

describe('verdict-first list row', () => {
  const props = {
    id: 'x1', cat: 'werk', sub: 'laneClosures', sev: 2, title: 'M25 · J6 to J7', road: 'M25', roadType: 'M',
    woonplaats: 'Godstone', start: '2026-09-09T10:00:00Z', end: '2026-09-09T18:00:00Z', src: 'National Highways', imp: 'hinder', lc: 1, spd: 40,
  };

  it('puts the verdict pill before the title and marks the row with the level', () => {
    const html = renderListItem(modelFromProps(props), NOW);
    assert.ok(html.indexOf('vpill--hinder') < html.indexOf('item__title'), 'pill first');
    assert.ok(html.includes('data-verdict="hinder"'));
    assert.ok(html.includes('Open, delays possible'));
    assert.ok(html.includes('1 lane closed · 40mph speed limit'));
    assert.ok(html.includes('J6 to J7 · Godstone'), 'section without the road prefix');
    assert.ok(html.includes('until Wed 9 Sep 19:00'), 'when line in clock time (BST), without "Active now"');
    assert.ok(html.includes('data-road="M25"'), 'badge is a road-mode target');
    assert.equal(html.includes('National Highways'), false, 'the source is in the detail only');
    // A sub type that repeats the effect (lane closures) is left out, as on the detail's kind line.
    assert.ok(html.includes('<span class="sr-only">Roadworks</span>'), 'category named for screen readers');
  });

  it('a cycle path closure does not apply to drivers', () => {
    const cycle = modelFromProps({ ...props, imp: 'dicht', veh: ['bicycle', 'moped'], road: undefined, roadType: 'lokaal', title: 'Cycle path closed, Otley' });
    const html = renderListItem(cycle, NOW, { mode: 'car' });
    assert.ok(html.includes('data-verdict="nvt"'));
    assert.ok(html.includes('Doesn&#39;t apply to you'));
    assert.ok(html.includes('cyclists only'));
  });

  it('renders as a link on the generated pages and reads a v2 feature as onbekend', () => {
    const html = renderListItem(modelFromProps({ ...props, imp: undefined }), NOW, { href: '/?id=x1' });
    assert.ok(html.startsWith('<a class="item"'));
    assert.ok(html.includes('Impact unclear'));
    assert.equal(sectionOf({ title: 'Loose', road: null }), 'Loose');
  });
});

describe('search: road numbers in place names', () => {
  it('finds the road number in typical names', () => {
    assert.equal(roadFromName('M25, Godstone'), 'M25');
    assert.equal(roadFromName('A1(M) Junction 6'), 'A1(M)');
    assert.equal(roadFromName('A 14, Cambridge'), 'A14');
    assert.equal(roadFromName('High Street, Otley'), null);
    assert.equal(roadFromName('Leeds'), null);
  });
});

describe('map colours by verdict', () => {
  const CSS = readFileSync(new URL('../src/styles/tokens.css', import.meta.url), 'utf8');
  const tokens = (name) => [...CSS.matchAll(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`, 'g'))].map((m) => m[1].toLowerCase());

  it('VERDICT_HEX mirrors the --v-* tokens (light, then dark twice)', () => {
    for (const level of ['dicht', 'rijbaan', 'hinder', 'geen', 'nvt', 'onbekend']) {
      const found = tokens(`--v-${level}`);
      assert.equal(found.length, 3, `${level} has a light and two dark declarations`);
      assert.equal(found[0], VERDICT_HEX.light[level], `${level} light`);
      assert.equal(found[1], VERDICT_HEX.dark[level], `${level} dark`);
      assert.equal(found[2], VERDICT_HEX.dark[level], `${level} dark fallback`);
    }
    const detour = tokens('--detour');
    assert.deepEqual(detour, [DETOUR_HEX.light, DETOUR_HEX.dark, DETOUR_HEX.dark]);
  });

  it('the overlay has the detour layers and colours lines by the v property', () => {
    const layers = overlayLayers({ theme: 'light', labelFont: ['Noto Sans Regular'], cluster: true });
    const byId = new Map(layers.map((l) => [l.id, l]));
    assert.ok(byId.has(LAYERS.detour));
    assert.ok(byId.has(LAYERS.detourLabel));
    assert.equal(byId.get(LAYERS.detour).source, 'ww-detour');
    assert.equal(JSON.stringify(byId.get(LAYERS.line).paint['line-color']).includes('"v"'), true, 'line colour reads the verdict');
    // England has no queue category: every closed line gets the white dash.
    assert.deepEqual(byId.get(LAYERS.dash).filter, ['==', ['coalesce', ['get', 'v'], 'onbekend'], 'dicht']);
    assert.equal(verdictScale[0], 'match');
  });

  it('detourCollection builds one LineString or nothing', () => {
    assert.equal(detourCollection(null).features.length, 0);
    assert.equal(detourCollection([[5, 52]]).features.length, 0);
    const fc = detourCollection([[5, 52], [5.1, 52.1]]);
    assert.equal(fc.features[0].geometry.type, 'LineString');
    assert.equal(fc.features[0].geometry.coordinates.length, 2);
  });
});

describe('list row times from the chosen moment or day', () => {
  const night = {
    id: 'n1', cat: 'afsluiting', sub: 'carriagewayClosures', sev: 3, title: 'A14 · J31 to J33', road: 'A14', roadType: 'A',
    start: '2026-09-29T18:00:00Z', end: '2026-10-01T03:00:00Z', src: 'National Highways', imp: 'rijbaan', per: true,
  };
  const tl = [
    ['2026-09-29T18:00:00Z', '2026-09-30T03:00:00Z', 'rijbaan'],
    ['2026-09-30T18:00:00Z', '2026-10-01T03:00:00Z', 'rijbaan'],
  ];
  const TODAY = Date.parse('2026-09-28T10:00:00Z');

  it('with Wed 30 picked, the row shows that day\'s stretches instead of "2 days left"', () => {
    const wed = { from: Date.parse('2026-09-29T23:00:00Z'), to: Date.parse('2026-09-30T22:59:59Z') };
    const html = renderListItem(modelFromProps(night), TODAY, { window: wed, tl });
    assert.ok(html.includes('until Wed 30 Sep 04:00, Wed 30 Sep 19:00–04:00'), html);
    assert.doesNotMatch(html, /days? left/);
  });

  it('at a chosen moment, until when what applies then lasts', () => {
    const html = renderListItem(modelFromProps(night), TODAY, { at: Date.parse('2026-09-29T20:00:00Z'), tl });
    assert.ok(html.includes('until Wed 30 Sep 04:00'));
    const between = renderListItem(modelFromProps(night), TODAY, { at: Date.parse('2026-09-30T10:00:00Z'), tl });
    assert.ok(between.includes('starts Wed 30 Sep 19:00'));
  });

  it('a caller-worded when text wins', () => {
    assert.ok(renderListItem(modelFromProps(night), TODAY, { whenText: 'all day' }).includes('>all day<'));
  });

  it('a cycle-path closure says who it is for, not "Carriageway closed", next to "Doesn\'t apply to you"', () => {
    const cycle = modelFromProps({ ...night, veh: ['bicycle'], imp: 'dicht', road: undefined, title: 'Cycle path, Otley' });
    const html = renderListItem(cycle, TODAY, { mode: 'car' });
    assert.ok(html.includes('Doesn&#39;t apply to you'));
    assert.ok(html.includes('cyclists only'));
    assert.doesNotMatch(html, /Carriageway closed/);
    // The category is named for screen readers next to its icon (the two-line row).
    assert.ok(html.includes('<span class="sr-only">Road closure</span>'));
  });
});

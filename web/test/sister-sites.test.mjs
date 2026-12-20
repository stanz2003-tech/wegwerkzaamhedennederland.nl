/**
 * The three roadworks sites link to each other (Stan, 2026-12-20: "ja bouw de link, doe dat ook met
 * de engelse site"). On 20 Dec the first Search Console reports of wegwerkzaamhedenbelgie.be (0 of
 * 172 pages indexed) and roadworksengland.co.uk (0 of 1,020) came in, and no page of this site, the
 * one Google already trusts, linked to either. The footer of every page and of the map now does, and
 * the map shows a "Nu ook beschikbaar" pin over Belgium and England once you zoom out.
 *
 * stroomprijzenperuur.nl stays out (other-sites.test.mjs): that is a different subject, these are
 * the same site for another country.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { sisterSites } from './helpers/src.mjs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const root = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

const NL = 'https://www.wegwerkzaamhedennederland.nl/';
const BE = 'https://www.wegwerkzaamhedenbelgie.be/';
const EN = 'https://www.roadworksengland.co.uk/';

describe('footer links between the three sites', () => {
  const cases = [
    ['web/templates/partials/footer.html', [BE, EN]],
    ['web/index.html', [BE, EN]],
    ['belgie/web/templates/partials/footer.html', [NL, EN]],
    ['belgie/web/index.html', [NL, EN]],
    ['england/web/templates/partials/footer.html', [NL, BE]],
    ['england/web/index.html', [NL, BE]],
  ];
  for (const [file, targets] of cases) {
    it(`${file} links to the other two sites inside its footer`, () => {
      const html = root(file);
      const footer = html.slice(html.indexOf('<footer'), html.indexOf('</footer>'));
      assert.ok(footer.length > 0, 'footer found');
      for (const url of targets) assert.match(footer, new RegExp(`href="${url.replace(/[./]/g, '\\$&')}"`), url);
      assert.doesNotMatch(footer, /rel="[^"]*nofollow/, 'plain links, so they pass on trust');
    });
  }
});

describe('map pins for Belgium and England', () => {
  it('names both sites with their home page', () => {
    const urls = sisterSites.SISTER_SITES.map((s) => s.url).sort();
    assert.deepEqual(urls, [BE, EN].sort());
  });

  it('puts each pin inside the map bounds, in its own country', () => {
    const be = sisterSites.SISTER_SITES.find((s) => s.url === BE);
    const en = sisterSites.SISTER_SITES.find((s) => s.url === EN);
    // Flanders, south of the Dutch border; England, west of the North Sea.
    assert.ok(be.lngLat[1] < 51.3 && be.lngLat[1] > 50.7 && be.lngLat[0] > 3 && be.lngLat[0] < 5.8);
    assert.ok(en.lngLat[0] < 1.7 && en.lngLat[0] > -2 && en.lngLat[1] > 50.5 && en.lngLat[1] < 53.5);
  });

  it('shows the pins only when zoomed out past the opening view', () => {
    assert.equal(sisterSites.sisterPinsVisible(6), true);
    assert.equal(sisterSites.sisterPinsVisible(sisterSites.SISTER_MAX_ZOOM), true);
    assert.equal(sisterSites.sisterPinsVisible(7.2), false, 'NL_ZOOM, the desktop opening view');
    assert.equal(sisterSites.sisterPinsVisible(12), false);
  });

  it('says "Nu ook beschikbaar" on every pin', () => {
    for (const s of sisterSites.SISTER_SITES) assert.match(sisterSites.sisterPinLabel(s), /^Nu ook beschikbaar/);
  });

  it('the map adds the pins', () => {
    assert.match(read('../src/map/map.ts'), /addSisterPins\(map, Marker\)/);
  });

  it('the camera can pan far enough west to bring England out from under the desktop panel', () => {
    // 20 Dec 2026: with the west bound at -2° the England pin always sat under the panel.
    const west = Number(/const MAX_BOUNDS[^=]*=\s*\[\s*\[(-?[\d.]+),/.exec(read('../src/map/map.ts'))?.[1]);
    assert.ok(west <= -5, `west bound ${west}`);
  });
});

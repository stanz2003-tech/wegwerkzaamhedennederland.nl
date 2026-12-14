/**
 * Titles and descriptions of the generated pages: short (Google cuts a title at ~60 characters),
 * unique (Search Console groups duplicates), with the answer and the moment of the data in the
 * description; the share image; robots.txt. On the Dutch sister site the short titles of
 * 20 Oct 2026 lifted the click-through rate of road pages.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { pageContext } from '../scripts/lib/pages.mjs';
import { MAP_STATE_DISALLOW, buildRobots } from '../scripts/lib/sitemap.mjs';
import {
  DESCRIPTION_MAX, TITLE_MAX, areaTitle, fitTitle, placeDescription, placeTitle, roadDescription, roadTitle, todayLabel, weekendLabel,
} from '../scripts/lib/text.mjs';
import { model, render, snapshotModel } from './helpers/gen.mjs';

const snap = (extra = {}) => ({ count: 4, asOf: 'Wed 9 Sep 13:00', headline: 'Closed in one direction', todayAnswer: 'Yes, the M25 is closed in one direction between J1a and J2 today.', authorities: [], ...extra });

describe('road titles and descriptions', () => {
  it('put the road number first, fit 60 characters and carry no site name', () => {
    assert.equal(roadTitle('M25'), 'M25 closures tonight and this weekend');
    assert.ok(roadTitle('A1(M)').length <= TITLE_MAX);
    assert.doesNotMatch(roadTitle('M6'), /Roadworks England/);
  });

  it("give today's answer and the count, whole, without a cut-off sentence", () => {
    const d = roadDescription('M25', snap());
    assert.match(d, /^Yes, the M25 is closed in one direction between J1a and J2 today\. 4 closures and roadworks on the M25 now or in the next 30 days\./);
    assert.ok(d.length <= DESCRIPTION_MAX && !d.endsWith('…'), d);
  });

  it('say once, in words, that nothing is listed: no "0 closures"', () => {
    const d = roadDescription('M1', snap({ count: 0, todayAnswer: 'No, nothing is listed that closes the M1 today.', headline: 'Nothing listed' }));
    assert.match(d, /^No closure or roadworks on the M1 is listed for now or the next 30 days\./);
    assert.doesNotMatch(d, /\b0 closures/);
    assert.ok(!d.endsWith('…'), d);
  });

  it('without data, ask the question and say what the page has, different per road', () => {
    assert.match(roadDescription('M6', null), /^Is the M6 closed\? /);
    assert.notEqual(roadDescription('M6', null), roadDescription('M5', null));
  });
});

describe('area and place titles', () => {
  it('fit 60 characters', () => {
    assert.equal(areaTitle('Kent'), 'Road closures in Kent today: map and list');
    assert.ok(areaTitle('Bournemouth, Christchurch and Poole').length <= TITLE_MAX);
    assert.equal(placeTitle('Maidstone', 'Kent'), 'Roadworks and road closures in Maidstone today');
  });

  it('name the area when another place has the same name (Acton in Ealing, Cheshire East, Suffolk)', () => {
    const titles = ['Ealing', 'Cheshire East', 'Suffolk'].map((a) => placeTitle('Acton', a, true));
    assert.equal(new Set(titles).size, 3, titles.join(' / '));
    for (const t of titles) assert.ok(t.length <= TITLE_MAX && /Acton, /.test(t), t);
  });

  it('a place description says once that nothing is listed: no "0 closures"', () => {
    const d = placeDescription({ name: 'Ware', areaName: 'Hertfordshire', kind: 'woonplaats', snap: snap({ count: 0, headline: 'Nothing listed' }), minorCount: 0 });
    assert.match(d, /^No closure or roadworks with traffic management is listed in Ware, Hertfordshire/);
    assert.doesNotMatch(d, /\b0 closures|Nothing listed\./);
  });
});

describe('fitTitle', () => {
  it('takes the first variant that fits and cuts only the last one, at a word', () => {
    assert.equal(fitTitle('x'.repeat(61), 'short'), 'short');
    const cut = fitTitle('word '.repeat(20));
    assert.ok(cut.length <= TITLE_MAX && cut.endsWith('…'), cut);
  });
});

describe('date labels for /today/ and /this-weekend/', () => {
  it('name the build day', () => {
    assert.equal(todayLabel(Date.parse('2026-12-09T12:00:00Z')), 'Wed 9 Dec');
  });

  it('name the weekend of the /this-weekend/ list, short enough for a title', () => {
    assert.equal(weekendLabel(Date.parse('2026-12-09T12:00:00Z')), '11–14 Dec', 'a Wednesday: the coming weekend');
    assert.equal(weekendLabel(Date.parse('2026-12-12T12:00:00Z')), '11–14 Dec', 'a Saturday: the weekend you are in');
    assert.equal(weekendLabel(Date.parse('2026-12-14T03:00:00Z')), '11–14 Dec', 'Monday before 06:00: still that weekend');
    assert.equal(weekendLabel(Date.parse('2026-10-28T12:00:00Z')), '30 Oct–2 Nov', 'across a month (and the clocks going back)');
  });
});

for (const [label, build] of [['without data', async () => model()], ['with the fixture data', () => snapshotModel()]]) {
  describe(`every generated page, ${label}`, async () => {
    const m = await build();
    const contexts = m.pages.map((p) => [p, pageContext(p, m)]);

    it('has a unique title', () => {
      const seen = new Map();
      for (const [p, c] of contexts) {
        assert.ok(!seen.has(c.title), `${p.path} and ${seen.get(c.title)} share "${c.title}"`);
        seen.set(c.title, p.path);
      }
    });

    it('fits 60 characters; generated pages carry no site name and a whole description', () => {
      for (const [p, c] of contexts) {
        assert.ok(c.title.length <= TITLE_MAX, `${p.path}: ${c.title}`);
        assert.ok(c.description.length <= DESCRIPTION_MAX, `${p.path}: ${c.description.length} characters`);
        if (p.type === 'static') continue;
        assert.doesNotMatch(c.title, /\| Roadworks England$/, p.path);
        assert.ok(!c.description.endsWith('…'), `${p.path}: description cut off: ${c.description}`);
      }
    });
  });
}

describe('share image', () => {
  const png = readFileSync(new URL('../public/og-image.png', import.meta.url));
  const m = model();

  it('is a 1200×630 PNG configured in site.config.json', () => {
    assert.equal(png.toString('ascii', 1, 4), 'PNG');
    assert.deepEqual({ width: png.readUInt32BE(16), height: png.readUInt32BE(20) }, { width: 1200, height: 630 });
    assert.equal(m.site.ogImage, '/og-image.png');
  });

  it('is in every page head with its size and alt text', () => {
    const html = render(m, '/road/m25/');
    assert.match(html, /<meta property="og:image" content="https:\/\/www\.roadworksengland\.co\.uk\/og-image\.png">/);
    assert.match(html, /<meta property="og:image:width" content="1200">/);
    assert.match(html, /<meta property="og:image:height" content="630">/);
    assert.match(html, /<meta property="og:image:alt" content="[^"]+">/);
    assert.match(html, /<meta name="twitter:card" content="summary_large_image">/);
  });
});

describe('robots.txt', () => {
  it('keeps crawlers off the map deep links (?id=, ?c=, ?b=)', () => {
    const robots = buildRobots({ siteUrl: 'https://www.roadworksengland.co.uk', disallow: MAP_STATE_DISALLOW });
    for (const rule of ['Disallow: /*?id=', 'Disallow: /*?c=', 'Disallow: /*?b=']) assert.ok(robots.split('\n').includes(rule), rule);
    assert.match(robots, /^Sitemap: https:\/\/www\.roadworksengland\.co\.uk\/sitemap\.xml$/m);
  });

  // Search Console on the Dutch site, 9 Nov 2026: "Indexed, though blocked by robots.txt". Every
  // blocked link is a URL Google may list without reading it; the map takes its state after `#`.
  it('no generated page links to a map URL that robots.txt blocks', async () => {
    const m = await snapshotModel();
    for (const path of ['/road/m25/', '/area/kent/', '/roadworks/maidstone/', '/region/london/', '/street/leeds/kirkstall-road/', '/road-closures/', '/this-weekend/']) {
      assert.doesNotMatch(render(m, path), /href="\/\?(?:id|c|b)=/, path);
    }
    assert.match(render(m, '/road/m25/'), /id="entity-map-link" href="\/#road=m25"/, 'road mode on the big map, after #');
  });
});

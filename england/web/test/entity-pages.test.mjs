/**
 * Unit tests for the entity-page manifest (web/src/data/entity-pages.ts): which road, place and
 * area pages exist. Place names repeat across England (pipeline/static/places.json has Ashford in
 * Surrey, Kent and Devon, 9 Dec 2026), so a name alone never picks one of them.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { entityPages } from './helpers/src.mjs';

const { entityPagesFrom, loadEntityPages } = entityPages;

const MANIFEST = {
  v: 1,
  roads: ['m25', 'a1-m', 'a14'],
  places: [
    { slug: 'shrewsbury', name: 'Shrewsbury', area: 'Shropshire' },
    { slug: 'ashford', name: 'Ashford', area: 'Surrey' },
    { slug: 'ashford-kent', name: 'Ashford', area: 'Kent' },
    { slug: 'ashford-devon', name: 'Ashford', area: 'Devon' },
    { slug: 'kings-lynn', name: "King's Lynn", area: 'Norfolk' },
  ],
  areas: [
    { slug: 'kent', name: 'Kent', region: 'South East' },
    { slug: 'county-durham', name: 'County Durham' },
    { slug: 'westminster', name: 'Westminster', region: 'London' },
  ],
};
const PAGES = entityPagesFrom(MANIFEST);

describe('entity-page manifest', () => {
  it('validates the shape and answers road, area and place lookups after normalizeText', () => {
    assert.equal(entityPagesFrom(null), null);
    assert.equal(entityPagesFrom({ v: 2, roads: [], places: [], areas: [] }), null);
    assert.equal(entityPagesFrom({ v: 1, roads: [] }), null);
    assert.equal(PAGES.hasRoadPage('m25'), true);
    assert.equal(PAGES.hasRoadPage('a1-m'), true, 'A1(M) has its own page');
    assert.equal(PAGES.hasRoadPage('m99'), false);
    assert.equal(PAGES.findGemeente('WESTMINSTER')?.slug, 'westminster');
    assert.equal(PAGES.findGemeente('Kent')?.region, 'South East');
    assert.equal(PAGES.gemeenteBySlug('county-durham')?.region, null);
    assert.equal(PAGES.findWoonplaats('shrewsbury')?.slug, 'shrewsbury');
    assert.equal(PAGES.findWoonplaats('Kings Lynn')?.slug, 'kings-lynn');
    assert.equal(PAGES.woonplaatsBySlug('shrewsbury')?.gemeente, 'Shropshire');
    assert.equal(PAGES.gemeenteBySlug('nowhere'), null);
  });

  it('the Dutch manifest keys are not read (a stale deploy hides the links instead of guessing)', () => {
    assert.equal(entityPagesFrom({ v: 1, roads: [], woonplaatsen: [], gemeenten: [] }), null);
  });

  it('keeps places of the same name in different areas apart: Ashford needs its area', () => {
    assert.equal(PAGES.isAmbiguousWoonplaats('Ashford'), true);
    assert.equal(PAGES.isAmbiguousWoonplaats('Shrewsbury'), false);
    assert.equal(PAGES.findWoonplaats('Ashford'), null, 'no guess without the area');
    assert.equal(PAGES.findWoonplaats('Ashford', 'Kent')?.slug, 'ashford-kent');
    assert.equal(PAGES.findWoonplaats('Ashford', 'surrey')?.slug, 'ashford');
    assert.equal(PAGES.findWoonplaats('Ashford', 'Devon')?.slug, 'ashford-devon');
    assert.equal(PAGES.findWoonplaats('Ashford', 'Norfolk'), null);
    assert.equal(PAGES.woonplaatsBySlug('ashford')?.gemeente, 'Surrey');
  });

  it('skips malformed entries instead of failing the whole manifest', () => {
    const pages = entityPagesFrom({ v: 1, roads: ['m6', 3, ''], places: [{ slug: 'x' }, { slug: 'hexham', name: 'Hexham' }], areas: [null] });
    assert.equal(pages.hasRoadPage('m6'), true);
    assert.equal(pages.findWoonplaats('Hexham')?.gemeente, null);
  });

  it('lists every valid place and area page, for the search box (added 9 Dec 2026)', () => {
    assert.deepEqual(PAGES.allPlaces().map((w) => w.slug), ['shrewsbury', 'ashford', 'ashford-kent', 'ashford-devon', 'kings-lynn']);
    assert.deepEqual(PAGES.allPlaces()[2], { slug: 'ashford-kent', name: 'Ashford', gemeente: 'Kent' });
    assert.deepEqual(PAGES.allAreas().map((g) => [g.slug, g.region]), [['kent', 'South East'], ['county-durham', null], ['westminster', 'London']]);
    const broken = entityPagesFrom({ v: 1, roads: [], places: [{ slug: 'x' }, { slug: 'hexham', name: 'Hexham' }], areas: [null] });
    assert.deepEqual(broken.allPlaces().map((w) => w.slug), ['hexham'], 'an entry without a name is left out');
    assert.deepEqual(broken.allAreas(), []);
  });

  it('a manifest that fails to load resolves to null: links are hidden, never broken', async () => {
    const failing = async () => ({ ok: false, status: 404, json: async () => ({}) });
    const warn = console.warn;
    const warnings = [];
    console.warn = (...args) => warnings.push(args.join(' '));
    try {
      assert.equal(await loadEntityPages(failing), null);
      assert.match(warnings[0] ?? '', /page manifest not loaded/);
      const ok = async (url) => {
        assert.equal(url, '/entity-pages.json', 'the site origin, not the data host');
        return { ok: true, status: 200, json: async () => MANIFEST };
      };
      const pages = await loadEntityPages(ok);
      assert.equal(pages?.hasRoadPage('m25'), true);
      assert.equal(entityPages.entityPagesNow()?.hasRoadPage('m25'), true);
    } finally {
      console.warn = warn;
    }
  });
});

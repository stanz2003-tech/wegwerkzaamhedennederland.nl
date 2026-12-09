/**
 * The five province pages (scripts/lib/province-pages.mjs, templates/province.html) and the way
 * in from every place page ("Kaart › Oost-Vlaanderen › …") and from /plaatsen/.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { PAGE_TYPES, buildModel, pageContext, renderPage } from '../scripts/lib/pages.mjs';
import { loadPartials, loadTemplates } from '../scripts/lib/render.mjs';
import { provinceHref, provinceLabel, provinceSlug, provincesFrom, renderProvinceNav } from '../scripts/lib/province-pages.mjs';
import { TITLE_MAX } from '../scripts/lib/text.mjs';

const WEB_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = dirname(WEB_ROOT);
const quiet = () => {};
const partials = loadPartials(join(WEB_ROOT, 'templates'), { warn: quiet });
const { templates } = loadTemplates(join(WEB_ROOT, 'templates'), partials, PAGE_TYPES);
const model = buildModel({ webRoot: WEB_ROOT, repoRoot: REPO_ROOT, listsDir: join(WEB_ROOT, 'fixtures', 'lists'), warn: quiet });
const PROVINCES = ['Antwerpen', 'Limburg', 'Oost-Vlaanderen', 'Vlaams-Brabant', 'West-Vlaanderen'];
const provincePages = model.pages.filter((p) => p.type === 'province');
const ctx = (path) => pageContext(model.byPath.get(path), model);
const html = (path) => renderPage(model.byPath.get(path), model, templates);

describe('province helpers', () => {
  it('make URL parts without accents or spaces', () => {
    assert.equal(provinceSlug('Vlaams-Brabant'), 'vlaams-brabant');
    assert.equal(provinceSlug('Luik (Liège)'), 'luik-liege');
    assert.equal(provinceHref('Oost-Vlaanderen'), '/provincie/oost-vlaanderen/');
    assert.equal(provinceHref(''), '');
  });

  it('group gemeenten by province, by name, with the centre for the map', () => {
    const list = provincesFrom([
      { naam: 'B', prov: 'West-Vlaanderen', provCode: 'BE-VWV', lon: 4, lat: 51 },
      { naam: 'A', prov: 'Limburg', provCode: 'BE-VLI', lon: 6, lat: 53 },
      { naam: 'C', prov: 'West-Vlaanderen', provCode: 'BE-VWV', lon: 3, lat: 52 },
      { naam: 'D', prov: null },
    ]);
    assert.deepEqual(list.map((p) => [p.name, p.code, p.gemeenten.length]), [['Limburg', 'BE-VLI', 1], ['West-Vlaanderen', 'BE-VWV', 2]]);
    assert.equal(list[1].lon, 3.5);
    assert.equal(list[1].lat, 51.5);
  });

  it('say "provincie" where a gemeente has the same name', () => {
    const gemeenten = [{ naam: 'Antwerpen' }, { naam: 'Gent' }];
    assert.equal(provinceLabel({ name: 'Antwerpen' }, gemeenten), 'provincie Antwerpen');
    assert.equal(provinceLabel({ name: 'Oost-Vlaanderen' }, gemeenten), 'Oost-Vlaanderen');
  });

  it('render nothing for /plaatsen/ without provinces', () => {
    assert.equal(renderProvinceNav([]), '');
  });
});

describe('the province pages', () => {
  it('exist for the five Flemish provinces and no other, in the sitemap and never thin', () => {
    assert.deepEqual(provincePages.map((p) => p.entity.name).sort(), PROVINCES);
    assert.deepEqual(provincePages.map((p) => p.entity.code).sort(), ['BE-VAN', 'BE-VBR', 'BE-VLI', 'BE-VOV', 'BE-VWV']);
    assert.ok(model.byPath.has('/provincie/vlaams-brabant/'));
    for (const p of provincePages) {
      assert.equal(p.sitemap, true, p.path);
      assert.notEqual(p.thin, true, p.path);
    }
  });

  it('have a title that fits and names the province', () => {
    for (const p of provincePages) {
      const { title } = ctx(p.path);
      assert.ok(title.length <= TITLE_MAX, `${p.path}: ${title}`);
      assert.match(title, new RegExp(p.entity.name));
    }
    assert.equal(ctx('/provincie/oost-vlaanderen/').title, 'Wegenwerken Oost-Vlaanderen: afsluitingen en hinder vandaag');
    assert.equal(ctx('/provincie/limburg/').title, 'Wegenwerken Limburg: afsluitingen en hinder vandaag');
    // Antwerpen is also a gemeente: the title says which of the two the page is about.
    assert.equal(ctx('/provincie/antwerpen/').title, 'Wegenwerken provincie Antwerpen: afsluitingen vandaag');
    assert.notEqual(ctx('/provincie/antwerpen/').title, ctx('/gemeente/antwerpen/').title);
  });

  it('describe the province with its own motorways and its number of gemeenten', () => {
    const d = ctx('/provincie/oost-vlaanderen/').description;
    assert.match(d, /^Wegenwerken in de provincie Oost-Vlaanderen: wat is vandaag afgesloten\? Eerst de E17, E40 en R4, daarna /);
    assert.match(d, /de 5 gemeenten\. Elk kwartier bijgewerkt\.$/);
    for (const p of provincePages) assert.ok(ctx(p.path).description.length <= 158, p.path);
    const all = provincePages.map((p) => ctx(p.path).description);
    assert.equal(new Set(all).size, all.length, 'no two provinces share a description');
  });

  it('list every gemeente of the province, and only those', () => {
    for (const p of provincePages) {
      const c = ctx(p.path);
      const own = model.lists.gemeenten.filter((g) => g.prov === p.entity.name);
      assert.equal(c.gemeenten.length, own.length, p.path);
      for (const g of c.gemeenten) assert.ok(model.byPath.has(g.href), g.href);
    }
  });

  it('link only to roads that are in Google, motorways and rings first', () => {
    for (const p of provincePages) {
      const c = ctx(p.path);
      assert.equal(c.bridges, undefined, 'Belgium has no bridge pages');
      for (const l of c.roads) {
        const target = model.byPath.get(l.href);
        assert.ok(target && target.thin !== true, `${p.path} → ${l.href}`);
      }
      const firstN = c.roads.findIndex((r) => !r.main);
      assert.ok(firstN === -1 || c.roads.slice(firstN).every((r) => !r.main), `${p.path}: E-, A- and R-roads first`);
    }
    assert.ok(ctx('/provincie/oost-vlaanderen/').roads.some((r) => r.road === 'E17'));
    assert.ok(!ctx('/provincie/limburg/').roads.some((r) => r.road === 'E17'));
    assert.deepEqual(ctx('/provincie/limburg/').roads.map((r) => r.road), ['E313', 'E314', 'N2', 'N71']);
  });

  it('render as a list page for its province, with the live script and its own index file', () => {
    const page = html('/provincie/oost-vlaanderen/');
    assert.match(page, /<body data-page="list" data-list="vandaag" data-prov="Oost-Vlaanderen" data-prov-code="BE-VOV">/);
    assert.match(page, /<h1>Wegenwerken Oost-Vlaanderen<\/h1>/);
    assert.match(html('/provincie/antwerpen/'), /<h1>Wegenwerken provincie Antwerpen<\/h1>/);
    assert.match(page, /<li aria-current="page">Provincie Oost-Vlaanderen<\/li>/);
    assert.match(page, /<a class="chip chip--gemeente" href="\/gemeente\/gent\/" data-gemeente="Gent">/);
    assert.match(page, /<a class="badge badge--e" href="\/weg\/e17\/">E17<\/a>/);
    assert.match(page, /<a class="badge badge--r" href="\/weg\/r4\/">R4<\/a>/);
    assert.match(page, /data-ad-slot="article"/);
    assert.match(page, /de autosnelwegen en ringen eerst \(E17, E40, R4\)/);
    assert.match(page, /Onder de lijst staan de 5 gemeenten en de 6 wegen van de provincie\./);
    assert.doesNotMatch(page, /brug|tunnel/i, 'no word about bridges or tunnels');
    // The groups stand under a long list: two jumps right under the heading, to anchors that exist.
    const jumps = page.match(/<nav class="quick-links"[\s\S]*?<\/nav>/)?.[0] ?? '';
    assert.equal((jumps.match(/href="#/g) ?? []).length, 2);
    for (const id of ['prov-gemeenten', 'prov-wegen']) {
      assert.match(jumps, new RegExp(`href="#${id}"`));
      assert.match(page, new RegExp(`<h2 id="${id}">`));
    }
    assert.ok(page.indexOf('class="quick-links"') < page.indexOf('id="list-items"'), 'above the list');
    assert.match(page, /<script type="module" src="\/src\/pages\/list\.ts"><\/script>/);
  });
});

describe('the way in', () => {
  it('every place page names its province in the breadcrumb', () => {
    for (const p of model.pages.filter((x) => x.type === 'place')) {
      const crumbs = pageContext(p, model).crumbs;
      const prov = p.entity.prov;
      if (!prov) continue;
      assert.equal(crumbs[1].href, provinceHref(prov), p.path);
      assert.match(crumbs[1].name, new RegExp(`^(provincie )?${prov}$`), p.path);
    }
    assert.deepEqual(ctx('/plaats/berchem/').crumbs.map((c) => c.name), ['Kaart', 'provincie Antwerpen', 'Antwerpen']);
    assert.deepEqual(ctx('/plaats/ledeberg/').crumbs.map((c) => c.name), ['Kaart', 'Oost-Vlaanderen', 'Gent']);
    assert.deepEqual(ctx('/gemeente/gent/').crumbs.map((c) => c.name), ['Kaart', 'Oost-Vlaanderen']);
  });

  it('/plaatsen/ starts with the five provinces', () => {
    const page = html('/plaatsen/');
    const nav = page.match(/<nav class="list-group province-nav"[\s\S]*?<\/nav>/)?.[0] ?? '';
    assert.equal((nav.match(/href="\/provincie\//g) ?? []).length, 5);
    for (const name of PROVINCES) assert.match(nav, new RegExp(`>${name}</a>`));
    assert.ok(page.indexOf('province-nav') < page.indexOf('place-group'), 'above the gemeenten');
  });
});

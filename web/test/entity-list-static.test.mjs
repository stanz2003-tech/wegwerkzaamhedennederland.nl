/**
 * The list of a road or place page as the build writes it (ui/entity-list.ts, ui/entity-lines.ts):
 * the rows the live list shows first, and every other melding as one line behind the same button.
 * Until 24 Dec 2026 the HTML stopped after twenty rows, whatever they were: on /gemeente/deventer/
 * six closed streets were in no HTML at all, and "En nog 63 meldingen" led to the map.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { entityFile, entityList } from './helpers/src.mjs';

const { moreLabel, renderSectionsHtml, visibleRows } = entityList;
const NOW = Date.parse('2026-12-21T12:00:00Z');
const text = (html) => html.replace(/<[^>]+>/g, ' ').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();

/** `n` closures in streets of their own, a kilometre apart (so none folds into a group). */
function rows(n, props = {}) {
  const items = Array.from({ length: n }, (_, i) => ({
    f: {
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [6 + i / 10, 52.5] },
      properties: {
        id: `R${i}`, cat: 'afsluiting', sub: 'roadClosed', sev: 4, title: `Straat ${String.fromCharCode(65 + ((n - i) % 26))}${i}, Zwolle`, gemeente: 'Zwolle', woonplaats: 'Zwolle',
        start: '2026-12-10T06:00:00Z', end: `2027-01-${String(1 + (i % 28)).padStart(2, '0')}T15:00:00Z`, closed: true, imp: 'dicht', src: 'Zwolle', ...props,
      },
    },
    d: { id: `R${i}`, src: 'Zwolle' },
  }));
  return { list: items.map((it) => entityFile.indexItemFromFeature(it.f, NOW)), details: new Map(items.map((it) => [it.f.properties.id, it.d])) };
}

const NOUN = ['afsluiting', 'afsluitingen'];
const build = (section, details, opts = {}) => renderSectionsHtml([section], NOW, { mode: 'auto', at: NOW, coming: true, disclosure: true, details, ...opts });

describe('a section with its own number of rows', () => {
  // "Toon nog 20", open a row behind it, tap "Vracht": the row was gone and the button was back.
  it('a list that is built again shows as many rows as the reader had asked for', () => {
    const section = { title: 'Nu dicht', key: 'dicht', items: [], batch: 15, noun: NOUN };
    const shown = new Map([['dicht', 35], ['straks', 99]]);
    assert.equal(visibleRows(section, 40, shown), 35);
    assert.equal(visibleRows(section, 20, shown), 20, 'no more than there are');
    assert.equal(visibleRows(section, 40, new Map([['dicht', 3]])), 15, 'never fewer than the first rows');
    assert.equal(visibleRows(section, 40, new Map([['dicht', Infinity]])), 40, 'all of them: the lines of the build stood open');
    assert.equal(visibleRows({ ...section, key: 'afritten' }, 40, shown), 15, 'another section');
  });

  // "Doorrijden mogelijk" of Deventer (25 Dec 2026): 46 rows behind the fold, "Toon nog 20" tapped, then "Vracht".
  it('so does a folded section, which has no number of its own', () => {
    const passable = { title: 'Doorrijden mogelijk', key: 'door', items: [], collapsed: true, noun: ['melding', 'meldingen'] };
    assert.equal(visibleRows(passable, 60, new Map([['door', 50]])), 50);
    assert.equal(visibleRows(passable, 45, new Map([['door', 50]])), 45, 'no more than there are');
    assert.equal(visibleRows(passable, 60, new Map([['nvt', 50]])), 25, 'another section');
  });

  it('shows that many, and names how many more there are and of what', () => {
    const section = { title: 'Nu dicht', items: [], batch: 15, noun: NOUN };
    assert.equal(visibleRows(section, 40), 15);
    assert.equal(visibleRows(section, 9), 9);
    assert.equal(moreLabel(section, 25), 'Toon nog 25 afsluitingen');
    assert.equal(moreLabel(section, 1), 'Toon nog 1 afsluiting');
  });

  it('shows the last one or two right away: a button takes as much room', () => {
    const section = { title: 'Nu dicht', items: [], batch: 15, noun: NOUN };
    assert.equal(visibleRows(section, 17), 17);
    assert.equal(visibleRows(section, 18), 15);
  });

  it('the list pages keep their batches and their wording', () => {
    assert.equal(visibleRows({ items: [] }, 26), 25);
    assert.equal(moreLabel({ items: [] }, 1), 'Toon meer (1 melding)');
  });
});

describe('renderSectionsHtml for a road or place page', () => {
  const { list, details } = rows(40);
  const section = { title: 'Nu dicht', items: list, batch: 15, noun: NOUN };

  it('writes the first rows in full and the others as one line, behind the button of the live list', () => {
    const { html, more } = build(section, details);
    assert.equal((html.match(/<details class="item-row">/g) ?? []).length, 15);
    assert.equal(more, 0, 'nothing is left out');
    const rest = html.slice(html.indexOf('<details class="entity-list__rest">'));
    assert.match(rest, /^<details class="entity-list__rest"><summary class="btn btn--secondary entity-list__more">Toon nog 25 afsluitingen<\/summary><ul class="entity-lines">/);
    assert.equal((rest.match(/<li>/g) ?? []).length, 25);
  });

  it('a line says which street, what and until when, in alphabetical order', () => {
    const { html } = build(section, details);
    const lines = [...html.matchAll(/<li>(.*?)<\/li>/g)].map((m) => text(m[1]));
    assert.match(lines[0], /^Straat B\d+, Zwolle: weg dicht, tot (?:en met )?\S+ \d+ jan/);
    assert.deepEqual(lines, [...lines].sort((a, b) => a.localeCompare(b, 'nl')));
  });

  it('leaves the place out on the page of that place', () => {
    const { html } = build(section, details, { here: 'Zwolle' });
    assert.match(html, /<li>Straat B\d+: weg dicht/);
  });

  it('links a line to the page of its street when there is one', () => {
    const one = rows(20);
    one.details.set('R19', { id: 'R19', src: 'Zwolle', street: 'Palestrinalaan', desc: 'Werk in de Palestrinalaan' });
    const { html } = build({ ...section, items: one.list }, one.details, { streetHrefs: new Set(['/straat/palestrinalaan-zwolle/']) });
    assert.match(html, /<li><a href="\/straat\/palestrinalaan-zwolle\/">Palestrinalaan<\/a>, Zwolle: weg dicht/);
  });

  // /gemeente/amsterdam/ (January 2027): "A4 A4 vanuit Amsterdam: doorrijden mogelijk".
  it('names a road once when its number stands in front of the place already', () => {
    const roads = rows(20, { road: 'A4', roadType: 'A' });
    roads.details.set('R19', { id: 'R19', src: 'RWS', from: 'A4 vanuit Amsterdam' });
    roads.details.set('R18', { id: 'R18', src: 'RWS', from: 'A44 vanuit Leiden' });
    const { html } = build({ ...section, items: roads.list }, roads.details, { here: 'Zwolle' });
    assert.match(html, /<li>A4 vanuit Amsterdam: weg dicht/);
    assert.match(html, /<li>A4 A44 vanuit Leiden: weg dicht/, 'the number of another road');
  });

  it('a planned closure says from when to when', () => {
    const p = rows(12, { start: '2027-01-08T20:00:00Z', end: '2027-01-11T04:00:00Z' });
    const { html } = build({ ...section, batch: 8, items: p.list }, p.details);
    assert.match(text(html.slice(html.indexOf('entity-lines'))), /weg dicht, vr 8 jan 21:00 – ma 11 jan 05:00/);
  });

  it('a folded section holds one line for each melding', () => {
    const { html } = build({ title: 'Doorrijden mogelijk', key: 'door', items: list.slice(0, 6), collapsed: true, noun: ['melding', 'meldingen'] }, details);
    assert.match(html, /^<details class="entity-list__group entity-list__group--collapsed" data-section="door"><summary class="entity-list__group-title">/);
    assert.equal((html.match(/<li>/g) ?? []).length, 6);
    assert.doesNotMatch(html, /item-row|entity-list__more/);
  });

  // The page knows by it what the reader had unfolded when the live list takes over (ui/open-rows.ts).
  it('the fold stands in a section with a name', () => {
    const { html } = build({ ...section, key: 'dicht' }, details);
    assert.match(html, /^<section class="entity-list__group" data-section="dicht">(?:(?!<\/section>).)*<details class="entity-list__rest">/s);
  });

  it('the row of a street in parts names the part that is shut longest', () => {
    const two = rows(2, { title: 'Vredebestlaan, Zwolle', start: '2026-08-24T06:00:00Z', end: '2027-03-31T14:00:00Z', per: true });
    const day = (n) => [`2026-12-${n}T06:00Z`, `2026-12-${n}T15:00Z`, 'dicht'];
    two.details.set('R0', { id: 'R0', src: 'Zwolle', tl: [day(21), day(22), day(23)] });
    two.details.set('R1', { id: 'R1', src: 'Zwolle', tl: [['2026-08-24T06:00Z', '2027-03-31T14:00Z', 'dicht']] });
    const near = two.list.map((it) => ({ ...it, lon: 6, lat: 52.5 }));
    const row = text(build({ ...section, items: near }, two.details).html);
    assert.match(row, /^Nu dicht 2 Weg dicht Vredebestlaan, Zwolle Afsluiting tot wo 31 mrt 16:00 · 2 delen van deze straat/);
  });

  // Rotterdam had 253 of them on 24 Dec 2026.
  it('stops after a hundred and fifty lines a section and says how many it left out', () => {
    const many = rows(200);
    const { html, more } = build({ ...section, items: many.list }, many.details);
    assert.equal((html.match(/<li>/g) ?? []).length, 150);
    assert.equal(more, 35);
  });

  it('prints no text of a person: a title that may hold a name falls back to the road', () => {
    const p = rows(20);
    const named = p.list.map((it) => ({ ...it, road: 'N999', roadType: 'N', title: 'Vragen? Bel Jan de Vries 06 12345678' }));
    const { html } = build({ ...section, items: named }, new Map());
    const lines = html.slice(html.indexOf('entity-lines'));
    assert.doesNotMatch(lines, /Vries|12345678/);
    assert.match(lines, /<li>N999, Zwolle: weg dicht/);
  });

  it('names the section of a numbered road', () => {
    const p = rows(20);
    const road = p.list.map((it) => ({ ...it, road: 'A28', roadType: 'A', title: 'A28 · Zwolle-Zuid → Hattemerbroek' }));
    const details28 = new Map(road.map((it) => [it.id, { id: it.id, src: 'RWS', from: 'Zwolle-Zuid', to: 'Hattemerbroek', street: 'Dorpsweg' }]));
    const { html } = build({ ...section, items: road }, details28);
    assert.match(html, /<li>A28 Zwolle-Zuid → Hattemerbroek: weg dicht/);
    // On its own page the road is in the heading, and the section says where.
    const own = build({ ...section, items: road }, details28, { onRoad: 'A28' }).html;
    assert.match(own, /<li>Zwolle-Zuid → Hattemerbroek: weg dicht/);
    const point = new Map(road.map((it) => [it.id, { id: it.id, src: 'RWS', from: 'Hattemerbroek' }]));
    assert.match(build({ ...section, items: road }, point, { onRoad: 'A28' }).html, /<li>Hattemerbroek: weg dicht/);
    const bare = build({ ...section, items: road }, new Map(), { onRoad: 'A28' }).html;
    assert.match(bare, /<li>Zwolle: weg dicht/, 'without a section the place says where');
  });
});

describe('the list pages', () => {
  it('stop at the limit, as before', () => {
    const { list, details } = rows(30);
    const { html, more } = renderSectionsHtml([{ title: 'Nu dicht', items: list }], NOW, { mode: 'auto', at: NOW, details }, 20);
    assert.equal((html.match(/<a class="item"/g) ?? []).length, 20);
    assert.equal(more, 10);
    assert.doesNotMatch(html, /entity-lines/);
  });
});

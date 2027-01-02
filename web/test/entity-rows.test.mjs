/**
 * Rows of a road, place, bridge or street page that open in place (ui/entity-list.ts with
 * `disclosure`). Until 24 Dec 2026 a row was a link to the map: whoever asked "tot wanneer is de
 * Hoofdstraat dicht en wat is de omleiding?" had to leave the page for it. The map panel and the
 * list pages keep their plain rows.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { entityFile, entityList } from './helpers/src.mjs';

const NOW = Date.parse('2026-12-21T12:00:00Z');
const { renderSectionsHtml } = entityList;
const text = (html) => html.replace(/<[^>]+>/g, ' ').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();
const ids = (html) => [...html.matchAll(/data-id="([^"]+)"/g)].map((m) => m[1]);

function item(id, props = {}, detail = {}) {
  return {
    f: {
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [6.088, 52.53] },
      properties: {
        id, cat: 'afsluiting', sub: 'carriagewayClosures', sev: 4, title: 'Palestrinalaan, Zwolle', gemeente: 'Zwolle', woonplaats: 'Zwolle',
        start: '2026-12-10T06:00:00Z', end: '2026-12-24T15:00:00Z', closed: true, imp: 'dicht', src: 'Gemeente Zwolle', ...props,
      },
    },
    d: { id, src: 'Gemeente Zwolle', upd: '2026-12-10T06:00:00Z', street: 'Palestrinalaan', ...detail },
  };
}

function render(items, opts = {}) {
  const rows = items.map((it) => entityFile.indexItemFromFeature(it.f, NOW));
  const details = new Map(items.filter((it) => it.d).map((it) => [it.f.properties.id, it.d]));
  return renderSectionsHtml([{ title: 'Nu dicht', items: rows }], NOW, { mode: 'auto', at: NOW, details, disclosure: true, ...opts }, 50).html;
}

describe('rows that open in place', () => {
  it('is a native disclosure: the row is the summary, the facts and the map link are inside', () => {
    const html = render([item('A1')], { mapQuery: 'v=vracht' });
    assert.match(html, /<details class="item-row"><summary class="item" data-id="A1" data-cat="afsluiting" data-verdict="dicht"[^>]*>/);
    const row = html.slice(html.indexOf('<details class="item-row">'), html.indexOf('</details>'));
    assert.doesNotMatch(row.slice(0, row.indexOf('</summary>')), /href=/, 'a summary holds no link');
    assert.match(row, /<\/summary><div class="item-row__more"><dl class="item-facts">/);
    assert.match(text(row), /Wanneer sinds do 10 dec 07:00, tot do 24 dec 16:00/);
    assert.match(row, /href="\/#v=vracht&amp;id=A1"|href="\/#id=A1&amp;v=vracht"/);
  });

  // The Hamelweg, 2 January 2027: shut "niet de hele tijd", and its detail holds no times.
  it('a row that does not open sends nobody to times that its detail does not have', () => {
    const line = (detail) => text(render([item('H', { per: true }, detail)], { disclosure: false }));
    assert.match(line({}), /16:00 · niet de hele tijd$/);
    // The Gouvernestraat in Rotterdam is shut day and night for the month that is known, and differs only after it.
    assert.match(line({ tlTo: '2026-12-22T23:00:00Z' }), /16:00$/);
  });

  const lineOf = (html) => text(html.slice(html.indexOf('<span class="item__body">'), html.indexOf('<span class="item__chevron"')));

  it('says what, where and until when; the rest waits in the opened part', () => {
    const it1 = item('A1', { road: 'A28', roadType: 'A', title: 'A28 · Zwolle-Zuid → Hattemerbroek' }, { from: 'Zwolle-Zuid', to: 'Hattemerbroek', gevolg: 'Weg dicht in beide richtingen' });
    const open = render([it1]);
    const plain = render([it1], { disclosure: false });
    // On a phone the direction ran off the end of the line: "tot do 24 dec 16:00 · beide ric…".
    assert.equal(lineOf(open), 'Weg dicht A28 Zwolle-Zuid → Hattemerbroek Afsluiting tot do 24 dec 16:00');
    assert.match(lineOf(plain), /beide richtingen/);
    assert.match(text(open), /Richting beide richtingen/);
    assert.match(plain, /<a class="item" data-id="A1"/);
    // The badge of a plain row in the panel opens road mode; here it does nothing, so it promises nothing.
    assert.doesNotMatch(open, /Alleen de A28 tonen/);
  });

  it('a queue keeps its length and delay in the row: that is what it is about', () => {
    const queue = item('F1', { cat: 'file', sub: 'stationaryTraffic', imp: 'hinder', closed: false, road: 'A28', roadType: 'A', title: 'A28 · Zwolle-Zuid → Hattemerbroek', end: undefined }, { from: 'Zwolle-Zuid', to: 'Hattemerbroek', queueM: 3000, delaySec: 720 });
    assert.match(lineOf(render([queue])), /file, 3 km, 12 min/);
  });

  // Deventer, 24 Dec 2026: "Jacob Catslaan, Deventer", "Brink, Deventer", … sixteen times.
  it('leaves out what the page is about: the place on a place page, the road on a road page', () => {
    assert.equal(lineOf(render([item('A1')], { here: 'Zwolle' })).replace(/ Afsluiting .*/, ''), 'Weg dicht Palestrinalaan');
    const kern = item('A2', { title: 'Dorpsstraat, Windesheim', woonplaats: 'Windesheim' }, { street: 'Dorpsstraat' });
    assert.equal(lineOf(render([kern], { here: 'Zwolle' })).replace(/ Afsluiting .*/, ''), 'Weg dicht Dorpsstraat, Windesheim');
    const kernPage = item('A3', { title: 'Dorpsstraat, Windesheim', woonplaats: 'Windesheim' }, { street: 'Dorpsstraat' });
    assert.equal(lineOf(render([kernPage], { here: 'Windesheim' })).replace(/ Afsluiting .*/, ''), 'Weg dicht Dorpsstraat');
    const road = item('A4', { road: 'N337', roadType: 'N', title: 'N337 · Wijhe' });
    assert.match(render([road], { here: 'Zwolle' }), /class="badge badge--n/, 'a numbered road keeps its sign on a place page');
    assert.doesNotMatch(render([road], { onRoad: 'N337' }), /class="badge/);
    // On a road page the section says where; "Noordeloos → Gorinchem · Molenlanden" ran off the screen.
    const section = item('A5', { road: 'N337', roadType: 'N', title: 'N337 · Wijhe → Olst', woonplaats: 'Den Nul', gemeente: 'Olst-Wijhe' }, { from: 'Wijhe', to: 'Olst' });
    assert.match(lineOf(render([section], { onRoad: 'N337' })), /^Weg dicht Wijhe → Olst Afsluiting/);
    const point = item('A6', { road: 'N337', roadType: 'N', title: 'N337 · Olst', woonplaats: 'Den Nul', gemeente: 'Olst-Wijhe' });
    assert.match(lineOf(render([point], { onRoad: 'N337' })), /^Weg dicht Olst · Den Nul Afsluiting/);
    assert.doesNotMatch(render([item('A1')], { here: 'Zwolle' }), /class="badge/);
    assert.match(render([item('A1')]), /class="badge badge--lokaal/, 'a list of the whole country keeps both');
  });

  // /gemeente/rotterdam/ (25 December 2026): the card said "Weena: tot vr 9 apr 16:00", the row below it only "Stadhoudersweg → Hofplein".
  it('a street without a number keeps its name before the stretch', () => {
    const weena = (title, detail) => lineOf(render([item('W1', { title, gemeente: 'Rotterdam', woonplaats: 'Rotterdam' }, { street: undefined, from: 'Stadhoudersweg', to: 'Hofplein', ...detail })], { here: 'Rotterdam' })).replace(/ Afsluiting .*/, '');
    assert.equal(weena('Weena, Rotterdam'), 'Weg dicht Weena · Stadhoudersweg → Hofplein');
    assert.equal(weena('Weena · Werkzaamheden op kruising/rotonde, Rotterdam'), 'Weg dicht Weena · Stadhoudersweg → Hofplein');
    assert.equal(weena('Hofplein, Rotterdam'), 'Weg dicht Stadhoudersweg → Hofplein', 'said by the stretch');
    assert.equal(weena('Afsluiting, Rotterdam'), 'Weg dicht Stadhoudersweg → Hofplein', 'no name in the title');
  });

  it('a row without a detail stays the link to the map it was', () => {
    const html = render([{ ...item('B1'), d: null }]);
    assert.match(html, /<a class="item" data-id="B1"[^>]* href="\/#id=B1"/);
    assert.doesNotMatch(html, /<details class="item-row">/);
  });

  // /gemeente/zoeterwoude/ (2 January 2027): the sign N206 and behind it "N206", of a title "N206, Zoeterwoude".
  it('says what kind of work it is when the title holds nothing but the number and the place', () => {
    const bare = item('N1', { road: 'N206', roadType: 'N', title: 'N206, Zwolle', woonplaats: undefined });
    assert.match(lineOf(render([bare], { here: 'Zwolle' })), /^Weg dicht N206 Afsluiting /);
    assert.match(lineOf(render([bare], { here: 'Leiden' })), /^Weg dicht N206 N206, Zwolle /, 'elsewhere the title says where');
  });

  // One street in pieces, or one stretch on four nights: one row, one tap, every melding inside.
  it('a folded group is one row: its members are inside the opened part, each a row of its own', () => {
    const parts = [1, 2, 3].map((n) => item(`P${n}`));
    const html = render(parts);
    assert.equal((html.match(/<div class="entity-list__items">/g) ?? []).length, 1);
    assert.deepEqual([...new Set(ids(html))].sort(), ['P1', 'P2', 'P3']);
    const top = html.slice(html.indexOf('<div class="entity-list__items">') + 32);
    assert.ok(top.startsWith('<details class="item-row" data-group="parts"><summary class="item" data-id="P1"'), top.slice(0, 120));
    assert.match(text(html), /3 delen van deze straat/);
    assert.ok(html.indexOf('item-group__toggle') > html.indexOf('item-row__more'), 'the toggle sits inside the opened row');
    assert.match(text(html), /Alle 3 delen/);
  });

  // The Roerdompstraat in Maassluis (23 September 2026): three meldingen, one of them for both directions.
  it('a folded group is shut both ways when one of its members is', () => {
    const parts = ['Weg dicht in een richting', 'Weg dicht in beide richtingen', 'Weg dicht in een richting'].map((gevolg, n) => item(`P${n}`, {}, { gevolg }));
    const shown = text(render(parts));
    const lead = shown.slice(0, shown.indexOf('Alle 3 delen'));
    assert.match(lead, /Richting beide richtingen/);
    assert.doesNotMatch(lead, /welke kant is niet opgegeven/);
  });

  // A27, 15–18 Jan 2027: one weekend closure as ten meldingen, eleven rows with the same dates.
  it('the sections of one closure on a road are one row per direction', () => {
    const section = (id, from, to, dir, imp = 'rijbaan') => item(id, { road: 'A27', roadType: 'A', title: `A27 · ${from} → ${to}`, imp, start: '2027-01-15T20:00:00Z', end: '2027-01-18T04:00:00Z', woonplaats: 'Gorinchem' }, { from, to, dir, street: undefined });
    const items = [section('N1', 'Noordeloos', 'Gorinchem', 'negative'), section('N2', 'Gorinchem', 'Werkendam', 'negative'), section('P1', 'Oosterhout', 'Geertruidenberg', 'positive'), section('P2', 'Hooipolder', 'Gorinchem', 'positive'), section('D1', 'Merwedebrug', 'Nieuwendijk', 'negative', 'dicht')];
    const html = render(items, { onRoad: 'A27', coming: true });
    // The row of a group shows its first stretch, and lists all of them when it opens.
    assert.deepEqual(ids(html), ['N1', 'N1', 'N2', 'P1', 'P1', 'P2', 'D1']);
    assert.equal((html.match(/data-group="sections"/g) ?? []).length, 2);
    assert.match(text(html), /Noordeloos → Gorinchem Afsluiting vr 15 jan 21:00 – ma 18 jan 05:00 · 2 wegvakken/);
    // Which sections is what the row leaves open, so they stand there as soon as it opens.
    assert.match(html, /<details class="item-group__more" open><summary class="item-group__toggle">Alle 2 wegvakken<\/summary>/);
  });

  // The A27 in January 2027: six of its nine ramps read "begint 15 januari 2027", without an end.
  it('a planned ramp says from when to when, like a planned closure', () => {
    const ramp = item('R1', { sub: 'exitSlipRoadClosed', imp: 'hinder', closed: false, start: '2027-01-15T20:00:00Z', end: '2027-01-18T04:00:00Z' });
    assert.match(lineOf(render([ramp], { coming: true })), /vr 15 jan 21:00 – ma 18 jan 05:00$/);
    // It runs now: until when, as before.
    const running = item('R2', { sub: 'exitSlipRoadClosed', imp: 'hinder', closed: false });
    assert.match(lineOf(render([running], { coming: true })), /tot do 24 dec 16:00$/);
  });

  // 2 January 2027: "tot do 24 dec 16:00" in the row of works that shut the road again for weeks.
  // Who reads the row alone takes it as open from then on.
  it('a closure with working times says in the row when it shuts again', () => {
    const tl = [['2026-12-10T06:00:00Z', '2026-12-24T15:00:00Z', 'dicht'], ['2027-01-11T06:00:00Z', '2027-02-26T16:00:00Z', 'dicht']];
    const works = item('W1', { per: true, end: '2027-02-26T16:00:00Z' }, { tl });
    assert.match(lineOf(render([works], { coming: true })), /tot do 24 dec 16:00, daarna weer dicht ma 11 jan 07:00 – vr 26 feb 17:00$/);
  });

  // "vr 15 jan 21:00 – ma 18 jan 05:00 · 4 we…" on a phone: on a page the line may wrap, in the
  // narrow list beside the map it keeps to one.
  it('a row on a page shows its whole second line', () => {
    const css = readFileSync(new URL('../src/styles/entity-rows.css', import.meta.url), 'utf8');
    assert.match(css, /\.item-row > \.item \.item__facts\s*\{[^}]*white-space:\s*normal/);
  });

  // At 320 px the title of a stretch was "G|o…", ten pixels wide beside its pill, open or not.
  it('a title goes under the pill when a street does not fit beside it, and an opened row shows all of it', () => {
    const css = readFileSync(new URL('../src/styles/entity-rows.css', import.meta.url), 'utf8');
    const rule = (selector) => css.split('}').find((r) => r.replace(/\/\*[^]*?\*\//g, '').trim().startsWith(`${selector} {`)) ?? '';
    assert.match(rule('.item-row > .item .item__where'), /flex-wrap:\s*wrap/);
    // Beside "Doorrijden mogelijk" and a road sign a phone left "Spijkenisserbrug" 14px (Rotterdam, 25 December 2026).
    assert.match(rule('.item-row > .item .item__title'), /flex:\s*1 1 8rem/);
    const opened = rule('.item-row[open] > .item .item__title');
    assert.match(opened, /flex-basis:\s*11rem/);
    assert.match(opened, /-webkit-line-clamp:\s*none/);
  });

  it('a series says its nights once, also when it is open', () => {
    const night = (d) => item(`N${d}`, { start: `2026-12-${d}T21:00:00Z`, end: `2026-12-${d + 1}T04:00:00Z` });
    const html = render([21, 22, 23].map(night));
    const lead = html.slice(html.indexOf('item-row__more'), html.indexOf('item-group__more'));
    assert.match(text(lead), /Wanneer ma 21 dec – wo 23 dec, 3 nachten · 22:00–05:00/);
    assert.match(text(html), /Alle 3 nachten/);
    assert.equal(ids(html).length, 4, 'the lead and the three nights');
  });

  it('links to the page of the street only when that page exists', () => {
    const streetHrefs = new Set(['/straat/palestrinalaan-zwolle/']);
    assert.match(render([item('A1')], { streetHrefs }), /<a class="item-row__link" href="\/straat\/palestrinalaan-zwolle\/">Palestrinalaan<\/a>/);
    assert.doesNotMatch(render([item('A1')]), /\/straat\//);
    // The geocoded street of a report on a numbered road is not where the report lies.
    assert.doesNotMatch(render([item('A1', { road: 'N337', roadType: 'N' })], { streetHrefs }), /\/straat\//);
    // 24 Dec 2026, Tilburg: a link to a street page that does not list the melding, because its text
    // names another street than the geocoder.
    assert.doesNotMatch(render([item('A1', { title: 'Brink, Zwolle' })], { streetHrefs }), /\/straat\//);
  });

  // 24 Dec 2026, Zeist: a name with a mobile number, in the row and in its `title`.
  it('never prints whom to call, also not when the title holds it', () => {
    const it1 = item('A1', { title: 'Dorpsstraat 12, Zwolle Contactpersoon: Karel Voorbeeld (06-12345678)' });
    for (const html of [render([it1]), render([it1], { disclosure: false })]) {
      assert.doesNotMatch(html, /Voorbeeld|12345678|ontactpersoon/);
      assert.match(html, /<span class="item__title" title="Dorpsstraat 12, Zwolle">Dorpsstraat 12, Zwolle<\/span>/);
    }
    assert.match(render([item('A2', { title: 'Contactpersoon: Karel Voorbeeld' })]), /<span class="item__title" title="Zwolle">Zwolle<\/span>/);
  });

  // 24 Dec 2026: 48 of 1,051 street pages had no link from any list. Their place shares its name
  // with another (Hoorn, Oosterhout, Noordwijk), so its address has the gemeente in it.
  it('finds the street page of a place whose name occurs more often', () => {
    const hoorn = item('A1', { title: 'Grote Noord, Hoorn', gemeente: 'Hoorn', woonplaats: 'Hoorn' }, { street: 'Grote Noord' });
    assert.match(render([hoorn], { streetHrefs: new Set(['/straat/grote-noord-hoorn-hoorn/']) }), /href="\/straat\/grote-noord-hoorn-hoorn\/">Grote Noord<\/a>/);
    const velp = item('A2', { title: 'Hoofdstraat, Velp', gemeente: 'Rheden', woonplaats: 'Velp' }, { street: 'Hoofdstraat' });
    assert.match(render([velp], { streetHrefs: new Set(['/straat/hoofdstraat-velp-rheden/']) }), /href="\/straat\/hoofdstraat-velp-rheden\/"/);
    assert.doesNotMatch(render([velp], { streetHrefs: new Set(['/straat/hoofdstraat-velp-land-van-cuijk/']) }), /\/straat\//, 'never the street of the other Velp');
  });

  it('escapes what the wegbeheerder typed', () => {
    const html = render([item('A1', { title: '<img src=x>, Zwolle' }, { src: '<script>1</script>', street: undefined })]);
    assert.doesNotMatch(html, /<img|<script/);
  });
});

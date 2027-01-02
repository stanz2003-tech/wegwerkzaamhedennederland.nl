/**
 * The detail view of a melding on the map links on to the pages about its road, its place and
 * its road bridges ("Alles op de A27, per dag →"), high up, right under the route buttons: the
 * map is where people click, the pages are where the day-by-day view, every other melding and
 * the questions are. Links only go to pages the manifest (/entity-pages.json) knows, and carry
 * the map's vehicle and day, so the page opens on the same question.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readFileSync } from 'node:fs';
import { entityPages, uiDetail } from './helpers/src.mjs';

const NOW = Date.parse('2026-11-16T10:00:00Z');
const fakeRoot = () => ({ innerHTML: '', querySelector: () => null });
const cb = { onBack() {}, onShare() {}, onRetry() {} };

const pages = entityPages.entityPagesFrom({
  v: 1,
  roads: ['a27', 'n322'],
  woonplaatsen: [
    { slug: 'almkerk', name: 'Almkerk', gemeente: 'Altena' },
    { slug: 'utrecht', name: 'Utrecht', gemeente: 'Utrecht' },
  ],
  gemeenten: [
    { slug: 'altena', name: 'Altena' },
    { slug: 'utrecht', name: 'Utrecht' },
  ],
});

const props = {
  id: 'a27-1', cat: 'afsluiting', sub: 'roadClosed', sev: 3, title: 'A27 · Almkerk', road: 'A27', roadType: 'rijksweg',
  woonplaats: 'Almkerk', gemeente: 'Altena', start: '2026-11-10T20:00:00Z', end: '2026-11-30T05:00:00Z', src: 'RWS', imp: 'dicht',
};
const detail = { id: 'a27-1', src: 'RWS', desc: 'Groot onderhoud.', url: 'https://www.rijkswaterstaat.nl/x' };

function render(extra = {}, propsExtra = {}) {
  const root = fakeRoot();
  const state = { props: { ...props, ...propsExtra }, center: [4.96, 51.77], detail, loading: false, error: false, mode: 'auto', pages, ...extra };
  uiDetail.renderDetail(root, state, NOW, cb);
  return root.innerHTML;
}

describe('the source of a melding', () => {
  const footer = (d) => /<footer class="detail__source">([\s\S]*?)<\/footer>/.exec(render({ detail: { ...detail, ...d } }))[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

  // 24 Dec 2026: "Bron: BMS01" under an open bridge names nobody.
  it('is named the way people know it, and left out when it is only a code', () => {
    assert.match(footer({ src: 'NLRWS', upd: '2026-11-16T08:00:00Z' }), /^Bron: Rijkswaterstaat · bijgewerkt ma 16 nov 09:00/);
    assert.match(footer({ src: 'BMS01', upd: '2026-11-16T08:00:00Z' }), /^Bijgewerkt ma 16 nov 09:00/);
    assert.doesNotMatch(footer({ src: 'BMS01', upd: undefined }), /Bron|Bijgewerkt/);
  });

  it('lists the vehicles of the melding, not those of the cycle path beside it', () => {
    assert.doesNotMatch(render({ detail: { ...detail, vehicles: ['bicycle', 'moped'] } }), /Geldt voor/);
    assert.match(render({ detail: { ...detail, vehicles: ['bicycle'] } }, { veh: ['bicycle'] }), /Geldt voor<\/dt><dd>fietsers/);
  });
});

describe('the title of a melding', () => {
  // 24 Dec 2026, Zeist: a name with a mobile number, in the row and in the panel it opens.
  it('stops where it says whom to call', () => {
    const html = render({}, { title: 'Dorpsstraat 12, Almkerk Contactpersoon: Karel Voorbeeld (06-12345678)' });
    assert.match(html, /id="detail-title">Dorpsstraat 12, Almkerk<\/h2>/);
    assert.doesNotMatch(html, /Voorbeeld|12345678/);
  });
});

/** The block with the page links, or '' when there is none. */
function pagesBlock(html) {
  const m = /<nav class="detail__pages"[\s\S]*?<\/nav>/.exec(html);
  return m ? m[0] : '';
}

const count = (html, needle) => html.split(needle).length - 1;

describe('detail: links on to the road, place and bridge pages', () => {
  it('links the road page and the village page in one block, labelled as pages', () => {
    const block = pagesBlock(render());
    assert.match(block, /aria-label="Meer over deze plek"/);
    assert.match(block, /href="\/weg\/a27\/#melding=a27-1"[^>]*>[\s\S]*?Alles op de A27, per dag/);
    assert.match(block, /href="\/plaats\/almkerk\/"[^>]*>[\s\S]*?Alles in Almkerk, per dag →/);
  });

  it('puts the block right under the title, above the times and the route buttons (in view on a phone)', () => {
    const html = render();
    const at = html.indexOf('class="detail__pages"');
    assert.ok(at > html.indexOf('id="detail-title"'), 'after the title');
    assert.ok(at < html.indexOf('Route hiernaartoe'), 'before the route buttons');
    assert.ok(at < html.indexOf('detail__status'), 'before the "Wanneer" status line');
  });

  it('puts the block above what the wegbeheerder reported and the explanation', () => {
    const html = render();
    const at = html.indexOf('class="detail__pages"');
    assert.ok(at > 0, 'block present');
    assert.ok(at < html.indexOf('Zo meldt de wegbeheerder het') || html.indexOf('Zo meldt de wegbeheerder het') < 0);
    assert.ok(at < html.indexOf('Toelichting'));
  });

  it('links each page once: no second road link further down', () => {
    const html = render();
    assert.equal(count(html, 'href="/weg/a27/'), 1);
    assert.equal(count(html, 'href="/plaats/almkerk/"'), 1);
    assert.doesNotMatch(html, /Wegpagina A27/);
  });

  it('keeps the gemeente of a village as a smaller link lower down', () => {
    const html = render();
    assert.doesNotMatch(pagesBlock(html), /\/gemeente\//);
    assert.equal(count(html, 'href="/gemeente/altena/"'), 1);
  });

  it('falls back to the gemeente page when the village has none', () => {
    const html = render({}, { woonplaats: 'Spijk' });
    assert.match(pagesBlock(html), /href="\/gemeente\/altena\/"[^>]*>[\s\S]*?Alles in de gemeente Altena, per dag →/);
    assert.equal(count(html, 'href="/gemeente/altena/"'), 1);
  });

  it('links no road page that does not exist', () => {
    const html = render({}, { road: 'N999', title: 'N999 · Almkerk' });
    assert.doesNotMatch(html, /\/weg\/n999\//);
    assert.match(pagesBlock(html), /href="\/plaats\/almkerk\/#melding=a27-1"/);
  });

  it('shows no page links before the manifest has arrived (hidden, never broken)', () => {
    const html = render({ pages: null });
    assert.equal(pagesBlock(html), '');
    assert.doesNotMatch(html, /href="\/(weg|plaats|gemeente)\//);
    assert.match(html, /Meer info bij wegbeheerder/);
  });

  it('carries the vehicle and the picked day of the map', () => {
    const question = { mode: 'fiets', time: 'nu', moment: null, day: '2026-11-20', part: null };
    const block = pagesBlock(render({ mode: 'fiets', question }));
    assert.match(block, /href="\/weg\/a27\/\?v=fiets&amp;dag=2026-11-20#melding=a27-1"/);
    assert.match(block, /href="\/plaats\/almkerk\/\?[^"]*dag=2026-11-20[^"]*"/);
    assert.match(block, /href="\/plaats\/almkerk\/\?[^"]*v=fiets[^"]*"/);
  });

  it('gives a melding without road or place no block at all', () => {
    const html = render({}, { road: null, woonplaats: null, gemeente: null, title: 'Ergens' });
    assert.equal(pagesBlock(html), '');
  });
});

describe('detailPageLinks', () => {
  const q = { mode: 'auto', time: 'nu', moment: null, day: null, part: null };

  it('orders road, place, then bridges', () => {
    const bridge = { slug: 'merwedebrug-gorinchem', name: 'Merwedebrug (Gorinchem)', road: 'A27', gemeente: 'Gorinchem', lon: 4.97, lat: 51.82 };
    const links = uiDetail.detailPageLinks(props, pages, q, [bridge]);
    assert.deepEqual(
      links.top.map((l) => l.href),
      ['/weg/a27/', '/plaats/almkerk/', '/brug/merwedebrug-gorinchem/'],
    );
    assert.deepEqual(links.gemeente?.href, '/gemeente/altena/');
  });

  it('carries the vehicle and day into the bridge page too (road bridge pages read them)', () => {
    const bridge = { slug: 'merwedebrug-gorinchem', name: 'Merwedebrug (Gorinchem)', road: 'A27', gemeente: 'Gorinchem', lon: 4.97, lat: 51.82 };
    const fiets = { mode: 'fiets', time: 'nu', moment: null, day: '2026-11-20', part: null };
    const links = uiDetail.detailPageLinks(props, pages, fiets, [bridge]);
    const href = links.top.find((l) => l.kind === 'bridge')?.href ?? '';
    assert.match(href, /^\/brug\/merwedebrug-gorinchem\/\?/);
    assert.match(href, /v=fiets/);
    assert.match(href, /dag=2026-11-20/);
  });

  it('returns nothing without a manifest', () => {
    const links = uiDetail.detailPageLinks(props, null, q, []);
    assert.deepEqual(links, { top: [], gemeente: null });
  });
});

// Stan, 2026-12-02: "als je daar op zo'n melding ook gewoon nog even een knop hebt, dat je kan
// doorklikken en dat je dan extra informatie gaat zien". The links existed, but as two equal
// buttons that read as "go somewhere else" and sat at the bottom edge of the panel on a laptop.
describe('detail: one clear button to more about this melding', () => {
  it('makes the first page link the main button, saying what it is for and where it goes', () => {
    const block = pagesBlock(render());
    const main = /<a class="btn btn--primary detail__page detail__page--main"[^>]*>[\s\S]*?<\/a>/.exec(block)?.[0] ?? '';
    assert.ok(main, 'a main button');
    assert.match(main, /href="\/weg\/a27\/#melding=a27-1"/);
    assert.match(main, /<strong>Meer over deze afsluiting<\/strong>/, 'a closure in the test melding');
    assert.match(main, /Alles op de A27, per dag/);
    assert.ok(block.indexOf('detail__page--main') < block.indexOf('/plaats/almkerk/'), 'first in the block');
    assert.match(block, /<a class="btn btn--secondary detail__page" href="\/plaats\/almkerk\/"/, 'the others stay as they were');
  });

  it('keeps the map question in front of the melding', () => {
    const question = { mode: 'fiets', time: 'nu', moment: null, day: '2026-11-20', part: null };
    assert.match(pagesBlock(render({ mode: 'fiets', question })), /href="\/weg\/a27\/\?v=fiets&amp;dag=2026-11-20#melding=a27-1"/);
  });

  it('points to the place page when the road has none, and escapes an odd id', () => {
    const block = pagesBlock(render({}, { road: 'N999', title: 'N999 · Almkerk', id: 'NDW03_1:2' }));
    assert.match(block, /detail__page--main" href="\/plaats\/almkerk\/#melding=NDW03_1%3A2"/);
    assert.match(block, /Alles in Almkerk, per dag/);
  });

  it('names what the melding is: a jam is no roadwork (seen on a file on the A27, 2026-12-02)', () => {
    const label = (cat) => /<strong>([^<]*)<\/strong>/.exec(pagesBlock(render({}, { cat })))?.[1];
    assert.equal(label('werk'), 'Meer over deze werkzaamheden');
    assert.equal(label('afsluiting'), 'Meer over deze afsluiting');
    assert.equal(label('file'), 'Meer over deze file');
    assert.equal(label('incident'), 'Meer over dit incident');
    assert.equal(label('brug'), 'Meer over deze brugopening');
    assert.equal(label('evenement'), 'Meer over dit evenement');
    assert.equal(label('overig'), 'Meer over deze melding');
  });
});

describe('the melding from the map on its page', () => {
  // Review 2026-12-02: a melding the page does not list (ended, another day picked) made
  // focusMelding press every "Toon meer" and leave the whole list open with nothing marked.
  it('looks for the melding only when the list shows it', () => {
    const page = readFileSync(new URL('../src/pages/entity-page.ts', import.meta.url), 'utf8');
    assert.ok(page.includes('const renderList = (state: ForecastState): ReadonlySet<string> =>'), 'renderList tells which ids it lists');
    assert.ok(page.includes('const shown = renderList(state);'));
    assert.ok(page.includes('if (fromMap && listEl && shown.has(fromMap)) focusMelding(listEl, fromMap);'));
  });

  it('reads only a plain melding id from the address', async () => {
    const { meldingFocus } = await import('./helpers/src.mjs');
    assert.equal(meldingFocus.meldingFromHash('#melding=a27-1'), 'a27-1');
    assert.equal(meldingFocus.meldingFromHash('#melding=NDW03_1%3A2'), 'NDW03_1:2');
    assert.equal(meldingFocus.meldingFromHash(''), null);
    assert.equal(meldingFocus.meldingFromHash('#melding='), null);
    assert.equal(meldingFocus.meldingFromHash('#melding=a"]%20,x'), null, 'nothing that could break out of a selector');
    assert.equal(meldingFocus.meldingFromHash('#melding=%E0%A4%A'), null, 'broken escapes');
    assert.equal(meldingFocus.meldingFromHash('#related-title'), null);
  });

  it('opens a folded group, marks the row and brings it into view', async () => {
    const { meldingFocus } = await import('./helpers/src.mjs');
    const details = { open: false, parentElement: null };
    const classes = new Set();
    let scrolled = null;
    let focused = null;
    const row = {
      classList: { add: (c) => classes.add(c) },
      closest: (sel) => (sel === 'details' ? details : null),
      scrollIntoView: (opts) => { scrolled = opts; },
      setAttribute() {},
      focus: (opts) => { focused = opts; },
    };
    let asked = '';
    const root = { querySelector: (sel) => { asked = sel; return sel.includes('a27-1') ? row : null; }, querySelectorAll: () => [] };
    assert.equal(meldingFocus.focusMelding(root, 'a27-1'), row);
    assert.equal(asked, '[data-id="a27-1"]');
    assert.equal(details.open, true);
    assert.ok(classes.has('is-focus'));
    assert.deepEqual(scrolled, { block: 'center' });
    assert.deepEqual(focused, { preventScroll: true }, 'keyboard focus on the row, not on a row "Toon meer" left it on');
    assert.equal(meldingFocus.focusMelding(root, 'other'), null, 'not on this page: nothing happens');
  });

  it('presses "Toon meer" until the melding shows, and stops when there is no more', async () => {
    const { meldingFocus } = await import('./helpers/src.mjs');
    const row = { classList: { add() {} }, closest: () => null, scrollIntoView() {}, setAttribute() {}, focus() {} };
    let batches = 0;
    const more = { click: () => { batches += 1; } };
    // The melding is in the third batch: two presses of "Toon meer" bring it in.
    const root = {
      querySelector: () => (batches >= 2 ? row : null),
      querySelectorAll: () => (batches >= 2 ? [] : [more]),
    };
    assert.equal(meldingFocus.focusMelding(root, 'a27-1'), row);
    assert.equal(batches, 2);

    let presses = 0;
    const endless = { querySelector: () => null, querySelectorAll: () => [{ click: () => { presses += 1; } }] };
    assert.equal(meldingFocus.focusMelding(endless, 'a27-1'), null);
    assert.ok(presses <= 50, `gives up (${presses} presses)`);
  });
});

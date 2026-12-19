/**
 * The detail view of a notice on the map links on to the pages about its road and its place
 * ("Everything on the M25, day by day →"), high up, right under the title: the map is where people
 * click, the pages are where the day-by-day view, every other notice and the questions are. Links
 * only go to pages the manifest (/entity-pages.json) knows, and carry the map's day, so the page
 * opens on the same question. England has no bridge pages.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readFileSync } from 'node:fs';
import { entityPages, noticeFocus, uiDetail } from './helpers/src.mjs';

const NOW = Date.parse('2026-12-14T10:00:00Z');
const fakeRoot = () => ({ innerHTML: '', querySelector: () => null });
const cb = { onBack() {}, onShare() {}, onRetry() {} };

const pages = entityPages.entityPagesFrom({
  v: 1,
  roads: ['m25', 'a14'],
  places: [
    { slug: 'godstone', name: 'Godstone', area: 'Tandridge' },
    { slug: 'otley', name: 'Otley', area: 'Leeds' },
  ],
  areas: [
    { slug: 'tandridge', name: 'Tandridge', region: 'South East' },
    { slug: 'leeds', name: 'Leeds', region: 'Yorkshire and The Humber' },
  ],
});

// A National Highways night closure on the M25 near Godstone.
const props = {
  id: 'NH-00412345-101-M25', cat: 'afsluiting', sub: 'carriagewayClosures', sev: 3, title: 'M25 J6 to J7, Godstone', road: 'M25', roadType: 'M',
  woonplaats: 'Godstone', gemeente: 'Tandridge', start: '2026-12-10T21:00:00Z', end: '2026-12-19T05:00:00Z', src: 'National Highways', imp: 'dicht',
};
const detail = { id: props.id, src: 'National Highways', desc: 'Carriageway closure for resurfacing.', url: 'https://nationalhighways.co.uk/x' };

function render(extra = {}, propsExtra = {}) {
  const root = fakeRoot();
  const state = { props: { ...props, ...propsExtra }, center: [-0.07, 51.25], detail, loading: false, error: false, mode: 'car', pages, ...extra };
  uiDetail.renderDetail(root, state, NOW, cb);
  return root.innerHTML;
}

/** The block with the page links, or '' when there is none. */
function pagesBlock(html) {
  const m = /<nav class="detail__pages"[\s\S]*?<\/nav>/.exec(html);
  return m ? m[0] : '';
}

const count = (html, needle) => html.split(needle).length - 1;
const ID = encodeURIComponent(props.id);

describe('detail: links on to the road and place pages', () => {
  it('links the road page and the place page in one block, labelled as pages', () => {
    const block = pagesBlock(render());
    assert.match(block, /aria-label="More about this place"/);
    assert.match(block, new RegExp(`href="/road/m25/#notice=${ID}"[^>]*>[\\s\\S]*?Everything on the M25, day by day`));
    assert.match(block, /href="\/roadworks\/godstone\/"[^>]*>[\s\S]*?Everything in Godstone, day by day →/);
  });

  it('puts the block right under the title, above the times and the route buttons (in view on a phone)', () => {
    const html = render();
    const at = html.indexOf('class="detail__pages"');
    assert.ok(at > html.indexOf('id="detail-title"'), 'after the title');
    assert.ok(at < html.indexOf('Directions to here'), 'before the route buttons');
    assert.ok(at < html.indexOf('detail__status'), 'before the "When" status line');
  });

  it('puts the block above what the notice says and the description', () => {
    const html = render();
    const at = html.indexOf('class="detail__pages"');
    assert.ok(at > 0, 'block present');
    assert.ok(at < html.indexOf('What the notice says') || html.indexOf('What the notice says') < 0);
    assert.ok(at < html.indexOf('>Description<'));
  });

  it('links each page once: no second road link further down', () => {
    const html = render();
    assert.equal(count(html, 'href="/road/m25/'), 1);
    assert.equal(count(html, 'href="/roadworks/godstone/"'), 1);
  });

  it('keeps the area of a place as a smaller link lower down', () => {
    const html = render();
    assert.doesNotMatch(pagesBlock(html), /\/area\//);
    assert.equal(count(html, 'href="/area/tandridge/"'), 1);
    assert.match(html, /All of Tandridge/);
  });

  it('falls back to the area page when the place has none', () => {
    const html = render({}, { woonplaats: 'Oxted' });
    assert.match(pagesBlock(html), /href="\/area\/tandridge\/"[^>]*>[\s\S]*?Everything in Tandridge, day by day →/);
    assert.equal(count(html, 'href="/area/tandridge/"'), 1);
  });

  it('links no road page that does not exist', () => {
    const html = render({}, { road: 'A999', title: 'A999, Godstone' });
    assert.doesNotMatch(html, /\/road\/a999\//);
    assert.match(pagesBlock(html), new RegExp(`href="/roadworks/godstone/#notice=${ID}"`));
  });

  it('shows no page links before the manifest has arrived (hidden, never broken)', () => {
    const html = render({ pages: null });
    assert.equal(pagesBlock(html), '');
    assert.doesNotMatch(html, /href="\/(road|roadworks|area)\//);
    assert.match(html, /More information at the source/);
  });

  it('carries the picked day of the map', () => {
    const question = { mode: 'car', time: 'now', moment: null, day: '2026-12-18', part: null };
    const block = pagesBlock(render({ question }));
    assert.match(block, new RegExp(`href="/road/m25/\\?day=2026-12-18#notice=${ID}"`));
    assert.match(block, /href="\/roadworks\/godstone\/\?day=2026-12-18"/);
  });

  it('gives a notice without road or place no block at all', () => {
    const html = render({}, { road: null, woonplaats: null, gemeente: null, title: 'Somewhere' });
    assert.equal(pagesBlock(html), '');
  });
});

describe('detailPageLinks', () => {
  const q = { mode: 'car', time: 'now', moment: null, day: null, part: null };

  it('orders road, then place, and has no bridges', () => {
    const links = uiDetail.detailPageLinks(props, pages, q);
    assert.deepEqual(links.top.map((l) => l.href), ['/road/m25/', '/roadworks/godstone/']);
    assert.deepEqual(links.top.map((l) => l.kind), ['road', 'place']);
    assert.equal(links.gemeente?.href, '/area/tandridge/');
  });

  it('returns nothing without a manifest', () => {
    const links = uiDetail.detailPageLinks(props, null, q);
    assert.deepEqual(links, { top: [], gemeente: null });
  });
});

// Two equal buttons read as "go somewhere else" and sat at the bottom edge of the panel on a
// laptop (seen on the Dutch site, 2 Dec 2026): the first page link is the main way on.
describe('detail: one clear button to more about this notice', () => {
  it('makes the first page link the main button, saying what it is for and where it goes', () => {
    const block = pagesBlock(render());
    const main = /<a class="btn btn--primary detail__page detail__page--main"[^>]*>[\s\S]*?<\/a>/.exec(block)?.[0] ?? '';
    assert.ok(main, 'a main button');
    assert.match(main, new RegExp(`href="/road/m25/#notice=${ID}"`));
    assert.match(main, /<strong>More about this closure<\/strong>/, 'a closure in the test notice');
    assert.match(main, /Everything on the M25, day by day/);
    assert.ok(block.indexOf('detail__page--main') < block.indexOf('/roadworks/godstone/'), 'first in the block');
    assert.match(block, /<a class="btn btn--secondary detail__page" href="\/roadworks\/godstone\/"/, 'the others stay as they were');
  });

  it('points to the place page when the road has none, and escapes an odd id', () => {
    const block = pagesBlock(render({}, { road: 'A999', title: 'A999, Godstone', id: 'TIMS-1:2' }));
    assert.match(block, /detail__page--main" href="\/roadworks\/godstone\/#notice=TIMS-1%3A2"/);
    assert.match(block, /Everything in Godstone, day by day/);
  });

  it('names what the notice is: an incident is no roadworks', () => {
    const label = (cat) => /<strong>([^<]*)<\/strong>/.exec(pagesBlock(render({}, { cat })))?.[1];
    assert.equal(label('werk'), 'More about these roadworks');
    assert.equal(label('afsluiting'), 'More about this closure');
    assert.equal(label('incident'), 'More about this incident');
    assert.equal(label('evenement'), 'More about this event');
    assert.equal(label('overig'), 'More about this notice');
  });
});

describe('detail: "Only show the M25"', () => {
  it('is a visible button that enters road mode, unless the map already shows that road', () => {
    const root = fakeRoot();
    const onRoad = () => {};
    uiDetail.renderDetail(root, { props, center: null, detail, loading: false, error: false, mode: 'car', pages }, NOW, { ...cb, onRoad });
    assert.match(root.innerHTML, /<button type="button" class="btn btn--secondary detail__road" data-road="M25">[\s\S]*?<span>Only show the M25<\/span><\/button>/);
    const again = fakeRoot();
    uiDetail.renderDetail(again, { props, center: null, detail, loading: false, error: false, mode: 'car', pages, roadMode: 'M25' }, NOW, { ...cb, onRoad });
    assert.doesNotMatch(again.innerHTML, /Only show the M25/);
  });
});

describe('the notice from the map on its page', () => {
  // A notice the page does not list (ended, another day picked) made focusNotice press every
  // "Show more" and leave the whole list open with nothing marked (review, 2 Dec 2026).
  it('looks for the notice only when the list shows it', () => {
    const page = readFileSync(new URL('../src/pages/entity-page.ts', import.meta.url), 'utf8');
    assert.ok(page.includes('const renderList = (state: ForecastState): ReadonlySet<string> =>'), 'renderList tells which ids it lists');
    assert.ok(page.includes('const shown = renderList(state);'));
    assert.ok(page.includes('if (fromMap && listEl && shown.has(fromMap)) focusNotice(listEl, fromMap);'));
  });

  it('reads only a plain notice id from the address', () => {
    assert.equal(noticeFocus.noticeFromHash('#notice=SM-AD01869351250-01'), 'SM-AD01869351250-01');
    assert.equal(noticeFocus.noticeFromHash('#notice=TIMS-1%3A2'), 'TIMS-1:2');
    assert.equal(noticeFocus.noticeFromHash(''), null);
    assert.equal(noticeFocus.noticeFromHash('#notice='), null);
    assert.equal(noticeFocus.noticeFromHash('#melding=SM-1'), null, 'the Dutch fragment is not read');
    assert.equal(noticeFocus.noticeFromHash('#notice=a"]%20,x'), null, 'nothing that could break out of a selector');
    assert.equal(noticeFocus.noticeFromHash('#notice=%E0%A4%A'), null, 'broken escapes');
    assert.equal(noticeFocus.noticeFromHash('#related-title'), null);
  });

  it('opens a folded group, marks the row and brings it into view', () => {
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
    const root = { querySelector: (sel) => { asked = sel; return sel.includes('NH-1') ? row : null; }, querySelectorAll: () => [] };
    assert.equal(noticeFocus.focusNotice(root, 'NH-1'), row);
    assert.equal(asked, '[data-id="NH-1"]');
    assert.equal(details.open, true);
    assert.ok(classes.has('is-focus'));
    assert.deepEqual(scrolled, { block: 'center' });
    assert.deepEqual(focused, { preventScroll: true }, 'keyboard focus on the row, not on a row "Show more" left it on');
    assert.equal(noticeFocus.focusNotice(root, 'other'), null, 'not on this page: nothing happens');
  });

  it('presses "Show more" until the notice shows, and stops when there is no more', () => {
    const row = { classList: { add() {} }, closest: () => null, scrollIntoView() {}, setAttribute() {}, focus() {} };
    let batches = 0;
    const more = { click: () => { batches += 1; } };
    // The notice is in the third batch: two presses of "Show more" bring it in.
    const root = {
      querySelector: () => (batches >= 2 ? row : null),
      querySelectorAll: () => (batches >= 2 ? [] : [more]),
    };
    assert.equal(noticeFocus.focusNotice(root, 'NH-1'), row);
    assert.equal(batches, 2);

    let presses = 0;
    const endless = { querySelector: () => null, querySelectorAll: () => [{ click: () => { presses += 1; } }] };
    assert.equal(noticeFocus.focusNotice(endless, 'NH-1'), null);
    assert.ok(presses <= 50, `gives up (${presses} presses)`);
  });
});

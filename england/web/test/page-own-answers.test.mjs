/**
 * Answers a page gives from its own data, not template text: who reported the works, and the
 * questions "is it closed today / tonight / this weekend" with the moment of the data. On the
 * Dutch sister site (Nov 2026) the same paragraph on every page made AdSense call them thin.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { authoritiesPhrase, placeFaq, placeIntro, roadFaq, roadIntro } from '../scripts/lib/text.mjs';
import { readJson } from './helpers/fixtures.mjs';
import { FIXTURE_NOW, model, render, snapshotModel } from './helpers/gen.mjs';
import { entitySnapshot } from './helpers/src.mjs';

const AUTHORITIES = [{ name: 'National Highways', count: 7 }, { name: 'Kent County Council', count: 1 }];
const snap = (extra = {}) => ({ count: 8, asOf: 'Mon 9 Nov 14:12', authorities: AUTHORITIES, headline: 'Closed', questions: [], ...extra });

describe('authorities in the snapshot', () => {
  it('counts the publishers of the notices the stamp counts, most first', () => {
    const s = entitySnapshot.entitySnapshot({
      items: readJson('roads/m25.json').items,
      subject: { kind: 'road', name: 'M25' },
      roadType: 'M',
      now: FIXTURE_NOW.getTime(),
      asOf: 'Wed 9 Sep 13:00',
      mapHref: '/#road=m25',
    });
    assert.ok(s.authorities.length > 0, 'the fixture M25 has publishers');
    assert.equal(s.authorities.reduce((n, a) => n + a.count, 0), s.count, 'every counted notice has its publisher');
    for (let i = 1; i < s.authorities.length; i++) assert.ok(s.authorities[i - 1].count >= s.authorities[i].count);
  });
});

describe('authoritiesPhrase', () => {
  it('names the publishers with their numbers, at most three by default, and counts the rest', () => {
    assert.equal(authoritiesPhrase(AUTHORITIES), 'National Highways (7) and Kent County Council (1)');
    const many = Array.from({ length: 5 }, (_, i) => ({ name: `Council ${i}`, count: 10 - i }));
    assert.match(authoritiesPhrase(many), /Council 2 \(8\) and 2 others$/);
    assert.match(authoritiesPhrase([{ name: 'Big Water', count: 1250 }]), /^Big Water \(1,250\)$/);
    assert.equal(authoritiesPhrase([]), '');
    assert.equal(authoritiesPhrase(null), '');
  });
});

describe('FAQ answers from the page data', () => {
  it('a road with data asks who reported the work and answers from it; without publishers no such question', () => {
    const faq = roadFaq({ road: 'M25', snap: snap(), questions: [], buildLabel: 'Mon 9 Nov 15:00' });
    const who = faq.find((f) => /^Who reports/.test(f.q));
    assert.equal(who.q, 'Who reports closures on the M25?');
    assert.match(who.a, /^The notices on this page come from National Highways \(7\) and Kent County Council \(1\)\./);
    assert.equal(roadFaq({ road: 'M25', snap: snap({ authorities: [] }), questions: [], buildLabel: 'x' }).some((f) => /^Who reports/.test(f.q)), false);
    assert.match(faq.at(-1).a, /published at Mon 9 Nov 14:12; the page itself was built at Mon 9 Nov 15:00\./, 'the page\'s own times');
  });

  it('the questions from the data carry the moment of the data', () => {
    const questions = [{ id: 'today', q: 'Is the M25 closed today?', a: 'Yes. Closed between J1a and J2.' }];
    const [today] = roadFaq({ road: 'M25', snap: snap(), questions, buildLabel: 'x' });
    assert.equal(today.q, 'Is the M25 closed today?');
    assert.equal(today.a, 'Yes. Closed between J1a and J2. (correct at Mon 9 Nov 14:12)');
  });

  it('escapes names from the data in the HTML answers (they are rendered raw)', () => {
    const odd = snap({ authorities: [{ name: 'A&B <Works>', count: 2 }] });
    const questions = [{ id: 'today', q: 'Is <b> closed?', a: 'Yes, near <script>x</script> & more.' }];
    for (const faq of [roadFaq({ road: 'M25', snap: odd, questions, buildLabel: 'x' }), placeFaq({ name: 'Ware', snap: odd, questions, buildLabel: 'x' })]) {
      const html = faq.map((f) => f.a).join(' ');
      assert.doesNotMatch(html, /<script>|<Works>/);
      assert.match(html, /A&amp;B &lt;Works&gt;/);
      assert.match(html, /near &lt;script&gt;x&lt;\/script&gt; &amp; more\./);
    }
  });

  it('a place with data answers who is doing the work', () => {
    const faq = placeFaq({ name: 'Maidstone', snap: snap(), questions: [], buildLabel: 'x' });
    assert.ok(faq.some((f) => f.q === 'Who is doing the roadworks in Maidstone?'));
    assert.equal(placeFaq({ name: 'Maidstone', snap: null, questions: [], buildLabel: 'x' }).length, 1, 'without data only the freshness question');
  });

  it('the About paragraphs say what the data held, with the publishers, or that nothing was listed', () => {
    assert.match(roadIntro({ road: 'M25', type: 'M', snap: snap(), areas: [{ name: 'Kent' }, { name: 'Surrey' }] }), /^<p>The M25 is a motorway, and the works listed here lie in Kent and Surrey\.<\/p><p>At Mon 9 Nov 14:12 the data held 8 notices for the M25 that apply now or start within 30 days, reported by National Highways/);
    assert.match(roadIntro({ road: 'A14', type: 'A', snap: snap({ count: 0 }), areas: [] }), /no closure or roadworks on the A14 was listed/);
    const place = placeIntro({ name: 'Ware', kind: 'woonplaats', area: 'Hertfordshire', areaHref: '/area/hertfordshire/', region: 'East of England', snap: null, minor: null, places: [], roads: [] });
    assert.equal(place, '<p>Ware lies in Hertfordshire, in the East of England. Works in the rest of the area are on the <a href="/area/hertfordshire/">Hertfordshire page</a>.</p>');
  });
});

describe('rendered pages', () => {
  it("King's Lynn shows its apostrophe escaped once, never as &amp;#39;", () => {
    const m = model();
    // data-empty holds HTML as an attribute value: escaped twice there on purpose.
    const html = render(m, '/roadworks/kings-lynn/').replace(/ data-empty="[^"]*"/g, '');
    for (const q of html.match(/<summary>[^<]*<\/summary>/g) ?? []) assert.doesNotMatch(q, /&amp;#39;/, q);
    assert.ok(html.includes('<h1>Roadworks in King&#39;s Lynn</h1>'), 'the name is escaped once');
    assert.doesNotMatch(html, /&amp;#39;/);
  });

  it('a page with a snapshot gets the data answers in its HTML (fixture: M25 on 9 Sep)', async () => {
    const html = render(await snapshotModel(), '/road/m25/');
    assert.match(html, /<summary>Who reports closures on the M25\?<\/summary>/);
    assert.match(html, /The notices on this page come from /);
    assert.match(html, /<summary>Is the M25 closed today\?<\/summary>/);
  });
});

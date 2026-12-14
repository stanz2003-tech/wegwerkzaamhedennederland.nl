/**
 * scripts/lib/in-article-ad.mjs: a long text page gets one ad between two sections, about a
 * screen of reading down, instead of only the slot under the last line (which few readers reach).
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { IN_ARTICLE_SLOT, MIN_TEXT_AFTER, MIN_TEXT_BEFORE, withInArticleAd } from '../scripts/lib/in-article-ad.mjs';
import { markdownToHtml, parseFrontMatter } from '../scripts/lib/markdown.mjs';

const section = (title, chars) => `<h2 id="${title}">${title}</h2>\n<p>${'x'.repeat(chars)}</p>\n`;
const escaped = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

describe('withInArticleAd', () => {
  it('puts the slot before the first heading that has a screen of text above it', () => {
    const html = section('one', 700) + section('two', 700) + section('three', 900) + section('four', 900);
    const out = withInArticleAd(html);
    assert.equal(out.split(IN_ARTICLE_SLOT).length, 2, 'exactly one slot');
    assert.ok(out.indexOf(IN_ARTICLE_SLOT) < out.indexOf('<h2 id="three">'));
    assert.ok(out.indexOf(IN_ARTICLE_SLOT) > out.indexOf('<h2 id="two">'));
    assert.match(out, new RegExp(`</p>\n${escaped(IN_ARTICLE_SLOT)}\n<h2 id="three">`));
  });

  it('never splits a section: the slot only goes right before an <h2>', () => {
    const html = `<p>${'x'.repeat(5000)}</p>` + section('only', 3000);
    const out = withInArticleAd(html);
    assert.ok(out.includes(`${IN_ARTICLE_SLOT}\n<h2 id="only">`));
  });

  it('leaves a short page alone', () => {
    const html = section('one', 300) + section('two', 300);
    assert.equal(withInArticleAd(html), html);
  });

  it('leaves the page alone when the only fitting spot is at the end, where the bottom slot already is', () => {
    const html = section('one', MIN_TEXT_BEFORE + 100) + section('two', MIN_TEXT_AFTER - 200);
    assert.equal(withInArticleAd(html), html);
  });

  it('counts text, not markup', () => {
    const link = '<a href="/help/reading-a-roadworks-notice/" class="x" title="y">z</a>';
    const html = `<p>${link.repeat(60)}</p>` + section('one', 2000);
    assert.equal(withInArticleAd(html), html, '60 characters of text above the heading is no screen of reading');
  });

  it('the slot is the top slot of ui/ads.ts, hidden until that script fills it', () => {
    assert.equal(IN_ARTICLE_SLOT, '<div class="ad-slot ad-slot--article" data-ad-slot="top" aria-hidden="true"></div>');
  });

  // England guides as written for the launch (content/, 9 Dec 2026): each is long enough for one
  // slot between two sections, and never more than one.
  it('each England guide gets exactly one slot, right before a section heading', () => {
    for (const file of ['help-diversions', 'help-overnight-and-weekend-closures', 'help-reading-a-roadworks-notice', 'help-temporary-traffic-lights']) {
      const { body } = parseFrontMatter(readFileSync(new URL(`../content/${file}.md`, import.meta.url), 'utf8'));
      const out = withInArticleAd(markdownToHtml(body));
      assert.equal(out.split(IN_ARTICLE_SLOT).length, 2, `${file}: exactly one slot`);
      assert.match(out, new RegExp(`${escaped(IN_ARTICLE_SLOT)}\\n<h2[\\s>]`), `${file}: right before an <h2>`);
    }
  });
});

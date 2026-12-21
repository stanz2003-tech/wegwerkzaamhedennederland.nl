/**
 * Google's anchor ad on the map page (Stan, 2026-12-02: "de ankerbalk ook op de kaart"). On the
 * text pages it earns the most of all ad spots (week to 1 Dec: €14.25 of €31.58), while the map
 * page, with ~1,100 loads a day, only showed an ad inside an opened melding. The anchor is
 * Google's own (Auto ads), fixed to the bottom of the screen; on a phone that is exactly where
 * the sheet with the search box sits. So the stage (map and sheet together) ends above the
 * anchor: nothing of the page lies under the ad and no button stands against it.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { bottomAnchor } from './helpers/src.mjs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const PHONE = 812;

/** A page whose anchor box the test moves, and an element that records its custom properties. */
function fakePage(box = null) {
  const state = { box, listeners: [] };
  const props = new Map();
  return {
    target: {
      style: {
        setProperty: (name, value) => props.set(name, value),
        removeProperty: (name) => props.delete(name),
      },
    },
    props,
    env: {
      anchorBox: () => state.box,
      viewportHeight: () => PHONE,
      onChange: (cb) => state.listeners.push(cb),
    },
    change(next) {
      state.box = next;
      state.listeners.forEach((cb) => cb());
    },
  };
}

describe('reserveAnchorRoom: the map page keeps the anchor strip free', () => {
  it('publishes the height of the anchor while it is there', () => {
    const page = fakePage();
    bottomAnchor.reserveAnchorRoom(page.target, page.env);
    assert.equal(page.props.get('--anchor-h'), undefined, 'no anchor yet: no room taken');
    page.change({ top: 673, bottom: 812, height: 139 });
    assert.equal(page.props.get('--anchor-h'), '139px');
  });

  it('gives the room back when the reader folds the anchor away, and all of it when it leaves', () => {
    const page = fakePage({ top: 673, bottom: 812, height: 139 });
    bottomAnchor.reserveAnchorRoom(page.target, page.env);
    assert.equal(page.props.get('--anchor-h'), '139px');
    page.change({ top: 787, bottom: 812, height: 25 });
    assert.equal(page.props.get('--anchor-h'), '25px');
    page.change(null);
    assert.equal(page.props.has('--anchor-h'), false);
  });
});

describe('the map page around the anchor', () => {
  const app = read('../src/styles/app.css');
  const main = read('../src/main.ts');
  const panel = read('../src/ui/panel.ts');
  const ads = read('../src/ui/ads.ts');

  it('the stage ends above the anchor (also without dvh support)', () => {
    // 2026-12-21: in another site's frame the embed line above the top bar (--embed-bar-h,
    // ui/embed-bar.ts) comes off the stage too, so the map still fits the frame.
    assert.match(app, /height: calc\(100dvh - var\(--topbar-h\) - var\(--anchor-h, 0px\) - var\(--embed-bar-h, 0px\)\);/);
    assert.match(app, /height: calc\(100vh - var\(--topbar-h\) - var\(--anchor-h, 0px\) - var\(--embed-bar-h, 0px\)\);/);
    // Review 2026-12-02: a fixed 380 px floor would push the stage back under the anchor on a short screen.
    assert.match(app, /min-height: calc\(380px - var\(--anchor-h, 0px\)\);/);
    assert.doesNotMatch(app, /min-height: 380px;/);
  });

  it('the sheet follows a stage that changes height (its snap heights come from the stage)', () => {
    assert.match(panel, /new ResizeObserver\(\(\) => \{[^}]*hostHeight\(\)/);
    assert.match(panel, /lastHost = h;\s*if \(!dragging\) apply\(false\);/, 'never under a finger that drags the sheet');
  });

  it('the map page reserves the room and loads the AdSense script after its own start-up', () => {
    assert.match(main, /reserveAnchorRoom\(document\.documentElement\);/);
    assert.match(main, /const booted = boot\(\);\s*loadAdsForMap\(booted\);/);
  });

  it('the pages that describe the ads name the bar at the bottom of the map', () => {
    for (const name of ['colofon', 'cookies', 'over', 'privacy']) {
      const text = read(`../content/${name}.md`);
      assert.doesNotMatch(text, /op de kaart,? alleen onder de tekst van een geopende melding/i, name);
      assert.doesNotMatch(text, /geen melding opent, laadt geen advertentiecode/i, name);
      assert.match(text, /onderaan het scherm/i, name);
    }
    assert.match(read('../content/wijzigingen.md'), /^\*\*\d+ december\*\* — [^\n]*onderaan het scherm[^\n]*kaart/m);
  });

  it('the script for the anchor waits for the page, and only where the page shows ads', () => {
    const fn = ads.slice(ads.indexOf('export function loadAdsForMap'));
    assert.match(fn, /if \(!pageShowsAds\(\)\) return;/);
    assert.match(fn, /loadAdsenseScript\(site\.ads\.adsenseClient\)\?\.holdUntil\(work\);/);
  });
});

/**
 * Ads must be obviously identifiable as ads (CAP Code rule 2.1) and AdSense only allows the labels
 * it names. The English site labels every ad "Advertisement" (port, 9 Dec 2026). The label is added
 * by ui/ads.ts when a slot is filled, so it never shows while ads are switched off or a slot has no
 * ad unit.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const ads = read('../src/ui/ads.ts');
const css = read('../src/styles/components.css');

describe('ad label', () => {
  it('a slot gets a visible "Advertisement" label above the ad, and says so to a screen reader', () => {
    // openBox writes the label, requestAd the <ins>; fillSlot and the map's slot call them in that order.
    const fill = ads.slice(ads.indexOf('function openBox'), ads.indexOf('export function mountAds'));
    assert.match(fill, /function fillSlot[^]*?openBox\(el, name\);\s*return requestAd\(/);
    assert.match(ads, /if \(el\.dataset\.adFilled !== '1'\) openBox\(el, name\);\s*const ins = requestAd\(/);
    assert.match(fill, /AD_LABEL/);
    assert.match(ads, /const AD_LABEL = 'Advertisement';/);
    assert.ok(fill.includes("el.setAttribute('aria-label', AD_LABEL);"), 'the slot is announced with the same word');
    assert.doesNotMatch(ads, /Advertentie/);
    assert.ok(fill.indexOf('ad-slot__label') < fill.indexOf("createElement('ins')"), 'label must come before the ad');
  });

  it('the slot reserves room for the label so the page does not jump', () => {
    assert.match(ads, /SLOT_HEIGHT\[name\] \+ LABEL_HEIGHT/);
    assert.match(css, /\.ad-slot__label\s*\{[^}]*height:\s*var\(--ad-label-h\)/);
  });

  it('the label only exists in filled slots; disabled slots stay hidden', () => {
    assert.match(ads, /if \(!enabled\) \{\s*root\.querySelectorAll<HTMLElement>\('\[data-ad-slot\]'\)\.forEach\(\(el\) => \{\s*el\.hidden = true;/);
  });
});

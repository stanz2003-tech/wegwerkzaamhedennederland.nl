import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { countryView } from './helpers/src.mjs';

const { ENGLAND_LAND_BOUNDS, MAX_BOUNDS, MOBILE_MIN_ZOOM, phoneFrame, zoomToFit } = countryView;

/** Phones by CSS viewport: small Android, iPhone SE, iPhone 13, large Android. */
const PHONES = [
  [360, 640],
  [375, 667],
  [375, 812],
  [412, 915],
];

describe('the first frame on a phone', () => {
  it('zoomToFit: a box twice as wide needs one zoom step less', () => {
    const a = zoomToFit([0, 0, 10, 1], 400, 400);
    const b = zoomToFit([0, 0, 20, 1], 400, 400);
    assert.ok(Math.abs(a - b - 1) < 1e-9);
  });

  // 14 Dec 2026: the phone's minimum zoom (5.4, taken over from the Dutch site) was above what
  // England needs, so the first frame showed Wales and the South and cut off the North and London.
  for (const [w, h] of PHONES) {
    it(`fits all of England above the half-open sheet on ${w}×${h}`, () => {
      const frame = phoneFrame(w, h);
      assert.ok(frame.zoom >= MOBILE_MIN_ZOOM, `needs zoom ${frame.zoom.toFixed(2)}, minimum is ${MOBILE_MIN_ZOOM}`);
    });

    it(`keeps that frame inside the bounds the camera may move in on ${w}×${h}`, () => {
      const frame = phoneFrame(w, h);
      assert.ok(frame.south >= MAX_BOUNDS[0][1], `the screen reaches ${frame.south.toFixed(1)}°N, the bounds stop at ${MAX_BOUNDS[0][1]}°N`);
      assert.ok(frame.north <= MAX_BOUNDS[1][1]);
    });
  }

  it('is the whole of England, Land\'s End to Berwick', () => {
    const [w, s, e, n] = ENGLAND_LAND_BOUNDS;
    assert.ok(w <= -5.7 && e >= 1.75 && s <= 49.96 && n >= 55.8);
  });
});

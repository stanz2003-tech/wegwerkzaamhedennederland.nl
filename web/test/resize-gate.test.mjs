/**
 * map/resize-gate.ts: a resize of the map never cuts off a pinch (Stan, 2026-12-06: "soms als ik
 * probeer in te zoomen op de kaart met mijn telefoon glitcht het en zet hij het soort van terug").
 *
 * MapLibre's `map.resize()` calls `stop()` when no camera animation runs, and that resets every
 * gesture handler: a pinch in progress ends on the spot and the rest of the finger movement is
 * ignored. The page asked for exactly that resize far too often: on every window `resize` event
 * (the sheet listens to it), on every snap of the sheet, and whenever Google's anchor ad arrived
 * or folded and the stage changed height. Reproduced in Chromium as a Pixel 7: the same pinch ends
 * at zoom 8.9 undisturbed, at 7.4 with one window `resize` event halfway through.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { resizeGate } from './helpers/src.mjs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

/** A map container whose size the test sets, and a map that counts its resizes. */
function fakeMap(width = 412, height = 783) {
  const state = { width, height, resizes: 0 };
  return {
    state,
    env: {
      size: () => [state.width, state.height],
      resize: () => {
        state.resizes += 1;
      },
    },
  };
}

describe('a resize never cuts off a pinch (map/resize-gate.ts)', () => {
  it('does not resize the map when its size did not change', () => {
    const m = fakeMap();
    const gate = resizeGate.createResizeGate(m.env);
    gate.request();
    gate.request();
    assert.equal(m.state.resizes, 0, 'a window resize event or a sheet snap alone is no reason');
  });

  it('resizes at once when the size changed and no finger is on the map', () => {
    const m = fakeMap();
    const gate = resizeGate.createResizeGate(m.env);
    m.state.height = 644; // the anchor ad arrived
    gate.request();
    assert.equal(m.state.resizes, 1);
    gate.request();
    assert.equal(m.state.resizes, 1, 'once per new size');
  });

  it('waits while fingers are on the map and resizes once they are all lifted', () => {
    const m = fakeMap();
    const gate = resizeGate.createResizeGate(m.env);
    gate.touches(2); // pinch starts
    m.state.height = 644;
    gate.request();
    gate.request();
    assert.equal(m.state.resizes, 0, 'not during the pinch');
    gate.touches(1); // one finger lifted
    assert.equal(m.state.resizes, 0, 'not while one finger is still down');
    gate.touches(0);
    assert.equal(m.state.resizes, 1, 'right after the gesture');
  });

  it('does nothing after the gesture when the size came back to what the map has', () => {
    const m = fakeMap();
    const gate = resizeGate.createResizeGate(m.env);
    gate.touches(2);
    m.state.height = 644;
    gate.request();
    m.state.height = 783; // the anchor folded away again
    gate.request();
    gate.touches(0);
    assert.equal(m.state.resizes, 0);
  });

  it('a lifted finger without a pending resize does not resize', () => {
    const m = fakeMap();
    const gate = resizeGate.createResizeGate(m.env);
    gate.touches(2);
    gate.touches(0);
    assert.equal(m.state.resizes, 0);
  });
});

describe('the map page goes through the gate (map/map.ts)', () => {
  const src = read('../src/map/map.ts');

  it("turns MapLibre's own resize tracking off", () => {
    assert.match(src, /trackResize: false/);
  });

  it('every resize of the map goes through the gate', () => {
    assert.equal(src.match(/\.map\.resize\(\)/g)?.length ?? 0, 0, 'no direct this.map.resize()');
    assert.match(src, /createResizeGate\(/);
  });

  it('counts the fingers on the map from touchstart, touchend and touchcancel', () => {
    for (const type of ['touchstart', 'touchend', 'touchcancel']) assert.match(src, new RegExp(`'${type}'`));
  });
});

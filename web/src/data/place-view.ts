/**
 * Where the map of a gemeente / plaats page looks: the middle of every melding in it. Using the
 * whole lines would let one long road job (the A27 runs 20 km on to Gorinchem from Altena) drag
 * the view out of the gemeente; a fixed centre and zoom ignored where the meldingen are.
 */
import type { BBox } from './filter';
import { midpointOf, padBbox, unionBbox } from './filter';
import type { ItemFeature } from './types';

/** Smallest box (degrees, ~2 km) so a gemeente with one melding is not zoomed onto a street. */
export const PLACE_MIN_SPAN_DEG = 0.02;

export function placeBbox(features: readonly Pick<ItemFeature, 'geometry'>[], minSpanDeg = PLACE_MIN_SPAN_DEG): BBox | null {
  const boxes: BBox[] = [];
  for (const f of features) {
    const m = midpointOf(f.geometry);
    if (m) boxes.push([m[0], m[1], m[0], m[1]]);
  }
  const box = unionBbox(boxes);
  return box ? padBbox(box, minSpanDeg) : null;
}

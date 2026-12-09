/**
 * Rules both road sources (Verkeerscentrum, AWV Werf) apply when they turn a measure into an item.
 */

/** Severity 0..4 for a verdict, used when the publisher gives none. */
export const DERIVED_SEVERITY = Object.freeze({ dicht: 3, rijbaan: 2, hinder: 1, geen: 0, onbekend: 1 });

/** `SideClosureSub` of the contract: only a ramp or a connector is closed, through traffic drives on. */
export const SIDE_CLOSURE_SUB = 'sideCarriagewayClosed';

/** Road types whose ramps and connectors are filed under the road number. */
const THROUGH_ROAD_TYPES = new Set(['E', 'A', 'R']);

/**
 * A closure on a ramp, connector or parallel road of a motorway or ring is hindrance, not a closed
 * motorway (same rule as the Dutch pipeline since 2026-11-12: "Oprit/Afrit dicht").
 * @param {'dicht'|'rijbaan'|'hinder'|'geen'|'onbekend'} imp
 * @param {{ type?: string, part?: 'main'|'side' } | undefined} road
 * @returns {boolean}
 */
export function isSideClosure(imp, road) {
  return (imp === 'dicht' || imp === 'rijbaan') && road?.part === 'side' && THROUGH_ROAD_TYPES.has(road.type ?? '');
}

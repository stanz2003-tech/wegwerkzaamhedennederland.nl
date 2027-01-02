/**
 * Who goes over a bridge that carries no cars: `over` of a bridge in bruggen.json, which the register
 * has (pipeline/static/bruggen.json). pipeline/src/bridge-road.js says the same of the openings that
 * it publishes as meldingen; the words on the page are in scripts/lib/text.mjs.
 */
import type { BridgeOver, Vehicle } from './types';

const VEHICLES_OVER: Readonly<Record<BridgeOver, readonly Vehicle[]>> = {
  fiets: ['bicycle', 'moped'],
  bus: ['bicycle', 'moped', 'bus'],
  spoor: ['other'],
};

/** The traffic that an opening of such a bridge holds up; undefined for a bridge that everyone uses. */
export function vehiclesOver(over: BridgeOver | undefined): Vehicle[] | undefined {
  const vehicles = over === undefined ? undefined : VEHICLES_OVER[over];
  return vehicles && [...vehicles];
}

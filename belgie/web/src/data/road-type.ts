/**
 * Road numbers and road types of Flanders, in one place (badge, motorway blocks, search, road
 * mode, list order all ask here).
 *
 *   E  motorway with an E-number, the number on the signs and the one people search: E40, E313
 *   A  motorway without an E-number: A12, A19
 *   R  ring: R0 (Brussel), R1 (Antwerpen), R4 (Gent)
 *   N  regional road ("gewestweg"): N60
 *
 * Motorways are E, A and R. Pure; unit-tested in test/road-type.test.mjs.
 */
import type { RoadType } from './types';

export const ROAD_TYPES: readonly RoadType[] = ['E', 'A', 'R', 'N', 'lokaal'] as const;

/** The letters a road number can start with. */
export const ROAD_LETTERS = 'EARN';

const ROAD_NUMBER_RE = /^([EARN])\s*0*(\d{1,3})$/i;

/** A value from HTML or JSON as a road type; null when it is none. */
export function roadTypeOf(v: unknown): RoadType | null {
  return typeof v === 'string' && (ROAD_TYPES as readonly string[]).includes(v) ? (v as RoadType) : null;
}

/** "e 40" / "E040" / "r0" → "E40" / "E40" / "R0"; null when the text is not a road number. */
export function parseRoadNumber(text: string | null | undefined): string | null {
  const m = ROAD_NUMBER_RE.exec((text ?? '').trim());
  if (!m) return null;
  return `${(m[1] ?? '').toUpperCase()}${Number(m[2])}`;
}

/** The type a road number says by itself ("R1" → R); null for a street or an unknown code. */
export function roadTypeFromNumber(road: string | null | undefined): RoadType | null {
  const first = (road ?? '').trim().charAt(0).toUpperCase();
  if (!/^[EARN]\s*\d/i.test((road ?? '').trim())) return null;
  return first === 'E' || first === 'A' || first === 'R' || first === 'N' ? first : null;
}

/** The type of a road: what the data says, else what the number says. */
export function resolveRoadType(road: string | null | undefined, roadType?: RoadType | null): RoadType | null {
  return roadType ?? roadTypeFromNumber(road);
}

/** Motorways and rings: E, A and R. */
export function isMotorwayType(type: RoadType | null | undefined): boolean {
  return type === 'E' || type === 'A' || type === 'R';
}

export function isMotorway(road: string | null | undefined, roadType?: RoadType | null): boolean {
  return isMotorwayType(resolveRoadType(road, roadType));
}

/** Motorways before rings before regional roads before streets (list order, heaviest road first). */
const RANK: Record<RoadType, number> = { E: 0, A: 1, R: 2, N: 3, lokaal: 4 };

export function roadTypeRank(type: RoadType | null | undefined): number {
  return type ? RANK[type] : 5;
}

/** Sort order of road numbers: by type (E, A, R, N), then by number: E17, E40, A12, R0, R1, N60. */
export function compareRoads(a: string, b: string): number {
  const num = (r: string): number => Number(r.replace(/^\D+/, '')) || 0;
  return roadTypeRank(roadTypeFromNumber(a)) - roadTypeRank(roadTypeFromNumber(b)) || num(a) - num(b) || a.localeCompare(b);
}

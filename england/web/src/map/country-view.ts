/**
 * The first frame of the map: all of England, fitted into the part of the stage the panel leaves
 * free. Pure numbers (Web Mercator with MapLibre's 512 px tiles), so the phone frame can be tested
 * in Node; map.ts and main.ts use the constants.
 */
import type { BBox } from '../data/filter';

/**
 * All of England, from Land's End to Berwick and from the Isles of Scilly to Lowestoft: the first
 * frame on every screen.
 */
export const ENGLAND_LAND_BOUNDS: BBox = [-6.4, 49.9, 1.8, 55.8];

/**
 * Keeps the camera near England. Wide margins to the south and west: on a phone the first frame
 * puts the country above the half-open sheet, so the lower half of the screen shows the sea far
 * south of Cornwall (test/country-view.test.mjs checks the frame stays inside).
 */
export const MAX_BOUNDS: [[number, number], [number, number]] = [
  [-16, 34],
  [10, 61],
];

/**
 * Phone only: the lowest zoom, low enough that all of England fits above the half-open sheet on a
 * small phone (360×640). The Dutch site's 5.4 was for a country a fifth of the size.
 */
export const MOBILE_MIN_ZOOM = 4.2;

/** Height of the top bar on a phone (tokens.css `--topbar-h`). */
const PHONE_TOPBAR_PX = 56;
/** The half-open sheet covers this share of the stage (ui/panel.ts `HALF_RATIO`). */
const HALF_SHEET_RATIO = 0.5;
/** main.ts `frameCountry` padding. */
const FRAME_PAD = { top: 8, side: 16, belowSheet: 8 };
/** fitBBox's maximum zoom for the country frame. */
const FRAME_MAX_ZOOM = 9;
/** Width of the world at zoom 0 in MapLibre (512 px tiles). */
const WORLD_PX = 512;

const RAD = Math.PI / 180;
const mercatorY = (lat: number): number => Math.log(Math.tan(Math.PI / 4 + (lat * RAD) / 2));
const latOf = (y: number): number => (2 * Math.atan(Math.exp(y)) - Math.PI / 2) / RAD;

/** The zoom at which `bb` just fits into `widthPx` × `heightPx`. */
export function zoomToFit(bb: BBox, widthPx: number, heightPx: number): number {
  const [w, s, e, n] = bb;
  const spanX = ((e - w) / 360) * WORLD_PX;
  const spanY = ((mercatorY(n) - mercatorY(s)) / (2 * Math.PI)) * WORLD_PX;
  return Math.min(Math.log2(widthPx / spanX), Math.log2(heightPx / spanY));
}

export interface PhoneFrame {
  zoom: number;
  /** Latitudes of the top and bottom edge of the map (the whole stage, under the sheet too). */
  north: number;
  south: number;
}

/** The frame main.ts `frameCountry` asks for on a phone of `widthPx` × `heightPx` (CSS pixels). */
export function phoneFrame(widthPx: number, heightPx: number): PhoneFrame {
  const stage = heightPx - PHONE_TOPBAR_PX;
  const covered = Math.round(stage * HALF_SHEET_RATIO);
  const freeHeight = stage - covered - FRAME_PAD.top - FRAME_PAD.belowSheet;
  const freeWidth = widthPx - 2 * FRAME_PAD.side;
  const zoom = Math.min(zoomToFit(ENGLAND_LAND_BOUNDS, freeWidth, freeHeight), FRAME_MAX_ZOOM);
  // Projected units (radians of Mercator y) per screen pixel at that zoom.
  const perPx = (2 * Math.PI) / (WORLD_PX * 2 ** zoom);
  const [, s, , n] = ENGLAND_LAND_BOUNDS;
  // The box centre sits in the middle of the free part: covered/2 px above the stage centre.
  const stageCentre = (mercatorY(s) + mercatorY(n)) / 2 - ((covered + FRAME_PAD.belowSheet - FRAME_PAD.top) / 2) * perPx;
  return {
    zoom,
    north: latOf(stageCentre + (stage / 2) * perPx),
    south: latOf(stageCentre - (stage / 2) * perPx),
  };
}

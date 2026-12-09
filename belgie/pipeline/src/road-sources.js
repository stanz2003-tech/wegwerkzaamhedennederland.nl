/**
 * Sources for numbered roads (Vlaams Verkeerscentrum DATEX II, AWV Werf). Each entry is
 * `{ name, load(ctx) }`; `load` resolves to `{ items, meta }` (see belgie/README.md) and never
 * throws: a source that fails answers with `meta.ok = false`, `meta.error` and no items. The
 * orchestrator (`pipeline.js`) runs them next to GIPOD.
 *
 * What the loaders read from `ctx`; every member is optional:
 * @typedef {object} RoadSourceContext
 * @property {number=} nowMs                          default: the clock
 * @property {typeof fetch=} fetchImpl                default: global fetch
 * @property {Record<string, string>=} fromFile       source name → local file, for offline runs:
 *   `verkeerscentrum` (the XML feed, .gz allowed), `awv` (a Werf_Innames GeoJSON response) and
 *   optionally `awv-omleidingen` (a Werf_Lokale_omleidingen response)
 * @property {{ warn(m: string, f?: object): void, debug(m: string, f?: object): void }=} log
 * @property {((lon: number, lat: number) => { naam: string, prov?: string, provCode?: string } | undefined)=} gemeenteOf
 * @property {{ info: (road: string) => object | undefined, matchRoad: (geometry: object) => import('./wegen/index.js').RoadHit | undefined }=} roads
 *   default: the lookup over the committed road lines (tests pass a stub)
 * @property {((ms: number) => Promise<void>)=} sleep    between download retries (tests)
 *
 * Not used: `cacheDir` (both sources are small and fetched whole) and `registries` (the road
 * lookup reads the committed `static/wegen.json` and `static/wegen-lijnen.json` itself).
 *
 * @typedef {{ name: string, load: (ctx?: RoadSourceContext) => Promise<{ items: object[], meta: object }> }} RoadSource
 */

import { awvSource } from './awv/index.js';
import { verkeerscentrumSource } from './verkeerscentrum/index.js';

/** @type {readonly RoadSource[]} */
export const roadSources = Object.freeze([verkeerscentrumSource, awvSource]);

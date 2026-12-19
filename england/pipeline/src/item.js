/**
 * The internal item every source module produces and `output.js` writes. `props` and `detail`
 * are the exact `ItemProperties` and `ItemDetail` of the data contract (docs/spec.md §5,
 * web/src/data/types.ts); the rest is only used inside the pipeline.
 *
 * @typedef {object} Item
 * @property {string} id                         "SM-<permit>", "NH-<event number>", "TIMS-<id>"
 * @property {'planning' | 'live'} role          live = incidents happening now (live.geojson)
 * @property {'active' | 'upcoming'} state
 * @property {'werk' | 'afsluiting' | 'incident' | 'evenement' | 'overig'} cat
 * @property {{ type: 'Point', coordinates: [number, number] } | { type: 'LineString', coordinates: [number, number][] } | { type: 'MultiLineString', coordinates: [number, number][][] }} geometry
 * @property {[number, number]} mid              representative point, lon lat, 5 decimals
 * @property {string=} provCode                  ONS region code, e.g. "E12000004"
 * @property {Record<string, unknown>} props
 * @property {Record<string, unknown>} detail
 */

export {};

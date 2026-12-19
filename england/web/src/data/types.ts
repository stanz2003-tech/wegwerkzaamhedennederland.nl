/**
 * Data contract between the England pipeline (england/pipeline/src/output.js) and the frontend.
 * It is the Dutch contract v4 with the changes listed in england/docs/spec.md §5. Nulls are
 * omitted in JSON.
 *
 * Files under the data base URL (default `/data/`, production `https://data.<domain>/v1/`):
 *   meta.json                 Meta
 *   werk-actueel.geojson      ItemCollection — works and closures that are active NOW
 *   werk-gepland.geojson      ItemCollection — not active yet, start within 30 days
 *   live.geojson              ItemCollection — TfL incidents happening now (London only)
 *   index/all.json            IndexFile — one compact row per item in the three files above
 *   index/prov/<code>.json    IndexFile — same rows, per ONS region (E12000001…E12000009, `_` = none)
 *   detail/<00..07>.json      DetailShard — full details per item, shard = sha1(id) % 8
 *   roads/<slug>.json         EntityFile — every item on one road (pipeline/static/roads.json)
 *   gemeenten/<slug>.json     EntityFile — every item in one area (county or unitary authority);
 *                             the folder keeps its Dutch name. A place page filters this file.
 *   minor/<slug>.json         MinorFile — works off the road or partly in it, per area; sent at
 *                             most every 6 hours, baked into place pages at build time
 *   manifest.json             Record<path, sha1> of every file above (used by the uploader)
 *
 * The code words of the contract stay Dutch (`dicht`, `werk`, `gemeente` …): they are never shown
 * to a visitor. See england/docs/style-guide.md "Contract codes that stay Dutch".
 */

export type Category =
  | 'werk'
  | 'afsluiting'
  | 'file'
  | 'incident'
  | 'brug'
  | 'evenement'
  | 'overig';

/**
 * The categories England has. `file` (queues) and `brug` (bridge openings) stay in the type
 * because `meta.counts` carries every key of the shared contract, but no source produces them.
 */
export const CATEGORIES: readonly Category[] = [
  'werk',
  'afsluiting',
  'incident',
  'evenement',
  'overig',
] as const;

/** 0 = none/lowest … 4 = highest. */
export type Severity = 0 | 1 | 2 | 3 | 4;

/** M = motorway (blue badge), A = A road (green), B = B road, lokaal = a street or unclassified road. */
export type RoadType = 'M' | 'A' | 'B' | 'lokaal';

export const ROAD_TYPES: readonly RoadType[] = ['M', 'A', 'B', 'lokaal'] as const;

export type Direction = 'positive' | 'negative' | 'both';

/** `probable`: a Street Manager permit whose start date has passed without a start notice. */
export type Probability = 'certain' | 'probable' | 'riskOf';

export type DelayBand =
  | 'negligible'
  | 'upToTenMinutes'
  | 'betweenTenMinutesAndThirtyMinutes'
  | 'betweenThirtyMinutesAndOneHour'
  | 'betweenOneHourAndThreeHours'
  | 'longerThanThreeHours';

/**
 * What the measure means for someone who wants to drive there, computed by the pipeline:
 *
 *   dicht    – the road is closed: a Street Manager `road_closure`, a National Highways closure of
 *              the carriageway in both directions (or no direction named), a TfL street closure.
 *   rijbaan  – one direction or carriageway is closed; the other may be open.
 *   hinder   – passable with disruption: temporary traffic lights, a lane closure, contraflow,
 *              convoy working, stop/go boards, give and take, a closed slip road (`sub` says which:
 *              `SIDE_CLOSURE_SUBS`).
 *   geen     – the works are off the road (`no_carriageway_incursion`): only in `minor/`.
 *   onbekend – the source does not say clearly whether you can get through (an overrunning
 *              closure, a National Highways text the reader does not recognise).
 *
 * Combine with `veh`: when `veh` is present the measure only applies to those groups (a `dicht`
 * with `veh: ['pedestrian']` is a closed footpath, not a closed road).
 */
export type Impact = 'dicht' | 'rijbaan' | 'hinder' | 'geen' | 'onbekend';

/**
 * `sub` of an item whose closure only closes a part of the road that is not the main carriageway.
 * Its verdict is `hinder` unless something heavier applies. The labels follow the style guide.
 */
export const SIDE_CLOSURE_SUBS = {
  entrySlipRoadClosed: 'Entry slip road closed',
  exitSlipRoadClosed: 'Exit slip road closed',
  slipRoadsClosed: 'Entry and exit slip roads closed',
  connectingCarriagewayClosed: 'Link road closed',
  parallelCarriagewayClosed: 'Parallel carriageway closed',
  sideCarriagewayClosed: 'Slip road closed',
} as const;
export type SideClosureSub = keyof typeof SIDE_CLOSURE_SUBS;

/** One measure as the source states it, see `ItemDetail.ms`. */
export interface ReportedMeasure {
  /** Measure type: roadClosed, carriagewayClosures, laneClosures … */
  t: string;
  /** Carriageway(s) the measure lies on: mainCarriageway, entrySlipRoad, exitSlipRoad … */
  cw?: string[];
  /** Vehicle types the measure is for; absent = all traffic. */
  veh?: string[];
  /** Number of lanes closed. */
  n?: number;
  /** Temporary speed limit in mph. */
  spd?: number;
}

/** Vehicle groups a measure applies to. Absent = everyone. `pedestrian`: a footpath closure. */
export type Vehicle = 'car' | 'lorry' | 'bicycle' | 'moped' | 'bus' | 'agricultural' | 'pedestrian' | 'other';

/**
 * One stretch of a time-varying measure: from `start` up to `end` (ISO 8601 UTC, minute
 * precision; start inclusive, end exclusive) the measure applies with impact `imp`, for the
 * vehicle groups `veh` — absent means all traffic. An `end` of '' is an open end.
 */
export type TimelineSegment = [start: string, end: string, imp: Impact, veh?: Vehicle[]];

/** Compact properties shipped inside the GeoJSON files (keep small). */
export interface ItemProperties {
  /**
   * Stable id; the prefix tells the source: `SM-<permit reference>` (Street Manager),
   * `NH-<event>-<road>` (National Highways), `TIMS-<id>` (TfL).
   */
  id: string;
  cat: Category;
  /**
   * What the measure is: a Street Manager traffic management type (`road_closure`,
   * `multi_way_signals`, `give_and_take` …), a measure type of National Highways or TfL
   * (`roadClosed`, `carriagewayClosures`, `laneClosures`, `contraflow` …), or a `SideClosureSub`.
   */
  sub?: string;
  sev: Severity;
  /** Display title, e.g. "M25 J10 to J11" or "Churchill Place, Willington". Max 120 chars. */
  title: string;
  /** Road number as printed on signs: "M25", "A1(M)", "A435". */
  road?: string;
  roadType?: RoadType;
  /** Area (county or unitary authority) the item lies in, e.g. "Kent". */
  gemeente?: string;
  /** Town or village the item lies in, e.g. "Willington". Absent for most National Highways items. */
  woonplaats?: string;
  /** Region name, e.g. "South East". */
  prov?: string;
  /** ISO 8601 UTC, minute precision. */
  start: string;
  /** ISO 8601 UTC; absent = open ended (or an overrunning permit, see `ItemDetail.overrun`). */
  end?: string;
  /** True when a whole road or carriageway is closed (also set on `afsluiting` items). */
  closed?: boolean;
  prob?: Probability;
  /** Short name of who does the works or publishes them: "Thames Water", "National Highways". */
  src: string;
  /** Impact verdict, see `Impact`. */
  imp: Impact;
  /** Vehicle groups the measure applies to; absent = all traffic. */
  veh?: Vehicle[];
  /** True when the measure only applies during certain blocks (National Highways nights). */
  per?: true;
  /** Temporary speed limit in mph, when set. */
  spd?: number;
  /** Number of lanes closed, when known (> 0). */
  lc?: number;
}

/**
 * `ItemDetail.wc`: the Street Manager work category, which says how far ahead the works were
 * planned. `immediate_*` is an emergency or urgent job started without notice.
 */
export type WorkCategory = 'major' | 'standard' | 'minor' | 'immediate_emergency' | 'immediate_urgent' | 'hs2_highway';

/** Full details, loaded on demand from detail/<shard>.json. */
export interface ItemDetail {
  id: string;
  /** Free text of National Highways or TfL; Street Manager permits have none. */
  desc?: string;
  /** Diversion, as the source words it ("Diversion via A11 and A14"). */
  detour?: string;
  /** TfL's advice to drivers ("Use an alternative route."). */
  gevolg?: string;
  /** The street of a permit or TfL disruption: "Churchill Place". */
  street?: string;
  /**
   * The blocks in which the measure applies, ISO pairs, sorted, non-overlapping; present only when
   * the measure has gaps (National Highways: one block per night). An end of '' is an open end.
   */
  periods?: [string, string][];
  /** The timeline: what the measure does when. See the Dutch contract v4; England rarely has it. */
  tl?: TimelineSegment[];
  /** The timeline is complete up to this moment (ISO, exclusive). */
  tlTo?: string;
  lanes?: { closed?: number; open?: number; total?: number };
  /** Temporary speed limit in mph. */
  speed?: number;
  delay?: DelayBand;
  /** Expected delay in seconds. */
  delaySec?: number;
  /** Queue length in metres. */
  queueM?: number;
  /** Where the stretch starts in the direction of travel. */
  from?: string;
  /** Where the stretch ends: "towards <to>". */
  to?: string;
  dir?: Direction;
  /** Full name of who does the works (the promoter) or publishes them. */
  src: string;
  /** Street Manager work status: `planned`, `in_progress`. */
  status?: string;
  /** Link to more information at the source. */
  url?: string;
  /** Vehicle types the measure applies to. */
  vehicles?: string[];
  /** What the works are: "Utility asset works", "Highway repair and maintenance works". */
  works?: string;
  /** The measures exactly as the source states them, at most 8. */
  ms?: ReportedMeasure[];
  /** Ids of items the pipeline folded into this one. */
  related?: string[];
  /** Signed diversion route as a `[lon, lat]` polyline of at most 12 points. */
  detourGeom?: [number, number][];
  /** Last change at the source, ISO 8601 UTC. */
  upd: string;
  /**
   * Which ends of the item were published as a date without a time: `s` the start, `e` the end,
   * `se` both. Print the day, never "00:00". An end date is inclusive: the item runs to the end of
   * that day (the pipeline already moved `end` to the next midnight).
   */
  dateOnly?: 's' | 'e' | 'se';
  /** The works are past their end date and no completion notice has come in. */
  overrun?: true;
  /** With `overrun`: the end date that has passed (ISO). */
  due?: string;
  /** Street Manager work category. */
  wc?: WorkCategory | string;
  /** The highway authority (the council or National Highways) that granted the permit. */
  ha?: string;
  /** What happens to the footway: `walkway` (a temporary walkway), `route` (pedestrians diverted), … */
  fw?: string;
  /** Where in the street the works are: `carriageway`, `footway`, `verge`, `cycleway` … */
  loc?: string[];
  /** A temporary traffic regulation order is needed (a legal closure or restriction). */
  ttro?: true;
  /** The street is traffic-sensitive: works there are limited at busy times. */
  ts?: true;
  /** The reference of the permit or event at its source. */
  ref?: string;
  /** Unique Street Reference Number of the street. */
  usrn?: string;
}

export type DetailShard = Record<string, ItemDetail>;

export type ItemGeometry = GeoJSON.Point | GeoJSON.LineString | GeoJSON.MultiLineString;
export type ItemFeature = GeoJSON.Feature<ItemGeometry, ItemProperties>;
export type ItemCollection = GeoJSON.FeatureCollection<ItemGeometry, ItemProperties>;

/**
 * Compact index row (positional, to keep index/all.json small):
 * [id, cat, sub, sev, title, road, roadType, gemeente, woonplaats, prov, start, end, lon, lat, closed, hind, active,
 *  imp, veh, per, spd, lc]
 * `lon`/`lat` = representative point, 5 decimals. `active` = 1 when in werk-actueel or live.
 * `hind` is always null in England (no hindrance classes in the sources); the position stays so
 * the row keeps the shape of the shared contract.
 */
export type IndexRow = [
  id: string,
  cat: Category,
  sub: string | null,
  sev: Severity,
  title: string,
  road: string | null,
  roadType: RoadType | null,
  gemeente: string | null,
  woonplaats: string | null,
  prov: string | null,
  start: string,
  end: string | null,
  lon: number,
  lat: number,
  closed: 0 | 1,
  hind: null,
  active: 0 | 1,
  imp: Impact,
  veh: Vehicle[] | null,
  per: 0 | 1,
  spd: number | null,
  lc: number | null,
];

export interface IndexFile {
  generated: string;
  rows: IndexRow[];
}

/** One item with everything a page needs: compact feature (with geometry) plus its full detail. */
export interface EntityItem {
  f: ItemFeature;
  d: ItemDetail;
}

/**
 * All items of one road or area, active or planned within 30 days. Items are sorted: active
 * first, then by start. Every road and area of the registries has a file, `items: []` when quiet.
 * `generated` is the latest `upd` of its items (a fixed date when empty), not the run time.
 */
export interface EntityFile {
  generated: string;
  kind: 'road' | 'gemeente';
  /** Display key, e.g. "M25" or "Kent". */
  key: string;
  slug: string;
  items: EntityItem[];
}

/**
 * One row of minor works (tier 2, spec §3): works off the road or partly in it, without traffic
 * control. `[street, place, type, promoter, start, end, active]`; `type` is
 * `some_carriageway_incursion` or `no_carriageway_incursion`; `place` and `end` may be null.
 */
export type MinorRow = [
  street: string,
  place: string | null,
  type: string,
  promoter: string,
  start: string,
  end: string | null,
  active: 0 | 1,
];

export interface MinorFile {
  /** Area slug. */
  area: string;
  rows: MinorRow[];
}

/** Keys of `Meta.sources`. */
export type SourceKey = 'streetManager' | 'nationalHighways' | 'tfl';

export interface SourceMeta {
  url: string;
  ok: boolean;
  /** Records read this run (permits in the state, features, disruptions). */
  situations: number;
  /** True when the source was not fetched again and its last good result was reused. */
  reused?: boolean;
  /** When the source was last fetched successfully, ISO. */
  fetched?: string;
  error?: string;
  /** Street Manager: items published from it. */
  items?: number;
  /** Street Manager: messages read from the receiver this run. */
  messages?: number;
  /** Street Manager: false when messages were left for the next run. */
  complete?: false;
  /** Street Manager: messages were missed (the receiver dropped them before a run read them). */
  gap?: true;
  /** National Highways: how many days ahead its feed reaches. */
  days?: number;
}

/** When a group of deferrable files was last sent, and whether this run sent them (spec §5). */
export interface SentStamp {
  at: string;
  due: boolean;
}

export interface Meta {
  /** ISO 8601 UTC time the data files were generated. */
  generated: string;
  /** Data format version ("4", the shared contract). */
  version: string;
  sources: Partial<Record<SourceKey, SourceMeta>>;
  /** Active items per category (werk-actueel + live). */
  counts: Record<Category, number>;
  /** Items in werk-gepland per category. */
  upcoming: Record<Category, number>;
  /** Items dropped because they had no usable geometry. */
  dropped: number;
  merged?: number;
  unknownTypes: Record<string, number>;
  /** How far ahead the dataset reaches: works that start later than `until` are not in the files. */
  horizon?: { days: number; until: string };
  /** Road and area files: sent every hour. `at` is the "list as of" time of road and area pages. */
  entities?: SentStamp;
  /** Minor works: sent every 6 hours. */
  minor?: SentStamp;
  runMs?: number;
  peakRssMb?: number;
}

/** ONS region codes → names, the nine English regions. `_` (no region) is not listed. */
export const REGIONS: Record<string, string> = {
  E12000001: 'North East',
  E12000002: 'North West',
  E12000003: 'Yorkshire and The Humber',
  E12000004: 'East Midlands',
  E12000005: 'West Midlands',
  E12000006: 'East of England',
  E12000007: 'London',
  E12000008: 'South East',
  E12000009: 'South West',
};

/** Eight shards: the pipeline's DETAIL_SHARDS (england/pipeline/src/output.js). */
export const DETAIL_SHARDS = 8;

/** File layout under the data base URL (default /data/). */
export const DATA_FILES = {
  meta: 'meta.json',
  werkActueel: 'werk-actueel.geojson',
  werkGepland: 'werk-gepland.geojson',
  live: 'live.geojson',
  indexAll: 'index/all.json',
  indexProv: (regionCode: string) => `index/prov/${regionCode}.json`,
  detail: (shard: number) => `detail/${String(shard).padStart(2, '0')}.json`,
  road: (slug: string) => `roads/${slug}.json`,
  gemeente: (slug: string) => `gemeenten/${slug}.json`,
  minor: (areaSlug: string) => `minor/${areaSlug}.json`,
  manifest: 'manifest.json',
} as const;

/**
 * Shard number for an item id: first 8 hex chars of SHA-1(id) mod DETAIL_SHARDS.
 * The pipeline uses node:crypto; the browser uses crypto.subtle (async) — see web/src/data/detail.ts.
 */
export function shardFromHashPrefix(hexPrefix: string): number {
  return Number.parseInt(hexPrefix.slice(0, 8), 16) % DETAIL_SHARDS;
}

/**
 * URL slug shared by the page generator and the client (must be identical everywhere, and equal
 * to the pipeline's england/pipeline/src/slug.js): lowercase, diacritics stripped, apostrophes
 * dropped, anything else not [a-z0-9] becomes "-", collapsed, trimmed. "King's Lynn" →
 * "kings-lynn", "A1(M)" → "a1-m".
 */
export function slugify(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

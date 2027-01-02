/**
 * Data contract between the pipeline (pipeline/src/output.js) and the frontend.
 * Keep in sync with docs/build-contracts.md ("Data files"). Nulls are omitted in JSON.
 *
 * Files under the data base URL (default `/data/`, production `https://data.<domain>/v1/`):
 *   meta.json                 Meta
 *   werk-actueel.geojson      ItemCollection — works/closures/events/other that are active NOW
 *   werk-gepland.geojson      ItemCollection — not active yet, start within 30 days
 *   live.geojson              ItemCollection — files, incidents, bridge openings happening now; beside them the
 *                             closures of the traffic centre (`LiveFile`)
 *   index/all.json            IndexFile — one compact row per item in the three files above
 *   index/prov/<PVxx>.json    IndexFile — same rows, per province (PV20..PV31, `_` = unknown)
 *   detail/<00..31>.json      DetailShard — full details per item, shard = sha1(id) % 32
 *   bruggen.json              BridgeFile — bridge registry with upcoming openings
 *   roads/<slug>.json         EntityFile — every item on one road, geometry + full detail
 *   gemeenten/<slug>.json     EntityFile — every item in one municipality, geometry + full detail
 *   manifest.json             Record<path, sha1> of every file above (used by the uploader)
 *
 * Contract v3 (2026-09-13): `imp`/`veh`/`per`/`spd`/`lc` on every item (impact verdict),
 * `detourGeom` in the detail, the per-road and per-gemeente EntityFiles.
 *
 * Contract v4 (2026-09-23): the verdict gets a time axis. `ItemDetail.tl` says what a measure does
 * WHEN — per stretch of time the impact and the vehicles it applies to — and `ItemDetail.tlTo`
 * says up to when that is known (`Meta.horizon`, added on 2026-09-21, already said how far ahead
 * the whole dataset reaches). v3 flattened every DATEX situation to one window and one verdict: a street works in eight
 * phases, of which only the last closed nothing but the cycle path, read "dicht voor iedereen"
 * for 80 days; a sports event whose closures all fell on the Sunday read "dicht" from Thursday.
 * Everything v3 had is still there, so a v3 reader keeps working. Meta.version = "4".
 */

export type Category =
  | 'werk'
  | 'afsluiting'
  | 'file'
  | 'incident'
  | 'brug'
  | 'evenement'
  | 'overig';

export const CATEGORIES: readonly Category[] = [
  'werk',
  'afsluiting',
  'file',
  'incident',
  'brug',
  'evenement',
  'overig',
] as const;

/** 0 = none/lowest … 4 = highest (from DATEX II overallSeverity). */
export type Severity = 0 | 1 | 2 | 3 | 4;

/** A = rijksweg (red badge), N = provinciale weg (yellow), S = stadsroute, E = Europese weg, lokaal = street. */
export type RoadType = 'A' | 'N' | 'S' | 'E' | 'lokaal';

export type Direction = 'positive' | 'negative' | 'both';

export type Probability = 'certain' | 'probable' | 'riskOf';

export type DelayBand =
  | 'negligible'
  | 'upToTenMinutes'
  | 'betweenTenMinutesAndThirtyMinutes'
  | 'betweenThirtyMinutesAndOneHour'
  | 'betweenOneHourAndThreeHours'
  | 'longerThanThreeHours';

/** Melvin hindrance category: A = most hindrance … E = least. */
export type Hindrance = 'A' | 'B' | 'C' | 'D' | 'E';

/** What comes and goes within the hour; everything else is a measure that lasts. */
export const PASSING_CATEGORIES: ReadonlySet<Category> = new Set<Category>(['file', 'incident', 'brug']);

/**
 * What the measure means for someone who wants to drive there, computed by the pipeline
 * (`pipeline/src/impact.js`) from the DATEX records of the whole situation:
 *
 *   dicht    – the road is closed: `roadClosed`, or `carriagewayClosures` on a local street /
 *              stadsroute (single carriageway), or a bridge opening.
 *   rijbaan  – one carriageway/direction is closed on an A- or N-road; the other direction may
 *              be open (`carriagewayClosures` with roadType A or N). Two such closures that the
 *              road authority filed per direction for the same place and times are `dicht`.
 *   hinder   – passable with hindrance: lane(s) closed, narrowed or deviated, a temporary speed
 *              limit, a queue/incident, or an expected delay of ten minutes or more. Since
 *              2026-11-12 also a closure of only an on-ramp, off-ramp, connecting carriageway or
 *              parallel carriageway: through traffic drives on. `sub` then says which part
 *              (`SIDE_CLOSURE_SUBS`).
 *   geen     – no or negligible effect on traffic (events without measures, `negligible` delay).
 *   onbekend – not enough information in the records.
 *
 * Combine with `veh`: when `veh` is present the measure only applies to those vehicle groups
 * (a `dicht` with `veh: ['bicycle','moped']` is a closed cycle path, not a closed road).
 */
export type Impact = 'dicht' | 'rijbaan' | 'hinder' | 'geen' | 'onbekend';

/**
 * `sub` of an item whose closure only closes a part of the road that is not the main carriageway
 * (pipeline/src/impact.js `sideSubOf`). Its verdict is `hinder` unless something heavier applies.
 */
export const SIDE_CLOSURE_SUBS = {
  entrySlipRoadClosed: 'Oprit dicht',
  exitSlipRoadClosed: 'Afrit dicht',
  slipRoadsClosed: 'Op- en afrit dicht',
  connectingCarriagewayClosed: 'Verbindingsweg dicht',
  parallelCarriagewayClosed: 'Parallelbaan dicht',
  sideCarriagewayClosed: 'Op- of afrit dicht',
} as const;
export type SideClosureSub = keyof typeof SIDE_CLOSURE_SUBS;

/** One measure as the road authority filled it in, see `ItemDetail.ms`. */
export interface ReportedMeasure {
  /** DATEX type: roadClosed, carriagewayClosures, laneClosures, speedRestrictionInOperation, followDiversionSigns … */
  t: string;
  /** DATEX carriageway(s) the measure lies on: mainCarriageway, entrySlipRoad, exitSlipRoad, connectingCarriageway … */
  cw?: string[];
  /** DATEX vehicle types the measure is for; absent = all traffic. */
  veh?: string[];
  /** Number of lanes closed. */
  n?: number;
  /** Temporary speed limit in km/h. */
  spd?: number;
}

/** Vehicle groups a measure applies to (DATEX `forVehiclesWithCharacteristicsOf`). Absent = everyone. */
export type Vehicle = 'car' | 'lorry' | 'bicycle' | 'moped' | 'bus' | 'agricultural' | 'other';

/**
 * One stretch of a time-varying measure (contract v4): from `start` up to `end` (ISO 8601 UTC,
 * minute precision; start inclusive, end exclusive) the measure applies with impact `imp`, for
 * the vehicle groups `veh` — absent means all traffic. An `end` of '' is an open end: the item
 * runs on without a known end. See `ItemDetail.tl`.
 */
export type TimelineSegment = [start: string, end: string, imp: Impact, veh?: Vehicle[]];

/** Compact properties shipped inside the GeoJSON files (keep small: ~15 keys). */
export interface ItemProperties {
  /** DATEX II situation id, stable across runs (prefix tells the publisher: NDW03_, RWS01_, NLRWS_, BMS01_ …). */
  id: string;
  cat: Category;
  /** DATEX II sub type: laneClosures, roadClosed, carriagewayClosures, speedRestrictionInOperation,
   *  slowTraffic, stationaryTraffic, accident, brokenDownVehicle, bridgeSwingInOperation, festival …
   *  Or one of the pipeline's own `SideClosureSub` values: the closure only closes that part. */
  sub?: string;
  sev: Severity;
  /** Display title, e.g. "A7 · Afsluitdijk" or "Asterdkraag, Breda". Max 120 chars. */
  title: string;
  /** Road number as printed on signs: "A2", "N57", "s100". */
  road?: string;
  roadType?: RoadType;
  /** Municipality (gemeente) the item lies in. */
  gemeente?: string;
  /** Place (woonplaats) the item lies in. */
  woonplaats?: string;
  /** Province name, e.g. "Noord-Holland". */
  prov?: string;
  /** ISO 8601 UTC, minute precision. */
  start: string;
  /** ISO 8601 UTC; absent = open ended. */
  end?: string;
  /** True when a whole road or carriageway is closed (also set on `afsluiting` items). */
  closed?: boolean;
  hind?: Hindrance;
  prob?: Probability;
  /** Short publisher name, e.g. "Rijkswaterstaat", "Gemeente Breda", "Provincie Utrecht". */
  src: string;
  /** Impact verdict, see `Impact`. */
  imp: Impact;
  /** Vehicle groups the measure applies to; absent = all traffic. */
  veh?: Vehicle[];
  /**
   * True when the measure varies over time: it only applies during certain blocks (e.g. nightly),
   * its impact changes from phase to phase, or its timeline is only known up to `tlTo`. Details in
   * `ItemDetail.periods` / `tl` / `tlTo` (v4). `imp` is the heaviest verdict over the whole
   * timeline, for the map colour when no detail is loaded; `veh` is everyone the measure concerns
   * in any stretch with an effect (absent as soon as one such stretch is for all traffic).
   */
  per?: true;
  /** Temporary speed limit in km/h, when set. */
  spd?: number;
  /** Number of lanes closed, when known (> 0). */
  lc?: number;
  /**
   * Nobody gets through either way (pipeline/src/both-ways-mark.js, since January 2027): `melding` = this measure
   * shuts both directions, what the detail says too (`closedBothWays`); `samen` = it shuts one, and another measure
   * shuts the other direction of the same stretch in the same hours. Absent = one direction, or not known.
   */
  both?: 'melding' | 'samen';
  /**
   * The publisher's own words shut it for these groups and no record does ("Weg dicht voor fietsers", the check
   * `tekst-groep`): for them the verdict is `onbekend`, never "Doorrijden mogelijk". `imp` is that of everyone else.
   */
  ban?: Vehicle[];
}

/** Full details, loaded on demand from detail/<shard>.json. */
export interface ItemDetail {
  id: string;
  /** Public comments (commentType warning/other), never internalNote. */
  desc?: string;
  /** Detour description (reroutingItineraryDescription). */
  detour?: string;
  /**
   * Melvin's "gevolg voor het verkeer" as the publisher chose it ("Weg dicht in beide richtingen",
   * "Geen gevolgen voor verkeer" …). Often the only comment, and dropped from the title in favour
   * of the street, so this is the one place the site shows it.
   */
  gevolg?: string;
  /**
   * The geocoded street (PDOK, the road nearest the midpoint) of a melding without a road number:
   * "Nedereindseweg". The title only shows it when the publisher wrote no comment of its own; the
   * page per closed street (data/street.ts) needs the name itself. Absent on numbered roads, when
   * the geocoder knew no street, and in files from before 2026-12-04.
   */
  street?: string;
  /**
   * Where the verdict and the publisher's own words disagree, or where the verdict was read from
   * those words instead of a measure record (pipeline/src/consistency.js). The site explains each
   * one; the verdict itself is never softened by it. Absent when everything agrees.
   */
  chk?: ConsistencyCheck[];
  /**
   * The blocks in which the measure applies, ISO pairs, sorted, non-overlapping; present only when
   * the measure has gaps. Since v4 built from every DATEX record's own validity (v3 read the main
   * record only), so these are the stretches of `tl` merged regardless of impact. An end of '' is
   * an open end. When `tl` is present it is authoritative for the verdict; when it is absent the
   * item's `imp`/`veh` hold in every block.
   */
  periods?: [string, string][];
  /**
   * Contract v4 — the timeline: what the measure does when. Sorted, non-overlapping segments
   * `[start, end, imp, veh?]`; between two segments the measure does not apply. `veh` absent means
   * all traffic. Present only when the verdict differs between stretches; a measure without `tl`
   * applies with the item's own `imp`/`veh` in every block of `periods`, or for its whole
   * [start, end] when there are no periods either. A stretch covered only by an umbrella period
   * (one period spanning the whole measure next to the real working days) reads 'onbekend'.
   *
   * Built from the validity of every DATEX situation record separately, so a phase that only
   * closes the cycle path, or a closure that only happens on the Sunday, gets its own verdict.
   * Starts at local midnight of the day of the run and covers 31 days; a last stretch whose
   * verdict does not change after that runs on to the item's end, otherwise the timeline stops at
   * `tlTo`. The file therefore changes once a day rather than with every run. Never present on
   * live items (actueel beeld): what the live feed publishes is in force now.
   */
  tl?: TimelineSegment[];
  /**
   * Contract v4 — the timeline is complete up to this moment (ISO, exclusive). For a moment at
   * or after `tlTo` and before the item's `end`, the honest answer is "not known yet", never "no
   * hindrance": the verdict still changes after it, so what `tl` / `periods` say stops there.
   * Absent when the timeline covers the whole item.
   */
  tlTo?: string;
  lanes?: { closed?: number; open?: number; total?: number };
  /** Temporary speed limit in km/h. */
  speed?: number;
  delay?: DelayBand;
  /** Expected delay in seconds (files, some works). */
  delaySec?: number;
  /** Queue length in metres (files). */
  queueM?: number;
  /** Where the stretch starts in the direction of travel (VILD name). */
  from?: string;
  /** Where the stretch ends, i.e. the direction of travel: "richting <to>". */
  to?: string;
  dir?: Direction;
  /** Full publisher / road authority name as published. */
  src: string;
  /** Melvin planning status: published, running, final, alignmentFinished, initial … */
  status?: string;
  /** Link to more information at the road authority (melvin.ndw.nu, ltc.andes.nl …). */
  url?: string;
  /** Vehicle types the measure applies to (bicycle, lorry …). */
  vehicles?: string[];
  /** Type of works / cause label, e.g. "resurfacingWork", "bridge". */
  works?: string;
  /**
   * The measures exactly as the road authority filled them in, at most 8, duplicates removed. The
   * detail view lists them under the site's own verdict ("Zo meldt de wegbeheerder het"), so a
   * reader can see what "Afrit dicht" or "Weg dicht" was read from. Absent in older files.
   */
  ms?: ReportedMeasure[];
  /**
   * Ids of the situations the pipeline folded into this one. Rijkswaterstaat publishes a running
   * roadwork twice: the planning object in the Melvin planning feed (`RWS01_SM1013188_D2`) and
   * the actual measure in actueel_beeld (`RWS01_SM1013188_D2_WWA`). The actual measure survives,
   * the planning id lands here, and every field only the planning item knew is copied over.
   * Absent when nothing was merged. See `pipeline/src/dedup.js` and `pipeline/README.md`.
   */
  related?: string[];
  /**
   * Signed detour route (`sit:alternativeRoute` of the rerouting record) as a simplified
   * `[lon, lat]` polyline of at most 12 points, WGS84, 5 decimals. Used to draw the detour on
   * the map and to open it as a Google Maps route with waypoints. Absent when the wegbeheerder
   * published no detour geometry. A route that cars may follow comes before one that is only for
   * others (since 2026-12-24).
   */
  detourGeom?: [number, number][];
  /**
   * Whom the route in `detourGeom` is for, only present when cars may not follow it: the publisher
   * filed no route for cars, but one for cyclists (`['bicycle']`) or lorries.
   */
  detourVeh?: Vehicle[];
  /** Last change of the situation, ISO 8601 UTC. */
  upd: string;
}

/**
 * `gevolg-dicht` / `tekst-dicht`: the verdict comes from the publisher's label or sentence (`q`),
 * there is no closure record. `gevolg-auto`: the label "weg dicht" (`q`) made a closure count for
 * cars that its own vehicle list (`v`) left out. `gevolg-periode`: that label made the open-ended
 * period after a single working period read as the closure. `jaarmelding`: that label over a whole
 * calendar year, which is not read as a year of closure (`onbekend`). `tekst-fietspad`: closed for cars while the text (`q`) only names a
 * cycle or foot path. `gevolg-geen` / `gevolg-langzaam`: closed while the label (`q`) says "Geen
 * gevolgen voor verkeer" / "Beperking voor langzaam verkeer". `correctie`: Wegwerk corrected the
 * publisher's data by hand (pipeline/static/correcties.json), `q` = why. `langs-werk`: Rijkswaterstaat
 * files the carriageway as closed for weeks while the traffic is led past the works, so it is not
 * shown as closed (pipeline/src/long-closures.js); `q` = the sentence that says so, if there is one.
 * `langs-werk-project`: the project such a measure belongs to.
 *
 * Since 2027-01-02 the sentence (`q`) in which the publisher says more than his data does
 * (pipeline/src/own-words.js). Over a road that is not filed as closed: `tekst-sluit` ("Molenbrug
 * dicht": the verdict is `onbekend`) and `tekst-groep` (shut for one kind of traffic: `ban`). Over a
 * closure: `tekst-soms` (only at certain hours, or for some minutes at a time; `per` without known
 * periods), `tekst-deel` (only a parallel road or a ramp, and no record shuts the road itself) and
 * `tekst-langs` (traffic gets past).
 */
/**
 * `tekst-beide`: the records hold a closed carriageway, and the text or the label (`q`) says the
 * road is shut both ways. `paar-beide`: the road authority filed each direction as its own melding for the same
 * place and times; `q` = the id of the other one.
 */
export type ConsistencyCode =
  | 'correctie'
  | 'langs-werk'
  | 'langs-werk-project'
  | 'gevolg-dicht'
  | 'gevolg-auto'
  | 'gevolg-periode'
  | 'jaarmelding'
  | 'tekst-dicht'
  | 'tekst-beide'
  | 'paar-beide'
  | 'tekst-fietspad'
  | 'tekst-sluit'
  | 'tekst-groep'
  | 'tekst-soms'
  | 'tekst-deel'
  | 'tekst-langs'
  | 'gevolg-geen'
  | 'gevolg-langzaam';
export interface ConsistencyCheck {
  c: ConsistencyCode;
  /** The publisher's words the check is about, verbatim; absent when they hold contact details. */
  q?: string;
  /** `gevolg-auto`: the vehicle groups the publisher's closure named. */
  v?: Vehicle[];
}

export type DetailShard = Record<string, ItemDetail>;

export type ItemGeometry = GeoJSON.Point | GeoJSON.LineString | GeoJSON.MultiLineString;
export type ItemFeature = GeoJSON.Feature<ItemGeometry, ItemProperties>;
export type ItemCollection = GeoJSON.FeatureCollection<ItemGeometry, ItemProperties>;
/** A feature of live.geojson: since 2027-01-02 with the detail of the item, as in an `EntityItem`. */
export type LiveFeature = ItemFeature & { d?: ItemDetail };
/** live.geojson as the pages use it (`liveFileOf` in load.ts). */
export interface LiveFile {
  /** When the pipeline made it; null in data of before 2027-01-02. */
  generated: string | null;
  /** What passes within the hour: the queues, the accidents and the open bridges of now. All that the map reads. */
  features: LiveFeature[];
  /** What the traffic centre shut. The file of the road has it after the next change of the planning. */
  closures: LiveFeature[];
}

/**
 * Compact index row (positional, to keep index/all.json small):
 * [id, cat, sub, sev, title, road, roadType, gemeente, woonplaats, prov, start, end, lon, lat, closed, hind, active,
 *  imp, veh, per, spd, lc, both, ban]
 * `lon`/`lat` = representative point (midpoint of the geometry), 5 decimals.
 * `active` = 1 when in werk-actueel or live, 0 when in werk-gepland.
 * Positions 17–21 were added in contract v3; readers must treat a 17-element row as `imp: 'onbekend'`.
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
  hind: Hindrance | null,
  active: 0 | 1,
  imp: Impact,
  veh: Vehicle[] | null,
  per: 0 | 1,
  spd: number | null,
  lc: number | null,
  /** `ItemProperties.both`. */
  both: 'melding' | 'samen' | null,
  /** `ItemProperties.ban`. */
  ban: Vehicle[] | null,
];

export interface IndexFile {
  generated: string;
  rows: IndexRow[];
}

/** Cyclists and pedestrians; buses too; trains. */
export type BridgeOver = 'fiets' | 'bus' | 'spoor';

export interface BridgeEntry {
  /** RIS-index code, e.g. "NLSPL002120533400126" (also the DATEX externalLocationCode). */
  id: string;
  /** URL slug used for /brug/<slug>/ (from the static registry). */
  slug: string;
  /** Bridge name when known (VILD / registry), else a descriptive fallback like "Brug in de N231 bij Aalsmeer". */
  name: string;
  road?: string;
  water?: string;
  gemeente?: string;
  woonplaats?: string;
  prov?: string;
  lon: number;
  lat: number;
  /** What goes over the bridge, when that is not cars. */
  over?: BridgeOver;
  /** True when a bridgeSwingInOperation record for this bridge is active now. */
  openNow: boolean;
  /** Planned openings in the next 7 days as [start, end] ISO pairs, sorted, max 50. */
  openings: [string, string][];
}

export interface BridgeFile {
  generated: string;
  bridges: BridgeEntry[];
}

/** One item with everything a page needs: compact feature (with geometry) plus its full detail. */
export interface EntityItem {
  f: ItemFeature;
  d: ItemDetail;
}

/**
 * All items of one entity (a road such as "A2", or a gemeente), active or planned within 30 days,
 * so an entity page can answer "kan ik op <datum> over de A2?" exactly: it has the geometry for
 * its map, the impact verdict and vehicle groups, and the recurring `periods` for nightly works,
 * without loading the national collections or 32 detail shards.
 * `roads/<slug>.json` for every road in pipeline/static/wegen.json that has items;
 * `gemeenten/<slug>.json` for every gemeente in pipeline/static/plaatsen.json that has items.
 * Items are sorted: active first, then by start. Since 2026-11-12 an entity without items has a
 * file with `items: []` (it overwrites the last file the data host still held); an absent file
 * still means no items.
 */
export interface EntityFile {
  generated: string;
  kind: 'road' | 'gemeente';
  /** Display key, e.g. "A2" or "Utrecht". */
  key: string;
  slug: string;
  items: EntityItem[];
}

export interface SourceMeta {
  url: string;
  ok: boolean;
  /** DATEX publicationTime of the file that was processed. */
  publicationTime?: string;
  lastModified?: string;
  etag?: string;
  /** True when the feed was unchanged (ETag) and the previous result was reused. */
  reused?: boolean;
  situations: number;
  error?: string;
}

export interface Meta {
  /** ISO 8601 UTC time the data files were generated. */
  generated: string;
  /** Data format version, e.g. "1". Bump on breaking changes. */
  version: string;
  sources: Record<string, SourceMeta>;
  /** Active items per category (werk-actueel + live). */
  counts: Record<Category, number>;
  /** Items in werk-gepland per category. */
  upcoming: Record<Category, number>;
  /** Features dropped because they had no usable geometry / coordinates outside NL. */
  dropped: number;
  /**
   * Double publications folded into one item this run: a planning situation plus the actual
   * measure that describes the same work (see `ItemDetail.related`). Absent in older files.
   */
  merged?: number;
  /** Situation record types the classifier did not recognise (went to `overig`). */
  unknownTypes: Record<string, number>;
  /**
   * How far ahead the dataset reaches: measures that start later than `until` are not in the
   * files at all. Without this the site answered a question about a date six weeks out with
   * "Geen hinder gemeld" — the same sentence it uses for a genuinely quiet road — while it simply
   * had no data. Absent in older files, in which case the horizon is unknown and the answer
   * must not claim more than it knows.
   */
  horizon?: { days: number; until: string };
  /** Wall time of the run in ms and peak RSS in MB (for monitoring). */
  runMs?: number;
  peakRssMb?: number;
}

/** Province codes as used by PDOK/CBS (PV20 Groningen … PV31 Limburg). */
export const PROVINCES: Record<string, string> = {
  PV20: 'Groningen',
  PV21: 'Friesland',
  PV22: 'Drenthe',
  PV23: 'Overijssel',
  PV24: 'Flevoland',
  PV25: 'Gelderland',
  PV26: 'Utrecht',
  PV27: 'Noord-Holland',
  PV28: 'Zuid-Holland',
  PV29: 'Zeeland',
  PV30: 'Noord-Brabant',
  PV31: 'Limburg',
};

export const DETAIL_SHARDS = 32;

/** File layout under the data base URL (default /data/). */
export const DATA_FILES = {
  meta: 'meta.json',
  werkActueel: 'werk-actueel.geojson',
  werkGepland: 'werk-gepland.geojson',
  live: 'live.geojson',
  indexAll: 'index/all.json',
  indexProv: (provCode: string) => `index/prov/${provCode}.json`,
  detail: (shard: number) => `detail/${String(shard).padStart(2, '0')}.json`,
  bruggen: 'bruggen.json',
  road: (slug: string) => `roads/${slug}.json`,
  gemeente: (slug: string) => `gemeenten/${slug}.json`,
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
 * URL slug shared by the page generator and the client (must be identical everywhere):
 * lowercase, diacritics stripped, anything not [a-z0-9] becomes "-", collapsed, trimmed.
 * "'s-Hertogenbosch" → "s-hertogenbosch", "Bergen (NH)" → "bergen-nh", "A12 hrb" → "a12-hrb".
 */
export function slugify(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

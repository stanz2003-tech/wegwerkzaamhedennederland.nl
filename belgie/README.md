# Wegwerkzaamheden België (`belgie/`)

Sibling of the Dutch site in this repository, for Flanders first (Brussels and Wallonia may follow).
Domain: `wegwerkzaamhedenbelgie.be`. It keeps the Dutch site's **data contract**
(`web/src/data/types.ts`, `docs/build-contracts.md`) so the web app, the page generator and the
infrastructure can be reused; only the ingest is new.

Nothing in `web/`, `pipeline/` or `infra/` of the Dutch site may change for this. Generic modules
of the Dutch pipeline are **imported**, not copied (`../../pipeline/src/…`): `fetch.js`, `time.js`,
`slug.js`, `log.js`, and the pure helpers of `output.js`. Anything that needs a Belgian variant
lives here.

```
belgie/
  pipeline/   @wegwerk-be/pipeline   fetch → items → contract files (Node ≥ 22, ESM, node:test)
  web/        @wegwerk-be/web        copy of web/, adapted (Vite + TypeScript, generated pages)
  docs/                              Dutch docs for the owner
```

## Wording

Flemish users search **"wegenwerken"**, never "wegwerkzaamheden" (Google Trends BE: 28 vs 0.2).
The domain is a brand choice by the owner; every title, H1, description and body text uses
"wegenwerken", "werken", "omleiding", "afgesloten", "hinder", "file". Roads are searched by
E-number and ring (E40, E17, E19, E313, E314, E34, E403, A12, R0, R1, R4, N60 …), not by A-number.

## Sources (all: Modellicentie gratis hergebruik Vlaanderen v1.0 — commercial reuse allowed,
attribution required, never suggest an official status)

| Source | Endpoint (no key) | Used for |
|---|---|---|
| GIPOD (Athumi / Digitaal Vlaanderen) | WFS `https://geo.api.vlaanderen.be/GIPOD/wfs`, layers `GIPOD:HINDER`, `GIPOD:HINDERGEVOLG`, `GIPOD:OMLEIDING`, `GIPOD:OMLEIDINGGEVOLG`, `GIPOD:INNAME` | Primary: every municipal street. One row per zone (`HINDER`) or zone × consequence (`HINDERGEVOLG`); max 10,000 rows per request, page with `startIndex`; `srsName=EPSG:4326`; `CQL_FILTER` works |
| Vlaams Verkeerscentrum | `https://www.verkeerscentrum.be/uitwisseling/datex2v3full` (DATEX II v3, every minute, geometry EPSG:31370, AlertC table BE 601) | What is happening now on motorways and main roads: lane/road closures, works, jams (`AbnormalTraffic`), accidents |
| AWV Werf | WFS `https://opendata.apps.mow.vlaanderen.be/opendata-geoserver/awv/wfs`, layers `awv:Werf_Innames`, `awv:Werf_Lokale_omleidingen` | Planned works on regional roads and motorways with road number (`Ident8`) and `GIPOD_ID` |
| VRBG2025 | WFS `https://geo.api.vlaanderen.be/VRBG2025/wfs`, layer `Refgem` (285 municipalities, `NISCODE`, `NAAM`), generalised `RefgemG10`/`RefgemG100` | Municipality of an item (point in polygon), municipality registry |
| Geolocation API | `https://geo.api.vlaanderen.be/geolocation/v4/Location?latlon=<lat>,<lon>` and `?q=` | Street name, postcode (→ place) per item; site search |
| Basisregisters | `https://api.basisregisters.vlaanderen.be/v2/postinfo` | Place names per postcode (deelgemeenten) |

Required attributions (shown on /colofon/ and in the map attribution): "Bron: GIPOD, Digitaal
Vlaanderen", "Bron: Vlaams Verkeerscentrum", "Bron: AWV" with the date of the last update, and
"bevat overheidsinformatie, verkregen onder de modellicentie voor gratis hergebruik Vlaanderen v1.0".

**Never publish** `ContactOrganisations` / `HindranceContactOrganisations` (e-mail addresses and
phone numbers); strip e-mail addresses and phone numbers from free text.

Not available: an open feed for bridge openings (so `bruggen.json` is written with an empty list
and there are no /brug/ or /tunnel/ pages in the first version).

## Item mapping (the contract stays as it is)

An item is `{ id, role: 'planning'|'live', state: 'active'|'upcoming', cat, geometry, mid,
provCode, props (ItemProperties), detail (ItemDetail) }`, exactly what `pipeline/src/output.js`
writes. Geometry is `Point | LineString | MultiLineString` in WGS84, 5 decimals.

### GIPOD → item (one item per `HindranceGipodId`)

- `id`: `GIPOD_<HindranceGipodId>`.
- Keep a hindrance only when at least one consequence concerns motorised traffic or cyclists.
  Parking bans only, pedestrians only: dropped (terraces, containers, skips are most of GIPOD).
- `imp` (the verdict, heaviest consequence wins) and `veh`:

  | GIPOD consequence | `imp` | `veh` |
  |---|---|---|
  | Geen doorgang voor gemotoriseerd verkeer (all variants: uitgezonderd plaatselijk verkeer / hulpdiensten / openbaar vervoer) | `dicht` | absent (all traffic) |
  | Afgesloten in 1 rijrichting (all variants) | `rijbaan` | absent |
  | Beperkte doorgang (versmalde rijstroken, vermindering van rijstroken), wisselend verkeer, snelheidsbeperking | `hinder` | absent |
  | Hoogte-, breedte-, gewichtsbeperking | `hinder` | `['lorry']` |
  | Geen doorgang voor fietsers (and nothing for motorised traffic) | `dicht` | `['bicycle','moped']` |
  | Beperkte doorgang voor fietsers (and nothing for motorised traffic) | `hinder` | `['bicycle','moped']` |
  | anything not in the table | `onbekend`, counted in `Meta.unknownTypes` | |

  The full consequence taxonomy is at `https://gipod.api.vlaanderen.be/api/v1/taxonomies/…`; every
  value in it must be mapped explicitly, with a test.
- `detail.gevolg`: the consequences as GIPOD words them, joined, so "uitgezonderd plaatselijk
  verkeer" is always visible next to the verdict.
- `cat`: `evenement` when the hindrance is the consequence of an event (`HindranceConsequenceOf`
  contains `/events/`), `afsluiting` when `imp` is `dicht` or `rijbaan` for motorised traffic and
  it is not an event, otherwise `werk`. `closed: true` when `imp` is `dicht`.
- `sev`: 3 for `dicht`, 2 for `rijbaan` or `SevereHindrance`, 1 otherwise.
- `start` / `end`: `HindranceStart` / `HindranceEnd` (UTC, minute precision). The WFS has one
  window per hindrance; no `periods` / `tl` in the first version.
- Geometry: the HinderZone polygons (WerfZone when there is no HinderZone) as the simplified
  outer rings, a `MultiLineString`; `mid` is the centroid of the largest zone.
- `gemeente`, `prov`, `provCode`: point in polygon on VRBG2025 with `mid`.
- `detail.street`, `woonplaats`: reverse geocoding of `mid` (cached in `cache/geocode.json`, a
  bounded number of new lookups per run; an item without a lookup yet is still published).
- `title`: "<street>, <woonplaats or gemeente>"; without a street the cleaned description, else
  "<gemeente>". Max 120 chars.
- `src`: `HindranceOwner` ("Stad Geel"); `detail.desc`: `HindranceDescription` plus the description
  of the work it belongs to, contact data stripped; `detail.upd`: `HindranceLastModifiedOn`.
- `detail.detour` / `detourGeom`: the `OMLEIDING` rows of the hindrance for motorised traffic
  (≤ 12 points).
- Windows: `werk-actueel` = active now; `werk-gepland` = starts within 30 days (same as NL).

### Verkeerscentrum DATEX II → item (one item per situation)

- `id`: `VC_<situation id>`. `role: 'live'` for jams and incidents (→ `live.geojson`), `planning`
  for management and works records that are active now (→ `werk-actueel.geojson`).
- `roadClosed` → `dicht`; `carriagewayClosures` → `rijbaan`; `laneClosures`, `narrowLanes`,
  `newRoadworksLayout`, speed limits, `MaintenanceWorks` → `hinder` (`lc` when the number of
  closed lanes is known); `AbnormalTraffic` → cat `file`, `hinder`; accidents and obstructions →
  cat `incident`. Unknown record types → `overig` + `Meta.unknownTypes`.
- Geometry: `gmlLineString` EPSG:31370 (Belgian Lambert 72) → WGS84. Beware: `pointByCoordinates`
  carries Lambert values in `latitude`/`longitude`.
- The feed has no road number or name: match the geometry to `static/wegen.json` road lines.

### AWV Werf → item

- `id`: `AWV_<Werf_ID>_<n>`; skipped when its `GIPOD_ID` is already a published GIPOD item with a
  verdict (then only the road number is copied onto that item).
- Only statuses that mean planned or running; never `Geannuleerd`, `NietConcreetGepland`,
  `Uitgevoerd`.
- `Ident8` → road number ("N3680001" → N368, "A0100001" → A10 = **E40** for display).
- `Innametypes`: "Volledige rijbaan" → `rijbaan`; "Rijstrook n" → `hinder` with `lc`;
  "Pechstrook" only → `geen`.

## Registries (`pipeline/static/`, same shape as the Dutch ones)

- `plaatsen.json`: `{ version, source, gemeenten: [{ code (NIS), naam, slug, prov, provCode, lon,
  lat }], woonplaatsen: [{ code (postcode), naam, slug, gemeente, gemeenteCode, prov, provCode,
  lon, lat }] }`. Province codes are ISO 3166-2: `BE-VAN`, `BE-VLI`, `BE-VOV`, `BE-VBR`, `BE-VWV`.
- `gemeenten-geo.json`: generalised municipality polygons for point in polygon.
- `wegen.json`: `{ version, source, roads: [{ road, slug, type, names, lon, lat, bbox, points,
  aliases }] }`. `road` is what people search and what signs show: "E40", "R1", "A12", "N60".
  `type`: `E` (motorway with an E-number), `A` (motorway without), `R` (ring), `N`.
  `aliases` holds the administrative number ("A10" for the E40).
- `wegen-lijnen.json`: simplified centre lines per road for matching and for the road pages.

## Running

```
npm run data -w @wegwerk-be/pipeline      # fetch everything, write belgie/web/public/data
npm test -w @wegwerk-be/pipeline
npm test -w @wegwerk-be/web
```

The run exits with code 2 when validation fails (too few items, a source that returned nothing
while the previous run had thousands): the previous data stays online.

CLI of `bin/run.js`: `--out` (required), `--cache` (default `cache`), `--now`, `--from-file
name=path` (gipod, verkeerscentrum, awv, awv-omleidingen), `--no-geocode`, `--geocode-max` (400),
`--gipod-max-age` (30 min), `--force`, `--verbose`. Exit 0 ok; 1 all sources failed or unwritable
output; 2 GIPOD below 4,000 items. `bin/check-waarheid.js --out <dir>` compares the output with a
fresh GIPOD read.

IndexNow (Bing and the other IndexNow engines; Google does not take part): workflow
`indexnow-belgie.yml` runs `belgie/infra/indexnow.mjs` daily at 05:21 UTC, after Deploy België.
It sends new sitemap URLs and road/gemeente pages whose data changed, and keeps its state in
`belgie/infra/indexnow-state.json`. The key is `indexnow.key` in `web/site.config.json`, served as
`/<key>.txt`. A site IndexNow has not verified yet ends green with a warning and retries the next
day. Try it without sending: `node belgie/infra/indexnow.mjs --dry-run --data-base <BE_DATA_BASE>`.

## As built (2026-12-09): where the code differs from the design above

- **Cache.** `cache/geocode.json` is committed (by Data België). `cache/last/` is not: the last
  GIPOD download (`gipod.json`, ~11 MB, still holds contact fields), the last good items of each
  road source (`road-<name>.json`) and the uploader's manifest. The workflow keeps it with the
  Actions cache, saved on runs that fetched GIPOD.
- **A road source that fails** is replaced by its last good items for 45 minutes (Verkeerscentrum)
  or 6 hours (AWV), without the items that ended since; `meta.sources.<name>` then says
  `ok: false, stale: true`. GIPOD falls back to its last download for up to 6 hours.
- **AWV ↔ GIPOD.** `GIPOD_ID` of AWV equals the GIPOD *work* id (INNAME `GipodId`, the item's
  `parentId`), not `HindranceGipodId` (40 of 40 matched live). The AWV item is only left out when a
  GIPOD hindrance of that work says at least as much, for the same vehicles, in an overlapping
  period; the road number goes to the GIPOD items either way. AWV ids are
  `AWV_<Werf_ID>_<first 8 hex of the inname uuid>`, because a running number shifted between runs.
- **Verkeerscentrum ↔ the rest** share no id: a *planned* Verkeerscentrum item makes way for an item
  on the same road, overlapping in time, within 500 m, with a verdict at least as heavy
  (`src/doubles.js`). Live items always stay. Verkeerscentrum ids carry a `-<n>` suffix so that their
  details share one detail shard (`src/shard-pin.js`): live queues then change one shard, not 32.
- **Determinism.** `generated` in index, entity and `bruggen.json` files is the latest item update,
  not the run time; only `meta.json` knows the run. Two runs over the same input give the same bytes.
- **R2 writes.** On a run that replays GIPOD, roads/ and gemeenten/ change only through live queues;
  Data België defers them to the next GIPOD fetch (`--skip-prefix`). Measured 8 Dec: 67 changed files
  per replay run, of which 56 entity files.
- **Privacy.** Contact fields are never read. `src/text.js` removes e-mail addresses (also "(at)",
  "[dot]"), Belgian and foreign phone numbers, and lines that name a person in a role
  ("Werfleider Piet Pieters", with or without a colon). The orchestrator cleans `desc`, `detour` and
  `gevolg` of every road-source item once more. A bare name with no role or contact detail next to it
  cannot be recognised. `HindranceOwner` is published as `src`; it has always been an organisation in
  the data seen so far.
- **AWV verdicts.** `InOpmaak` (draft) is skipped too; an unknown status is skipped and counted as
  `Status:<x>`. "Volledige rijbaan" with "Doorgang: N rijstroken" is `hinder` (`lanesDeviated`); a
  closed ramp or branch of an E/A/R road is `hinder` / `sideCarriagewayClosed`.
- **Gent.** Stad Gent registers placeholder hindrances ("Vermindering van rijstroken" + HinderZone /
  WerfZone); these are not published (5,785 on 9 Dec). Where an AWV item describes the same work, the
  AWV item stays.
- **No from/to on motorways.** The TMC location table BE 601 is not open data; the direction comes
  from the geometry and curated end places of the motorways.
- **Web.** Basemap OpenFreeMap "positron" → local copy of that style → GRB raster WMTS (Flanders and
  Brussels only). Search: Flemish geolocation API v4 for streets and addresses; gemeenten,
  deelgemeenten and typing errors locally from `entity-pages.json`. No bridge, tunnel or stroom-tip
  pages. The live pill reads `meta.sources.verkeerscentrum.publicationTime`.

## Open (not built)

- The watchdog Worker (`infra/watchdog`) only watches the Dutch chain; the Belgian chain restarts
  through the `17,47` schedule of Data België.
- Street names fill in over the first ~25 runs (400 lookups per run).
- 536 deelgemeenten have only approximate coordinates, so `woonplaats` is often absent.
- N-roads have no names; B- and T-roads are not in the registry.
- Repeated text was measured on fixtures only (site 22%, benchmark 23%); measure again on real data.

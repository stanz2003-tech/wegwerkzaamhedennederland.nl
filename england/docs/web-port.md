# Porting the web app to England

`england/web` is a copy of the Dutch `web/` (wegwerkzaamhedennederland.nl). This note fixes the
decisions every part of the port follows. Read it together with [spec.md](spec.md) (data, pages,
URLs) and [style-guide.md](style-guide.md) (every visible word, dates, units).

## Fixed before the port started (do not change without a reason in the report)

- `web/src/data/types.ts`: the England data contract (spec §5). `REGIONS` replaces `PROVINCES`,
  `RoadType` is `M | A | B | lokaal`, `Vehicle` has `pedestrian`, `DETAIL_SHARDS` is 8, no
  `bruggen.json`, no `chk`, new `MinorFile`, `Meta.sources` keyed `streetManager`,
  `nationalHighways`, `tfl`, `Meta.entities` / `Meta.minor`, new `ItemDetail` fields.
- `web/src/data/routes.ts`: every URL path and map parameter. Build links only through it
  (the generator loads TS through `scripts/lib/ts-loader.mjs`).
- `web/site.config.json`: working name "Roadworks England", `https://www.roadworksengland.co.uk`
  (the owner still picks the domain: change it there only), `en-GB`, refresh 20 minutes, the same
  AdSense publisher as the Dutch site with **no ad units yet** (empty slot ids), no analytics token
  yet, IndexNow key with its file in `public/`.

## Real data to look at

The England pipeline's output for 1 December 2026 12:00 UTC (28,746 items: 13,433 active, 15,300
upcoming, 4 live) is in `C:\Users\Stanz\AppData\Local\Temp\claude\s\791244530557\scratchpad\run2\out\`
(same layout as the data host, 8 detail shards, rebuilt on 9 December; the Street Manager receiver
was not connected, so `meta.sources.streetManager.ok` is false there). Registries: `england/pipeline/static/areas.json` (153 areas with region, bbox,
polygons; 9 regions with slugs), `places.json` (6,692 places: name, slug, area slug, lon, lat,
`n` permits, `t` works with traffic management), `roads.json` (119 roads: road, slug, type). Item
examples, one per source:

- Street Manager closure: `SM-…`, `cat: afsluiting`, `sub: road_closure`, `imp: dicht`, detail
  with `street`, `works` ("Highway repair and maintenance works"), `wc`, `ha`, `loc`, `ts`, `ref`,
  `usrn`, often `dateOnly`. No free text, no working hours.
- Street Manager works: `cat: werk`, `sub: give_and_take` / `multi_way_signals` / `lane_closure`…,
  `imp: hinder`; `fw: walkway` when the footway is closed.
- Overrunning permit: no `end`, detail `overrun: true`, `due` (the passed end date), `imp: onbekend`.
- National Highways: `NH-<event>-<road>`, `per: true`, detail `periods` (one per night), `desc`,
  `dir`, `works`. Title like "A428 both directions Crown Roundabout to Cambourne".
- TfL: `TIMS-<id>`, detail `desc`, `gevolg` (TfL's advice), `street`; incidents in `live.geojson`.

## Removed (England has no data for them)

| What | Files |
|---|---|
| bridges and tunnels, bridge openings | `src/data/bridge-aliases.*`, `bridge-select.ts`, `crossing.ts`, `src/pages/bridge*.ts`, `src/ui/bridge-openings.ts`, `scripts/lib/bridge-pages.mjs`, `templates/bridge.html`, `content/bruggen.md`, their tests |
| the electricity-price card (a Dutch sister site) | `src/ui/stroom-tip.ts`, `templates/partials/stroom-tip.html`, its test |
| consistency notes (`chk`) | `src/ui/check-notes.ts`, its test |
| road lines from the Dutch road register | `src/data/road-line.ts`, its test; road mode works without a line |
| queues (`file`) page and chip | `content/files.md`; `CATEGORIES` no longer lists `file` or `brug` |
| vehicle switch | the sources say nothing per vehicle, the site answers for drivers (spec §8): no mode select in the UI; a footpath closure (`veh: ['pedestrian']`) reads "Footpath closed" and does not block drivers |
| PDOK (Dutch map tiles and geocoder) | basemap: OpenFreeMap only; search: local registries, then postcodes.io |

The route planner stays, but only when `VITE_ROUTING_URL` is set at build time (a Geoapify key,
commercial use allowed). Without it the route mode is not offered: the public FOSSGIS server does
not allow use on a site with ads.

## Pages and URLs (spec §7, `routes.ts`)

| Dutch | England |
|---|---|
| `/plaats/<slug>/` (woonplaats) | `/roadworks/<place>/` |
| `/gemeente/<slug>/` | `/area/<area>/` |
| `/weg/<slug>/` | `/road/<road>/` |
| `/straat/<plaats>/<straat>/` | `/street/<place>/<street>/` |
| `/provincie/<slug>/` | `/region/<region>/` |
| `/afsluitingen/`, `/vandaag/`, `/dit-weekend/` | `/road-closures/`, `/today/`, `/this-weekend/`, new `/tonight/` |
| `/wegen/`, `/plaatsen/` | `/roads/`, `/places/`, new `/areas/` |
| `/uitleg/`, `/uitleg/<gids>/` | `/help/`, `/help/<guide>/` |
| `/veelgestelde-vragen/`, `/wijzigingen/`, `/over/`, `/contact/`, `/privacy/`, `/cookies/`, `/disclaimer/` | `/faq/`, `/whats-new/`, `/about/`, `/contact/`, `/privacy/`, `/cookies/`, `/disclaimer/` |
| `/colofon/` and the guide "waar komt de data vandaan" | one page: `/data-sources/` (sources, licences, the required credits) |

A place whose name equals its area ("Leeds" in Leeds) has no page: the area page owns it (301), as
the Dutch site does for a woonplaats with its gemeente's name. Every page keeps the Dutch rules:
the answer first, as a sentence with a date; content in the HTML at build time; no ads and, after
60 quiet days (14 for a town page since 21 Dec 2026), `noindex` for a page with nothing to show (`/index-state.json`); honest `lastmod`;
ads never before the answer; AdSense after `load`. Every page states "Independent. Not a
government website." Cloudflare Pages allows 20,000 files per deployment: the generator must stay
well under it (assets included).

## England specifics the UI must get right

- Time zone `Europe/London`; dates and durations exactly as the style guide; miles and mph.
- A date-only end (`dateOnly` `e`/`se`) prints the day ("until the end of Fri 12 Dec"), never 00:00.
- Overrunning works: "Was due to finish on Fri 28 Nov. No completion notice yet." Verdict
  `onbekend` stays "Impact unclear"; never "Road closed" and never "open".
- Street Manager has no working hours: a closure counts for its whole period, and the detail says
  "Working hours are not published."
- The organisation doing the works (`src`, e.g. "Thames Water") and the highway authority (`ha`)
  are named; a permit reference (`ref`) is shown small, as the thing to quote to the council.
- National Highways overnight closures: show the nights from `periods` ("Tonight 20:00 to 06:00",
  then the list of nights).
- Road badges: motorway blue with white text, A road green with yellow text, B road white with
  black text and a black border.
- Map start view: all of England (about lon −6.4 to 1.8, lat 49.9 to 55.8).
- Region names come from `REGIONS` / `areas.json` regions, area names from `areas.json`.

## Performance budget for the map page

England has about 29,000 items, three times the Dutch site: `werk-actueel.geojson` is 814 KB
gzipped, `werk-gepland.geojson` 987 KB, `index/all.json` 1,022 KB, a region index 98–168 KB. The
home page may fetch at most about 1 MB gzipped of data before the map shows; everything else loads
when it is needed (planned works when the reader looks ahead, the index when the reader searches).
Measure it, do not estimate it.

## Rules for every part

- Tests first where behaviour changes; port the Dutch tests to England instead of deleting them,
  unless the feature itself is removed (table above). Record real cases with a date, as the Dutch
  tests do.
- `node --test "test/*.test.mjs"` from `england/web` (always a quoted glob), and
  `../node_modules/.bin/tsc --noEmit -p .` from `england/web`. `test/no-dutch.test.mjs` must pass
  for the files you own.
- Code comments in English. Contract codes stay Dutch, everything a visitor reads is en-GB.
- Do not touch `england/pipeline`, `england/infra`, the Dutch `web/`, `pipeline/`, `infra/`, or
  anything outside `england/`. Never commit, push or change git state.
- `test/helpers/src.mjs` imports every TS module the tests use. When you delete a module, remove
  its line there and nothing else (re-read the file just before editing: others edit it too).

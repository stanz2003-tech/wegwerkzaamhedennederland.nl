# Roadworks England: specification

Sister site of wegwerkzaamhedennederland.nl for England. Same product ("Can I get through?",
answered per road, place and street, from open data, paid for by AdSense), same architecture,
its own data pipeline. This folder (`england/`) is self-contained: its own `package.json`,
lockfile, pipeline, web app and workflows, so it can move to its own repository. Nothing in
the Dutch `pipeline/`, `web/` or `infra/` is changed.

Words and formats: [style-guide.md](style-guide.md). Numbers below marked *measured* come from
replaying the November 2026 Street Manager archive (1,028,446 messages, 375,238 permits).

## 1. Sources

| Source | Covers | Access | Licence and required credit |
|---|---|---|---|
| DfT Street Manager open data, permit topic | every street and road works permit on local roads in England | push only: AWS SNS → our HTTPS receiver (owner registers once); monthly archive at `opendata.manage-roadworks.service.gov.uk` without a key | OGL v3: "Contains public sector information licensed under the Open Government Licence v3.0." |
| National Highways scheduled road closures (ArcGIS FeatureServer) | full closures on motorways and trunk A roads, 14 days ahead, refreshed daily | keyless GeoJSON, 1,000 features a page | OGL |
| National Highways closures API v2 (later, needs a free key) | adds lane closures and unplanned closures | key in `NH_API_KEY` | "Powered by National Highways' Transport Data Feeds" |
| TfL Unified API `Road/all/Disruption` | notable disruptions in London, live | keyless (50 requests a minute), optional app key | "Powered by TfL Open Data" + "Contains OS data © Crown copyright and database rights 2016" |
| ONS Open Geography | area (county / unitary) boundaries, regions | keyless ArcGIS REST, build time only | "Source: Office for National Statistics licensed under the Open Government Licence v.3.0" + "Contains OS data © Crown copyright and database right 2026" |
| OpenFreeMap | basemap vector tiles | keyless | "OpenFreeMap © OpenMapTiles Data from OpenStreetMap" |

No open source exists for live incidents on local roads outside London; the site does not
pretend to have them.

## 2. Data flow

```
Street Manager SNS ──► receiver (Cloudflare Worker + D1)      england/infra/receiver
                              │  GET /export?after=<cursor>   (bearer secret)
NH ArcGIS ─┐                  ▼
TfL API ───┴──► pipeline (GitHub Actions, every 20 min) ──► R2  data.<domain>/v1/
                  state: private R2 bucket (_state/)              │
                                                                  ▼
                                    static site (Cloudflare Pages, built 4× a day)
```

- **Receiver** (`england/infra/receiver`): Street Manager posts to `/sns/<SNS_KEY>`, a secret
  path. Only the permit topic is accepted (`arn:aws:sns:eu-west-2:287813576808:prod-permit-topic`;
  activity and section 58 are not used), and every message signature is verified against the
  certificate at the SNS address of that region (SignatureVersion 1 and 2); the subscription is
  confirmed only through an SNS address. One row per message in a day table (`events_YYYYMMDD`,
  UTC arrival day), no secondary index, so one D1 row write per message (free tier: 100,000 a
  day; measured peak weekday about 50,000 messages, all stored: `PERMIT_SUBMITTED` and
  `PERMIT_REFUSED` (29%) are never published, but keeping them means the state always holds a
  permit's latest message). A compact record is about 300 bytes (*measured*), so
  seven busy days are about 150–200 MB of the 500 MB a D1 database may hold. Tables older than
  7 days are dropped during an export, so no cron is needed.
  `GET /export?after=<cursor>&limit=<n>` (bearer secret) returns `{ records, next, more, gap }`:
  compact records in arrival order and the next cursor (`YYYYMMDD:<row>`, only moves forward). A
  day is read only once it has run a minute, so a message still being written just before
  midnight is not skipped. `gap: true` means the day of the cursor was already dropped (no run
  for over a week): the pipeline sets `meta.sources.streetManager.gap` and logs a warning, and
  the repair is replaying the archive (next bullet). A storage failure answers 500, so SNS
  delivers the message again.
- **State**: Street Manager cannot be queried, so the pipeline keeps the latest record of every
  open permit (`permit_reference_number` → compact record, highest `event_reference` wins) and
  applies the new messages of each run. Applying a message twice changes nothing, so the state is
  saved before the cursor: a run that dies in between reads the same messages again.
  The state (`permits.ndjson.gz`, `cursor.json`, the last NH and TfL downloads, the previous
  `meta.json`) lives under `_state/` in a private R2 bucket, not in the public data bucket, which
  the data domain serves as a whole. `infra/state-r2.mjs` pulls it before a run and pushes only
  the files that changed after the upload (about 4 writes a run, 9,400 a month, §6), permits first,
  cursor last. A run that fails before the upload saves nothing.
- **First fill and repair**: `bin/replay-archive.js` replays monthly archives into the state. At
  launch: the last three full months (a long works that had no message in the last month would
  otherwise be missing; how many, is not measured), then the receiver from the day it was
  subscribed. Workflow: `.github/workflows/archive-england.yml`. The days in
  between are filled when that month's archive appears: on the 1st of the next month, usually
  between 08:00 and 10:00 UTC (the June 2026 archive came on 21 July, so the job checks again on
  later days). A monthly job replays the previous month from the 2nd, which also repairs any
  message the receiver missed. Replaying is safe at any time: an older message never overwrites a
  newer one. That holds because a closed or cancelled permit is remembered as a tombstone for 45
  days (`TOMBSTONE_DAYS`): longer than the gap between a cancel early in a month and the last
  replay of the month before (the 23rd, or a repair later that month). With 14 days, a review on
  14 December 2026 showed a road closure cancelled on 3 December coming back as planned after the
  replay of 23 December. Replaying an archive older than 45 days *without* the newer months after
  it can still bring back permits closed since; replay the months up to now along with it.
- **Stand-ins**: National Highways changes once a day: a download younger than an hour is reused,
  and when the feed is down the last good one stands in for 36 hours. TfL is live: its last list
  stands in for one hour. After that the source shows nothing rather than old news, and
  `meta.json` says which source is down (`sources.<name>.ok`, `reused`, `error`).
- **Validation floor**: fewer than 5,000 Street Manager items (about 25,000 on a normal day)
  means the state was lost: the run publishes nothing, saves nothing and exits 2. So does a fall
  below 60% of the run before, when that run was less than a day ago (a stale or partial state
  file; works do not end that fast). `--accept-drop` (workflow input *accept_drop*) publishes
  anyway.
- **Summer time, not yet checked**: the National Highways and TfL times were checked against
  their own texts in December only, when London time equals UTC. A feed that sends London wall
  time labelled as UTC would look right then and be an hour off in summer. Check in the first week
  after 28 March 2027: `bin/check-nh.js` and a handful of TfL disruptions against their own
  descriptions; then add a summer fixture to the tests of both.
- **Health**: National Highways only counts as downloaded when the answer has closures and, while
  the last good list can still stand in, at least 30% as many (ArcGIS answers 200 with no features
  while it restarts). `meta.json` keeps `sources.streetManager.failingSince` while the receiver
  fails; `bin/health.js` runs last in Data England and turns the run red after two hours of that,
  or on a `gap`. The data is published either way; only the run's colour changes.
- **Cadence**: every 20 minutes for the map, the index, the details and `meta.json`; every hour
  for the road and area files; every 6 hours for the minor works. Median lag between a works start
  and its message is 0.4 hours (*measured*), so a shorter cycle buys nothing, and R2 Class A
  operations stay within the free tier that the Dutch site shares (budget: under 200,000 a month,
  see §6).

## 3. What becomes an item

### Street Manager permits

A permit is published when its latest record says it is still coming or running:

| Latest record | Published as |
|---|---|
| `work_status_ref = in_progress`, proposed end not more than 30 days ago | active. More than 1 day past its end: flagged overrunning ("was due to finish …") |
| `planned` with `permit_status = granted` (or a pending modification), start within 30 days | planned |
| the same, proposed start has passed, end has not | active with `prob: 'probable'` ("start not confirmed") |
| anything else (completed, cancelled, refused, revoked, submitted, ended) | not published |

Two tiers by `current_traffic_management_type_ref ?? traffic_management_type_ref`:

| Tier | Types | `imp` | Where |
|---|---|---|---|
| 1 | `road_closure` | `dicht`, `cat: afsluiting`, `closed: true` | map, index, detail, area / road files, pages |
| 1 | `lane_closure`, `contra_flow`, `multi_way_signals`, `two_way_signals`, `convoy_workings`, `stop_go_boards`, `priority_working`, `give_and_take`, `temp_obstruction_15_minute_delay` | `hinder`, `cat: werk` | the same |
| 2 | `some_carriageway_incursion`, `no_carriageway_incursion` | `hinder` / `geen` | only `minor/<area>.json`, baked into place pages at build time |

*Measured* on 1 December: tier 1 is about 9,300 active and 17,000 planned items; tier 2 would add
8,300 and 22,700. The national map would drown in tier 2, and the permits are pavement and verge
works without traffic control.

Rules that keep the answer honest:

- The type is never read lighter than the authority states it. A "Road closure" whose works
  location is only the verge or footway stays `dicht`.
- A closure on a public footpath, bridleway or cycle track (street name says so, or the works
  location is only `Footpath`) is `dicht` for `veh: ['pedestrian']`: the site says "Footpath
  closed", not "Road closed".
- Dates: a start or end at 00:00 London time is a date without a time. Such an end is inclusive
  (10,559 planned permits have start = end): the item ends at the next midnight. The detail
  carries `dateOnly` so the site prints the day, not "00:00".
- The open data has no working hours and no description of the works. A closure counts for its
  whole period, and the detail says that hours are not published.
- Road number: only when the street name starts with one ("A12 J A130/A1114 JOIN NE"); a number
  further on is the junction it meets. Only 1.6% of permits have one (*measured*), so a council
  road gets a page only when permits name it often (§7); the rest waits for a USRN lookup (§8).
- Permits of `NATIONAL HIGHWAYS [11]` with a road closure are dropped: the National Highways
  feed has the same closure with its nightly hours. Their lane closures and signals stay.

### National Highways scheduled closures

One feature per road link per night. Features of one event on one road become one item
(`NH-<event>-<road>`) with `periods` (the nights) and the joined lines; side roads of the event
join the item of the main road unless the text gives them a direction of their own. What is
closed is read from the free text (`closureVerdict`, tested on every phrase of the 9 December
2026 feed, 559 items):

| The text says | Verdict |
|---|---|
| the carriageway, or the road itself ("northbound closed", "road closure") | `dicht` when both directions or no direction is named, else `rijbaan` (`closed`, one direction) |
| only slip roads or links | `hinder`, `sub: entrySlipRoadClosed / exitSlipRoadClosed / slipRoadsClosed` |
| lanes, hard shoulder, lay-by | `hinder`, `sub: laneClosures` |
| contraflow | `hinder`, `sub: contraflow` |
| nothing recognisable | `onbekend` (2 of 559): no guess |

Where the text leaves room for doubt the heavier reading wins. The title is the location as the
text gives it, before the closure words; the "Diversion via …" sentence becomes `detour`.

### TfL disruptions

What TfL lists is in force: `Works` → `werk`, or `afsluiting` when a street is closed;
`Planned events` → `evenement`; every other category (collisions, breakdowns, hazards) →
`incident` in `live.geojson`, without an end. Dates count only when a window (the main one or a
recurring schedule) contains now; otherwise the start is when TfL last changed the disruption.
`hasClosures` is always false in the feed, so closures come from `streets[].closure` and the
text ("Road closed", "<street> is closed"). A closed side street becomes its own item
(`<TIMS-id>-<street>`); open side streets only add their lines. Direction from the closed
street entries, else from the text, else both. TfL severity "Serious" or "Severe" → `sev` 4.
Checked on two whole feeds (112 and 102 items): no unreadable item, no unknown verdict.

## 4. Geography

| Contract field | England | Registry |
|---|---|---|
| `gemeente` | area: the county or unitary authority (153), e.g. "Kent", "Leeds" | `pipeline/static/areas.json` (SWA code → name, slug, region; boundaries for items of NH and TfL) |
| `woonplaats` | place: the town or village of the street gazetteer (11,119 names *measured*). "LONDON" and the district names on NH permits are not places | `pipeline/static/places.json` (name, area, slug, lon, lat), append-only so URLs never move |
| `prov` | region (9) | part of `areas.json` |

Slugs: `shrewsbury`; a second place of the same name gets its area: `ashford-surrey`.
A place with the name of its area ("Leeds" in Leeds) has no page of its own: the area page
owns the subject (301), as on the Dutch site.

## 5. Contract changes against the Dutch v4 (`docs/build-contracts.md`)

Unchanged: file names, `ItemProperties`, `IndexRow`, `meta.json`, `manifest.json`.

| Change | Why |
|---|---|
| `roadType`: `M`, `A`, `B`, `lokaal` | English road classes |
| `Vehicle` gains `pedestrian` | footpath closures |
| `spd`, `ItemDetail.speed` in mph; no `hind` | English units; no hindrance classes in the sources |
| `sub`: Street Manager `_ref` values next to the DATEX values | the site labels both |
| `ItemDetail` gains `dateOnly?: 's' \| 'e' \| 'se'`, `overrun?: true`, `wc?` (work category), `ha?` (highway authority), `fw?` (footway closure), `ref?` (permit reference) | see §3 |
| `index/prov/<code>.json` keyed by ONS region code (`E12000001` … `E12000009`, `_`) | regions |
| `places/<slug>.json` does not exist: a place page reads `gemeenten/<area>.json` and filters | 11,000 place files would cost more R2 writes than the free tier has |
| new `minor/<area>.json`: tier 2 rows `[street, place, type, promoter, start, end, active]`, sent at most every 6 hours | baked into pages at build time |
| no `bruggen.json`, no `chk` | no movable bridges, no free text to check against |
| `meta.sources` keyed `streetManager`, `nationalHighways`, `tfl`, each `{ url, ok, situations, reused?, fetched?, error? }`; Street Manager adds `items`, `messages`, and `complete: false` (backlog left for the next run) or `gap: true` (messages missed) when so | three sources instead of DATEX feeds; the site shows "data as of" from `generated` |
| `meta.entities: { at, due }`, `meta.minor: { at, due }` | when the road and area files (every hour) and the minor works (every 6 hours) were last sent; the uploader defers `roads/`, `gemeenten/` and `minor/` when `due` is false (§6), and the site shows `at` as "list as of" |
| `detail/<00..07>.json`: 8 shards, `sha1(id) % 8` | every shard changes on every run; 8 shards of about 180 KB gzipped each (*measured*: 32 were 45 KB) are still smaller than a Dutch shard |
| `roads/<slug>.json` for every road in `pipeline/static/roads.json` | road pages; see §7 |

## 6. R2 budget (Class A operations, free tier 1,000,000 a month for the whole account)

The Dutch site already uses most of it: 569,510 writes in November 2026 and about 20,000 a day
in December (*measured* in the Cloudflare dashboard), so about 610,000 a month. Belgium shares
the account too (`belgie/`, merged 9 December 2026, not yet running): a run every 10 minutes
uploads about 11 changed files, and every 30 minutes the road and gemeente files on top (56 of 67
changed files, *measured* by that session on 8 December), so about 11 × 144 × 30 + 56 × 48 × 30 ≈
130,000 a month at daytime churn. On the evening of 14 December two fresh runs 30 minutes apart
changed only 11 of 774 files (*measured* by that session), so Belgium is put at **at most
150,000** with the daily rollover, and 60,000–90,000 typical (*estimate*, not yet checked
against Cloudflare's counter). England's budget is therefore **under 200,000 a month**, and the
three together come to about 945,000 at worst and about 830,000 typical: under the allowance,
with little room.

If the dashboard shows more than 950,000 in a month, the cheapest knob is England's: lengthen
the entity interval (`ENTITIES_EVERY_MS` in `pipeline/src/pipeline.js`) from one hour to two,
which roughly halves the largest row of the table below. Over the allowance R2 bills $4.50 per
million Class A operations, so a small overrun costs cents, not the site.

What changes, *measured* by replaying the November 2026 permit archive through the pipeline
(Wednesday 25 November, 08:00–09:20 and 13:00–14:20 UTC, 1,300–1,900 messages per 20 minutes;
night of 26 November, 02:00–03:20 UTC, 2–5 messages per 20 minutes):

| Files | Changed per 20-minute run, day | Changed per hour, day | Changed per hour, night |
|---|---|---|---|
| detail shards (32 then) | all of them | all of them | 5 of 32 |
| index (all + 10 regions) | 11 of 11 | 11 of 11 | 11 of 11 (they carry the run time) |
| map files and `meta.json` | 3 of 4 (4 with TfL live) | 4 | 3 |
| area files | 86–109 of 153 | 125–139 | 7 |
| road files | 0–3 of 119 | 5 | 0 |
| minor works | 114–134 of 153 | 147 | 3 |

So the uploader sends (§5, `meta.entities` / `meta.minor`):

| What | How often | Writes a month (30 days) |
|---|---|---|
| 8 detail shards, 11 index files, 4 map files, the manifest | 72 runs a day | 24 × 72 × 30 = 51,840 |
| area and road files that changed | 24 a day | at most 145 × 24 × 30 = 104,400 (daytime rate all night: an upper bound) |
| minor works that changed | 4 a day | at most 153 × 4 × 30 = 18,360 |
| the state (`_state/`: permits, cursor, TfL, `meta.json`; NH once an hour) | 72 runs a day | 4 × 72 × 30 + 720 = 9,360 |
| **Total** | | **at most 185,000**; with quiet nights (10 hours at 7 area files an hour) about 145,000 |

Sending every changed file on every run, with 32 detail shards, would have been about 270 files
per run, 580,000 a month: more than the account has left. The uploader only sends files whose hash changed; an entity file without items
has a fixed `generated`, so quiet areas cost nothing. Check the monthly total in the Cloudflare
dashboard (R2 → Metrics → Class A) after the first full month.

## 7. Pages and URLs

| Page | URL | Title pattern |
|---|---|---|
| Map (home) | `/` | Roadworks and road closures near you: live map of England |
| Place | `/roadworks/<place>/` | Roadworks and road closures in Shrewsbury today |
| Area | `/area/<area>/` | Road closures in Norfolk today: map and list |
| Road (motorways, trunk A roads, TfL corridors, busy council A roads) | `/road/<road>/` | M25 closures tonight and this weekend |
| Street closed for 14 days or longer | `/street/<place>/<street>/` | London Road, Sheffield: closed until Fri 18 Dec |
| Region (navigation layer) | `/region/<region>/` | Roadworks in the South West: by area |
| Lists | `/road-closures/`, `/today/`, `/tonight/`, `/this-weekend/`, `/roads/`, `/places/`, `/areas/` | |
| Help and trust | `/help/`, `/help/<guide>/`, `/faq/`, `/whats-new/`, `/about/`, `/contact/`, `/privacy/`, `/cookies/`, `/disclaimer/`, `/data-sources/` | |

URL state on the map: `#road=`, `?place=`, `?to=`, `?day=`; all English.

Road pages: `pipeline/static/roads.json`, built by `bin/build-roads.js` and append-only. On
9 December 2026: 119 roads: the 104 of the National Highways feed, the 16 numbered TfL corridors
(A406 North Circular, A205 South Circular, …) and the 28 council A roads that permits name at
least 25 times in a month (overlapping). An item belongs to a road page when its `road` is that
road, from any source.

Rules carried over from the Dutch site: the answer first, as a sentence with a date; content
in the HTML at build time; a page with nothing to show gets no ads at once and `noindex` after
60 quiet days, a town page (`/roadworks/…`) after 14 since 21 Dec 2026 (`/index-state.json`); honest `lastmod`; ads never before the answer; AdSense
loads after `load`. Every page states "Independent. Not a government website."

Search demand behind these choices and the competing sites: `docs/research/` (kept out of the
public repository).

## 8. Not in the first version

- Road pages for quieter local A roads and B roads, and the road number of permits whose street
  name does not start with it (needs USRN → road number from OS Open USRN and OS Open Roads).
- Duplicates between sources: a National Highways closure that a council permit also covers is
  shown twice. Measured as rare (the permits of National Highways itself are already dropped).
- Diversion routes (only the National Highways XLSX report has them, as text).
- Vehicle switch: the sources say nothing per vehicle type, so the site answers for drivers.
- Junction pages, event closures, bridges and tunnels: wait for measured demand.

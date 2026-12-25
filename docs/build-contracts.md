# Build contracts (shared agreements between the parallel implementers) — v2

Read together with `docs/spec.md` (product + design) and `docs/onderzoek.md` (verified research; where it deviates from the spec, **onderzoek.md wins** — see its section 1 "Afwijkingen"). Four implementers work at the same time in disjoint areas; everything they share is defined here. If you need something not defined here, implement the most reasonable version, document it in your report, and never touch files you do not own.

## Ownership

| Owner | Files |
|-------|-------|
| **A — pipeline** | `pipeline/**` (existing: `package.json`, `src/log.js`, `src/sources.js` (outdated list — fix), `static/vild.json` (read-only), `tmp/fx/*.xml` fixtures from a previous attempt — reuse them for tests) |
| **B — web app** | `web/index.html`, `web/src/**` except `web/src/styles/pages.css`, `web/public/**` (except `public/lists/`), `web/fixtures/**`, `web/scripts/ensure-data.mjs`, `web/templates/partials/**`, `web/package.json` (scripts + deps), `web/test/**`. Existing partial files from a previous attempt (keep/finish/refactor freely): `src/data/{filter,load,search-index,time,url-state}.ts`, `src/ui/{ads,badge,categories,chips,format,icons,theme,toast,topbar}.ts`, `public/styles/pdok-{standaard,dark}.json`. Note `src/data/types.ts` changed (v2 contract) — adapt them. |
| **C — content, SEO pages, generator** | `web/templates/*.html` (not `partials/`), `web/scripts/gen-pages.mjs`, `web/scripts/dev-pages-plugin.mjs`, `web/scripts/lib/**`, `web/content/**`, `web/site.config.json`, `web/src/styles/pages.css`, `web/public/lists/**` (copies of the static lists). Existing partial files: `templates/{_head,list,road,static}.html`, `content/*.md`, `site.config.json`. |
| **D — infra & owner docs** | `.github/**`, `infra/**` (R2 upload script, wrangler config), root `README.md`, `docs/handleiding.md`, `.env.example`, `LICENSE` |
| **shared, read-only** | `docs/**` (except D's handleiding), `web/src/data/types.ts`, `web/src/styles/tokens.css` (append-only), `web/vite.config.ts`, `web/tsconfig.json`, root `package.json`, `.gitignore` (request changes in your report). Both shared files have since been extended on purpose: `types.ts` gained `ItemDetail.related` and `Meta.merged` for the de-duplicated RWS double publications, and `tokens.css` gained the appended accessibility block (`--ok-text`, `--warn-text`, `--danger-text`, `--live-*-text`, `--sheet-peek`) plus a darker `--text-3`. |

Tooling (installed, `npm install` done at the root, npm workspaces): Node 24, `web/`: vite 8.2, typescript 7.0, **maplibre-gl 6.8.0 (pinned exact; ESM-only, WebGL2-only)**, lucide-static 1.42, @types/node; `pipeline/`: saxes 6. Add dependencies only when unavoidable and say why. Verify library APIs against the installed typings (`node_modules/maplibre-gl/dist/maplibre-gl.d.ts`, `node_modules/vite/dist/node/index.d.ts`) — do not rely on memory of older versions.

## Data files (pipeline → web) — contract v2

Defined in `web/src/data/types.ts` (read it; the doc comment at the top lists every file). Summary:

| File | Content | Size target |
|------|---------|-------------|
| `meta.json` | `Meta` — generated time, per-source status (ETag, publicationTime, ok, reused), counts active/upcoming per category, **`horizon` {days, until} (v4: how far ahead the dataset reaches)**, dropped, unknownTypes, runMs, peakRssMb | < 5 KB |
| `werk-actueel.geojson` | `ItemCollection`, items active **now** (inside a `validPeriod` if periods exist, else start ≤ now ≤ end): planning items (werk/afsluiting/evenement/overig) + current RWS measures from actueel_beeld | ≈ 0.6 MB gz |
| `werk-gepland.geojson` | `ItemCollection`, not active, start within 30 days | ≈ 1–1.5 MB gz |
| `live.geojson` | `ItemCollection`, `file` (AbnormalTraffic), `incident`, `brug` (bridgeSwingInOperation) valid now, from actueel_beeld | < 100 KB gz |
| `index/all.json` | `IndexFile` — one `IndexRow` per item in the three collections | ≈ 0.4 MB gz |
| `index/prov/<PVxx>.json` | `IndexFile` per province (PV20–PV31, `_` = unknown) | small |
| `detail/<00..31>.json` | `DetailShard` — `ItemDetail` by id; shard = `parseInt(sha1(id).slice(0,8),16) % 32`. v4: `tl` (timeline `[start, end, imp, veh?][]`) and `tlTo` on time-varying items, `periods` derived from `tl` | ≈ 250 KB gz each |
| `bruggen.json` | `BridgeFile` — every bridge from the static registry that has openings now or within 7 days, plus bridges seen in the feeds but not yet in the registry | < 100 KB |
| `manifest.json` | `Record<path, sha1hex>` of all files above; the uploader (D) uploads only changed files | |

### Contract v4 — the verdict gets a time axis (2026-09-23)

v3 flattened every DATEX situation to one window, one period mask and one verdict, and took those
three from different records: the window was the hull over all records, the mask came from the
main record only, and the verdict was computed once over all records without looking at time.
A street works in eight phases — the last of which closed only the cycle path — read "dicht voor
iedereen" for 80 days, and a sports event whose ten closures all fell on the Sunday read "dicht"
from the Thursday on.

v4 adds, without removing anything v3 had:

| Field | Meaning |
|---|---|
| `ItemDetail.tl` | `TimelineSegment[]` = `[start, end, imp, veh?][]`, sorted and non-overlapping, end exclusive, `''` = open end. Between two segments the measure does not apply; a stretch covered only by an umbrella period reads `onbekend`. Built from the validity of every situation record separately. Present only when the verdict differs between stretches, never on live items. |
| `ItemDetail.tlTo` | The timeline is complete up to here (exclusive). A moment at or after `tlTo` and before `end` is **unknown**, never "no hindrance". |
| `ItemDetail.periods` | The blocks in which the measure applies, present only when it has gaps. Now built from every record (v3: main record only), i.e. the stretches of the timeline merged regardless of impact; `''` = open end. `tl`, when present, is authoritative for the verdict. |
| `ItemProperties.per` | `periods` or `tl` or `tlTo` is present. |
| `ItemProperties.imp` / `veh` | `imp`: the heaviest verdict over the whole timeline, for the map colour without detail. `veh`: everyone the measure concerns in any stretch with an effect; absent as soon as one such stretch is for all traffic. |
| `Meta.horizon` | (Since 2026-09-21, before v4.) `{ days, until }`: measures starting after `until` are not in the files. An empty answer past it is "nog niet bekend". |

`ItemDetail.from` / `to` (fixed 2026-10-12, no version bump — same fields, corrected values): the
stretch in the **direction of travel**, `to` being the direction ("richting <to>"). From AlertC:
`from` = secondary location (tail), `to` = primary location (head). Titles "X → Y" follow the same
order. See pipeline/README.md "Direction".

### Consistency check (2026-10-12, no version bump — additive optional fields)

The verdict is read from the DATEX measure records; the same situation also carries the
publisher's own words. `pipeline/src/consistency.js` compares the two after roll-up and
de-duplication. See pipeline/README.md "Consistency check".

| Field | Meaning |
|---|---|
| `ItemDetail.gevolg` | Melvin's "gevolg voor het verkeer" label verbatim ("Weg dicht in beide richtingen", "Geen gevolgen voor verkeer", …). `imp` reads "weg dicht in beide richtingen" as at least `dicht` and "weg dicht in een richting" as at least `rijbaan`; it never lightens a verdict or narrows a vehicle list. |
| `ItemDetail.chk` | `{ c, q?, v? }[]`: `correctie` (Wegwerk corrected the publisher's data by hand, `pipeline/static/correcties.json`, `q` = why), `langs-werk` (2026-12-25: Rijkswaterstaat files the carriageway as closed for weeks while the traffic is led past the works, so it is not shown as closed, pipeline/src/long-closures.js; `q` = the sentence that says so, if any), `langs-werk-project` (the project such a measure belongs to, pipeline/src/rollup.js), `gevolg-dicht` / `tekst-dicht` (verdict read from the label / a sentence "… is afgesloten" plus a detour, `q` = those words), `gevolg-periode` (2026-10-16: one working period plus an umbrella over the rest of the melding, and the label "weg dicht": the umbrella after that period reads as the closure instead of `onbekend`, pipeline/src/timeline.js `fillUmbrella`), `gevolg-auto` (2026-10-16: the label "weg dicht" made a closure count for cars that its own vehicle list `v` left out — the list bans heavy traffic and bicycles/mopeds, or a detour sends all traffic round), `jaarmelding` (2026-12-24: the label "weg dicht" over a whole calendar year with detour routes and no working times: `onbekend`, pipeline/src/item.js `isYearNotice`), `tekst-fietspad` (closed for cars while the text only names a cycle/foot path), `gevolg-geen`, `gevolg-langzaam` (closed while the label says otherwise). The web explains each one (`web/src/ui/check-notes.ts`); unknown codes are ignored. |
| Contact details | Since 2026-12-25 the names, phone numbers and e-mail addresses of the people behind the works are left out of `title`, `desc`, `detour` and `chk[].q`, as far as `pipeline/src/contact.js` recognises them: a name with nothing around it that gives it away can remain (pipeline/README.md). A quote that is about a person is absent. The static pages keep a filter of their own (`web/scripts/lib/melding-facts.mjs`). |
| `Meta.qa` | Count per check code, including checks the site does not show (`gevolg-fiets`, `hinderklasse`, `snelheid`). |
| `Meta.expiredCorrections` | (2026-12-25) The ids of the hand corrections that no longer fit their melding, only when there are any; for `pipeline/bin/check-teksten.js`, not for the site. |

### The street of a local melding (2026-12-04, no version bump — additive optional field)

| Field | Meaning |
|---|---|
| `ItemDetail.street` | The geocoded street (PDOK reverse geocoder, the road nearest the midpoint) of a melding without a road number, e.g. "Nedereindseweg". Absent on numbered roads and when the geocoder knew no street. The build makes a page per closed street from it (`web/scripts/lib/street-pages.mjs`, rules in `web/src/data/street.ts`); a melding only counts for a street when its own title or description names that street too. |

### What exactly is closed (2026-11-12, no version bump — additive, and existing fields get new values)

"Rijbaan dicht" covered three different things: one direction closed, only a ramp closed, and a
road closed in both directions that the road authority filed per direction. Measured on the feeds of
2026-11-12: of Rijkswaterstaat's `carriagewayClosures` records 863 lay on an entry slip road, 602 on
an exit slip road, 140 on a connecting carriageway and 255 on the main carriageway.

| Field | Meaning |
|---|---|
| `sub` | New values `entrySlipRoadClosed`, `exitSlipRoadClosed`, `slipRoadsClosed`, `connectingCarriagewayClosed`, `parallelCarriagewayClosed`, `sideCarriagewayClosed` (a mix): every location of the item's closure records lies on that part (DATEX `carriageway`), not on the main carriageway. Such an item has `imp: 'hinder'` unless a label makes it heavier, `closed` is absent, and the site labels it "Oprit dicht" etc. (`SIDE_CLOSURE_SUBS` in types.ts). A reader that does not know the values shows "Doorrijden mogelijk". |
| `imp` | `dicht` now also when (a) two `rijbaan` items on the same road, in opposite directions, with identical start, end, periods and timeline lie at the same place (`pipeline/src/both-ways.js`), (b) the text says the road is shut "in beide richtingen" or "volledig", (c) a live measure takes the label "Weg dicht in beide richtingen" from its planning twin. `rijbaan` or `dicht` also from "… is volledig afgesloten", "<…>tunnel afgesloten", "vierkantafsluiting" next to a detour record. Since 2026-12-24 also from the road's own number with "dicht" or "afgesloten", or a street with "Wegafsluiting", next to a detour; and no longer from a sentence about a ramp, junction, connector or parallel carriageway, nor from a related melding on another road (pipeline/README.md "Consistency check"). |
| `ItemDetail.chk` | New codes `tekst-beide` (a closed carriageway in the records, "in beide richtingen" in the text or in the label, `q` = those words) and `paar-beide` (`q` = id of the melding for the other direction). |
| `ItemDetail.ms` | `{ t, cw?, veh?, n?, spd? }[]`, at most 8: the measures as the road authority filled them in — DATEX type, carriageway(s), vehicle types, lanes closed, speed limit. The detail view lists them under "Zo meldt de wegbeheerder het". |
| `roads/<slug>.json`, `gemeenten/<slug>.json` | Written for every entry of the registries; an entity without items gets `items: []` with `generated: "1970-01-01T00:00Z"`. Before, such a file was absent, and the last file the data host held stayed online (the uploader never deletes). |

The web build knows which `Meta.version` it was written for (`web/src/data/version.ts`); a tab
that loads newer data reloads once to fetch the current code.

Determinism rule for everything time-dependent in the detail: clip to **local midnight
(Europe/Amsterdam) of the day of the run**, never to the run clock, so a shard changes once a day
rather than with every run (see `startOfLocalDay` in pipeline/src/time.js).

Frontend data base URL: `import.meta.env.VITE_DATA_BASE ?? '/data/'` (always trailing slash). Production: `https://data.<domein>/v1/`.

Feature geometry: `Point`, `LineString` or `MultiLineString` in WGS84 `[lon, lat]`, 5 decimals, inside NL bbox `[3.2, 50.5, 7.3, 53.7]` (parts outside are dropped and counted). Since 2026-11-13 a line runs in the direction of travel: the feed draws 98.8% of its lines that way, and a line that clearly runs against the item's AlertC stretch (`from` → `to`) is turned round (`orientAlong` in pipeline/src/geometry.js). The map draws arrows along the lines of one-direction closures (`imp: rijbaan`) and relies on this order. Feature `id` (GeoJSON top-level) = `properties.id` (so MapLibre `promoteId`/feature-state works).

## Static lists (owner A creates the generators; committed in `pipeline/static/`; C copies them to `web/public/lists/`)

| File | Generator | Content |
|------|-----------|---------|
| `pipeline/static/vild.json` | exists (`bin/build-vild.js` rebuilds) | TMC locations → road/name/coords |
| `pipeline/static/wegen.json` | `bin/build-wegen.js` (from vild.json) | `{version, roads: RoadEntry[]}`, `RoadEntry = {road:"A2", slug:"a2", type:"A"|"N"|"S"|"E"|"overig", names:string[] (route names like "Amsterdam → Osnabrück", roadName such as "Afsluitdijk"), lon, lat, bbox:[w,s,e,n], points:number}`. Include every VILD `ROADNUMBER` that starts with A, N, S/s or E; skip codes like `v100-CR1`. Expect ≈ 49 A + 552 N + Amsterdam s-routes. |
| `pipeline/static/plaatsen.json` | `bin/build-plaatsen.js` (PDOK Locatieserver `free?q=*&fq=type:woonplaats&rows=100&start=N&fl=woonplaatsnaam,woonplaatscode,gemeentenaam,gemeentecode,provincienaam,provinciecode,centroide_ll` — 2,503 woonplaatsen in 26 pages; same for `type:gemeente` — 342) | `{version, gemeenten: Gemeente[], woonplaatsen: Woonplaats[]}`, `Gemeente = {code, naam, slug, prov, provCode, lon, lat}`, `Woonplaats = {code, naam, slug, gemeente, gemeenteCode, prov, provCode, lon, lat}`. Slug = `slugify(naam)`; when two woonplaatsen share a slug, ALL of them get `slugify(naam) + '-' + slugify(gemeente)`. Gemeente names are unique. Pace requests 100 ms apart. |
| `pipeline/static/bruggen.json` | `bin/build-bruggen.js` (download `planningsfeed_brugopeningen.xml.gz` + `actueel_beeld.xml.gz`, collect every `loc:externalLocationCode` with `RIS-index`, coordinates, optional `loc:alertCPoint` → VILD P3.2 bridge name/road/water, else reverse geocode (`reverse?lat&lon&type=weg&rows=1&fl=straatnaam,woonplaatsnaam,gemeentenaam,provincienaam,provinciecode`) for a fallback name "Brug in de <straat> bij <woonplaats>"; merge with the existing file so ids are never lost; also merge `pipeline/cache/bruggen-seen.json` which the pipeline appends to on every run) | `{version, bridges: BridgeRegistryEntry[]}`, `BridgeRegistryEntry = {id, slug, name, road?, water?, gemeente?, woonplaats?, prov?, provCode?, lon, lat}`; slug = `slugify(name)`, duplicates → `slugify(name)-slugify(woonplaats||gemeente)`, still duplicate → append `-<last 4 chars of id>`. |
| `web/public/road-lines/<slug>.json` | `pipeline/bin/build-road-lines.js` (NWB WFS `nwbwegen:wegvakken`, `wegnrHmp` = road, main-carriageway `bstCode`; run by hand, committed, served as a static asset) | `{road:"A2", source:"NWB-Wegen (PDOK, CC0) <date>", lines:[lon,lat][][]}`, chained and simplified to 15 m. Road mode on the map draws it as a soft band under the items (`web/src/ui/road-outline.ts`); a missing file means no band, nothing else. |

## `web/site.config.json` (owner C; consumed by B, C, D)

Keep the existing keys (`name`, `longName`, `tagline`, `url`, `dataBase`, `contactEmail`, `locale`, `ogImage`, `refreshMinutes` (set to 5), `owner`, `ads`, `analytics`, `attribution`). Set `attribution` to the verified text: `Kaart: © Kadaster, BRT Achtergrondkaart (CC BY 4.0) · Verkeersdata: NDW (CC0) · MapLibre`. Add `"analytics": {"provider": "cloudflare", "token": ""}` semantics: when `token` is empty nothing loads. `url` has no trailing slash. Import with `import site from '../../site.config.json'`.

## Page shells and DOM contract

Every HTML page (app `web/index.html` and every template) has: `<html lang="nl">`, viewport meta with `viewport-fit=cover`, `<meta name="color-scheme" content="light dark">`, the theme-init partial **before** CSS (`web/templates/partials/head-theme.html`, owner B: reads `localStorage.theme` = `light|dark`, sets `document.documentElement.dataset.theme`; never throws), the exact Google Fonts tags below, favicon `/favicon.svg` (owner B, the striped brand mark), header/footer partials (owner B) injected at `<!-- @header -->` / `<!-- @footer -->`, a skip link to `#main`, `<main id="main">`.

```html
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Overpass:wght@400;600;800&family=IBM+Plex+Sans:wght@400;500;600&family=IBM+Plex+Mono:wght@400;500&display=swap">
```

Header partial `web/templates/partials/header.html` (owner B): `<header class="topbar" data-topbar>` with brand (link `/`), nav (`/` Kaart, `/wegen/` Wegen, `/plaatsen/` Plaatsen, `/bruggen/` Bruggen, `/afsluitingen/`, `/files/`, `/veelgestelde-vragen/`, `/over/`), live pill `<span class="live" data-live hidden>`, theme toggle `<button class="theme-toggle" data-theme-toggle aria-label="Donker of licht thema">`. Footer partial: attribution, links `/privacy/`, `/cookies/`, `/disclaimer/`, `/colofon/`, `/contact/`, and "Cookie-instellingen" link (`data-cmp-open`). Styles: B owns `web/src/styles/{base.css,chrome.css,app.css,map.css,panel.css,components.css}`; C owns `web/src/styles/pages.css` (article/list layouts; imports nothing, uses tokens only). `base.css` imports `tokens.css`.

### Templates (owner C) ↔ entry scripts (owner B)

Templates live in `web/templates/<type>.html` and are Vite entries (see `web/vite.config.ts`). Each contains its `<script type="module" src="/src/pages/<type>.ts">` and `{{placeholders}}` that the generator fills. Text placeholders are HTML-escaped by the generator; `{{{raw}}}` inserts trusted HTML.

| Template / URL | body attributes | required elements (ids) | B's script loads |
|---|---|---|---|
| `road.html` → `/weg/<slug>/` | `data-page="road" data-road="A2" data-road-type="A" data-lon data-lat data-bbox="w,s,e,n"` | `#entity-map`, `#entity-summary`, `#entity-list`, `#entity-updated`, `#entity-empty` (hidden, text in `data-empty`), `#entity-count-active`, `#entity-count-upcoming` | `index/all.json` filtered on `road` (case-insensitive) + `live.geojson` for files on that road; map fitted to bbox |
| `place.html` → `/plaats/<slug>/` and `/gemeente/<slug>/` | `data-page="place" data-place-kind="woonplaats|gemeente" data-place-name="Breda" data-gemeente="Breda" data-prov-code="PV30" data-lon data-lat` | same ids as road | `index/prov/<PVxx>.json` filtered on `woonplaats`/`gemeente` name (exact, case-insensitive); map centred on lon/lat, zoom 12 (woonplaats) / 11 (gemeente) |
| `bridge.html` → `/brug/<slug>/` | `data-page="bridge" data-bridge-id="NLSPL…" data-lon data-lat` | `#entity-map`, `#bridge-status`, `#bridge-openings` (list of upcoming openings), `#entity-updated`, `#entity-empty` | `bruggen.json` → entry by id; also nearby works from `index/all.json` within 2 km (optional) |
| `list.html` → `/afsluitingen/`, `/files/`, `/vandaag/`, `/dit-weekend/`, `/wegen/`, `/plaatsen/`, `/bruggen/` | `data-page="list" data-list="afsluitingen|files|vandaag|weekend|wegen|plaatsen|bruggen"` | `#list-summary`, `#list-items`, `#list-empty`; for `wegen/plaatsen/bruggen` the generator pre-renders the full link list server-side (no data needed) and B only adds live counts when cheap | `index/all.json` (+ `live.geojson` for files) |
| `static.html` → `/over/`, `/veelgestelde-vragen/`, `/privacy/`, `/cookies/`, `/disclaimer/`, `/colofon/`, `/contact/` | `data-page="static"` | — | nothing (only topbar/theme wiring) |

B's page scripts: `web/src/pages/{road,place,bridge,list,static}.ts`. They import `../styles/base.css`, `../styles/chrome.css`, `../styles/components.css`, `../styles/pages.css` and call `mountTopbar()`. Item lists on entity pages use the same list-item component as the app; each item links to `/?id=<id>` (deep link into the map) and shows badge, title, status line ("Nu actief · nog 2 u 15 min" / "Start za 13 sep 22:00"), tags. Entity maps are small MapLibre maps (same basemap module, interactive but no controls except zoom) drawing only the filtered items; if WebGL is unavailable show a static text fallback.

Ad slots: `<div class="ad-slot ad-slot--article" data-ad-slot="article" aria-hidden="true"></div>` on content pages only (never on the map canvas). B's `web/src/ui/ads.ts` fills them when `site.ads.enabled` (one `<ins>` per slot, reserves 280 px height when active, `data-ad-format="rectangle"` for the 250/280 px boxes and `horizontal` for the 100 px one; a slot AdSense marks `data-ad-status="unfilled"` collapses) and otherwise leaves them hidden with zero height. Two ad positions per page at most: `data-ad-slot="top"` (road, place and bridge templates: inside `<div class="ad-row">`, a direct child of `.entity-live` between the map column and the list, with the extra class `ad-slot--top` and next to it `data-ad-slot="side"` / `ad-slot--side`, which is only filled from 1024 px, where the row lies above map and list and holds the two side by side; the row is `display: none` while no slot in it shows or expects an ad; long static pages: written before an `<h2>` by `scripts/lib/in-article-ad.mjs`) is filled at boot and keeps its room; `article` (under the list or the text) stays `is-waiting` at zero height and is only filled when it comes within one screen of the visible part (`ui/ad-lazy.ts`) and at least one screen height of page lies between it and the ads already shown. Inside `#entity-list`, after the snapshot rows, stands `data-ad-slot="feed"` with `data-list-break`: filled on one column only (below 1024 px), and `ui/entity-list.ts` builds the list around it (12 rows above it when at least 4 follow) without ever taking it out of the document, since a re-inserted ad reloads; nothing may write `innerHTML` on the list. No slot may stand above `#entity-forecast`. `ads.slots.top` falls back to `ads.slots.article` and `ads.slots.side` to `top` while they are empty. The AdSense script loads once per page, after the window `load` event, the page's own start-up (data, answer and map: `boot.adsAfter(main())` in the page scripts, at most 5 s after `load`) and the first idle moment (`ui/ad-loader.ts`; Safari has no `requestIdleCallback`: 0.5 s), never during the page boot. Consent: `ads.ts` assumes Google's own CMP (AdSense "Privacy & messaging") is delivered by the AdSense script; expose `openCmp()` for the footer link (`data-cmp-open`) that calls `googlefc.callbackQueue.push({CONSENT_DATA_READY: () => googlefc.showRevocationMessage()})`; before the deferred script has arrived it queues that call in the `googlefc.callbackQueue` array and loads the script at once (`ui/cmp.ts`); when the script fails, or Google's consent script has still not taken the array over 5 s after the AdSense script loaded (a cookie-banner blocker), the request is taken back and the link shows the "no ad cookies" message instead of doing nothing.

### Generator (owner C): `web/scripts/gen-pages.mjs` + `web/scripts/dev-pages-plugin.mjs` + `web/scripts/lib/render.mjs`

- Inputs: `web/site.config.json`, templates + partials, content (`web/content/*.md` with front matter, Markdown → HTML with a small hand-written converter or a ≤ 300-line dependency-free renderer; headings, paragraphs, lists, links, bold/italic, tables are enough), static lists from `pipeline/static/{wegen,plaatsen,bruggen}.json` (fallback: `web/public/lists/*.json`; if none exist yet, generate from a small built-in sample so the build never fails).
- `gen-pages.mjs --dist`: runs **after** `vite build`. Reads the built shells `web/dist/templates/<type>.html` (Vite already injected hashed `<script>`/`<link>` tags), renders every page into `web/dist/<path>/index.html`, writes `dist/sitemap.xml` (split into `sitemap-<n>.xml` + index if > 5,000 URLs; `<lastmod>` = the day the page's content last changed, see `web/scripts/lib/lastmod.mjs`: a fingerprint per page — road/place pages their lasting roadworks and whether each runs now, bridges their published openings, static lists and texts their source, live lists and the home page the build moment — compared with the memory of the previous deploy in `/index-state.json` (`lastmod: { path: [fingerprint, day] }`); without data or memory a page keeps its old day or gets the build day), `dist/robots.txt`, `dist/ads.txt` (only when `site.ads.enabled`), copies `pipeline/static/{wegen,plaatsen,bruggen}.json` to `dist/lists/`, then deletes `dist/templates/`. Prints "N pagina's gegenereerd (wegen W, plaatsen P, gemeenten G, bruggen B)". Must finish in < 30 s for ≈ 4,500 pages; idempotent; never throws on missing data (warn instead).
- `dev-pages-plugin.mjs` exports `devPagesPlugin()` (a Vite plugin) used by `web/vite.config.ts`: `configureServer` middleware that, for a request matching a generated route (`/weg/*`, `/plaats/*`, `/gemeente/*`, `/brug/*`, `/afsluitingen/`, `/files/`, `/vandaag/`, `/dit-weekend/`, `/wegen/`, `/plaatsen/`, `/bruggen/`, `/over/`, `/veelgestelde-vragen/`, `/privacy/`, `/cookies/`, `/disclaimer/`, `/colofon/`, `/contact/`), renders the template with the same `render.mjs`, passes it through `server.transformIndexHtml(url, html)` and responds with `text/html`; unknown slugs → 404 page rendered from `static.html`. Never crash the dev server on a bad template — respond 500 with the error text.
- Pages: roads (all in `wegen.json`), woonplaatsen + gemeenten (all in `plaatsen.json`), bridges (all in `bruggen.json`), the seven list pages, the seven static pages (colofon added: attribution lines from `docs/onderzoek.md` §2.5, owner info from site.config).
- Every page: unique `<title>` and description in Dutch (templates below), canonical (`site.url + path`), OG tags, `BreadcrumbList` JSON-LD, and `google-adsense-account` when ads are on; road/place/bridge pages add a visible FAQ with 3–4 entity-specific Q&As (no `FAQPage` JSON-LD since 2026-10-16: Google shows FAQ results only for government and health sites, and the same templated FAQ marked up on 3,900 pages is what its structured-data guidelines warn against), a pre-rendered intro paragraph with the entity facts we know statically (road: route names, type; place: gemeente/provincie; bridge: road/water/place), an "In de buurt / Andere wegen" block with internal links (roads: 12 numerically nearest roads of the same type; places: other woonplaatsen of the same gemeente + the gemeente page; bridges: other bridges in the same gemeente), and the ad slot. Since 2026-11 (`web/scripts/lib/road-places.mjs`) road pages also list the gemeenten and plaatsen along the road ("Langs de A2", at most 40 of each) and place pages the roads in and around them ("Wegen in en rond …" / "Wegen bij …", at most 20; areas follow woonplaats centres, not borders): every stretch of a road's course (`public/road-lines/<slug>.json`) belongs to the nearest woonplaats centre, and a road runs through a place with at least 300 m of it in that place's area; roads without a course go with the place nearest their centre. These links never point to a noindex page or to a woonplaats that redirects to its gemeente.
- Title templates: road `Wegwerkzaamheden {road} – actuele werkzaamheden, afsluitingen en files | {site.name}`; woonplaats `Wegwerkzaamheden in {naam} ({gemeente}) – actueel overzicht | {site.name}`; gemeente `Wegwerkzaamheden gemeente {naam} – alle werkzaamheden en afsluitingen | {site.name}`; bridge `Brugopeningen {name} ({road or woonplaats}) – actuele en geplande openingen | {site.name}`.
- Thin pages (2026-10-16, `web/scripts/lib/activity.mjs`): with `DATA_BASE` set, the generator reads the live `index/all.json` and `bruggen.json`. A woonplaats or gemeente page without any werk/afsluiting/evenement/overig item, and a bridge page without an opening now or in the next 7 days, gets `noindex, follow`, is left out of the sitemap and loads no ads (`web/src/ui/ad-policy.ts`). Road pages are never thin. Without data, or with an index under 1,000 rows, every page stays indexable. Since 2026-10-20 (`web/scripts/lib/index-state.mjs`) a page only becomes thin after 60 days in a row without anything, comes back at once, and the paths in `seo.alwaysIndex` of `site.config.json` never leave the index; the memory is `dist/index-state.json`, which the next build reads back from the live site. The Deploy workflow rebuilds twice a day (04:41 and 14:41 UTC).
- Server-visible content (2026-10-20, `web/scripts/lib/snapshot.mjs`): with `DATA_BASE` set, road and place pages get the answer card, the count and the first 20 roadworks of that moment in `#entity-forecast` (`data-reserve`) and `#entity-list` (`data-snapshot`), road pages the question block `#road-questions` ("Is de A2 vandaag / vannacht / dit weekend dicht? Hoe lang nog?"), `/afsluitingen/`, `/vandaag/` and `/dit-weekend/` their summary and first rows, bridge pages their next opening. All of it is computed with the same TypeScript functions as the page scripts (loaded in Node by `web/scripts/lib/ts-loader.mjs`), names the moment of its data ("Stand van …"), and is replaced by the live data once the script runs. The empty-state text of `#entity-empty` / `#list-empty` lives in their `data-empty` attribute and becomes page text only when the live data is empty.
- Woonplaatsen that only repeat their gemeente (the woonplaats with the gemeente's name: 74 that are a gemeente's only woonplaats, and since 2026-12-19 also the 153 among several, such as Utrecht and Aalten) get no page: `dist/_redirects` sends `/plaats/<slug>/` to `/gemeente/<slug>/` with a 301, and no generated page links to them. They stay in `entity-pages.json` so shared `?plaats=` links keep resolving.
- Street pages (2026-12-04, `web/scripts/lib/street-pages.mjs`, rules in `web/src/data/street.ts`, background in `docs/groei-onderzoek-2026-12.md`): with `DATA_BASE` set, the generator reads `ItemDetail.street` from the live `gemeenten/<slug>.json` files and writes `/straat/<street-slug>-<woonplaats-slug>/` (template `street.html`, `data-page="street" data-street data-street-named data-place-name data-gemeente-slug data-lon data-lat`, script `web/src/pages/street.ts`, which loads the gemeente file and filters on the street) for every street with a werk/afsluiting melding that is closed for cars, lasts 30 days or longer (`STREET_MIN_CLOSURE_DAYS`; 14 until 2026-12-19), is closed throughout (not `per`) and names the street in its own title or description. A street page is in the sitemap, is never thin and exists only while such a melding does. Since 2026-12-19 (`web/scripts/lib/street-redirects.mjs`) an ended street page redirects (301, one `_redirects` line with the trailing slash) to `/plaats/<slug>/` of the longest woonplaats slug that ends its slug, or to `/gemeente/<slug>/` when that woonplaats is merged into its gemeente, for 90 days after the last day it existed; the memory is `streets: { path: day }` in `/index-state.json` (a file without it is seeded once from the `/straat/` paths of its `lastmod`, as of yesterday). If the memory cannot be read, that build has no street redirects; without live data the memory is carried over unchanged and the redirects stay. `_redirects` is capped at 1,900 rules (Cloudflare Pages allows 2,000): place redirects first, then the most recently ended streets. Gemeente and woonplaats pages link to their street pages ("Langer afgesloten straten in …", at most `MAX_STREET_LINKS` by name). The publisher's free text (`desc`) is not written into the static HTML; of a detour only the lines that say "omgeleid via …" are. Without data there are no street pages and the build still succeeds.
- Mailto links are wrapped in `<!--email_off-->` so Cloudflare's Email Obfuscation leaves the contact address readable.
- Slugs: use `slug` fields from the static lists verbatim (they follow `slugify()` in `web/src/data/types.ts`; the generator must not re-slug).

## `web/package.json` scripts (owner B sets; C and D rely on them)

```
"dev":   "node scripts/ensure-data.mjs && vite",
"build": "node scripts/ensure-data.mjs && vite build && node scripts/gen-pages.mjs --dist",
"preview": "vite preview",
"typecheck": "tsc --noEmit",
"test": "node --test \"test/**/*.test.mjs\""   # a bare directory fails on Windows/Node 24
```
`ensure-data.mjs` (B) copies `web/fixtures/data/**` to `web/public/data/` only when `public/data/meta.json` is missing.

## Pipeline CLI (owner A; D's workflow calls it)

`node pipeline/bin/run.js --out <dir> [--sources planning,actueel,bruggen] [--from-file name=path]... [--now <iso>] [--no-geocode] [--geocode-max <n>] [--cache <dir>] [--force] [--verbose]`
- Exit 0 when at least one source succeeded and outputs were written; exit 1 when all sources failed or output could not be written; exit 2 when the validation floor failed (fewer than 1,000 planning situations or fewer than 50 actueel situations parsed → do not publish).
- Conditional GET on the planning feed (`If-None-Match` with the ETag stored in `<cache>/etags.json`); unchanged → reuse `<cache>/last/planning.ndjson` (the parsed, merged situations of the previous run) so light runs take seconds. `--force` ignores ETags.
- Prints one summary line to stdout: `ok planning=<n> actueel=<n> bruggen=<n> active=<n> upcoming=<n> live=<n> dropped=<n> geocoded=<n>/<pending> ms=<n> rss=<n>MB`.
- Writes `manifest.json` last (so a partial write is detectable).
- `pipeline/cache/geocode.json` and `pipeline/cache/bruggen-seen.json` are committed to the repo (D's workflow commits them back when changed).

## Conventions

- TypeScript strict; no `any` unless justified. ESM everywhere. No frameworks. No emoji as icons — Lucide SVGs via `import x from 'lucide-static/icons/<name>.svg?raw'`.
- Dutch UI text ("je"-vorm, consistent), English code and comments. Dates in `Europe/Amsterdam` via `Intl.DateTimeFormat('nl-NL', …)`.
- Colours only via tokens; the category → token/icon/label map is `web/src/ui/categories.ts` (B), which also exposes hex values for MapLibre paint (must equal tokens.css).
- Interactive elements ≥ 44×44 px, visible focus ring, keyboard operable; `prefers-reduced-motion` respected (tokens zero the durations).
- Tests: pipeline `node --test` with fixtures, ≥ 80 % line coverage of `pipeline/src`; web: `tsc --noEmit` clean + `node --test` unit tests for pure helpers (compiled by `node --experimental-strip-types` or kept in `.mjs`).
- Never commit, never push; no global installs; no accounts or external submissions.

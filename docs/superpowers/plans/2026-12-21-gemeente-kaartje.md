# Gemeente-kaartje Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Short closures visible on every map, the place-page map framed on the gemeente, and an embeddable `/kaartje/?gemeente=<slug>` map with hover label and click-through.

**Architecture:** Stand-in points for short lines are added in `splitFeatures` (one place, so every map gets them) and faded out per zoom by a length-aware opacity curve. Place pages fit a bbox of item midpoints. The widget is its own Vite entry (`web/kaartje/index.html` + `web/src/kaartje/main.ts`) that reuses `mountEntityMap`, loads the gemeente entity file and never imports the ads module.

**Tech Stack:** TypeScript, Vite MPA, MapLibre GL 6, node:test, Cloudflare Pages.

**Spec:** `docs/superpowers/specs/2026-12-21-gemeente-kaartje-design.md`

## Global Constraints

- Code comments English, user-facing copy Dutch (CLAUDE.md).
- Every paint property: at most one zoom curve, outermost (`style-check.ts`, `map-layers.test.mjs`).
- Widget: no AdSense, no consent dialog, `noindex`, links open in a new tab (`target="_blank" rel="noopener"`).
- Phone: one tap goes through; long press (≥ 500 ms) shows the label only (Stan, 21-12-2026).
- Shown in the widget: active now, plus starting within 7 days (lighter).
- Test with `node --test "<glob>"` (quoted glob), full suite `npm test`.

## Review Focus

1. A MultiLineString whose parts are far apart: the stand-in sits on the longest part, not between parts.
2. A gemeente with one item, or only Points: the bbox is padded to a usable minimum, never a zero-size box.
3. An unknown or missing `?gemeente=` slug: the widget shows a short Dutch message and a link to the site, no blank frame.
4. A gemeente with 0 current items: the map still frames the gemeente (page centre fallback) and the footer says "Geen afsluitingen nu".
5. Repeated `setItems` with the same features: stand-in geometry objects are identical, so `featureDiff` sends no re-adds (INP).

---

## PR 1: short closures visible, place map framed (branch `claude/kaart-korte-afsluitingen`)

### Task 1: Stand-in points for short lines

**Files:**
- Create: `web/src/map/stand-in.ts`
- Modify: `web/src/map/layers.ts` (`splitFeatures`, points / selected-point paint)
- Modify: `web/src/map/map.ts` (hover / selected state on both sources)
- Test: `web/test/map-stand-in.test.mjs`, `web/test/map-layers.test.mjs`

**Interfaces:**
- Produces: `lineLengthM(g: LineString | MultiLineString): number`, `standInPoint(f: ItemFeature): ItemFeature | null` (Point at half length of the longest part, properties `{...props, len}`; `null` for points and lines ≥ `STANDIN_MAX_M`), constants `STANDIN_MAX_M = 1500`, `STANDIN_PX = 12`, `standInVisibility(base: Addend): ExpressionSpecification`.
- `splitFeatures` returns `{ lines, points }` with stand-ins appended to `points`, plus `standIns: ReadonlySet<string>`.

- [ ] Write tests: 14 m line → one stand-in with `len≈14` on the line; 5 km line → none; MultiLineString → point on the longest part; same input feature twice → `===` geometry; points layer opacity passes `checkLayers` and references `len`.
- [ ] Run, see them fail.
- [ ] Implement; cache stand-ins in a `WeakMap<Geometry, ItemFeature>`; opacity = zoom interpolate with stops 6…17, each stop `base * (len absent or len < STANDIN_PX * 95950 / 2^z ? 1 : 0)`.
- [ ] `map.ts`: when an id has a stand-in, `setState` also targets `SRC_POINTS`.
- [ ] Run tests, commit `fix: short closures get a dot on the map until the line itself is visible`.

### Task 2: Place map framed on the gemeente

**Files:**
- Create: `web/src/data/place-view.ts`
- Modify: `web/src/pages/place.ts`
- Test: `web/test/place-view.test.mjs`

**Interfaces:**
- Produces: `placeBbox(features: readonly ItemFeature[], minSpanDeg = 0.02): BBox | null` — bbox of each feature's midpoint (`midpointOf` from `data/filter`), padded to at least `minSpanDeg` wide/high; `null` when empty.
- `place.ts` view: `{ bbox }` when `placeBbox` gives one, else the current centre + zoom.

- [ ] Tests: the Altena-like set (19.7 km A27 + short streets) → bbox does not reach the far end of the A27; one item → span ≥ 0.02°; empty → null.
- [ ] Fail, implement, pass, commit `fix: the map on a gemeente page frames the gemeente`.

### Task 3: Ship PR 1

- [ ] `npm test`, `tsc --noEmit`, build; check Altena in the browser (Kerckelant dot visible at the page zoom).
- [ ] Push, PR via the compare page, merge when green, check Deploy and the live page.

## PR 2: the embeddable map (branch `claude/gemeente-kaartje`, from main after PR 1)

### Task 4: Widget logic (pure)

**Files:**
- Create: `web/src/kaartje/model.ts`
- Test: `web/test/kaartje-model.test.mjs`

**Interfaces:**
- Produces: `slugFromQuery(search: string): string | null` (`[a-z0-9-]{1,80}`), `widgetItems(items: readonly EntityItem[], now: number): ItemFeature[]` (active now + start within 7 days, verdict `v` set, upcoming flagged `soon: true`), `labelFor(f: ItemFeature, now: number): string` ("Weg dicht · Kerckelant, Werkendam"), `meldingHref(slug: string, id: string): string` (`https://www.wegwerkzaamhedennederland.nl/gemeente/<slug>/#melding=<id>`), `footerText(count: number, updated: string): string`.

- [ ] Tests for each function incl. bad slug, an item starting in 8 days (excluded), an ended item (excluded).
- [ ] Fail, implement, pass, commit.

### Task 5: Widget page

**Files:**
- Create: `web/kaartje/index.html`, `web/src/kaartje/main.ts`, `web/src/kaartje/tooltip.ts`, `web/src/styles/kaartje.css`
- Modify: `web/vite.config.ts` (entry `kaartje`), `web/public/_headers` (`/kaartje/*` `X-Robots-Tag: noindex`)
- Test: `web/test/kaartje-page.test.mjs` (static checks: `noindex` meta, no import of `ui/ads`, entry in vite config, header rule)

**Interfaces:**
- Consumes: Task 4, `mountEntityMap`, `loadEntityFile`, `embedPing` / `readFrame` (ping page `/kaartje/<slug>/`).
- `tooltip.ts`: `attachTooltip(map, opts: { label(id): string | null; open(id): void })` — mouse hover shows label + "Klik voor meer informatie"; click/tap opens; touch held ≥ 500 ms shows label and swallows the following click.

- [ ] Static tests, fail, implement, pass; manual check in Chrome inside a frame (hover, click opens new tab, long press on mobile emulation).
- [ ] Commit `feat: an embeddable map per gemeente (/kaartje/)`.

### Task 6: "Zet dit op je eigen site" page

**Files:**
- Create: `web/content/op-je-eigen-site.md`; register as static page in `web/scripts/lib/pages.mjs`
- Modify: footer/over link where the static pages are listed
- Test: extend the static-pages test that lists required pages

- [ ] Content: what it is, the iframe code per gemeente (gemeente picker fills the code), free, no ads/cookies, contact info@ for a version of their own.
- [ ] Commit, ship PR 2 like Task 3, then tell Stan the code to use in mails.

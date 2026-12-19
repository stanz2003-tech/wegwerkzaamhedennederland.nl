#!/usr/bin/env node
/**
 * Builds `static/areas.json`: the 153 counties and unitary authorities of England with their
 * region, outline and the Street Manager highway authority codes that belong to them.
 *
 *   node bin/build-areas.js --state <permits.ndjson[.gz]> [--out static/areas.json]
 *
 * Outlines and regions come from the ONS Open Geography portal (no key). The authority codes are
 * not published as a list anywhere, so they are derived: every permit names its authority and
 * has coordinates, and an authority belongs to the area most of its works lie in. Run this again
 * when councils merge (the ONS publishes new boundaries every December) and check the report it
 * prints: every area should have a code, and only the national authorities should be unmapped.
 *
 * Source: Office for National Statistics licensed under the Open Government Licence v.3.0.
 * Contains OS data © Crown copyright and database right 2026.
 */

import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { createGeography } from '../src/geography.js';
import { areaName, bboxOf, flatPolys, mapAuthorities } from '../src/registries.js';
import { slugify } from '../src/slug.js';
import { readState } from '../src/state.js';
import { wktToGeometry } from '../src/wkt.js';

const ONS = 'https://services1.arcgis.com/ESMARspQHYMw9BZ9/arcgis/rest/services';
const AREAS_URL = `${ONS}/Counties_and_Unitary_Authorities_December_2025_Boundaries_UK_BUC/FeatureServer/0/query?where=CTYUA25CD%20LIKE%20%27E%25%27&outFields=CTYUA25CD,CTYUA25NM&outSR=4326&geometryPrecision=4&f=geojson`;
const REGIONS_URL = `${ONS}/Regions_December_2025_Boundaries_EN_BUC/FeatureServer/0/query?where=1%3D1&outFields=RGN25CD,RGN25NM&outSR=4326&geometryPrecision=4&f=geojson`;
const EXPECTED_AREAS = 153;
const EXPECTED_REGIONS = 9;

const { values } = parseArgs({ options: { state: { type: 'string' }, out: { type: 'string' } } });
if (!values.state) {
  process.stderr.write('Usage: node bin/build-areas.js --state <permits.ndjson[.gz]> [--out static/areas.json]\n');
  process.exit(1);
}
const outPath = values.out ?? join(dirname(fileURLToPath(import.meta.url)), '..', 'static', 'areas.json');

/** @param {string} url */
async function fetchGeoJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(120_000) });
  if (!res.ok) throw new Error(`${res.status} for ${url}`);
  const json = await res.json();
  if (!json || !Array.isArray(json.features)) throw new Error(`No features in the answer of ${url}`);
  return json.features;
}


const [areaFeatures, regionFeatures] = await Promise.all([fetchGeoJson(AREAS_URL), fetchGeoJson(REGIONS_URL)]);
if (areaFeatures.length !== EXPECTED_AREAS) throw new Error(`Expected ${EXPECTED_AREAS} areas in England, the ONS gave ${areaFeatures.length}`);
if (regionFeatures.length !== EXPECTED_REGIONS) throw new Error(`Expected ${EXPECTED_REGIONS} regions, the ONS gave ${regionFeatures.length}`);

const regions = regionFeatures
  .map((f) => ({ code: String(f.properties.RGN25CD), name: String(f.properties.RGN25NM), slug: slugify(String(f.properties.RGN25NM)), polys: flatPolys(f.geometry) }))
  .sort((a, b) => (a.code < b.code ? -1 : 1));

// Regions as a geography of their own, to ask "which region is this point in".
const regionGeo = createGeography({ regions: [], areas: regions.map((r) => ({ code: r.code, name: r.name, slug: r.slug, region: r.name, regionCode: r.code, swa: [], bbox: bboxOf(r.polys), polys: r.polys })) }, { places: [] });

const areas = areaFeatures
  .map((f) => {
    const polys = flatPolys(f.geometry);
    const name = areaName(String(f.properties.CTYUA25NM));
    // An area lies in the region most of its surface lies in: sample a grid of points inside
    // the outline. (Corners of the outline will not do: they lie on the region boundary, and the
    // generalised outlines of areas and regions do not follow each other exactly.)
    /** @type {Map<string, number>} */
    const tally = new Map();
    const own = createGeography({ regions: [], areas: [{ code: 'x', name: 'x', slug: 'x', region: 'x', regionCode: 'x', swa: [], bbox: bboxOf(polys), polys }] }, { places: [] });
    const [west, south, east, north] = bboxOf(polys);
    const GRID = 40;
    for (let ix = 0; ix < GRID; ix++) {
      for (let iy = 0; iy < GRID; iy++) {
        const point = /** @type {[number, number]} */ ([west + ((ix + 0.5) / GRID) * (east - west), south + ((iy + 0.5) / GRID) * (north - south)]);
        // areaAt also takes points up to 3 km outside the outline; for this vote that is harmless.
        if (!own.areaAt(point)) continue;
        const region = regionGeo.areaAt(point);
        if (region) tally.set(region.code, (tally.get(region.code) ?? 0) + 1);
      }
    }
    const top = [...tally.entries()].sort((a, b) => b[1] - a[1])[0];
    if (!top) throw new Error(`No region found for ${name}`);
    const region = /** @type {{ code: string, name: string }} */ (regions.find((r) => r.code === top[0]));
    return { code: String(f.properties.CTYUA25CD), name, slug: slugify(name), region: region.name, regionCode: region.code, swa: /** @type {string[]} */ ([]), bbox: bboxOf(polys), polys };
  })
  .sort((a, b) => (a.slug < b.slug ? -1 : 1));

const slugs = new Set(areas.map((a) => a.slug));
if (slugs.size !== areas.length) throw new Error('Two areas share a slug');

// Vote: where do the works of each highway authority lie?
const areaGeo = createGeography({ regions: [], areas }, { places: [] });
/** @type {Map<string, import('../src/registries.js').AuthorityVotes>} */
const votes = new Map();
let read = 0;
await readState(values.state, (rec) => {
  read++;
  if (!('geo' in rec) || !rec.hac) return;
  const located = wktToGeometry(rec.geo);
  if (!located) return;
  const area = areaGeo.areaAt(located.mid);
  if (!area) return;
  const vote = votes.get(rec.hac) ?? { name: rec.ha ?? '', total: 0, byArea: new Map() };
  vote.total++;
  vote.byArea.set(area.slug, (vote.byArea.get(area.slug) ?? 0) + 1);
  votes.set(rec.hac, vote);
});

const { mapped, unmapped } = mapAuthorities(votes);
// Authorities with too few works for the vote, mapped by their name.
/** @type {Record<string, string>} */
const BY_HAND = { 835: 'isles-of-scilly', 430: 'buckinghamshire' };
for (const [swa, slug] of Object.entries(BY_HAND)) {
  const area = areas.find((x) => x.slug === slug);
  if (!area) throw new Error(`No area "${slug}" for authority ${swa}`);
  if (!mapped.some((m) => m.swa === swa)) area.swa.push(swa);
}
for (const m of mapped) /** @type {{ swa: string[] }} */ (areas.find((a) => a.slug === m.area)).swa.push(m.swa);

const report = [];
report.push(`${read} permits read, ${votes.size} highway authorities, ${mapped.length} mapped`);
for (const m of mapped.filter((x) => x.share < 0.9)) report.push(`  low share: ${m.swa} ${m.name} → ${m.area} (${m.share}, ${m.total} works)`);
for (const u of unmapped) report.push(`  unmapped: ${u.swa} ${u.name} (${u.total} works, ${u.reason}${u.top ? `, most in ${u.top} ${u.share}` : ''})`);
for (const a of areas.filter((x) => x.swa.length === 0)) report.push(`  area without an authority: ${a.name}`);
for (const a of areas.filter((x) => x.swa.length > 1)) report.push(`  area with ${a.swa.length} authorities: ${a.name} ${a.swa.join(', ')}`);
process.stderr.write(report.join('\n') + '\n');

const file = {
  source: 'ONS Open Geography: Counties and Unitary Authorities (December 2025) and Regions (December 2025), ultra generalised boundaries',
  licence: 'Source: Office for National Statistics licensed under the Open Government Licence v.3.0. Contains OS data © Crown copyright and database right 2026.',
  regions: regions.map(({ code, name, slug }) => ({ code, name, slug })),
  areas,
};
writeFileSync(outPath, JSON.stringify(file) + '\n');
process.stdout.write(`areas ${areas.length} regions ${regions.length} authorities ${mapped.length} → ${outPath}\n`);

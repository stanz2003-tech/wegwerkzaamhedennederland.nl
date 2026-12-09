#!/usr/bin/env node
/**
 * Build `static/plaatsen.json` and `static/gemeenten-geo.json`:
 *
 *   - the 285 Flemish municipalities with their polygons from VRBG2025 `RefgemG10` (WFS, key-less),
 *     the province from the NIS code, cross-checked against the province polygons `RefprvG10`;
 *   - the places (deelgemeenten) from Basisregisters postinfo (postcode + postal names →
 *     municipality), each with a coordinate from the Geolocation API when it knows one.
 *
 *   node bin/build-plaatsen.js [--out static] [--state tmp/build-plaatsen-state.json] [--fresh]
 *
 * The builder is resumable: every answer of postinfo and of the Geolocation API is kept in the
 * state file (git-ignored), so a run that was interrupted continues where it stopped. Requests
 * run two at a time with a short pause; nothing personal is sent.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { createLocator } from '../src/geo/polygon.js';
import { errorMessage, fetchJson, mapLimit } from '../src/http.js';
import { buildGemeenten, buildPlaces, pickPlaceCoordinate, placeName, PROVINCE_BY_NIS_DIGIT } from '../src/registry-build.js';

const VRBG_WFS = 'https://geo.api.vlaanderen.be/VRBG2025/wfs?service=WFS&version=2.0.0&request=GetFeature&outputFormat=application/json&srsName=EPSG:4326';
const POSTINFO_URL = 'https://api.basisregisters.vlaanderen.be/v2/postinfo';
const GEOLOCATION_URL = 'https://geo.api.vlaanderen.be/geolocation/v4/Location';
const SOURCE = 'VRBG2025 (Digitaal Vlaanderen), Basisregisters Vlaanderen postinfo, Geolocation API';
const CONCURRENCY = 2;
const PAUSE_MS = 120;
const SAVE_EVERY = 25;
const POSTINFO_PAGE = 500;
const DEFAULT_OUT = fileURLToPath(new URL('../static', import.meta.url));
const DEFAULT_STATE = fileURLToPath(new URL('../tmp/build-plaatsen-state.json', import.meta.url));

/** @param {string} message */
const say = (message) => process.stdout.write(`${message}\n`);
const pause = () => new Promise((r) => setTimeout(r, PAUSE_MS));

/**
 * @param {string} path
 * @returns {{ postinfo: Record<string, { gemeenteCode: string | null, names: string[] }>, coords: Record<string, [number, number] | null> }}
 */
function loadState(path) {
  if (!existsSync(path)) return { postinfo: {}, coords: {} };
  const parsed = JSON.parse(readFileSync(path, 'utf8'));
  return { postinfo: parsed.postinfo ?? {}, coords: parsed.coords ?? {} };
}

/** @param {string} path @param {object} state */
function saveState(path, state) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(state));
}

/** @param {string} layer */
async function fetchLayer(layer) {
  const body = /** @type {any} */ (await fetchJson(`${VRBG_WFS}&typeNames=VRBG2025:${layer}`));
  if (!Array.isArray(body?.features) || body.features.length === 0) throw new Error(`${layer}: no features`);
  return body.features;
}

/** Every postcode of the register (list endpoint, paged with `volgende`). */
async function fetchPostcodes() {
  /** @type {string[]} */
  const codes = [];
  /** @type {string | undefined} */
  let url = `${POSTINFO_URL}?limit=${POSTINFO_PAGE}`;
  while (url) {
    const body = /** @type {any} */ (await fetchJson(url));
    for (const entry of body.postInfoObjecten ?? []) {
      if (entry.postInfoStatus === 'gerealiseerd' && entry.identificator?.objectId) codes.push(String(entry.identificator.objectId));
    }
    url = typeof body.volgende === 'string' ? body.volgende : undefined;
  }
  return codes;
}

/**
 * Fill `state.postinfo` for every postcode that is not there yet.
 * @param {string[]} codes @param {ReturnType<typeof loadState>} state @param {() => void} save
 */
async function fetchPostinfoDetails(codes, state, save) {
  const todo = codes.filter((code) => !(code in state.postinfo));
  let done = 0;
  await mapLimit(todo, CONCURRENCY, async (code) => {
    const body = /** @type {any} */ (await fetchJson(`${POSTINFO_URL}/${code}`));
    state.postinfo[code] = {
      gemeenteCode: body.gemeente?.objectId ? String(body.gemeente.objectId) : null,
      names: (body.postnamen ?? []).map((/** @type {any} */ n) => String(n.geografischeNaam?.spelling ?? '')).filter(Boolean),
    };
    if (++done % SAVE_EVERY === 0) save();
    await pause();
  });
  save();
  return todo.length;
}

/**
 * Fill `state.coords` for every "<postcode>|<name>" that is not there yet.
 * @param {{ code: string, naam: string, gemeenteCode: string }[]} wanted
 * @param {ReturnType<typeof loadState>} state
 * @param {(lon: number, lat: number) => string | undefined} gemeenteCodeAt
 * @param {() => void} save
 */
async function fetchCoordinates(wanted, state, gemeenteCodeAt, save) {
  const todo = wanted.filter((w) => !(`${w.code}|${w.naam}` in state.coords));
  let done = 0;
  let failed = 0;
  await mapLimit(todo, CONCURRENCY, async (place) => {
    const key = `${place.code}|${place.naam}`;
    try {
      const body = /** @type {any} */ (await fetchJson(`${GEOLOCATION_URL}?c=5&q=${encodeURIComponent(`${place.code} ${place.naam}`)}`));
      const inside = (/** @type {number} */ lon, /** @type {number} */ lat) => gemeenteCodeAt(lon, lat) === place.gemeenteCode;
      state.coords[key] = pickPlaceCoordinate(body?.LocationResult, place, inside) ?? null;
    } catch (err) {
      failed++;
      say(`  geolocation failed for ${key}: ${errorMessage(err)}`);
    }
    if (++done % SAVE_EVERY === 0) save();
    await pause();
  });
  save();
  return { asked: todo.length, failed };
}

/**
 * Province of every municipality according to the province polygons; reports where the NIS code
 * says something else (a municipality that changed province in a merger).
 * @param {import('../src/registry-build.js').GemeenteEntry[]} gemeenten
 * @param {any[]} provinceFeatures
 */
function crossCheckProvinces(gemeenten, provinceFeatures) {
  const locate = createLocator(
    provinceFeatures.map((f) => ({
      value: PROVINCE_BY_NIS_DIGIT[String(f.properties.NISCODE).charAt(0)]?.provCode,
      polygons: f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates,
    })),
  );
  return gemeenten.filter((g) => locate(g.lon, g.lat) !== g.provCode).map((g) => `${g.naam} (${g.code}): NIS says ${g.provCode}, polygon says ${locate(g.lon, g.lat)}`);
}

async function main() {
  const { values } = parseArgs({ options: { out: { type: 'string', default: DEFAULT_OUT }, state: { type: 'string', default: DEFAULT_STATE }, fresh: { type: 'boolean', default: false } } });
  const outDir = resolve(values.out);
  const statePath = resolve(values.state);
  const state = values.fresh ? { postinfo: {}, coords: {} } : loadState(statePath);
  const save = () => saveState(statePath, state);

  say('municipalities: VRBG2025 RefgemG10 …');
  const { gemeenten, geo } = buildGemeenten(await fetchLayer('RefgemG10'));
  const mismatches = crossCheckProvinces(gemeenten, await fetchLayer('RefprvG10'));
  for (const line of mismatches) say(`  province check: ${line}`);
  const gemeenteCodeAt = createLocator(geo.map((g) => ({ value: g.code, polygons: g.polygons })));

  say('places: Basisregisters postinfo …');
  const codes = await fetchPostcodes();
  const fetched = await fetchPostinfoDetails(codes, state, save);
  const byCode = new Map(gemeenten.map((g) => [g.code, g]));
  const postinfo = codes
    .map((code) => ({ code, gemeenteCode: state.postinfo[code]?.gemeenteCode ?? '', names: state.postinfo[code]?.names ?? [] }))
    .filter((p) => byCode.has(p.gemeenteCode));
  say(`  ${codes.length} postcodes (${fetched} fetched now), ${postinfo.length} in Flemish municipalities`);

  say('coordinates: Geolocation API …');
  const wanted = postinfo.flatMap((p) => p.names.map((raw) => ({ code: p.code, naam: placeName(raw, /** @type {any} */ (byCode.get(p.gemeenteCode)).naam), gemeenteCode: p.gemeenteCode })));
  const coordStats = await fetchCoordinates(wanted, state, gemeenteCodeAt, save);
  const woonplaatsen = buildPlaces(postinfo, gemeenten, (key) => state.coords[key] ?? undefined);

  const version = new Date().toISOString().slice(0, 10);
  const lines = (/** @type {object[]} */ list) => list.map((entry) => JSON.stringify(entry)).join(',\n');
  mkdirSync(outDir, { recursive: true });
  writeFileSync(
    join(outDir, 'plaatsen.json'),
    `{"version":${JSON.stringify(version)},"source":${JSON.stringify(SOURCE)},"gemeenten":[${lines(gemeenten)}],\n"woonplaatsen":[${lines(woonplaatsen)}]}\n`,
  );
  const geoJson = `{"version":${JSON.stringify(version)},"source":"VRBG2025 RefgemG10 (Digitaal Vlaanderen)","gemeenten":[${lines(geo)}]}\n`;
  writeFileSync(join(outDir, 'gemeenten-geo.json'), geoJson);

  const approx = woonplaatsen.filter((w) => w.approx).length;
  say(
    `plaatsen.json: ${gemeenten.length} gemeenten, ${woonplaatsen.length} woonplaatsen (${approx} with the municipality coordinate, ` +
      `${coordStats.asked} lookups now, ${coordStats.failed} failed) · gemeenten-geo.json: ${(geoJson.length / 1e6).toFixed(2)} MB · province mismatches: ${mismatches.length}`,
  );
  return coordStats.failed > 0 ? 1 : 0;
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (err) => {
    process.stderr.write(`build-plaatsen failed: ${errorMessage(err)}\n`);
    process.exitCode = 1;
  },
);

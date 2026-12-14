/**
 * Index rows (index/all.json, index/prov/<E12000001…9 | _>.json): positional rows for search and
 * the entity pages. Loaders cache per file; helpers are pure.
 *
 * Contract names stay Dutch (docs/spec.md "Data contract"): `gemeente` is the area (county,
 * unitary authority, metropolitan district or London borough), `woonplaats` the place and
 * `prov` the region name.
 */
import { normalizeText, sameRoad } from './filter';
import { fetchJson, isIndexFile, isIndexRow } from './load';
import type { Category, Impact, IndexFile, IndexRow, RoadType, Severity, Vehicle } from './types';
import { DATA_FILES } from './types';
import { cleanVehicles, isImpact } from './verdict';

/** Named view over a positional IndexRow (a 17-column row gets `imp: 'onbekend'` and no vehicle data). Position 15 is always null in England. */
export interface IndexItem {
  id: string;
  cat: Category;
  sub: string | null;
  sev: Severity;
  title: string;
  road: string | null;
  roadType: RoadType | null;
  gemeente: string | null;
  woonplaats: string | null;
  prov: string | null;
  start: string;
  end: string | null;
  lon: number;
  lat: number;
  closed: boolean;
  active: boolean;
  /** Positions 17–21; `onbekend` / null for a 17-column row. */
  imp: Impact;
  veh: Vehicle[] | null;
  per: boolean;
  spd: number | null;
  lc: number | null;
}

/** Number of positions of a full index row; an old row has 17. */
export const INDEX_ROW_V3 = 22;

function positiveInt(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;
}

export function indexItemFromRow(r: IndexRow): IndexItem {
  // Positions beyond 16 are optional at runtime (old files); read them defensively.
  const raw = r as readonly unknown[];
  return {
    id: r[0],
    cat: r[1],
    sub: r[2],
    sev: r[3],
    title: r[4],
    road: r[5],
    roadType: r[6],
    gemeente: r[7],
    woonplaats: r[8],
    prov: r[9],
    start: r[10],
    end: r[11],
    lon: r[12],
    lat: r[13],
    closed: r[14] === 1,
    active: r[16] === 1,
    imp: isImpact(raw[17]) ? raw[17] : 'onbekend',
    veh: cleanVehicles(raw[18]),
    per: raw[19] === 1 || raw[19] === true,
    spd: positiveInt(raw[20]),
    lc: positiveInt(raw[21]),
  };
}

export function rowsToItems(rows: readonly unknown[]): IndexItem[] {
  return rows.filter(isIndexRow).map(indexItemFromRow);
}

const fileCache = new Map<string, Promise<IndexFile>>();

function loadIndexFile(file: string): Promise<IndexFile> {
  const cached = fileCache.get(file);
  if (cached) return cached;
  const p = fetchJson(file, isIndexFile).catch((err: unknown) => {
    fileCache.delete(file);
    throw err;
  });
  fileCache.set(file, p);
  return p;
}

export async function loadIndexAll(): Promise<IndexFile> {
  return loadIndexFile(DATA_FILES.indexAll);
}

/** An index shard name: an ONS region code (E12000001 … E12000009) or `_` (items without a region). */
export function isRegionShard(code: string | null | undefined): code is string {
  return typeof code === 'string' && (/^E12\d{6}$/.test(code) || code === '_');
}

/** Region shard, e.g. "E12000008"; falls back to the full index when the code is unknown. */
export async function loadIndexProv(regionCode: string | null | undefined): Promise<IndexFile> {
  const code = (regionCode ?? '').trim();
  if (!isRegionShard(code)) return loadIndexAll();
  return loadIndexFile(DATA_FILES.indexProv(code));
}

/* --------------------------------- filters --------------------------------- */

export function itemsOnRoad(items: readonly IndexItem[], road: string): IndexItem[] {
  return items.filter((it) => sameRoad(it.road, road));
}

/**
 * Whether an item's area (`gemeente`) / place (`woonplaats`) name is the target, compared after
 * normalizeText. One predicate for index rows (the place pages) and map features (place mode on
 * the map), so both pick exactly the same items for "Can I get through Shrewsbury?".
 */
export function matchesGemeente(itemName: string | null | undefined, target: string): boolean {
  return typeof itemName === 'string' && itemName !== '' && normalizeText(itemName) === normalizeText(target);
}

export function matchesWoonplaats(itemName: string | null | undefined, target: string): boolean {
  return typeof itemName === 'string' && itemName !== '' && normalizeText(itemName) === normalizeText(target);
}

export function itemsInGemeente(items: readonly IndexItem[], gemeente: string): IndexItem[] {
  return items.filter((it) => matchesGemeente(it.gemeente, gemeente));
}

export function itemsInWoonplaats(items: readonly IndexItem[], woonplaats: string): IndexItem[] {
  return items.filter((it) => matchesWoonplaats(it.woonplaats, woonplaats));
}

/** Active items first (impact desc), then upcoming by start ascending. */
export function sortIndexItems(items: readonly IndexItem[]): IndexItem[] {
  return [...items].sort((a, b) => {
    if (a.active !== b.active) return a.active ? -1 : 1;
    if (a.active) return b.sev - a.sev || a.start.localeCompare(b.start) || a.id.localeCompare(b.id);
    return a.start.localeCompare(b.start) || b.sev - a.sev || a.id.localeCompare(b.id);
  });
}

export function splitActive(items: readonly IndexItem[]): { active: IndexItem[]; upcoming: IndexItem[] } {
  return {
    active: items.filter((it) => it.active),
    upcoming: items.filter((it) => !it.active),
  };
}

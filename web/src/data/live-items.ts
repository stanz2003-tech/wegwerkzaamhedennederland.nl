/**
 * What the live feed of the NDW has on the page of a road or a place: what passes within the hour (a queue, an
 * accident, an open bridge) and a closure of the traffic centre. The files of a road and a gemeente are only uploaded
 * in a run in which the planning feed changed (infra/upload-r2.mjs): on 2 January 2027 an open bridge stood in them
 * for up to half an hour after it had closed. live.geojson goes up in every run, with the detail of each item.
 * Pure, no DOM.
 */
import { isItemDetail } from './detail';
import { matchesRoad } from './entity';
import { indexItemFromFeature } from './entity-file';
import type { ForecastItem } from './forecast';
import type { IndexItem } from './index';
import { toMs } from './time';
import { PASSING_CATEGORIES, slugify, type EntityFile, type ItemDetail, type ItemFeature, type LiveFeature, type LiveFile } from './types';

/** A file is held for a minute on its way here, and a run takes a few: what is so much older than the live file would be in it. */
const ON_ITS_WAY_MS = 5 * 60_000;

/** Whether a melding is in the file of this road or gemeente, by the rule of pipeline/src/entities.js. */
export function belongsTo(file: Pick<EntityFile, 'kind' | 'key' | 'slug'>): (f: ItemFeature) => boolean {
  if (file.kind === 'road') return (f) => matchesRoad(f.properties.road, file.key);
  return (f) => f.properties.gemeente !== undefined && slugify(f.properties.gemeente) === file.slug;
}

/** The details that came with the live file, by id. */
export function liveDetails(live: readonly LiveFeature[]): Map<string, ItemDetail> {
  return new Map(live.flatMap(({ d }) => (isItemDetail(d) ? [[d.id, d] as const] : [])));
}

/** The rows of a list with what goes on now in place of what did when the index was made; `belongs` says what is of this list. */
export function rowsWithLive(rows: readonly IndexItem[], live: readonly LiveFeature[], belongs: (it: IndexItem) => boolean): IndexItem[] {
  return [...rows.filter((it) => !PASSING_CATEGORIES.has(it.cat)), ...live.map((f) => indexItemFromFeature(f)).filter(belongs)];
}

/**
 * The items of a page with what goes on now from the live file, where `belongs` says what is of this page. `null`
 * when the live file did not load: then the items stay as they are.
 */
export function withLive(items: readonly ForecastItem[], live: LiveFile | null, belongs: (f: ItemFeature) => boolean): ForecastItem[] {
  if (!live) return [...items];
  const closures = live.closures.filter(belongs).map(itemOf(items));
  return [...withClosures(items.filter(staysBeside(live)), closures), ...live.features.filter(belongs).map(itemOf(items))];
}

/** The item of a live feature. A detail it lacks (data of before this change) comes from the page's own file. */
function itemOf(items: readonly ForecastItem[]): (x: LiveFeature) => ForecastItem {
  const own = new Map(items.map((it) => [it.f.properties.id, it.d]));
  return ({ d, ...f }) => ({ f, d: isItemDetail(d) ? d : (own.get(f.properties.id) ?? null) });
}

/**
 * Whether an item of the page's own file stays beside the live file. What passes and is not in the live file is over,
 * unless it began while that file was on its way: by the time of the file, for in a quiet hour nothing in it is newer
 * than the bridge that has closed.
 */
function staysBeside({ generated, features }: LiveFile): (it: ForecastItem) => boolean {
  const known = new Set(features.map((f) => f.properties.id));
  const since = generated === null ? Number.POSITIVE_INFINITY : toMs(generated) - ON_ITS_WAY_MS;
  return ({ f, d }) => !PASSING_CATEGORIES.has(f.properties.cat) || (!known.has(f.properties.id) && toMs(d?.upd) > since);
}

/**
 * With the closures of the traffic centre that the page's own file does not have, or has as they were before. Each
 * takes the place of the planned melding it is the same as, as in the next file of the road (pipeline/src/dedup.js).
 * One that is over stays until then: that planned melding is not in this file, and the road may still be shut.
 */
function withClosures(items: readonly ForecastItem[], closures: readonly ForecastItem[]): ForecastItem[] {
  const own = new Map(items.map((it) => [it.f.properties.id, it]));
  const isNews = ({ f, d }: ForecastItem): boolean => {
    const had = own.get(f.properties.id);
    return !had || toMs(d?.upd) > toMs(had.d?.upd);
  };
  const news = closures.filter(isNews);
  const replaced = new Set(news.flatMap(({ f, d }) => [f.properties.id, ...(d?.related ?? [])]));
  return [...items.filter((it) => !replaced.has(it.f.properties.id)), ...news];
}

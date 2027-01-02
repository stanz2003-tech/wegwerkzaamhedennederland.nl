/**
 * Situation → Item: composes classify, merge, geometry, VILD, time window and
 * source hints into the internal item; `finalizeItem()` adds the geocoder
 * result, road detection, the display title and the impact verdict
 * (`src/impact.js`) and produces the exact `ItemProperties` / `ItemDetail`
 * shapes of the contract.
 */

import { classify, LIVE_CATS } from './classify.js';
import { gevolgOf } from './consistency.js';
import { withoutContactDetails } from './contact.js';
import { chooseDetour, leadsAround } from './detour.js';
import { buildGeometry, midpoint, orientAlong } from './geometry.js';
import { impactOf, labelClosesRoad, sideSubOf } from './impact.js';
import { ledPast } from './long-closures.js';
import { roadOfMelding, roadOfOpening } from './melding-road.js';
import { mergeSituation } from './merge.js';
import { ownWords } from './own-words.js';
import { friendlySource, normalizeProvince } from './sources-friendly.js';
import { isCalendarYear, toMinuteIso, windowState } from './time.js';
import { activityUnion, buildTimeline } from './timeline.js';
import { buildTitle, TITLE_MAX } from './title.js';
import { withoutTunnelsElsewhere } from './tunnel-elsewhere.js';

/**
 * @typedef {object} Item
 * @property {string} id
 * @property {'planning'|'live'} role
 * @property {'active'|'upcoming'} state
 * @property {import('./classify.js').Category} cat
 * @property {import('./geometry.js').Geometry} geometry
 * @property {[number, number]} mid
 * @property {string[]=} rel                   related situation ids the publisher declared
 * @property {string=} provCode
 * @property {Record<string, unknown>} props     ItemProperties (filled by finalizeItem)
 * @property {Record<string, unknown>} detail    ItemDetail (filled by finalizeItem)
 * @property {object} raw                        internal inputs for finalizeItem
 * @property {string=} correction               why a hand correction (src/corrections.js) was applied
 * @property {true=} opened                     that correction says the road is not closed
 * @property {object=} qa                        texts for the consistency check (src/consistency.js), dropped there
 */

/**
 * @typedef {object} BuildContext
 * @property {import('./vild.js').Vild} vild
 * @property {number} nowMs
 * @property {(gemeente: string) => { prov: string, provCode: string } | undefined=} provOfGemeente
 * @property {ReturnType<typeof import('./corrections.js').createCorrections>=} corrections   applied in pipeline.js
 */

/**
 * @param {import('./parse.js').Situation} situation
 * @param {'planning'|'live'} role
 * @param {BuildContext} ctx
 * @param {import('./parse.js').Situation=} filed   as the publisher has it, when `situation` was corrected by hand
 * @returns {{ item?: Item, skip?: 'ended'|'future'|'invalid'|'nogeom'|'notlive', dropped: number, unknown: string[] }}
 */
export function buildItem(situation, role, ctx, filed) {
  const cls = classify(situation, role);
  const merged = mergeSituation(situation);
  // What the site lists under "Zo meldt de wegbeheerder het", so that a reader can check us.
  const asFiled = filed ? mergeSituation(filed) : merged;
  // Planning items: alive when ANY record applies — not only when the main record's blocks say so.
  // Reading the main record only filed items whose closure phase runs today under "gepland", off
  // the "Nu" map. Live items (actueel beeld) keep the v3 reading: what the live feed publishes is in
  // force now, and a planned slot that has passed must not end it (see finalizeItem).
  const state = windowState(role === 'planning' ? { ...merged, periods: activityUnion(merged.timed ?? []) } : merged, ctx.nowMs);
  if (state === 'ended' || state === 'future' || state === 'invalid') return { skip: state, dropped: 0, unknown: cls.unknown };

  const isLiveCat = cls.cat === 'file' || cls.cat === 'incident' || cls.cat === 'brug';
  if (isLiveCat && (role !== 'live' || state !== 'active')) return { skip: 'notlive', dropped: 0, unknown: cls.unknown };

  const geo = buildGeometry(merged.locations, (alertC) => ctx.vild.point(alertC.p) ?? ctx.vild.point(alertC.s));
  if (!geo.geometry) return { skip: 'nogeom', dropped: geo.dropped + 1, unknown: cls.unknown };

  const alertC = ctx.vild.describe(merged.alertC);
  // The line runs the way the detail says the measure runs ("richting <to>"): the map's arrows follow it.
  const geometry = orientAlong(geo.geometry, ctx.vild.point(merged.alertC?.s), ctx.vild.point(merged.alertC?.p));
  const source = friendlySource(merged.src);
  merged.locations = []; // coordinates now live in `geometry`; free the record copies
  // The second reading of a closure that traffic may be led past (src/long-closures.js decides).
  const past = ledPast(situation);
  const provFromGemeente = source.gemeente ? ctx.provOfGemeente?.(source.gemeente) : undefined;

  /** @type {Item} */
  const item = {
    id: situation.id,
    role,
    state,
    cat: cls.cat,
    geometry,
    mid: midpoint(geometry),
    rel: situation.rel,
    provCode: source.provCode ?? provFromGemeente?.provCode,
    props: {},
    detail: {},
    raw: {
      cls,
      merged,
      alertC,
      source,
      prov: source.prov ?? provFromGemeente?.prov,
      gemeente: source.gemeente,
      filed: { measures: asFiled.reported, vehicles: asFiled.vehicles, gevolg: gevolgOf([asFiled.comment, asFiled.desc])?.text },
      past: past && { start: past.start, hasLanes: past.hasLanes, cls: classify(past.situation, role), merged: { ...mergeSituation(past.situation), locations: [] } },
    },
  };
  return { item, dropped: geo.dropped, unknown: cls.unknown };
}

/**
 * Fill `props`/`detail` once the geocoder result is known.
 * @param {Item} item
 * @param {import('./geocode.js').GeoEntry | undefined} geo
 * @param {number} nowMs
 * @param {object} [known]
 * @param {import('./road-course.js').RoadCourses=} known.courses   where the numbered roads run
 * @param {import('./bridge-road.js').BridgeInRoad=} known.bridge   of an opening: the road it is in, its name and for whom it is
 * @param {import('./tunnel-elsewhere.js').Tunnel[]=} known.tunnels   the tunnels whose place we know
 * @param {((road: string) => string[])=} known.bridgesIn   the names of the bridges that lie in a road, near this melding
 */
export function finalizeItem(item, geo, nowMs, { courses, bridge, tunnels = [], bridgesIn = () => [] } = {}) {
  const { cls, merged, source, filed } = item.raw;
  const gemeente = geo?.gemeente ?? item.raw.gemeente;
  const woonplaats = geo?.woonplaats;
  const provNorm = normalizeProvince(geo?.prov) ?? normalizeProvince(item.raw.prov);
  const prov = provNorm?.name ?? geo?.prov ?? item.raw.prov;
  item.provCode = geo?.provCode ?? provNorm?.code ?? item.provCode;

  const isOpening = cls.cat === 'brug';
  const opening = isOpening ? roadOfOpening({ geometry: item.geometry, courses, alertC: item.raw.alertC, bridge }) : undefined;
  const road = opening ? { ...opening, judgeAs: opening.roadType } : roadOfMelding({
    roadNr: merged.roadNr,
    vildRoad: item.raw.alertC?.road,
    texts: [merged.comment, merged.desc, merged.causeDesc, merged.src],
    street: geo?.straat,
    publisher: source.src,
    geometry: item.geometry,
    courses,
  });
  // The names and the direction of a location in the table, unless that is another place.
  const alertC = road.isInTable ? item.raw.alertC : undefined;

  // The verdict needs the road type (A/N have two carriageways), which is only
  // known here: detectRoad() may rest on the geocoded street name.
  const texts = withoutTunnelsElsewhere([merged.comment, merged.desc, merged.causeDesc], { geometry: item.geometry, ends: [alertC?.from, alertC?.to], tunnels });
  // Melvin's "gevolg voor het verkeer" drop-down: often the title comment, which `desc` leaves out.
  const gevolg = gevolgOf([merged.comment, merged.desc]);
  const yearNotice = isYearNotice(merged);
  const impact = impactOf(merged.measures, {
    cat: cls.cat,
    roadType: road.judgeAs,
    road: road.road,
    delay: merged.delay,
    lanes: merged.lanes,
    speed: merged.speed,
    texts,
    gevolg: gevolg?.key,
    yearNotice,
    allRecords: merged.measures,
    mainSide: merged.mainSide,
  });
  // Only a ramp, a connector or a parallel carriageway is closed: the sub type says which, the
  // item is no longer "a closed road", and the fallback title reads "Afrit afgesloten".
  const sub = impact.part && CLOSURE_SUBS.has(cls.sub ?? '') ? sideSubOf(impact.part) : cls.sub;

  // What we publish leaves out the people behind the works; the verdict above and below reads every word.
  const comment = withoutContactDetails(merged.comment);
  const publicDesc = withoutContactDetails(merged.desc);
  const shortComment = comment && comment.length <= TITLE_MAX ? comment : undefined;
  const title = buildTitle({
    comment: shortComment,
    causeDesc: withoutContactDetails(merged.causeDesc),
    road: road.road,
    roadName: alertC?.roadName,
    from: alertC?.from,
    to: alertC?.to,
    bridge: opening?.name,
    street: geo?.straat,
    place: woonplaats ?? gemeente,
    cat: cls.cat,
    sub,
  });

  const start = toMinuteIso(merged.start) ?? toMinuteIso(nowMs);
  // Contract v4: the verdict per stretch of time, from the records that apply during it. For the
  // ~98% of situations whose measures all share the main window this yields exactly the v3 result;
  // phases, and measures outside the main record's blocks, now get the verdict of their own time.
  // Live items (actueel beeld) get no timeline: what the live feed publishes is in force now. Its
  // validPeriods are the planned slot, and an RWS closure that overran its slot — still in the feed,
  // 'implemented', 'certain' — read "Doorrijden mogelijk" at 18:04 with the slot ending at 18:00.
  /** @param {import('./timeline.js').TimedRecord[]} active */
  const judge = (active) => {
    const measures = active.map((r) => r.m);
    const v = impactOf(measures, {
      cat: cls.cat,
      roadType: road.judgeAs,
      road: road.road,
      // The delay band belongs to the main (or traffic) record: it says nothing about a stretch
      // in which only a phase record of its own applies.
      delay: active.some((r) => r.isMain) ? merged.delay : undefined,
      lanes: lanesClosedOf(measures),
      speed: minSpeedOf(measures),
      texts,
      // The label sits on the main record, like the delay band.
      gevolg: active.some((r) => r.isMain) ? gevolg?.key : undefined,
      yearNotice,
      allRecords: merged.measures,
      mainSide: merged.mainSide,
    });
    return v.veh ? { imp: v.imp, veh: v.veh } : { imp: v.imp };
  };
  // "Weg dicht" plus one start day and an umbrella (Kerkesteeg, Voorweg): after that day the umbrella
  // is the closure, not `onbekend` ("Gevolgen onduidelijk"; timeline.js, fillUmbrella). Only a closure for ALL traffic fills
  // it: the umbrella may sit on a closure for lorries only while the one for cars applied in the
  // working period alone, and "Geldt niet voor auto's" must never replace "onduidelijk" (review
  // 2026-10-16). Anything else keeps the stretch `onbekend`.
  const fillUmbrella = labelClosesRoad(gevolg?.key)
    ? (/** @type {import('./timeline.js').TimedRecord[]} */ shadowed) => {
        const v = judge(shadowed);
        return (v.imp === 'dicht' || v.imp === 'rijbaan') && !v.veh ? v : null;
      }
    : undefined;
  const timeline =
    item.role === 'live'
      ? { segments: [] }
      : buildTimeline({
          records: merged.timed ?? [],
          itemStart: merged.start,
          itemEnd: merged.end,
          nowMs,
          judge,
          fillUmbrella,
        });
  // The item's own verdict (map colour without detail) is the heaviest stretch still ahead — not
  // the verdict of all records at once, which kept painting a street red whose closure had ended.
  // `veh` is who the item concerns at all (every stretch with an effect), not the vehicles of the
  // heaviest stretch alone: a lighter phase for all traffic must keep the item visible to everyone.
  const fromData = timeline.heaviest ? { imp: timeline.heaviest.imp, veh: timeline.veh } : { imp: impact.imp, veh: isOpening ? bridge?.veh : impact.veh };
  const periods = timeline.periods;
  const words = LIVE_CATS.has(cls.cat)
    ? undefined
    : ownWords(texts.filter(Boolean).join('\n'), {
        imp: fromData.imp,
        road: road.road,
        bridges: road.road ? bridgesIn(road.road) : [],
        street: geo?.straat,
        start: merged.start,
        end: merged.end,
        hasHours: Boolean(periods || timeline.tl || timeline.tlTo),
        isRoadAsWell: merged.isRoadAsWell,
        signs: merged.signs,
      });
  // "Weg gestremd" over a speed limit: at no moment "Doorrijden mogelijk" then, and no closure of our own making.
  const isShutInWords = words?.kind === 'sluit';
  const verdict = isShutInWords ? { imp: 'onbekend', veh: undefined } : fromData;
  const tl = isShutInWords ? undefined : timeline.tl;
  // What the live feed publishes is in force now, whatever the words say of its hours.
  const isAtTimesInWords = words?.kind === 'soms' && item.role === 'planning';
  const closedRoad = verdict.imp === 'dicht' || verdict.imp === 'rijbaan' ? item.geometry : undefined;
  const detour = chooseDetour((merged.detourRoutes ?? []).filter((r) => leadsAround(r.line, closedRoad)), verdict.veh);
  item.props = compact({
    id: item.id,
    cat: cls.cat,
    sub,
    sev: cls.sev,
    title,
    road: road.road,
    roadType: road.roadType,
    gemeente,
    woonplaats,
    prov,
    start,
    end: toMinuteIso(merged.end),
    closed: cls.closed && !impact.part ? true : undefined,
    hind: merged.hind,
    prob: merged.prob,
    src: source.src,
    imp: verdict.imp,
    veh: verdict.veh,
    // Time-varying: blocks, phases with their own verdict, a list that stops before the item does, or hours that only the words have.
    per: periods || tl || timeline.tlTo || isAtTimesInWords ? true : undefined,
    spd: impact.spd,
    lc: impact.lc,
    // "Weg dicht voor fietsers", and no record of it: for them the site says that the effect is not clear.
    ban: words?.veh?.length ? words.veh : undefined,
  });

  // A comment that is no title, or only the first part of it, still has to be readable somewhere.
  const isInTitle = shortComment !== undefined && !title.endsWith('…');
  const desc = comment && !isInTitle ? joinDesc(comment, publicDesc) : publicDesc;
  item.detail = compact({
    id: item.id,
    desc,
    detour: withoutContactDetails(merged.detour),
    gevolg: filed.gevolg,
    // The geocoded street of a melding without a road number, for the page per closed street
    // (web/scripts/lib/street-pages.mjs). The title only shows it when the publisher wrote nothing.
    street: road.road ? undefined : geo?.straat,
    periods,
    tl,
    tlTo: timeline.tlTo,
    lanes: merged.lanes,
    speed: merged.speed,
    delay: merged.delay,
    delaySec: merged.delaySec,
    queueM: merged.queueM,
    from: alertC?.from,
    to: alertC?.to,
    dir: alertC?.dir,
    src: merged.src ?? source.src,
    status: merged.status,
    url: merged.url,
    vehicles: filed.vehicles,
    works: merged.works,
    ms: filed.measures,
    detourGeom: detour?.line,
    detourVeh: detour?.veh,
    upd: toMinuteIso(merged.upd) ?? start,
  });
  // Working copy for the consistency check (src/consistency.js), which runs once the verdict is
  // final — after roll-up and de-duplication — and drops it again.
  // `imp` is the verdict `by` explains; roll-up or de-duplication may still raise it.
  item.qa = compact({ texts, gevolg, ledPast: item.raw.ledPast, by: impact.by, imp: verdict.imp, overruled: impact.overruled, periode: timeline.filled, words });
  delete item.raw;
  return item;
}

/**
 * One melding for a whole calendar year that carries detour routes and no working times. The city of
 * Amsterdam files one per tunnel per year (IJ-Tunnel, Piet Heintunnel, Spaarndammertunnel, Arenatunnel)
 * with the label "Weg dicht in beide richtingen", for "1 keer per 2 maanden … van 20.00 uur tot en met
 * 05.00 uur"; the nights themselves come as meldingen of their own. Read as a closure, the IJ-tunnel would
 * be shut for all of 2027 (seen 2026-12-24). In the feeds of September and December 2026 this
 * picks those five and nothing else; the label of any other long melding counts as before.
 * @param {import('./merge.js').Merged} merged
 */
function isYearNotice(merged) {
  return !merged.periods && merged.measures.some((r) => r.type === 'ReroutingManagement') && isCalendarYear(merged.start, merged.end);
}

const CLOSURE_SUBS = new Set(['roadClosed', 'carriagewayClosures']);

/**
 * Lanes closed by the lane records among `measures` — what `impactOf()` reads from `ctx.lanes`,
 * restricted to the records of one stretch of time.
 * @param {import('./impact.js').ImpactRecord[]} measures
 */
function lanesClosedOf(measures) {
  let closed;
  for (const m of measures) {
    if (m.type !== 'RoadOrCarriagewayOrLaneManagement' || m.lanesRestricted === undefined) continue;
    if (closed === undefined || m.lanesRestricted > closed) closed = m.lanesRestricted;
  }
  return closed === undefined ? undefined : { closed };
}

/** @param {import('./impact.js').ImpactRecord[]} measures */
function minSpeedOf(measures) {
  let best;
  for (const m of measures) {
    if (m.type !== 'SpeedManagement' || m.speed === undefined) continue;
    if (best === undefined || m.speed < best) best = m.speed;
  }
  return best;
}

/** One paragraph per line — same convention as `clean()` in merge.js. */
/** @param {string} first @param {string | undefined} rest */
function joinDesc(first, rest) {
  return rest ? `${first}\n${rest}` : first;
}

/**
 * @template {object} T
 * @param {T} obj
 */
function compact(obj) {
  for (const key of Object.keys(obj)) if (obj[key] === undefined) delete obj[key];
  return obj;
}

/**
 * The route card at the top of the panel in route mode: "Can I get from Ashford to Maidstone now?",
 * the verdict for the chosen route in one big line (the answer card's wording and colours), the
 * routes to choose from with travel time and verdict, and "Open in Google Maps".
 *
 * Pure HTML from a model, like ui/answer-card.ts; ui/route-controller.ts builds the model and
 * wires the buttons (`data-route-*`). Unit-tested in web/test/route-card.test.mjs.
 */
import type { Answer } from '../data/answer';
import type { BesideNote } from '../data/route-plan';
import type { LonLat } from '../data/route-match';
import { routingProvider, type RouteOption, type Stop } from '../data/routing';
import { VERDICT_META, type VehicleMode, type VerdictLevel } from '../data/verdict';
import { distanceWords, durationWords, plural } from '../data/words';
import { esc, fmtTime } from './format';
import { ICONS } from './icons';
import { renderVerdictPill } from './verdict-pill';

/** Google Maps travel modes. There is no vehicle choice on the site: routes are planned for a car. */
const TRAVEL_MODE: Record<VehicleMode, string> = { car: 'driving', lorry: 'driving', bicycle: 'bicycling' };
const MINUTE_S = 60;
/** A route still being worked out, or one that failed, has no verdict yet: the grey card. */
const PENDING_LEVEL: VerdictLevel = 'onbekend';

export interface RouteChoice {
  option: RouteOption;
  answer: Answer;
  /** Planned round the closures of a faster route. */
  avoiding: boolean;
  /** Has a closure for this vehicle during the trip. */
  blocked: boolean;
  /** Via points for Google Maps: where this route leaves the fastest one; none for the fastest. */
  via: LonLat[];
}

export type RouteCardModel =
  | { status: 'loading'; from: Stop; to: Stop; mode: VehicleMode }
  | { status: 'error'; from: Stop; to: Stop; mode: VehicleMode; message: string }
  | {
      status: 'ready';
      from: Stop;
      to: Stop;
      mode: VehicleMode;
      /** The moment as part of the question: "now", "on Saturday 3 October at 08:00", "tomorrow". */
      questionWhen: string;
      /** Departure for an exact moment (also "now"); null for a window question (a day, the weekend). */
      departAt: number | null;
      choices: RouteChoice[];
      selected: number;
      recommended: number;
      noClearRoute: boolean;
      /** Items alongside the chosen route (the other direction): said, never counted in the verdict. */
      beside: BesideNote;
      /** Re-judging after a change of moment or data. */
      updating: boolean;
      dataAsOf?: string;
    };

/** "42 min" / "1 hr 47 min": never less than a minute (data/words.ts `durationWords`). */
export function tripDuration(seconds: number): string {
  return durationWords(Math.max(MINUTE_S, seconds) * 1000);
}

/** "33 miles" / "5.2 miles" / "300 yards" (data/words.ts `distanceWords`). */
export function tripDistance(metres: number): string {
  return distanceWords(metres);
}

/** "1 hour 47 minutes": the travel time as a screen reader says it. */
export function spokenDuration(seconds: number): string {
  const min = Math.max(1, Math.round(seconds / MINUTE_S));
  const h = Math.floor(min / 60);
  const rest = min - h * 60;
  return [h > 0 ? plural(h, 'hour') : '', rest > 0 ? plural(rest, 'minute') : ''].filter(Boolean).join(' ');
}

function levelOf(a: Answer): VerdictLevel {
  return a.level ?? 'geen';
}

/** The pill wording of a route: the verdict's own label; no items at all reads "Nothing reported". */
function pillLabel(a: Answer): string {
  return a.level === null ? 'Nothing reported' : VERDICT_META[a.level].label;
}

/**
 * Google Maps along the chosen route. Any route but the fastest gets via points on the stretch
 * where it leaves the fastest one (ui/route-controller.ts, `deviatingPoints`), or Google picks
 * its own fastest way — straight back through the closure. The fastest route itself gets none:
 * Google then also weighs its live traffic. Coordinates, not names: "Ashford" is ambiguous.
 */
export function routeMapsUrl(from: Stop, to: Stop, via: readonly LonLat[], mode: VehicleMode): string {
  const fmt = (c: readonly [number, number]): string => `${c[1].toFixed(5)},${c[0].toFixed(5)}`;
  const waypoints = via.length ? `&waypoints=${via.map(fmt).join('%7C')}` : '';
  return `https://www.google.com/maps/dir/?api=1&origin=${fmt([from.lon, from.lat])}&destination=${fmt([to.lon, to.lat])}${waypoints}&travelmode=${TRAVEL_MODE[mode]}`;
}

/** The headline the card shows for a route. */
export function routeHeadline(a: Answer): string {
  if (a.level === null) return 'No roadworks reported on your route';
  if (a.level === 'geen') return 'No disruption on your route';
  return a.headline;
}

/** "Fastest route" / "Around the closure" / "Other route" */
function choiceName(c: RouteChoice, i: number): string {
  if (c.avoiding) return 'Around the closure';
  return i === 0 ? 'Fastest route' : 'Other route';
}

/** "+6 min" against the fastest; '' for the fastest itself. */
function extraTime(c: RouteChoice, fastest: RouteChoice | undefined): string {
  if (!fastest || c === fastest) return '';
  const d = Math.round((c.option.durationS - fastest.option.durationS) / 60);
  return d > 0 ? `+${d} min` : '';
}

/**
 * The one sentence that says why this route is recommended: "The fastest route has a closure; the
 * recommended route goes round it (+6 min)." Empty when the fastest route is also the recommended one.
 */
export function adviceLine(m: Extract<RouteCardModel, { status: 'ready' }>): string {
  if (m.noClearRoute) return 'We found no route without a closure. Check what is closed on each route, or choose another time.';
  if (m.recommended === 0) return '';
  const rec = m.choices[m.recommended];
  const extra = rec ? extraTime(rec, m.choices[0]) : '';
  return `The fastest route has a closure; the recommended route goes round it${extra ? ` (${extra})` : ''}.`;
}

function stopsLine(from: Stop, to: Stop): string {
  return `<span class="route-card__stop">${esc(from.name)}</span> <span aria-hidden="true">→</span><span class="sr-only">to</span> <span class="route-card__stop">${esc(to.name)}</span>`;
}

function exitButton(): string {
  return `<button type="button" class="btn btn--secondary answer__exit" data-route-exit aria-label="Close the route" title="Close the route">${ICONS.x}<span class="answer__exit-text">Close</span></button>`;
}

function credit(): string {
  const provider = routingProvider();
  const router =
    provider === 'geoapify'
      ? '<a href="https://www.geoapify.com/" target="_blank" rel="noopener">Powered by Geoapify</a>'
      : `<a href="https://valhalla.github.io/valhalla/" target="_blank" rel="noopener">Valhalla</a>${provider === 'fossgis' ? ' via FOSSGIS' : ''}`;
  return `<p class="route-card__credit">Route: ${router} · map data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors (ODbL) · <a href="https://www.openstreetmap.org/fixthemap" target="_blank" rel="noopener">report a map error</a></p>`;
}

function choiceRow(c: RouteChoice, i: number, m: Extract<RouteCardModel, { status: 'ready' }>): string {
  const selected = i === m.selected;
  const tags = [choiceName(c, i), ...(i === m.recommended && !m.noClearRoute ? ['recommended'] : [])];
  const extra = extraTime(c, m.choices[0]);
  return `<li><button type="button" class="route-opt${selected ? ' is-selected' : ''}${i === m.recommended && !m.noClearRoute ? ' is-recommended' : ''}" data-route-opt="${i}" aria-pressed="${selected ? 'true' : 'false'}">
      <span class="route-opt__time">${esc(tripDuration(c.option.durationS))}${extra ? ` <span class="route-opt__extra">${esc(extra)}</span>` : ''}</span>
      <span class="route-opt__name">${esc(tags.join(' · '))} <span class="route-opt__km">${esc(tripDistance(c.option.distanceM))}</span></span>
      <span class="route-opt__verdict">${renderVerdictPill({ level: levelOf(c.answer), label: pillLabel(c.answer) }, { size: 'sm' })}</span>
    </button></li>`;
}

/**
 * "3 notices lie beside your route …", and a closure there by name: should the geometry have
 * put it on the wrong side, the driver still reads which road it is.
 */
export function besideLine(b: BesideNote): string {
  if (b.count <= 0) return '';
  const one = b.count === 1;
  const what = `${plural(b.count, 'notice')} ${one ? 'lies' : 'lie'} beside your route (the other direction or a parallel road) and ${one ? "doesn't" : "don't"} count`;
  const named = b.closures.slice(0, 2);
  const more = b.closures.length > named.length ? ` and ${b.closures.length - named.length} more` : '';
  const closed = named.length ? `. Closed among them: ${named.join('; ')}${more}.` : '.';
  return `<p class="route-card__note">${esc(what + closed)}</p>`;
}

function readyCard(m: Extract<RouteCardModel, { status: 'ready' }>): string {
  const chosen = m.choices[m.selected] ?? m.choices[0];
  if (!chosen) return '';
  const a = chosen.answer;
  const level = levelOf(a);
  const arrive = m.departAt !== null ? m.departAt + chosen.option.durationS * 1000 : null;
  const modeBits = [...(m.departAt !== null && arrive !== null ? [`leave ${fmtTime(m.departAt)}, arrive about ${fmtTime(arrive)}`] : []), ...(m.dataAsOf ? [`data from ${m.dataAsOf}`] : [])];
  const when = m.questionWhen ? ` ${m.questionWhen}` : '';
  const advice = adviceLine(m);
  const specifics = a.specifics.map((s) => `<li>${esc(s)}</li>`).join('');
  const more = a.moreCount > 0 ? `<p class="answer__more"><a href="#list-heading" data-skip>+ ${a.moreCount} more ${a.moreCount === 1 ? 'place' : 'places'} on your route, see the list <span aria-hidden="true">↓</span></a></p>` : '';
  const maps = routeMapsUrl(m.from, m.to, chosen.via, m.mode);
  return `<section class="answer answer--${level} route-card${m.updating ? ' is-updating' : ''}" style="--vpill-color: var(${VERDICT_META[level].color})" aria-labelledby="route-q route-title" aria-busy="${m.updating ? 'true' : 'false'}">
      <div class="answer__top">
        <div class="answer__q">
          <p class="answer__kicker answer__kicker--when" id="route-q">Can I get from ${stopsLine(m.from, m.to)}${esc(when)}?${modeBits.length ? ` <span class="answer__mode">${esc(modeBits.join(' · '))}</span>` : ''}</p>
        </div>
        ${exitButton()}
      </div>
      <h2 class="answer__headline" id="route-title" tabindex="-1">${esc(routeHeadline(a))}</h2>
      ${a.timePhrase ? `<p class="answer__time">${ICONS.clock}<span>${esc(a.timePhrase.charAt(0).toUpperCase() + a.timePhrase.slice(1))}</span></p>` : ''}
      ${a.subline ? `<p class="answer__sub">${esc(a.subline)}</p>` : ''}
      ${specifics ? `<ul class="answer__specifics">${specifics}</ul>` : ''}
      ${more}
      ${advice ? `<p class="route-card__advice">${ICONS.info}<span>${esc(advice)}</span></p>` : ''}
      <h3 class="route-card__h">Routes</h3>
      <ul class="route-opts" role="list">${m.choices.map((c, i) => choiceRow(c, i, m)).join('')}</ul>
      <div class="route-card__actions">
        <a class="btn btn--primary route-card__maps" href="${esc(maps)}" target="_blank" rel="noopener">${ICONS.navigation}<span>Open in Google Maps</span></a>
        <button type="button" class="btn btn--secondary" data-route-edit>${ICONS.route}<span>Change route</span></button>
      </div>
      <p class="route-card__note">Travel time without queues or delays from roadworks. ${chosen.via.length > 0 ? "This route goes to Google Maps with waypoints, so Google doesn't pick its own fastest way." : 'Google Maps picks the route itself there, with the traffic at that moment.'}</p>
      ${besideLine(m.beside)}
      ${credit()}
    </section>`;
}

export function renderRouteCard(m: RouteCardModel): string {
  if (m.status === 'ready') return readyCard(m);
  const body =
    m.status === 'loading'
      ? `<p class="route-card__status" role="status">${ICONS.refreshCw}<span>Working out the route and looking up roadworks…</span></p>`
      : `<p class="route-card__status route-card__status--error" role="alert">${ICONS.circleAlert}<span>${esc(m.message)}</span></p>
         <div class="route-card__actions">
           <button type="button" class="btn btn--primary" data-route-retry>${ICONS.refreshCw}<span>Try again</span></button>
           <button type="button" class="btn btn--secondary" data-route-edit>${ICONS.route}<span>Change route</span></button>
         </div>`;
  return `<section class="answer answer--${PENDING_LEVEL} route-card" aria-labelledby="route-q" aria-busy="${m.status === 'loading' ? 'true' : 'false'}">
      <div class="answer__top">
        <div class="answer__q"><p class="answer__kicker" id="route-q">Route from ${stopsLine(m.from, m.to)}</p></div>
        ${exitButton()}
      </div>
      ${body}
      ${credit()}
    </section>`;
}

/** What a screen reader hears once the route is judged: "Route to Maidstone: Open, delays possible. 48 minutes." */
export function routeAnnouncement(m: RouteCardModel): string {
  if (m.status === 'loading') return `Working out the route to ${m.to.name}.`;
  if (m.status === 'error') return m.message;
  const c = m.choices[m.selected];
  if (!c) return '';
  return `Route to ${m.to.name}: ${routeHeadline(c.answer)}. ${spokenDuration(c.option.durationS)}.`;
}

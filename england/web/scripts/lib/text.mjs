/**
 * The words of the generated pages: titles, descriptions, intros and FAQ answers, in British
 * English (england/docs/style-guide.md). Every page type builds its sentences from its own facts
 * (counts, who reported the works, the places and roads around it), so thousands of pages do not
 * read as one template with the name swapped: that is what search engines and AdSense call thin
 * or duplicate content.
 *
 * Dates come from src/data/words.ts, the same words the app uses ("Sat 13 Sep", 24-hour clock,
 * London time).
 */
import { importSrc } from './ts-loader.mjs';

const words = await importSrc('data/words.ts');
const time = await importSrc('data/time.ts');

export const TITLE_MAX = 60;
export const DESCRIPTION_MAX = 158;

/** How often the data behind the pages is refreshed, for the "How up to date" answers. */
export const FRESHNESS = 'The map refreshes every 20 minutes; this page is rebuilt four times a day.';

export const ROAD_KIND = Object.freeze({ M: 'Motorway', A: 'Major A road', B: 'B road' });

/** Region names that read without "the" ("London", "Yorkshire and The Humber"). */
const NO_ARTICLE = /^(London|Yorkshire)/;

export function roadKind(type) {
  return ROAD_KIND[type] ?? 'Road';
}

/** "the South East", "London", "Yorkshire and The Humber". */
export function regionWithArticle(name) {
  return NO_ARTICLE.test(name) ? name : `the ${name}`;
}

/** "a, b and c" */
export function joinAnd(items) {
  const list = items.filter(Boolean);
  if (list.length <= 1) return list.join('');
  return `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
}

/** First candidate that fits TITLE_MAX; the last one cut at a word boundary otherwise. */
export function fitTitle(...candidates) {
  const list = candidates.filter((c) => typeof c === 'string' && c.trim() !== '');
  const fit = list.find((c) => c.length <= TITLE_MAX);
  return fit ?? clampText(list[list.length - 1] ?? '', TITLE_MAX);
}

/** A description cut at a word boundary, with an ellipsis, at most `max` characters. */
export function fitText(text, max = DESCRIPTION_MAX) {
  return clampText(String(text ?? '').replace(/\s+/g, ' ').trim(), max);
}

/** The first variant that fits a description whole; the last one cut at a word otherwise. */
function firstFit(...variants) {
  const list = variants.map((v) => String(v ?? '').replace(/\s+/g, ' ').trim()).filter((v) => v !== '');
  return list.find((v) => v.length <= DESCRIPTION_MAX) ?? fitText(list[list.length - 1] ?? '');
}

export function clampText(text, max) {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:·–-]+$/, '')}…`;
}

/** "1 notice", "1,250 notices". */
export function countWords(n, one, many) {
  return words.plural(n, one, many);
}

/** "Wed 9 Dec": today in London, for list titles ({{todayLabel}}). */
export function todayLabel(now) {
  return words.dayLabel(now, now);
}

const DAY_MS = 86_400_000;

/**
 * "11–14 Dec", "30 Oct–2 Nov": the weekend the /this-weekend/ list shows (Friday evening to Monday
 * morning; on Saturday, Sunday and early Monday the one you are in). Short, because it goes into
 * the page title. Friday is three days before the window's Monday end.
 */
export function weekendLabel(now) {
  const { to } = time.timeWindowRange('weekend', now);
  const [, mondayDay, mondayMonth] = words.dayLabel(to, to).split(' ');
  const [, fridayDay, fridayMonth] = words.dayLabel(to - 3 * DAY_MS, to).split(' ');
  return fridayMonth === mondayMonth ? `${fridayDay}–${mondayDay} ${mondayMonth}` : `${fridayDay} ${fridayMonth}–${mondayDay} ${mondayMonth}`;
}

/** "Wed 9 Dec 14:05", the moment a page was built or its data was published. */
export function moment(ms, now = ms) {
  return words.dayTimeLabel(ms, now);
}

/**
 * The publisher lines of the about, contact, data-sources and privacy pages, from site.config
 * `owner`. `controller` completes the privacy notice's "The controller … is {{publisher.controller}},
 * an individual based in {{site.owner.country}}", so it names no country itself.
 */
export function publisherVars(owner, siteName) {
  const field = (key) => String(owner?.[key] ?? '').trim();
  const [name, address, city, country, kvk, btw] = ['name', 'address', 'city', 'country', 'kvk', 'btw'].map(field);
  const place = address || [city, country].filter(Boolean).join(', ');
  const who = name ? `${name}${place ? ` (${place})` : ''}` : '';
  const maker = name ? `${name}${city ? ` (${city})` : ''}` : '';
  return {
    sentence: who ? `${siteName} is published by ${who}.` : `${siteName} is a private, independent project.`,
    byline: maker
      ? `${siteName} is made and maintained by ${maker}, independently of the highway authorities.`
      : `${siteName} is made and maintained independently of the highway authorities.`,
    controller: maker ? `${maker}, the publisher of ${siteName}` : `the publisher of ${siteName}`,
    registration: kvk ? `Dutch Chamber of Commerce (KvK) number ${kvk}${btw ? `, VAT number ${btw}` : ''}.` : '',
  };
}

/** `/#road=m25`, `/#place=kings-lynn&c=0.409,52.755&z=12`: the big map on this subject. */
export function mapHref({ param, slug, lon, lat, zoom } = {}) {
  const parts = [];
  if (param && slug) parts.push(`${param}=${encodeURIComponent(slug)}`);
  if (Number.isFinite(lon) && Number.isFinite(lat)) parts.push(`c=${lon.toFixed(3)},${lat.toFixed(3)}`, `z=${zoom ?? 12}`);
  return parts.length > 0 ? `/#${parts.join('&')}` : '/';
}

/* ---------------------------------- shared --------------------------------- */

/** "National Highways (12), Kent County Council (4) and 3 others": who reported what a page shows. */
export function authoritiesPhrase(authorities, max = 3) {
  const list = Array.isArray(authorities) ? authorities : [];
  if (list.length === 0) return '';
  const named = list.slice(0, max).map((a) => `${a.name} (${words.countLabel(a.count)})`);
  const rest = list.length - named.length;
  return joinAnd(rest > 0 ? [...named, `${rest} ${rest === 1 ? 'other' : 'others'}`] : named);
}

/** The answer that opens a description: the card's headline, made into a sentence. */
function headlineSentence(snap) {
  const h = String(snap?.headline ?? '').trim();
  if (!h) return '';
  return /[.!?]$/.test(h) ? h : `${h}.`;
}

/** "Correct at Wed 9 Dec 14:05." for answers built from the data snapshot. */
function asOfSentence(snap) {
  return snap?.asOf ? ` (correct at ${snap.asOf})` : '';
}

/** "How up to date is this?" — the same facts on every page, but with the page's own times. */
function freshnessFaq(snap, buildLabel) {
  const data = snap?.asOf ? `The roadworks on this page are those published at ${snap.asOf}` : 'The roadworks on this page load from the latest published data';
  return { q: 'How up to date is this page?', a: `${data}; the page itself was built at ${buildLabel}. ${FRESHNESS}` };
}

/* ----------------------------------- roads ---------------------------------- */

export function roadTitle(road) {
  return fitTitle(`${road} closures tonight and this weekend`, `${road} closures tonight`, `${road} closures`);
}

export function roadHeading(road) {
  return `Is the ${road} closed?`;
}

/**
 * Today's answer, the count and what the page has, whole: the first variant that fits. "Nothing
 * listed" is said once, in words. Without data a question and the page's promise, per road.
 */
export function roadDescription(road, snap) {
  const tail = 'Junctions, times and diversions, tonight and this weekend.';
  if (!snap) return firstFit(`Is the ${road} closed? Closures and roadworks on the ${road} now and in the next 30 days. ${tail}`, `Is the ${road} closed? ${tail}`);
  if (snap.count === 0) {
    const none = `No closure or roadworks on the ${road} is listed for now or the next 30 days.`;
    return firstFit(`${none} ${tail}`, none);
  }
  const lead = snap.todayAnswer || headlineSentence(snap);
  const count = `${countWords(snap.count, 'closure or roadworks', 'closures and roadworks')} on the ${road} now or in the next 30 days.`;
  return firstFit(`${lead} ${count} ${tail}`, `${lead} ${count}`, `${headlineSentence(snap)} ${count}`, count);
}

/**
 * The "About the M25" paragraph: what the road is, who publishes its works and where the work is,
 * from this road's own data.
 */
export function roadIntro({ road, type, snap, areas }) {
  const kind = type === 'M' ? `The ${road} is a motorway` : `The ${road} is a major A road`;
  const shown = areas.slice(0, 6).map((a) => a.name);
  const more = areas.length - shown.length;
  const along = shown.length > 0 ? `, and the works listed here lie in ${joinAnd(more > 0 ? [...shown, `${more} more council areas`] : shown)}` : '';
  const parts = [`<p>${esc(kind)}${esc(along)}.</p>`];
  if (snap && snap.count > 0) {
    const who = authoritiesPhrase(snap.authorities);
    parts.push(`<p>${esc(`At ${snap.asOf} the data held ${countWords(snap.count, 'notice', 'notices')} for the ${road} that apply now or start within 30 days${who ? `, reported by ${who}` : ''}.`)}</p>`);
  } else if (snap) {
    parts.push(`<p>${esc(`At ${snap.asOf} no closure or roadworks on the ${road} was listed for now or the next 30 days.`)}</p>`);
  }
  return parts.join('');
}

/**
 * The questions from the data (src/ui/road-questions.ts, plain text) as FAQ items. The templates
 * render an answer as HTML, so the text from the data is escaped here.
 */
function dataQuestions(questions, snap) {
  return (questions ?? []).map((q) => ({ q: q.q, a: esc(`${q.a}${asOfSentence(snap)}`) }));
}

export function roadFaq({ road, snap, questions, buildLabel }) {
  const faq = dataQuestions(questions, snap);
  if (snap && snap.authorities.length > 0) {
    faq.push({ q: `Who reports closures on the ${road}?`, a: `The notices on this page come from ${esc(authoritiesPhrase(snap.authorities, 4))}. A mistake in a notice is fixed fastest by the authority that published it; see <a href="/contact/">contact</a>.` });
  }
  faq.push(freshnessFaq(snap, buildLabel));
  return faq;
}

/* ------------------------------ areas and places ----------------------------- */

/** Area page title: "Road closures in Norfolk today: map and list". */
export function areaTitle(name) {
  return fitTitle(`Road closures in ${name} today: map and list`, `Road closures in ${name} today`, `${name} road closures`);
}

/**
 * Place page title: "Roadworks and road closures in Shrewsbury today". `shared`: another place
 * with a page has the same name (there are three Actons), so the area tells them apart.
 */
export function placeTitle(name, areaName, shared = false) {
  if (shared) {
    return fitTitle(`Roadworks and road closures in ${name}, ${areaName}`, `Roadworks in ${name}, ${areaName} today`, `Roadworks in ${name}, ${areaName}`, `${name}, ${areaName} roadworks`);
  }
  return fitTitle(`Roadworks and road closures in ${name} today`, `Roadworks in ${name}, ${areaName} today`, `Roadworks in ${name} today`, `${name} roadworks`);
}

export function placeHeading(name) {
  return `Roadworks in ${name}`;
}

export function placeDescription({ name, areaName, kind, snap, minorCount }) {
  const where = kind === 'gemeente' ? name : `${name}, ${areaName}`;
  const tail = 'map, times and diversions.';
  if (snap && snap.count === 0) {
    const minor = minorCount > 0 ? ` ${countWords(minorCount, 'smaller job is', 'smaller jobs are')} listed off the road.` : '';
    const none = `No closure or roadworks with traffic management is listed in ${where} for now or the next 30 days.`;
    return firstFit(`${none}${minor} See the map for the roads around it.`, `${none}${minor}`, none);
  }
  const lead = headlineSentence(snap);
  const count = snap ? `${countWords(snap.count, 'closure or roadworks', 'closures and roadworks')} in ${where} now or in the next 30 days` : `Closures and roadworks in ${where}`;
  const minor = minorCount > 0 ? `, plus ${countWords(minorCount, 'smaller job', 'smaller jobs')} off the road` : '';
  return firstFit(`${lead} ${count}${minor}: ${tail}`, `${lead} ${count}: ${tail}`, `${count}: ${tail}`, `${count}.`);
}

/** The "About" paragraphs of an area or place page. */
export function placeIntro({ name, kind, area, areaHref, region, snap, minor, places, roads }) {
  const parts = [];
  if (kind === 'gemeente') {
    const pages = places.length > 0 ? ` It has ${countWords(places.length, 'town or village', 'towns and villages')} with a page of their own on this site.` : '';
    parts.push(esc(`${name} is a council area in ${regionWithArticle(region)}.${pages}`));
  } else {
    parts.push(`${esc(name)} lies in ${esc(area)}, in ${esc(regionWithArticle(region))}. Works in the rest of the area are on the <a href="${esc(areaHref)}">${esc(area)} page</a>.`);
  }
  if (snap && snap.count > 0) {
    const who = authoritiesPhrase(snap.authorities);
    parts.push(esc(`At ${snap.asOf} the data held ${countWords(snap.count, 'notice', 'notices')} for ${name} that apply now or start within 30 days${who ? `, reported by ${who}` : ''}.`));
  } else if (snap) {
    parts.push(esc(`At ${snap.asOf} no closure or roadworks with traffic management was listed for ${name} for now or the next 30 days.`));
  }
  if (roads.length > 0) parts.push(esc(`Roads with works here include the ${joinAnd(roads.slice(0, 5).map((r) => r.road))}.`));
  if (minor && minor.count > 0) {
    const verb = minor.count === 1 ? 'does' : 'do';
    parts.push(esc(`${countWords(minor.count, 'smaller job', 'smaller jobs')} ${verb} not take up enough of the road to need traffic management, most by ${joinAnd(minor.promoters.slice(0, 3))}; they are listed further down this page.`));
  }
  return parts.map((p) => `<p>${p}</p>`).join('');
}

export function placeFaq({ name, snap, questions, buildLabel }) {
  const faq = dataQuestions(questions, snap);
  if (snap && snap.authorities.length > 0) {
    faq.push({ q: `Who is doing the roadworks in ${name}?`, a: `The notices on this page come from ${esc(authoritiesPhrase(snap.authorities, 4))}. Councils grant the permits; utility companies and the council's own contractors carry out most of the work.` });
  }
  faq.push(freshnessFaq(snap, buildLabel));
  return faq;
}

/* ---------------------------------- weekend --------------------------------- */

/**
 * Title of /this-weekend/ with the motorways that have a closure, as on the Dutch sister site
 * (PR #29, Nov 2026): the search term and the weekend first, then as many roads as fit.
 * '' without motorways or without a date: the page keeps the title of content/this-weekend.md.
 * @param {readonly { road: string }[] | null} lines   ListView.motorways
 * @param {string} label   weekendLabel() of the build
 */
export function weekendListTitle(lines, label) {
  const roads = (lines ?? []).map((l) => l?.road).filter(Boolean);
  if (!label || roads.length === 0) return '';
  const head = `Road closures this weekend (${label})`;
  const variants = [3, 2, 1].filter((n) => n <= roads.length).map((n) => `${head}: ${joinAnd(roads.slice(0, n))}`);
  return fitTitle(...variants, `${head}: what's closed?`);
}

/**
 * Description of /this-weekend/ with the motorways: where the first ones are closed, how many more,
 * and the moment of the data ("As of Mon 30 Nov 17:04.", never left out: Google shows a
 * description for days). '' without motorways or without that moment.
 * @param {readonly { road: string, place?: string }[] | null} lines   ListView.motorways
 * @param {string} label   weekendLabel() of the build
 * @param {string} asOf    the snapshot's moment
 */
export function weekendListDescription(lines, label, asOf) {
  const list = (lines ?? []).filter((l) => l?.road);
  if (!label || !asOf || list.length === 0) return '';
  const head = `Road closures this weekend (${label}) on`;
  const tail = 'Every closure from Friday evening to Monday morning.';
  const stamp = `As of ${asOf}.`;
  const named = (n, withPlace) => {
    const shown = list.slice(0, n).map((l) => `the ${l.road}${withPlace && l.place ? ` ${l.place}` : ''}`);
    const rest = list.length - shown.length;
    return joinAnd(rest > 0 ? [...shown, `${rest} other ${rest === 1 ? 'motorway' : 'motorways'}`] : shown);
  };
  const variants = [];
  for (const n of [3, 2, 1]) variants.push(`${head} ${named(n, true)}. ${tail} ${stamp}`, `${head} ${named(n, true)}. ${stamp}`);
  for (const n of [3, 2, 1]) variants.push(`${head} ${named(n, false)}. ${stamp}`);
  return variants.map((v) => v.replace(/\s+/g, ' ').trim()).find((v) => v.length <= DESCRIPTION_MAX) ?? '';
}

/* ---------------------------------- regions --------------------------------- */

export function regionTitle(name) {
  return fitTitle(`Roadworks in ${regionWithArticle(name)}: by area`, `Roadworks in ${regionWithArticle(name)}`);
}

export function regionDescription(name, areaCount, count) {
  const n = Number.isFinite(count) && count > 0 ? `${countWords(count, 'closure or roadworks', 'closures and roadworks')} today in ` : 'Closures and roadworks in ';
  return fitText(`${n}${regionWithArticle(name)}, by council area: ${countWords(areaCount, 'area', 'areas')}, each with a map and a list of what is closed.`);
}

/* ----------------------------------- streets -------------------------------- */

export function streetTitle({ street, place, until }) {
  const head = `${street}, ${place}`;
  return fitTitle(until ? `${head}: closed until ${until}` : `${head}: road closed`, `${head}: closed`, `${street} closed`);
}

export function streetHeading(street, place) {
  return `Is ${street} in ${place} closed?`;
}

/** Today's answer, then what the page has: whole, shorter variants for long street names. */
export function streetDescription({ street, place, snap }) {
  const lead = snap?.todayAnswer || headlineSentence(snap);
  return firstFit(
    `${lead} ${street} in ${place}: dates, who is doing the work, the diversion and what else is closed nearby.`,
    `${lead} ${street} in ${place}: dates, who is doing the work and the diversion.`,
    `${lead} Dates, who is doing the work and the diversion.`,
    lead || `${street} in ${place}: dates and diversion.`,
  );
}

/* ------------------------------------ html ---------------------------------- */

export function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

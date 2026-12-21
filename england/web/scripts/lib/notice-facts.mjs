/**
 * "What's happening": the few closures that matter most on an area, town or road page, each with
 * the facts the map card shows on a click (what, since/until, expected delay, diversion, who reported
 * it), as text in the HTML.
 *
 * Why (21 Dec 2026): the December 2026 core update hit templated pages on the Dutch sister site,
 * whose pages told Google no more than "<street> · road closed until Thu 24 Dec" although the data
 * said what, since when, the expected delay and the diversion. This is the same block as the
 * Dutch site's web/scripts/lib/melding-facts.mjs, in British English for the Street Manager and
 * National Highways data of this site. The page intro already gives the page's own numbers
 * (text.mjs placeIntro), so the Dutch summary paragraph is not ported.
 *
 * A promoter's free text can hold names, phone numbers and e-mail addresses. Only `safeSummary`
 * passes a piece of it: one short sentence that names the work and holds no contact detail.
 * Pure: the TypeScript modules come in as `mods` (snapshot.mjs loadSnapshotModules).
 */

/** Closures in the block; the list under it has them all. */
export const FACTS_MAX = 5;
/** A closure that starts within this many days is still news for someone who plans a trip. */
const AHEAD_DAYS = 7;
const MS_DAY = 24 * 60 * 60 * 1000;
const SUMMARY_MAX = 100;
const DETOUR_MAX = 160;
/** A title head longer than this is a sentence of free text, not a name. */
const HEAD_MAX = 60;
const STREETS_NAMED = 4;

/** Categories that stay for a while (contract codes): a queue or a crash is gone before Google reads the page. */
const LASTING = new Set(['werk', 'afsluiting', 'evenement', 'overig']);
/** Verdicts (contract codes) that change a trip by car, worst first. */
const LEVEL_RANK = { dicht: 0, rijbaan: 1, hinder: 2 };

const escapeHtml = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const capitalize = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

/** Contact words, matched as the start of a word: "contact", "telephone", "enquiries". */
const CONTACT_RE = /\b(contact|call\b|calling|phone|telephone|tel\b|e-?mail|mail\b|enquir|quer(?:y|ies)\b|whatsapp|mobile|helpline|freephone|website|visit\b|ref\b|reference)/i;
/** An address, a link or any domain name ("example.org"). */
const LINK_RE = /@|https?:|www\.|\b\w[\w-]*\.[a-z]{2,6}\b/i;
/** Eight or more digits with spaces, dashes, dots or brackets between: a phone number, a permit number. */
const NUMBER_RUN_RE = /\(?\d[\d\s().+-]{6,}\d/;
/**
 * A capitalised word after the first: a person, a company or a project name, which this code
 * cannot tell apart ("for Mr Smith"). Abbreviations in capitals ("BT", "TfL") are no names.
 */
const NAME_RE = /^\p{Lu}(?![\p{Lu}&]*(?:[^\p{L}&]|$))/u;
/** Words that say what the work is; a sentence without one tells a reader nothing about it. */
const WORK_RE = /(works?\b|repair|replac|renew|install|resurfac|surfac|maintenance|excavat|dig\b|gas\b|water|electric|cable|fibre|telecom|sewer|drain|pipe|main\b|mains\b|carriageway|footway|kerb|lighting|signal|bridge|scaffold|crane|skip\b|event|market|festival|patch|pothole|marking|tree|survey|inspection|connection|construct|demoli|build|closure|lane)/i;

function hasContactDetails(s) {
  return CONTACT_RE.test(s) || LINK_RE.test(s) || NUMBER_RUN_RE.test(s);
}

/** True when a word after the first starts with a capital and is no abbreviation. */
function hasName(s) {
  return s.split(/\s+/).slice(1).some((w) => NAME_RE.test(w.replace(/^[^\p{L}]+/u, '')));
}

/**
 * The first sentence of a promoter's description when it says what the work is and holds no name,
 * number, address or link: "Carriageway resurfacing". Null otherwise. Strict on purpose: a sentence
 * with any capitalised word after the first is dropped, even a street or a company, because a
 * person's name looks the same.
 * @param {unknown} desc
 * @returns {string | null}
 */
export function safeSummary(desc) {
  if (typeof desc !== 'string') return null;
  const firstLine = desc.split(/\r?\n|\|/)[0] ?? '';
  // A sentence ends at a full stop before a space or the end: "www.example.org" stays one piece.
  const sentence = firstLine.split(/[.?!](?:\s|$)/)[0]?.trim().replace(/[\s,:;-]+$/, '') ?? '';
  if (!sentence || sentence.length > SUMMARY_MAX) return null;
  if (hasContactDetails(sentence) || hasName(sentence) || !WORK_RE.test(sentence)) return null;
  return capitalize(sentence);
}

/** "Diversion via …": the lines of the diversion text that name the way, nothing with contact details. */
function detourText(detour) {
  if (typeof detour !== 'string') return null;
  const lines = detour
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => /\bvia\b/i.test(l) && !hasContactDetails(l));
  const t = lines.join(' ');
  return t && t.length <= DETOUR_MAX ? t : null;
}

/** A line of at least two [lon, lat] points; a broken one would make detourMapsUrl throw. */
function validLine(line) {
  return Array.isArray(line) && line.length >= 2 && line.every((c) => Array.isArray(c) && c.length >= 2 && Number.isFinite(c[0]) && Number.isFinite(c[1]));
}

function verdictOf(it, mods, now) {
  const start = Date.parse(it.f.properties.start ?? '');
  const at = Number.isFinite(start) && start > now ? start : now;
  return mods.forecast.itemVerdict(it, 'car', at);
}

/**
 * The closures for the block: lasting notices that close or slow a car, now or within a week,
 * worst first; within a verdict the start nearest to now first.
 */
export function selectFactItems(items, opts) {
  return rankFactItems(items, opts).slice(0, FACTS_MAX).map((x) => x.it);
}

/** All qualifying closures, ranked, with their verdict. */
function rankFactItems(items, { mods, now }) {
  const horizon = now + AHEAD_DAYS * MS_DAY;
  const picked = [];
  for (const it of items ?? []) {
    const p = it?.f?.properties;
    if (!p || !LASTING.has(p.cat)) continue;
    const start = Date.parse(p.start ?? '');
    const end = Date.parse(p.end ?? '');
    if (Number.isFinite(end) && end <= now) continue;
    if (Number.isFinite(start) && start > horizon) continue;
    const v = verdictOf(it, mods, now);
    if (!(v.level in LEVEL_RANK)) continue;
    // A notice without a start sorts after the ones with one (Number.MAX_VALUE, not Infinity: the
    // comparator subtracts).
    picked.push({ it, v, dist: Number.isFinite(start) ? Math.abs(start - now) : Number.MAX_VALUE });
  }
  picked.sort((a, b) => LEVEL_RANK[a.v.level] - LEVEL_RANK[b.v.level] || a.dist - b.dist);
  return picked;
}

/** "Kirkstall Road" of "Kirkstall Road, Leeds". */
const titleHead = (title) => (String(title ?? '').split(/\s·\s|,/)[0] ?? '').trim();

/**
 * What a notice is called in the block, without its place: the street, else the head of its title
 * when that holds no name, number or contact detail, else its road number; '' when none.
 */
function baseName(it) {
  const street = it.d?.street;
  if (typeof street === 'string' && street.trim()) return street.trim();
  const p = it.f.properties;
  const head = titleHead(p.title);
  if (head && head.length <= HEAD_MAX && !hasContactDetails(head) && !hasName(head)) return head;
  return p.road ?? '';
}

/** "Kirkstall Road, Leeds": the name with the place of the notice, or the place alone. */
function factName(it) {
  const p = it.f.properties;
  const base = baseName(it);
  const place = p.woonplaats ?? p.gemeente ?? '';
  if (!base) return place || 'Notice';
  return place && place !== base ? `${base}, ${place}` : base;
}

/** One project on several streets (same verdict, work, period and promoter) as one entry. */
function groupFactItems(ranked) {
  const groups = new Map();
  for (const x of ranked) {
    const p = x.it.f.properties;
    const d = x.it.d ?? {};
    const what = safeSummary(d.desc) ?? d.works ?? '';
    // Without a description of the work two closures are not known to be one project.
    const key = what ? [x.v.level, what, p.start ?? '', p.end ?? '', d.src ?? p.src ?? ''].join('|') : `id|${p.id ?? groups.size}`;
    const group = groups.get(key);
    if (group) group.items.push(x.it);
    else groups.set(key, { first: x, items: [x.it] });
  }
  return [...groups.values()].map((g) => ({ ...g, name: groupName(g.items) }));
}

function groupName(items) {
  if (items.length === 1) return factName(items[0]);
  const heads = [...new Set(items.map(baseName).filter(Boolean))];
  if (heads.length === 0) return factName(items[0]);
  if (heads.length <= STREETS_NAMED) return heads.length > 1 ? `${heads.slice(0, -1).join(', ')} and ${heads.at(-1)}` : heads[0] ?? '';
  const rest = heads.length - STREETS_NAMED;
  return `${heads.slice(0, STREETS_NAMED).join(', ')} and ${rest} more ${rest === 1 ? 'street' : 'streets'}`;
}

function whenText(p, d, mods, now) {
  const start = Date.parse(p.start ?? '');
  const end = Date.parse(p.end ?? '');
  const w = mods.words;
  // Street Manager gives many permits as dates without a time; the pipeline stores them as London
  // midnights, which are never printed as "00:00": a midnight start is the day, a midnight end the
  // end of the day before (data/words.ts isLondonMidnight).
  const at = (ms) => (w.isLondonMidnight(ms) ? w.dayLabel(ms, now) : w.dayTimeLabel(ms, now));
  const until = (ms) => (w.isLondonMidnight(ms) ? `until the end of ${w.endDayLabel(ms, now)}` : `until ${w.dayTimeLabel(ms, now)}`);
  // A Street Manager permit past its end date without a completion notice: the date it was due to
  // finish, in the words of the list and the map card ("was due to finish on Tue 8 Sep at 17:00,
  // no completion notice yet").
  const overdue = d.overrun ? mods.format.whenLabel(p, now, d) : '';
  const tail = Number.isFinite(end) ? until(end) : overdue || 'no end date given';
  if (!Number.isFinite(start)) return tail;
  return `${start > now ? 'from' : 'since'} ${at(start)}, ${tail}`;
}

/** The fact lines of one notice: [label, html]. */
function factLines(it, v, mods, now) {
  const p = it.f.properties;
  const d = it.d ?? {};
  const lines = [];
  const what = safeSummary(d.desc) ?? capitalize(mods.format.subLabel(d.works) ?? '');
  if (what) lines.push(['What', escapeHtml(what)]);
  lines.push(['When', escapeHtml(whenText(p, d, mods, now))]);
  // A delay the verdict already names is not said twice.
  const delay = /delay/i.test(v.detail ?? '') ? null : d.delay === 'negligible' ? 'hardly any' : mods.format.delayLabel(d.delay, d.delaySec);
  if (delay) lines.push(['Delay', delay === 'hardly any' ? delay : `${escapeHtml(delay)} expected`]);
  const geom = validLine(d.detourGeom) ? d.detourGeom : null;
  const url = geom ? mods.detail.detourMapsUrl(geom) : null;
  const told = detourText(d.detour);
  if (told || url) {
    const link = url ? ` <a href="${escapeHtml(url)}" rel="nofollow noopener noreferrer" target="_blank">Diversion in Google Maps</a>` : '';
    lines.push(['Diversion', `${escapeHtml(told ?? 'A diversion route has been set up.')}${link}`]);
  }
  const src = mods.format.sourceLabel(d.src ?? p.src);
  if (src) lines.push(['Reported by', escapeHtml(src)]);
  return lines;
}

/** "What's happening in Leeds" / "in Otley" / "on the M25". */
export function factsTitle(subject) {
  if (subject.kind === 'road') return `What's happening on the ${subject.name}`;
  return `What's happening in ${subject.name}`;
}

/**
 * The block, or '' when no closure qualifies.
 * @param {readonly { f: any, d?: any }[]} items
 * @param {{ mods: any, now: number, title: string, asOf: string }} opts
 */
export function noticeFactsHtml(items, { mods, now, title, asOf }) {
  const groups = groupFactItems(rankFactItems(items, { mods, now })).slice(0, FACTS_MAX);
  if (groups.length === 0) return '';
  const entries = groups.map(({ first, name }) => {
    const { it, v } = first;
    const verdict = v.detail ? `${v.label} · ${v.detail}` : v.label;
    const dl = factLines(it, v, mods, now)
      .map(([k, html]) => `<div><dt>${escapeHtml(k)}</dt><dd>${html}</dd></div>`)
      .join('');
    return `<li class="notice-facts__item notice-facts__item--${v.level}"><h3 class="notice-facts__name">${escapeHtml(name)}</h3><p class="notice-facts__verdict">${escapeHtml(verdict)}</p><dl class="notice-facts__dl">${dl}</dl></li>`;
  });
  return `<section class="notice-facts" aria-labelledby="notice-facts-title"><h2 id="notice-facts-title">${escapeHtml(title)}</h2><p class="notice-facts__note">The main closures for drivers, as of ${escapeHtml(asOf)}. Every notice is in the list above.</p><ul class="notice-facts__list">${entries.join('')}</ul></section>`;
}

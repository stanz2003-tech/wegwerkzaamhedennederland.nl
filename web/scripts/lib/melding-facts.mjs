/**
 * "Wat er speelt": the few closures that matter most on a place or road page, each with the facts
 * the map card shows on a click (soort werk, sinds/tot, verwachte vertraging, omleiding, wie het
 * meldt), as text in the HTML.
 *
 * Why (2026-12-21): after the December 2026 core update Google answers "wegwerkzaamheden <plaats>"
 * with an AI overview, the gemeente's own site and Melvin. Melvin shows these facts only after a
 * click in a script, and our pages told Google no more than "Palestrinalaan · weg dicht tot do 24
 * dec" although the data said what (herstraten), since when, 10 to 30 minutes and the detour route.
 *
 * The publisher's free text can hold names, phone numbers and e-mail addresses (the street pages
 * keep it out of the HTML since 2026-12-04). Only `safeSummary` passes a piece of it: one short
 * sentence that names the work and holds no contact detail.
 * Pure: the TypeScript modules come in as `mods` (snapshot.mjs loadSnapshotModules).
 */

/** Closures in the block; the list under it has them all. */
export const FACTS_MAX = 5;
/** A closure that starts within this many days is still news for someone who plans a trip. */
const AHEAD_DAYS = 7;
const MS_DAY = 24 * 60 * 60 * 1000;
const SUMMARY_MAX = 100;
const DETOUR_MAX = 160;

/** Categories that stay for a while: a queue or an accident is gone before Google reads the page. */
const LASTING = new Set(['werk', 'afsluiting', 'evenement', 'overig']);
/** Verdicts that change a trip by car, worst first. */
const LEVEL_RANK = { dicht: 0, rijbaan: 1, hinder: 2 };

const escapeHtml = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const capitalize = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

/** Contact words, matched as the start of a word: "contactpersoon", "mailadres", "telefoonnummer". */
const CONTACT_RE = /\b(contact|bel\b|bellen|mail|e-mail|email|tel\b|telef|gsm|whatsapp|info\b|aanspreek|vragen|uitvoerder|projectleid|omwonenden|klacht|bewoners)/i;
/** An address, a link or any domain name ("gemeente.org"). */
const LINK_RE = /@|https?:|www\.|\b\w[\w-]*\.[a-z]{2,6}\b/i;
/** Eight or more digits with spaces, dashes, dots or brackets between: a phone number, a case number. */
const NUMBER_RUN_RE = /\(?\d[\d\s().+-]{6,}\d/;
/**
 * A capitalised word after the first: a person, a company or a project name, which this code
 * cannot tell apart ("uitgevoerd door Jan de Vries"). Abbreviations in capitals ("OV", "TVM",
 * "K&L") are no names.
 */
const NAME_RE = /^\p{Lu}(?![\p{Lu}&]*(?:[^\p{L}&]|$))/u;
/** Words that say what the work is; a sentence without one tells a reader nothing about it. */
const WORK_RE = /(werkzaamhed|\bwerk\b|onderhoud|vervang|aanleg|riool|riolering|asfalt|herstrat|bestrating|straatwerk|kabel|(?<!om)leiding|glasvezel|bouw|sloop|renovat|herinricht|snoei|bomen|markering|reparat|herstel|evenement|markt|kermis|festival|brug|duiker|tunnel|sanering|reconstructie|verbreding|graaf|boring|steiger|hijs|kraan|laadpaal|verlichting|fietspad|rotonde|kruispunt|wegdek|voegovergang|geluidsscherm|vangrail|maaien)/i;

/** The name of a measure ("Beperking fietspad"), a firm that introduces itself, or what is only in an attachment. */
const NOT_THE_WORK_RE = /^(?:aannemer|specialist|beperking|bypass|omleiding|route)|\bbijlage/i;

function hasContactDetails(s) {
  return CONTACT_RE.test(s) || LINK_RE.test(s) || NUMBER_RUN_RE.test(s);
}

/** True when a word after the first starts with a capital and is no abbreviation. */
function hasName(s) {
  return s.split(/\s+/).slice(1).some((w) => NAME_RE.test(w.replace(/^[^\p{L}]+/u, '')));
}

/**
 * The first sentence of a publisher's description when it says what the work is and holds no
 * name, number, address or link: "Herstratingswerkzaamheden". Null otherwise. Strict on purpose
 * (review 2026-12-21): a sentence with any capitalised word after the first is dropped, even a
 * street or a company, because a person's name looks the same.
 * @param {unknown} desc
 * @returns {string | null}
 */
export function safeSummary(desc) {
  if (typeof desc !== 'string') return null;
  const firstLine = desc.split(/\r?\n|\|/)[0] ?? '';
  // A sentence ends at a full stop before a space or the end: "www.example.nl" stays one piece.
  const sentence = firstLine.split(/[.?!](?:\s|$)/)[0]?.trim().replace(/[\s,:;-]+$/, '') ?? '';
  if (!sentence || sentence.length > SUMMARY_MAX) return null;
  if (hasContactDetails(sentence) || hasName(sentence) || NOT_THE_WORK_RE.test(sentence) || !WORK_RE.test(sentence)) return null;
  return capitalize(sentence);
}

/**
 * "Verkeer wordt omgeleid via …": the lines of the detour text that name the way. Not the route
 * labels of the map ("Omleiding 1", "Alternatieve route"), nothing with contact details.
 */
function detourText(detour) {
  if (typeof detour !== 'string') return null;
  const lines = detour
    .split(/\r?\n/)
    .map((l) => l.trim())
    // Only a line that names the way ("via de Molenweg"), as on the street pages (street-pages.mjs).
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
  return mods.forecast.itemVerdict(it, 'auto', at);
}

/**
 * The closures for the block: lasting meldingen that close or hinder a car, now or within a week,
 * worst first; within a verdict the start nearest to now first, so what changed this week shows
 * before a closure that has run since 2021.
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
    // A melding without a start sorts after the ones with one (Number.MAX_VALUE, not Infinity: the
    // comparator subtracts).
    picked.push({ it, v, dist: Number.isFinite(start) ? Math.abs(start - now) : Number.MAX_VALUE });
  }
  picked.sort((a, b) => LEVEL_RANK[a.v.level] - LEVEL_RANK[b.v.level] || a.dist - b.dist);
  return picked;
}

/** "Almelosestraat" of "Almelosestraat, Raalte" or "Dirk Boutslaan · Bouwactiviteiten, Eindhoven". */
const titleHead = (title) => (String(title ?? '').split(/\s·\s|,/)[0] ?? '').trim();
const STREETS_NAMED = 4;
/** A title head longer than this is a sentence of free text, not a name. */
const HEAD_MAX = 60;

/**
 * What a melding is called in the block, without its place: the geocoded street, else the head of
 * its title when that holds no name, number or contact detail, else its road number; '' when none.
 * A title can be the applicant's free text (on the Belgian site on 2026-12-21, in this form: "Wegeniswerken,
 * werken van <aannemer> - <naam> is hiervan op de hoogte"); the list shows it, this
 * block does not repeat it.
 */
function baseName(it) {
  const p = it.f.properties;
  const street = it.d?.street;
  if (typeof street === 'string' && street.trim()) return street.trim();
  const head = titleHead(p.title);
  if (head && head.length <= HEAD_MAX && !hasContactDetails(head) && !hasName(head)) return head;
  return p.road ?? '';
}

/** "Palestrinalaan, Zwolle": the name with the place of the melding, or the place alone. */
function factName(it) {
  const p = it.f.properties;
  const base = baseName(it);
  const place = p.woonplaats ?? p.gemeente ?? '';
  if (!base) return place || 'Melding';
  return place && place !== base ? `${base}, ${place}` : base;
}

/**
 * One project on several streets (same verdict, work, period and publisher) as one entry: on
 * 2026-12-21 Raalte's "In/uitrit bouwverkeer" filled the block five times.
 */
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
  if (heads.length <= STREETS_NAMED) return heads.length > 1 ? `${heads.slice(0, -1).join(', ')} en ${heads.at(-1)}` : heads[0] ?? '';
  const rest = heads.length - STREETS_NAMED;
  return `${heads.slice(0, STREETS_NAMED).join(', ')} en nog ${rest} ${rest === 1 ? 'straat' : 'straten'}`;
}

function whenText(p, mods, now) {
  const start = Date.parse(p.start ?? '');
  const end = Date.parse(p.end ?? '');
  const fmt = (ms) => mods.format.fmtDayTimeYear(ms, now);
  const tail = Number.isFinite(end) ? `tot ${fmt(end)}` : 'einde niet opgegeven';
  if (!Number.isFinite(start)) return tail;
  return `${start > now ? 'vanaf' : 'sinds'} ${fmt(start)}, ${tail}`;
}

/** The fact lines of one melding: [label, html]. */
function factLines(it, v, mods, now) {
  const p = it.f.properties;
  const d = it.d ?? {};
  const lines = [];
  const what = safeSummary(d.desc) ?? capitalize(mods.format.subLabel(d.works) ?? '');
  if (what) lines.push(['Wat', escapeHtml(what)]);
  lines.push(['Wanneer', escapeHtml(whenText(p, mods, now))]);
  // The hinder verdict already says "tot 10 min vertraging": not twice.
  const delay = /vertraging/i.test(v.detail ?? '') ? null : d.delay === 'negligible' ? 'nauwelijks' : mods.format.delayLabel(d.delay, d.delaySec);
  if (delay) lines.push(['Vertraging', delay === 'nauwelijks' ? delay : `${escapeHtml(delay)} verwacht`]);
  const geom = validLine(d.detourGeom) ? d.detourGeom : null;
  const url = geom ? mods.detail.detourMapsUrl(geom) : null;
  const told = detourText(d.detour);
  if (told || url) {
    const link = url ? ` <a href="${escapeHtml(url)}" rel="nofollow noopener noreferrer" target="_blank">Omleiding in Google Maps</a>` : '';
    lines.push(['Omleiding', `${escapeHtml(told ?? 'De wegbeheerder heeft een omleidingsroute uitgezet.')}${link}`]);
  }
  const src = mods.format.sourceLabel(d.src ?? p.src);
  if (src) lines.push(['Gemeld door', escapeHtml(src)]);
  for (const note of mods.checkNotes.lighterNotes(d.chk, p.veh)) lines.push([note.title, escapeHtml(note.text)]);
  return lines;
}

/** "Wat er speelt in de gemeente Zwolle" / "in Hattem" / "op de A28". */
export function factsTitle(subject) {
  if (subject.kind === 'road') return `Wat er speelt op de ${subject.name}`;
  if (subject.kind === 'gemeente') return `Wat er speelt in de gemeente ${subject.name}`;
  return `Wat er speelt in ${subject.name}`;
}

/**
 * The block, or '' when no closure qualifies.
 * @param {readonly { f: any, d?: any }[]} items
 * @param {{ mods: any, now: number, title: string, asOf: string }} opts
 */
export function meldingFactsHtml(items, { mods, now, title, asOf }) {
  const groups = groupFactItems(rankFactItems(items, { mods, now })).slice(0, FACTS_MAX);
  if (groups.length === 0) return '';
  const entries = groups.map(({ first, name }) => {
    const { it, v } = first;
    const verdict = v.detail ? `${v.label} · ${v.detail}` : v.label;
    const dl = factLines(it, v, mods, now)
      .map(([k, html]) => `<div><dt>${escapeHtml(k)}</dt><dd>${html}</dd></div>`)
      .join('');
    return `<li class="melding-facts__item melding-facts__item--${v.level}"><h3 class="melding-facts__name">${escapeHtml(name)}</h3><p class="melding-facts__verdict">${escapeHtml(verdict)}</p><dl class="melding-facts__dl">${dl}</dl></li>`;
  });
  return `<section class="melding-facts" aria-labelledby="melding-facts-title"><h2 id="melding-facts-title">${escapeHtml(title)}</h2><p class="melding-facts__note">De belangrijkste afsluitingen voor auto's, stand van ${escapeHtml(asOf)}. Alle meldingen staan in de lijst hierboven.</p><ul class="melding-facts__list">${entries.join('')}</ul></section>`;
}

/**
 * The numbers of this page: closures by verdict, what started in the last week, what starts and
 * ends in the next, and the longest closure. Replaces the sentence "Op deze pagina zie je alle
 * wegwerkzaamheden …" that stood on ~2,400 pages with only the name changed (2026-12-21).
 */
export function meldingSummary(items, { mods, now }) {
  const sum = { dicht: 0, rijbaan: 0, hinder: 0, started: 0, starting: 0, ending: 0, longest: null };
  const week = AHEAD_DAYS * MS_DAY;
  for (const { it, v } of rankFactItems(items, { mods, now })) {
    sum[v.level] += 1;
    const p = it.f.properties;
    const start = Date.parse(p.start ?? '');
    const end = Date.parse(p.end ?? '');
    if (start > now - week && start <= now) sum.started += 1;
    if (start > now && start <= now + week) sum.starting += 1;
    if (end > now && end <= now + week) sum.ending += 1;
    const name = baseName(it);
    const believable = Number.isFinite(end) && end <= now + LONGEST_MAX_YEARS * 365 * MS_DAY;
    if (v.level !== 'hinder' && name && believable && (!sum.longest || end > sum.longest.end)) sum.longest = { name, end };
  }
  return sum;
}

/** An end date further away is a placeholder ("31 december 2099"), not a long closure. */
const LONGEST_MAX_YEARS = 5;

/** "1.487": numbers as they are written in Dutch. */
const NUMBER = new Intl.NumberFormat('nl-NL');
const num = (n) => NUMBER.format(n);
const countOf = (n, one, many) => (n === 1 ? one : many.replace('#', num(n)));

/**
 * "Stand van ma 21 dec 13:12: in de gemeente Zwolle staan 46 meldingen, waarvan 12 met een weg
 * dicht …", as a paragraph; '' without meldingen.
 * @param {{ mods: any, now: number, here: string, asOf: string, count: number }} opts
 */
export function summaryHtml(sum, { mods, now, here, asOf, count }) {
  if (!(count > 0)) return '';
  const levels = [
    sum.dicht > 0 ? `${num(sum.dicht)} met een weg dicht` : '',
    sum.rijbaan > 0 ? `${num(sum.rijbaan)} dicht in één richting` : '',
    sum.hinder > 0 ? `${num(sum.hinder)} met hinder` : '',
  ].filter(Boolean);
  const total = countOf(count, 'staat 1 melding', 'staan # meldingen');
  const first = `Stand van ${asOf}: ${here} ${total}${levels.length ? `, waarvan ${joinDutch(levels)}` : ''}.`;
  const past = sum.started > 0 ? `de afgelopen 7 dagen ${countOf(sum.started, 'is er 1', 'zijn er #')} begonnen` : '';
  const next = [
    sum.starting > 0 ? countOf(sum.starting, 'begint er 1', 'beginnen er #') : '',
    sum.ending > 0 ? `${countOf(sum.ending, 'loopt er 1', 'lopen er #')} af` : '',
  ].filter(Boolean);
  const change = [past, next.length ? `de komende 7 dagen ${next.join(' en ')}` : ''].filter(Boolean).join('; ');
  const longest = sum.longest ? `De langste afsluiting is ${sum.longest.name}, tot ${mods.format.fmtDate(sum.longest.end)}.` : '';
  const text = [first, change ? `${capitalize(change)}.` : '', longest].filter(Boolean).join(' ');
  return `<p>${escapeHtml(text)}</p>`;
}

function joinDutch(list) {
  return list.length <= 1 ? list.join('') : `${list.slice(0, -1).join(', ')} en ${list.at(-1)}`;
}

/**
 * Visitor numbers that cannot be right, before they reach Stan's phone.
 *
 * Cloudflare answers Web Analytics queries from an adaptive sample. Mostly that is fine, but on
 * Sun 2026-11-29 the daily push said "week 48 tot nu: 0" and on Tue 2026-12-01 "gisteren 20.000
 * bezoekers, 30.000 paginaweergaven (+669%)" and "week 47: 0", while the other periods of the same
 * answer were right: some aliases came back empty, or as 2 sampled visits times a sample interval
 * of 10,000. These rules find such a number so it can be asked again (daily-report.mjs) and, when
 * the second answer is no better, be reported as unknown instead of as a fact.
 */

/** Periods that cover whole days or weeks: a busy site never has a zero there. */
const NEVER_EMPTY = ['yesterday', 'yesterdayLastWeek', 'thisWeek', 'thisWeekLastWeek', 'lastWeek', 'weekBefore'];

/** A site with this many visits in some period is busy enough for "never empty" to hold. */
const BUSY_VISITS = 500;

/** A part may exceed its whole by this much: both are separately sampled estimates. */
const SAMPLE_SLACK = 1.05;
const SAMPLE_SLACK_ABS = 10;

const totals = (rows) => ({ visits: rows?.[0]?.sum?.visits ?? 0, pageviews: rows?.[0]?.count ?? 0 });

/** 20,000 visits and 30,000 page views: a handful of sampled events times a huge interval. */
function coarse({ visits, pageviews }) {
  return visits >= 1000 && visits % 1000 === 0 && pageviews % 1000 === 0;
}

/**
 * The names of the periods (visitorPeriods in daily-report.mjs) whose numbers cannot be right.
 * @param {Record<string, any>} account   the GraphQL answer, one array per alias
 * @param {boolean} isMonday              on a Monday yesterday lies in last week
 * @returns {Set<string>}
 */
export function implausibleVisitorPeriods(account, isMonday) {
  const t = (name) => totals(account[name]);
  const bad = new Set();
  const names = ['today', 'todayLastWeek', ...NEVER_EMPTY];
  for (const name of names) if (coarse(t(name))) bad.add(name);
  const busy = names.some((name) => !bad.has(name) && t(name).visits >= BUSY_VISITS);
  if (busy) for (const name of NEVER_EMPTY) if (t(name).visits === 0) bad.add(name);
  // A day cannot have more visits than the week it lies in. When neither number was caught above,
  // there is no telling which one is wrong, so both are asked again.
  const within = [
    ['today', 'thisWeek'],
    ['todayLastWeek', 'thisWeekLastWeek'],
    ['yesterday', isMonday ? 'lastWeek' : 'thisWeek'],
    ['yesterdayLastWeek', isMonday ? 'weekBefore' : 'thisWeekLastWeek'],
    ['thisWeekLastWeek', 'lastWeek'],
  ];
  for (const [part, whole] of within) {
    if (bad.has(part) || bad.has(whole)) continue;
    if (t(part).visits > t(whole).visits * SAMPLE_SLACK + SAMPLE_SLACK_ABS) {
      bad.add(part);
      bad.add(whole);
    }
  }
  return bad;
}

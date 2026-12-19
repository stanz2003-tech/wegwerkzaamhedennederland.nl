#!/usr/bin/env node
/**
 * Truth check of the National Highways verdicts: runs today's feed (or a saved one) through
 * `nhItems` and lists every item where rules written independently of `src/nh.js` disagree with
 * the verdict. Read the lists: each line shows the verdict and the text it came from.
 *
 *   node bin/check-nh.js [--feed <file.geojson>] [--now <iso>]
 *
 * On 9 December 2026 (559 items) what remained was right on reading: one text that names a
 * direction for one road and "both directions" for another, two texts without a measure, four
 * closures of a junction (or "A1" for the A1(M)) that stay on the road their lines are coded on,
 * and five titles cut where the text runs on. Anything else is worth a test case in test/nh.test.js.
 *
 * Exit 0 always; this prints, it does not judge.
 */

import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { fetchNhFeatures, nhItems } from '../src/nh.js';

/** @typedef {import('../src/item.js').Item} Item */

const { values } = parseArgs({ options: { feed: { type: 'string' }, now: { type: 'string' } } });
const nowMs = values.now ? Date.parse(values.now) : Date.now();
const features = values.feed ? JSON.parse(readFileSync(values.feed, 'utf8')).features : await fetchNhFeatures({});
const noArea = { areaOfSwa: () => undefined, areaAt: () => undefined, placeOf: () => undefined };
const { items, stats } = nhItems(features, { nowMs, geo: noArea });

/** The text before "for", "due to" or "on behalf of": the place and the measure. @param {Item} item */
const head = (item) => {
  const text = String(item.detail.desc ?? '');
  const cut = text.search(/\b(?:for|due to|on behalf of)\b/i);
  return (cut >= 0 ? text.slice(0, cut) : text).toLowerCase();
};
const isClosed = (/** @type {Item} */ item) => item.props.imp === 'dicht' || item.props.imp === 'rijbaan';
const BOTH = /both|north\w*\s+and\s+south|south\w*\s+and\s+north|east\w*\s+and\s+west|west\w*\s+and\s+east|clockwise\s+and\s+anti/i;

/** @type {[string, (item: Item) => boolean][]} */
const checks = [
  ['lanes only although "carriageway" is in the text', (i) => i.props.imp === 'hinder' && /carriageway/.test(head(i)) && !/slip|link/.test(head(i))],
  ['closed although neither carriageway, road nor tunnel is named', (i) => isClosed(i) && !/carriageway|road|closed|tunnel/.test(head(i))],
  ['one direction although the text names both', (i) => i.props.imp === 'rijbaan' && BOTH.test(head(i))],
  ['both directions although the text names one and not the other', (i) => i.props.imp === 'dicht' && /bound|clockwise/.test(head(i)) && !BOTH.test(head(i))],
  ['no verdict', (i) => i.props.imp === 'onbekend'],
  ['road of the item is not in its title', (i) => Boolean(i.props.road) && !String(i.props.title).replace(/[()]/g, '').toUpperCase().includes(String(i.props.road).replace(/[()]/g, ''))],
  ['title ends in a loose word', (i) => /\b(?:and|the|to|of|at|between|from|closure|closed)$/i.test(String(i.props.title))],
];

const out = [`items=${items.length} bad=${stats.bad} dicht=${items.filter((i) => i.props.imp === 'dicht').length} rijbaan=${items.filter((i) => i.props.imp === 'rijbaan').length} hinder=${items.filter((i) => i.props.imp === 'hinder').length}`];
for (const [label, test] of checks) {
  const found = items.filter(test);
  out.push(`--- ${label}: ${found.length}`);
  for (const item of found) out.push(`  ${item.props.imp}/${item.props.sub} ${item.props.road ?? '-'} | title: ${item.props.title} | ${String(item.detail.desc ?? '').slice(0, 220)}`);
}
process.stdout.write(`${out.join('\n')}\n`);

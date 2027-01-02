/**
 * Short notices kept by hand (web/src/data/page-notices.json), for what the data of the NDW does not
 * say: the Westerscheldetunnel is "dicht" from 11 January 2027, but not for whoever has an exemption.
 * One paragraph above the answer of the pages it names, until its last day. Always with a public
 * source; how to keep them is in docs/handleiding.md §13.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { escapeHtml } from './render.mjs';

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const isHttps = (url) => typeof url === 'string' && url.startsWith('https://');
const isText = (text) => typeof text === 'string' && text.trim() !== '';

function isNotice(n) {
  const link = n?.link;
  return Array.isArray(n?.paden) && n.paden.length > 0 && n.paden.every(isText) && DAY_RE.test(n.tot ?? '') && isText(n.tekst) && isHttps(n.bron)
    && (link === undefined || (isText(link?.tekst) && isHttps(link?.href)));
}

/** The usable notices of the file; whatever is wrong with the others, the page does without them. */
export function noticesFrom(json, warn = console.warn) {
  const list = Array.isArray(json?.mededelingen) ? json.mededelingen : [];
  return list.filter((n) => {
    if (isNotice(n)) return true;
    warn(`[gen-pages] page-notices.json: mededeling overgeslagen, er ontbreekt iets of er klopt iets niet: ${JSON.stringify(n)}`);
    return false;
  });
}

export function loadPageNotices(webRoot, warn = console.warn) {
  try {
    return noticesFrom(JSON.parse(readFileSync(join(webRoot, 'src', 'data', 'page-notices.json'), 'utf8')), warn);
  } catch (err) {
    warn(`[gen-pages] page-notices.json: ${err.message}`);
    return [];
  }
}

/** The notice of one page on the day of the build, as HTML; '' without one. */
export function noticeHtml(notices, path, buildIso) {
  const notice = notices.find((n) => n.paden.includes(path) && buildIso.slice(0, 10) <= n.tot);
  if (!notice) return '';
  const { tekst, link } = notice;
  return `${escapeHtml(tekst)}${link ? ` <a href="${escapeHtml(link.href)}" target="_blank" rel="noopener">${escapeHtml(link.tekst)}</a>` : ''}`;
}

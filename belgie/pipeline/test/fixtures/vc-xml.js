/**
 * Test helpers for the Verkeerscentrum feed: the real cut (vc-datex3.xml, feed of 2026-12-07) and
 * a builder for the record types that were not in the feed that day. The builder writes the same
 * envelope as the real feed, with other namespace prefixes on purpose.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const VC_FIXTURE = fileURLToPath(new URL('./vc-datex3.xml', import.meta.url));
/** Publication time of the cut, as epoch ms. */
export const VC_NOW_MS = Date.parse('2026-12-07T20:06:02Z');
/** A stretch of the E40 near Bertem in Lambert 72, drawn against the traffic like the feed does. */
export const LINE_POS = '166000 172000 165500 172100 165000 172200';

export function readVcFixture() {
  return readFileSync(VC_FIXTURE, 'utf8');
}

/** @param {string} text @param {number} [chunkSize] */
export async function* streamOf(text, chunkSize = 4096) {
  for (let i = 0; i < text.length; i += chunkSize) yield text.slice(i, i + chunkSize);
}

/**
 * @param {object} rec
 * @param {string} rec.type          xsi:type without prefix
 * @param {string} [rec.id]
 * @param {string} [rec.start]
 * @param {string} [rec.end]
 * @param {string} [rec.loc]         location XML; default a line
 * @param {string} [rec.body]        the type specific elements
 */
export function recordXml({ type, id = '1-M-X', start = '2026-12-07T10:00:00.000+01:00', end, loc, body = '' }) {
  const location = loc ?? `<sit:locationReference xsi:type="loc:SingleRoadLinearLocation"><loc:gmlLineString srsName="EPSG:31370"><loc:posList>${LINE_POS}</loc:posList></loc:gmlLineString></sit:locationReference>`;
  const endXml = end ? `<overallEndTime>${end}</overallEndTime>` : '';
  return (
    `<sit:situationRecord xsi:type="sit:${type}" id="${id}" version="1" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">` +
    `<sit:situationRecordVersionTime>2026-12-07T12:00:00.000+01:00</sit:situationRecordVersionTime>` +
    `<sit:probabilityOfOccurrence>certain</sit:probabilityOfOccurrence>` +
    `<sit:validity><validityStatus>active</validityStatus><validityTimeSpecification><overallStartTime>${start}</overallStartTime>${endXml}</validityTimeSpecification></sit:validity>` +
    `${location}${body}</sit:situationRecord>`
  );
}

/** @param {string} id @param {string[]} records @param {string} [extra] */
export function situationXml(id, records, extra = '') {
  return `<pay:situation id="${id}"><sit:situationVersionTime>2026-12-07T12:30:00.000+01:00</sit:situationVersionTime>${extra}${records.join('')}</pay:situation>`;
}

/** @param {string[]} situations */
export function feedXml(situations) {
  return (
    `<?xml version="1.0" encoding="UTF-8"?><pay:payload modelBaseVersion="3" xmlns="http://datex2.eu/schema/3/common" ` +
    `xmlns:sit="http://datex2.eu/schema/3/situation" xmlns:pay="http://datex2.eu/schema/3/d2Payload" xmlns:loc="http://datex2.eu/schema/3/locationReferencing">` +
    `<publicationTime>2026-12-07T21:06:02.205+01:00</publicationTime>${situations.join('')}</pay:payload>`
  );
}

/** `<sit:name>value</sit:name>` */
export function el(name, value) {
  return `<sit:${name}>${value}</sit:${name}>`;
}

/** A lane management record of the given type. */
export function laneRecord(laneType, extra = {}) {
  return recordXml({ type: 'RoadOrCarriagewayOrLaneManagement', body: el('roadOrCarriagewayOrLaneManagementType', laneType), ...extra });
}

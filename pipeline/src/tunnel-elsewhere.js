/**
 * What a melding says of a tunnel further on. From 11 January 2027 Rijkswaterstaat files the closure of
 * the Westerscheldetunnel on the roads towards it as well: "Westerscheldetunnel dicht. Verkeer wordt
 * gedoseerd toegelaten" stands on a kilometre of the N62 at Sluiskil, without a closure in the record.
 * Read as the words of that road, they announced the Sluiskiltunnel, seven kilometres away, as shut for
 * four months.
 *
 * Only a tunnel of our own register whose place is known to be another one is left out. With any other
 * name the words keep their weight: a road that is shut may never read as open.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { metersApart } from './geometry.js';
import { sentencesOf } from './sentences.js';

const DEFAULT_TUNNELS_PATH = fileURLToPath(new URL('../static/tunnels.json', import.meta.url));

/** The register has one point of a tunnel. The longest one runs on for 3.6 kilometres from there. */
const ELSEWHERE_M = 5_000;
/** What may stand between the name and "dicht". */
const BETWEEN = String.raw`(?:(?:is|wordt|\([AN]\d{1,3}\)|HRL|HRR|(?:noord|oost|zuid|west)buis|volledig|geheel|tijdelijk)\s+)*`;
/** A second thing that is shut in the same sentence. */
const ALSO_SHUT_RE = /\b(?:dicht|afgesloten|afsluiting|gestremd|ook)\b/i;

/** @typedef {{ name: string, lon: number, lat: number }} Tunnel */

/** @returns {Tunnel[]} */
export function loadTunnels(path = DEFAULT_TUNNELS_PATH) {
  return JSON.parse(readFileSync(path, 'utf8')).tunnels;
}

/** @param {string} s */
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The sentence is that this tunnel is shut, and nothing else is. @param {string} sentence @param {Tunnel} tunnel */
function isOnlyAbout(sentence, { name }) {
  const said = new RegExp(String.raw`^(?:de\s+)?${escapeRe(name)}\s+${BETWEEN}(?:dicht|afgesloten|gestremd)\b`, 'i').exec(sentence);
  return said !== null && !ALSO_SHUT_RE.test(sentence.slice(said[0].length));
}

/**
 * The texts of a melding without the sentences that only say that a tunnel elsewhere is shut.
 * @param {(string | undefined)[]} texts
 * @param {{ geometry: import('./geometry.js').Geometry, ends: (string | undefined)[], tunnels: Tunnel[] }} melding   `ends`: from and to
 * @returns {(string | undefined)[]}
 */
export function withoutTunnelsElsewhere(texts, { geometry, ends, tunnels }) {
  const named = tunnels.filter(({ name }) => texts.some((text) => text?.toLowerCase().includes(name.toLowerCase())));
  const elsewhere = named.filter(
    ({ name, lon, lat }) =>
      !ends.some((end) => end?.toLowerCase().includes(name.toLowerCase())) &&
      metersApart(geometry, { type: 'Point', coordinates: [lon, lat] }) > ELSEWHERE_M,
  );
  if (elsewhere.length === 0) return texts;
  return texts.map((text) => {
    const sentences = sentencesOf(text ?? '');
    const kept = sentences.filter((s) => !elsewhere.some((tunnel) => isOnlyAbout(s, tunnel)));
    return kept.length === sentences.length ? text : kept.join('\n');
  });
}

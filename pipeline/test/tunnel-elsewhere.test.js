import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadTunnels, withoutTunnelsElsewhere } from '../src/tunnel-elsewhere.js';

const tunnels = loadTunnels();
/** @param {...[number, number]} coordinates @returns {any} */
const line = (...coordinates) => ({ type: 'LineString', coordinates });
/** The N62 beside Sluiskil, 7 kilometres from the middle of the Westerscheldetunnel. */
const SLUISKIL = line([3.82466, 51.29183], [3.81548, 51.29369], [3.81138, 51.29507]);
const DOSED = 'Verkeer wordt gedoseerd toegelaten middels blokrijden en/of wordt omgeleid via Antwerpen';
/** @param {string} text @param {object} [melding] */
const read = (text, melding = {}) => withoutTunnelsElsewhere([undefined, text], { geometry: SLUISKIL, road: 'N62', ends: ['Sluiskiltunnel', 'Sluiskil'], tunnels, ...melding })[1];

test('what is said of a tunnel further on does not shut this road (RWS01_SP469809, N62 at Sluiskil, 11 January 2027)', () => {
  assert.equal(read(`Westerscheldetunnel dicht. ${DOSED}.`), DOSED);
  assert.equal(read(`De Westerscheldetunnel is volledig afgesloten. ${DOSED}.`), DOSED);
  assert.equal(read(`Westerscheldetunnel Oostbuis dicht\n${DOSED}`), DOSED);
});

test('a tunnel in this road, at its mouth or named as an end keeps its words', () => {
  const words = `Westerscheldetunnel dicht. ${DOSED}.`;
  assert.equal(read(words, { geometry: line([3.79849, 51.39274], [3.79864, 51.3905]) }), words, 'its northern mouth, 3.6 kilometres from the middle');
  assert.equal(read(words, { ends: ['Westerscheldetunnel', 'Sluiskil'] }), words);
});

test('a name we do not know, and a sentence that shuts this road as well, keep their weight', () => {
  for (const words of [
    `Dampoorttunnel dicht. ${DOSED}.`,
    'Westerscheldetunnel dicht, N62 tot Sluiskil ook',
    'Westerscheldetunnel dicht en de weg ernaartoe afgesloten',
    'De N62 is dicht tot de Westerscheldetunnel',
    'Sluiskiltunnel dicht',
  ]) assert.equal(read(words), words);
});

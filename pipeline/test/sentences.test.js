import test from 'node:test';
import assert from 'node:assert/strict';
import { sentencesOf, unwrapped } from '../src/sentences.js';

test('the name of a street is not cut at its title', () => {
  for (const street of ['Burg. Molenstraat', 'Dr. Molenlaan', 'St. Molenstraat', 'Pr. Molenlaan', 'Mr. Molenstraat', 'Prof. Molenlaan', 'Min. Molenlaan', 'Kon. Molenweg']) {
    assert.deepEqual(sentencesOf(`Overdag wordt de ${street} afgesloten. Er is een omleiding.`), [`Overdag wordt de ${street} afgesloten`, 'Er is een omleiding'], street);
  }
  assert.deepEqual(sentencesOf('Niet verder dan huisnr. Molenweg 90.'), ['Niet verder dan huisnr. Molenweg 90']);
  assert.deepEqual(sentencesOf('Werk aan de dijk. Van Molenweg tot Lindelaan is dicht'), ['Werk aan de dijk', 'Van Molenweg tot Lindelaan is dicht']);
});

test('a line that was broken off by hand goes on, a list does not', () => {
  assert.equal(
    unwrapped('Buiten werktijden, vóór 07:00 uur en na\n16:00 uur, kunt u gebruikmaken van de weg.'),
    'Buiten werktijden, vóór 07:00 uur en na\n16:00 uur, kunt u gebruikmaken van de weg.',
    'a short line is a line',
  );
  assert.equal(
    unwrapped('Tijdens deze uren is de weg niet toegankelijk, buiten werktijden en na\n16:00 uur kunt u gebruikmaken van de weg.\nEr is een omleiding.'),
    'Tijdens deze uren is de weg niet toegankelijk, buiten werktijden en na 16:00 uur kunt u gebruikmaken van de weg.\nEr is een omleiding.',
  );
  const list = 'Werkzaamheden aan de riolering in de hele Molenstraat en omgeving.\nweg afgesloten';
  assert.equal(unwrapped(list), list);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { annotateConsistency, checkItem, gevolgOf, VISIBLE_CHECKS } from '../src/consistency.js';

const MERWEDEBRUG = 'Langdurige afsluiting fietspad Merwedebrug westzijde i.v.m. met de bouw van de nieuwe brug.';

test('gevolgOf finds the Melvin label among the comments, verbatim, the heaviest first', () => {
  assert.deepEqual(gevolgOf(['Projectmelding tbv reconstructie Banneweg', 'Omleiding 1\nWeg dicht in beide richtingen']), {
    key: 'weg dicht in beide richtingen',
    text: 'Weg dicht in beide richtingen',
  });
  assert.deepEqual(gevolgOf(['Geen gevolgen voor verkeer.', 'Weg dicht in een richting']), {
    key: 'weg dicht in een richting',
    text: 'Weg dicht in een richting',
  });
  assert.equal(gevolgOf(['Het fietspad is dicht', undefined]), undefined);
  // Only the whole line counts: a sentence that contains the words is prose.
  assert.equal(gevolgOf(['Let op: weg dicht in beide richtingen tot vrijdag']), undefined);
});

test('the label at the end of a line counts too: some publishers put their own text in front of it', () => {
  // Raadhuisplein, Krimpen aan den IJssel (NDW03_133511, September 2026): shut, and shown as passable.
  const own = 'Raadhuisplein Krimpen aan den IJssel Herinrichting / onderhoud van Weg Centrum-Zuid (133511),Weg dicht in beide richtingen';
  assert.deepEqual(gevolgOf([own]), { key: 'weg dicht in beide richtingen', text: 'Weg dicht in beide richtingen' });
  assert.equal(gevolgOf(['Er wordt een keerlus gemaakt.,Weg dicht in een richting'])?.key, 'weg dicht in een richting');
  assert.equal(gevolgOf(['Fase 2\n- Weg dicht in beide richtingen.'])?.key, 'weg dicht in beide richtingen');
  // The other way round, with the publisher's text behind it (Odulphusstraat, Delft: NDW03_547922, September 2026).
  assert.equal(gevolgOf(['Weg dicht in beide richtingen,Voetgangers kunnen de weg oversteken, er geldt parkeerverbod.'])?.key, 'weg dicht in beide richtingen');
  assert.equal(gevolgOf(['Weg dicht in beide richtingen tussen 9 en 12, daarna open']), undefined);
  // More text behind it may take it back: "Overdag is de weg open. Nachtelijke sluitingen." (Kraagbrug, NDW03_530718).
  assert.equal(gevolgOf(['Kraagbrug Terneuzen,Weg dicht in beide richtingen,Overdag is de weg open.']), undefined);
  // The lighter labels are ordinary words; only as a whole line are they the label.
  assert.equal(gevolgOf(['Om en om regeling, snelheidsbeperking']), undefined);
  assert.equal(gevolgOf(['Alleen op zondag, nooit weg dicht in beide richtingen']), undefined);
});

test('the Merwedebrug: a cycle-path text under "dicht voor auto\'s" gets a visible note, the verdict stays', () => {
  const checks = checkItem({ imp: 'dicht', veh: ['car'], texts: [MERWEDEBRUG, 'Omleiding 1'] });
  assert.deepEqual(checks, [{ c: 'tekst-fietspad', q: MERWEDEBRUG.replace(/\.$/, '') }]);
  assert.ok(VISIBLE_CHECKS.has('tekst-fietspad'));
});

test('a road closure that merely mentions cyclists is not a cycle-path conflict', () => {
  const roadTexts = [
    'Wegafsluiting tbv nutsaansluitingen met omleiding voor fietsers en voetgangers.',
    'Verkeersbelemmering: Algemeen - rijbaan dicht muv fietsers en voetgangers',
    'Het voetpad, fietspad, parkeervakken en de rijbaan worden afgezet.',
  ];
  for (const text of roadTexts) assert.deepEqual(checkItem({ imp: 'dicht', texts: [text] }), [], text);
  // Melvin's own "Weg dicht in beide richtingen" says the road, whatever the prose adds.
  assert.deepEqual(checkItem({ imp: 'dicht', texts: [MERWEDEBRUG], gevolg: { key: 'weg dicht in beide richtingen', text: 'Weg dicht in beide richtingen' } }), []);
  // A path closure that is called off is not one (AND01, Jupiterweg Leeuwarden).
  assert.deepEqual(checkItem({ imp: 'dicht', veh: ['car'], texts: ['Afsluiting fietspad komt bij deze kabeltrek te vervallen'] }), []);
  // Not for cars anyway: nothing to warn a driver about.
  assert.deepEqual(checkItem({ imp: 'dicht', veh: ['bicycle'], texts: [MERWEDEBRUG] }), []);
});

test('a verdict read from the label or the text is explained with its source', () => {
  const gevolg = { key: 'weg dicht in beide richtingen', text: 'Weg dicht in beide richtingen' };
  assert.deepEqual(checkItem({ imp: 'dicht', by: 'gevolg', gevolg, texts: [] }), [{ c: 'gevolg-dicht', q: 'Weg dicht in beide richtingen' }]);
  const a15 = 'De A15 is afgesloten tussen Gorinchem en Deil. Verkeer wordt omgeleid via A27-A59-A2.';
  assert.deepEqual(checkItem({ imp: 'rijbaan', by: 'tekst', texts: [a15] }), [{ c: 'tekst-dicht', q: 'De A15 is afgesloten tussen Gorinchem en Deil' }]);
});

test('a label that contradicts a published closure is shown; the closure is kept', () => {
  const geen = { key: 'geen gevolgen voor verkeer', text: 'Geen gevolgen voor verkeer' };
  assert.deepEqual(checkItem({ imp: 'dicht', gevolg: geen, texts: [] }), [{ c: 'gevolg-geen', q: 'Geen gevolgen voor verkeer' }]);
  const langzaam = { key: 'beperking voor langzaam verkeer', text: 'Beperking voor langzaam verkeer' };
  assert.deepEqual(checkItem({ imp: 'dicht', gevolg: langzaam, texts: [] }), [{ c: 'gevolg-langzaam', q: 'Beperking voor langzaam verkeer' }]);
  assert.deepEqual(checkItem({ imp: 'dicht', veh: ['bicycle'], gevolg: langzaam, texts: [] }), []);
  assert.deepEqual(checkItem({ imp: 'hinder', gevolg: geen, texts: [] }), []);
});

test('report-only checks: label vs vehicle list, hinder class, a speed only the text names', () => {
  const dicht = { key: 'weg dicht in beide richtingen', text: 'Weg dicht in beide richtingen' };
  assert.deepEqual(checkItem({ imp: 'dicht', veh: ['bicycle'], gevolg: dicht, texts: [] }), [{ c: 'gevolg-fiets', q: 'Weg dicht in beide richtingen' }]);
  assert.deepEqual(checkItem({ imp: 'dicht', hind: 'E', texts: [] }), [{ c: 'hinderklasse', q: 'E' }]);
  assert.deepEqual(checkItem({ imp: 'hinder', texts: ['A2 Snelheidsbeperking 90 km/uur'] }), [{ c: 'snelheid', q: '90 km/u' }]);
  assert.deepEqual(checkItem({ imp: 'hinder', spd: 90, texts: ['A2 Snelheidsbeperking 90 km/uur'] }), []);
  for (const c of ['gevolg-fiets', 'hinderklasse', 'snelheid']) assert.equal(VISIBLE_CHECKS.has(c), false, c);
});

test('annotateConsistency writes only visible checks to the detail and counts every check', () => {
  const item = (id, props, qa) => ({ id, props: { id, ...props }, detail: { id }, qa });
  const items = [
    item('merwede', { imp: 'dicht', veh: ['car'], hind: 'E' }, { texts: [MERWEDEBRUG] }),
    item('a2', { imp: 'hinder' }, { texts: ['Snelheidsbeperking 90 km/uur'] }),
    item('clean', { imp: 'dicht' }, { texts: ['Weg dicht'] }),
  ];
  const report = annotateConsistency(items);
  assert.deepEqual(items[0].detail.chk, [{ c: 'tekst-fietspad', q: MERWEDEBRUG.replace(/\.$/, '') }]);
  assert.equal(items[1].detail.chk, undefined);
  assert.equal(items[2].detail.chk, undefined);
  assert.deepEqual(report.counts, { 'tekst-fietspad': 1, hinderklasse: 1, snelheid: 1 });
  assert.deepEqual(report.ids['tekst-fietspad'], ['merwede']);
  assert.equal(items[0].qa, undefined, 'the working copy of the texts is dropped');
});

test('a verdict raised later by a related closure record is not explained as read from the words', () => {
  const item = { id: 'a6', props: { id: 'a6', imp: 'dicht' }, detail: { id: 'a6' }, qa: { texts: ['De A6 is dicht.'], by: 'tekst', imp: 'rijbaan' } };
  annotateConsistency([item]);
  assert.equal(item.detail.chk, undefined);
  const same = { id: 'b', props: { id: 'b', imp: 'rijbaan' }, detail: { id: 'b' }, qa: { texts: ['De A6 is dicht.'], by: 'tekst', imp: 'rijbaan' } };
  annotateConsistency([same]);
  assert.deepEqual(same.detail.chk, [{ c: 'tekst-dicht', q: 'De A6 is dicht' }]);
});

test('review 2026-10-16: a vehicle list the label overruled is explained on the site', () => {
  const dicht = { key: 'weg dicht in beide richtingen', text: 'Weg dicht in beide richtingen' };
  const overruled = ['lorry', 'bicycle', 'moped', 'bus', 'agricultural'];
  assert.deepEqual(checkItem({ imp: 'dicht', overruled, gevolg: dicht, texts: [] }), [{ c: 'gevolg-auto', q: 'Weg dicht in beide richtingen', v: overruled }]);
  // On a dual carriageway the label also raised `rijbaan` to `dicht`; there IS a closure record, so no "gevolg-dicht".
  assert.deepEqual(checkItem({ imp: 'dicht', by: 'beide', overruled: ['bicycle'], gevolg: dicht, texts: [] }), [
    { c: 'gevolg-auto', q: 'Weg dicht in beide richtingen', v: ['bicycle'] },
  ]);
  // Without a list the label is what made one closed carriageway two (2026-12-25: the note said that there was no closure in the data).
  assert.deepEqual(checkItem({ imp: 'dicht', by: 'beide', gevolg: dicht, texts: [] }), [{ c: 'tekst-beide', q: 'Weg dicht in beide richtingen' }]);
  assert.equal(VISIBLE_CHECKS.has('gevolg-auto'), true);

  const item = { id: 'f', props: { id: 'f', imp: 'dicht' }, detail: { id: 'f' }, qa: { texts: [], gevolg: dicht, imp: 'dicht', overruled: ['bicycle'] } };
  const report = annotateConsistency([item]);
  assert.deepEqual(item.detail.chk, [{ c: 'gevolg-auto', q: 'Weg dicht in beide richtingen', v: ['bicycle'] }]);
  assert.deepEqual(report.counts, { 'gevolg-auto': 1 });
});

test('review 2026-10-16: an umbrella the label filled is explained on the site', () => {
  const dicht = { key: 'weg dicht in beide richtingen', text: 'Weg dicht in beide richtingen' };
  assert.deepEqual(checkItem({ imp: 'dicht', periode: true, gevolg: dicht, texts: [] }), [{ c: 'gevolg-periode', q: 'Weg dicht in beide richtingen' }]);
  assert.deepEqual(checkItem({ imp: 'onbekend', periode: true, gevolg: dicht, texts: [] }), [], 'nothing filled is still ahead');
  assert.equal(VISIBLE_CHECKS.has('gevolg-periode'), true);
  const item = { id: 'v', props: { id: 'v', imp: 'dicht' }, detail: { id: 'v' }, qa: { texts: [], gevolg: dicht, imp: 'dicht', periode: true } };
  annotateConsistency([item]);
  assert.deepEqual(item.detail.chk, [{ c: 'gevolg-periode', q: 'Weg dicht in beide richtingen' }]);
});

test('"afsluiting van de weg en het fietspad" is a road closure, not a cycle-path conflict', () => {
  assert.deepEqual(checkItem({ imp: 'dicht', texts: ['Afsluiting van de weg en het fietspad i.v.m. riolering.'] }), []);
});

test('a hand-corrected item says so first, and its old conflict is gone', () => {
  const reden = 'Wij hebben de afsluiting op fietsers gezet.';
  const item = { id: 'm', props: { id: 'm', imp: 'dicht', veh: ['bicycle'] }, detail: { id: 'm' }, correction: reden, qa: { texts: [MERWEDEBRUG] } };
  const report = annotateConsistency([item]);
  assert.deepEqual(item.detail.chk, [{ c: 'correctie', q: reden }]);
  assert.equal(report.counts.correctie, 1);
});

test('a project whose measure is led past says so, unless it is shut itself', () => {
  const chkOf = (imp) => {
    const item = { id: 'p', props: { id: 'p', imp }, detail: { id: 'p' }, qa: { texts: ['Groot onderhoud'], imp, ledPastRelative: true } };
    annotateConsistency([item]);
    return item.detail.chk;
  };
  assert.deepEqual(chkOf('hinder'), [{ c: 'langs-werk-project' }]);
  assert.equal(chkOf('dicht'), undefined);
  assert.ok(VISIBLE_CHECKS.has('langs-werk-project'));
});

test('nor does a measure that is led past, once it is shut after all', () => {
  const chkOf = (imp) => {
    const item = { id: 'm', props: { id: 'm', imp }, detail: { id: 'm' }, qa: { texts: ['Groot onderhoud'], imp, ledPast: {} } };
    annotateConsistency([item]);
    return item.detail.chk;
  };
  assert.deepEqual(chkOf('hinder'), [{ c: 'langs-werk' }]);
  assert.equal(chkOf('rijbaan'), undefined);
  assert.equal(chkOf('dicht'), undefined);
});

test('"de weg is niet dicht" is no note next to a verdict that says it is', () => {
  // The correction took out the closure record, and the publisher's own words still shut the road.
  const reden = 'De brug is niet dicht: het verkeer rijdt over de nieuwe helft.';
  const chkOf = (imp) => {
    const item = { id: 'o', props: { id: 'o', imp }, detail: { id: 'o' }, correction: reden, opened: true, qa: { texts: ['De N207 is afgesloten.'], by: 'tekst', imp: 'rijbaan' } };
    annotateConsistency([item]);
    return item.detail.chk;
  };
  assert.deepEqual(chkOf('rijbaan'), [{ c: 'tekst-dicht', q: 'De N207 is afgesloten' }]);
  assert.deepEqual(chkOf('hinder'), [{ c: 'correctie', q: reden }]);
});

test('2026-11-12: "in beide richtingen afgesloten" over one carriageway, and twins, are explained', () => {
  const texts = ['Dampoort Aquaduct dicht. N57 in beide richtingen afgesloten. Het verkeer wordt lokaal omgeleid'];
  assert.deepEqual(checkItem({ imp: 'dicht', by: 'beide', texts }), [{ c: 'tekst-beide', q: 'N57 in beide richtingen afgesloten' }]);
  assert.deepEqual(checkItem({ imp: 'dicht', pair: 'RWS01_B', texts: [] }), [{ c: 'paar-beide', q: 'RWS01_B' }]);
  // The id of a twin is ours to publish, whatever its digits look like.
  const twin = { id: 'NLRWS_0612345679', props: { id: 'NLRWS_0612345679', imp: 'dicht' }, detail: {}, qa: { texts: [], imp: 'dicht', pair: 'NLRWS_0612345678' } };
  annotateConsistency([twin]);
  assert.deepEqual(twin.detail.chk, [{ c: 'paar-beide', q: 'NLRWS_0612345678' }]);
  // A twin that a later step made lighter again is not explained as closed.
  assert.deepEqual(checkItem({ imp: 'rijbaan', pair: 'RWS01_B', texts: [] }), []);
});

test('2026-11-12: closed both ways from the words quotes the sentence that says so', () => {
  const texts = ['Dampoort Aquaduct dicht. N57 in beide richtingen afgesloten. Het verkeer wordt lokaal omgeleid'];
  assert.deepEqual(checkItem({ imp: 'dicht', by: 'tekst', texts }), [{ c: 'tekst-dicht', q: 'N57 in beide richtingen afgesloten' }]);
  // One direction: the sentence about the closure itself.
  assert.deepEqual(checkItem({ imp: 'rijbaan', by: 'tekst', texts }), [{ c: 'tekst-dicht', q: 'Dampoort Aquaduct dicht' }]);
});

test('review 2026-11-12: a label taken from the planning twin is quoted as the reason for "weg dicht"', () => {
  assert.deepEqual(checkItem({ imp: 'dicht', by: 'beide', quote: 'Weg dicht in beide richtingen', texts: [] }), [{ c: 'tekst-beide', q: 'Weg dicht in beide richtingen' }]);
});

test('2026-11-12: a verdict read from a detour over another road quotes that sentence', () => {
  const texts = ['Verkeer richting het Zuiden wordt omgeleid via de A9 links Wijkertunnel'];
  assert.deepEqual(checkItem({ imp: 'rijbaan', by: 'tekst', road: 'A22', texts }), [{ c: 'tekst-dicht', q: texts[0] }]);
});

test('2026-12-24: a year notice that is not read as a closure says why', () => {
  const gevolg = { key: 'weg dicht in beide richtingen', text: 'Weg dicht in beide richtingen' };
  assert.deepEqual(checkItem({ imp: 'onbekend', by: 'jaar', gevolg, texts: [] }), [{ c: 'jaarmelding', q: 'Weg dicht in beide richtingen' }]);
  assert.deepEqual(checkItem({ imp: 'onbekend', gevolg, texts: [] }), []);
  assert.ok(VISIBLE_CHECKS.has('jaarmelding'));
});

test('2027-01-02: the sentence of the publisher goes along while it still fits the verdict', () => {
  const words = (kind) => ({ kind, q: 'Afsluiting parallelweg' });
  for (const kind of ['soms', 'deel', 'langs']) {
    assert.ok(VISIBLE_CHECKS.has(`tekst-${kind}`));
    for (const imp of ['dicht', 'rijbaan']) assert.deepEqual(checkItem({ imp, texts: [], words: words(kind) }), [{ c: `tekst-${kind}`, q: 'Afsluiting parallelweg' }], `${kind} ${imp}`);
    assert.deepEqual(checkItem({ imp: 'hinder', texts: [], words: words(kind) }), [], kind);
  }
  for (const kind of ['sluit', 'groep']) {
    assert.ok(VISIBLE_CHECKS.has(`tekst-${kind}`));
    for (const imp of ['hinder', 'geen', 'onbekend']) assert.deepEqual(checkItem({ imp, texts: [], words: words(kind) }), [{ c: `tekst-${kind}`, q: 'Afsluiting parallelweg' }], `${kind} ${imp}`);
    // Raised since by the closure of a related melding: then the verdict says it.
    assert.deepEqual(checkItem({ imp: 'dicht', texts: [], words: words(kind) }), [], kind);
  }
});

test('one sentence is not quoted twice', () => {
  const text = 'Fietspad/parallelweg afgesloten';
  assert.deepEqual(checkItem({ imp: 'dicht', texts: [text], words: { kind: 'deel', q: text } }), [{ c: 'tekst-fietspad', q: text }]);
  assert.deepEqual(
    checkItem({ imp: 'dicht', texts: [`${text}.`, 'Kortdurende stremming'], words: { kind: 'soms', q: 'Kortdurende stremming' } }).map((x) => x.c),
    ['tekst-fietspad', 'tekst-soms'],
  );
});

test('a quote does not end in a comma', () => {
  assert.deepEqual(checkItem({ imp: 'dicht', texts: ['Fietspad Nieuweveensepad afgesloten,'] }), [{ c: 'tekst-fietspad', q: 'Fietspad Nieuweveensepad afgesloten' }]);
});

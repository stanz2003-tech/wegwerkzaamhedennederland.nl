/**
 * The consistency notes (pipeline/src/consistency.js → ItemDetail.chk): where the verdict and the
 * publisher's own words disagree, the detail says so in plain Dutch and quotes the publisher —
 * the Merwedebrug read "Weg dicht" over a text about a cycle path without a word of explanation.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { checkNotes, uiDetail } from './helpers/src.mjs';

const MERWEDE = 'Langdurige afsluiting fietspad Merwedebrug westzijde i.v.m. met de bouw van de nieuwe brug';

describe('checkNotes', () => {
  it('quotes the cycle-path text and names who the data closes the road for', () => {
    const [note] = checkNotes.checkNotes([{ c: 'tekst-fietspad', q: MERWEDE }], ['car']);
    assert.equal(note.kind, 'conflict');
    assert.match(note.text, /‘Langdurige afsluiting fietspad Merwedebrug westzijde i\.v\.m\. met de bouw van de nieuwe brug’/);
    assert.match(note.text, /voor auto’s/);
    assert.match(note.text, /alleen het fiets- of voetpad/);
    const [all] = checkNotes.checkNotes([{ c: 'tekst-fietspad', q: MERWEDE }], null);
    assert.match(all.text, /voor al het verkeer/);
  });

  it('explains a verdict that comes from the label or the text, and says it is the publisher\'s word', () => {
    const [label] = checkNotes.checkNotes([{ c: 'gevolg-dicht', q: 'Weg dicht in beide richtingen' }], null);
    assert.equal(label.kind, 'reason');
    assert.match(label.text, /‘Weg dicht in beide richtingen’/);
    const [text] = checkNotes.checkNotes([{ c: 'tekst-dicht', q: 'De A15 is afgesloten tussen Gorinchem en Deil' }], null);
    assert.match(text.text, /‘De A15 is afgesloten tussen Gorinchem en Deil’/);
  });

  it('explains a closure the label made count for cars, naming who the publisher listed (2026-10-16)', () => {
    const [note] = checkNotes.checkNotes(
      [{ c: 'gevolg-auto', q: 'Weg dicht in beide richtingen', v: ['lorry', 'bicycle', 'moped', 'bus', 'agricultural'] }],
      null,
    );
    assert.equal(note.kind, 'conflict');
    assert.match(note.text, /‘Weg dicht in beide richtingen’/);
    assert.match(note.text, /alleen voor vrachtverkeer, fietsers, brommers, bussen en landbouwverkeer\./);
    assert.match(note.text, /ook voor auto’s dicht/);
  });

  it('explains why a melding with one working period reads closed until its end (2026-10-16)', () => {
    const [note] = checkNotes.checkNotes([{ c: 'gevolg-periode', q: 'Weg dicht in beide richtingen' }], null);
    assert.equal(note.kind, 'reason');
    assert.equal(note.title, 'Waarom dicht tot het einde?');
    assert.match(note.text, /maar één werkperiode/);
    assert.match(note.text, /‘Weg dicht in beide richtingen’/);
  });

  it('explains why a melding for a whole year is not shown as a closure (2026-12-24)', () => {
    const [note] = checkNotes.checkNotes([{ c: 'jaarmelding', q: 'Weg dicht in beide richtingen' }], null);
    assert.equal(note.kind, 'reason');
    assert.equal(note.title, 'Waarom onduidelijk?');
    assert.match(note.text, /‘Weg dicht in beide richtingen’ voor het hele jaar/);
    assert.match(note.text, /niet op welke dagen of nachten/);
  });

  it('says when Wegwerk corrected the data, and that the correction expires with the melding', () => {
    const [note] = checkNotes.checkNotes([{ c: 'correctie', q: 'Wij hebben de afsluiting op fietsers gezet.' }], ['bicycle']);
    assert.equal(note.kind, 'reason');
    assert.equal(note.title, 'Door Wegwerk gecorrigeerd');
    assert.match(note.text, /^Wij hebben de afsluiting op fietsers gezet. Past de wegbeheerder de melding aan, dan vervalt deze correctie vanzelf.$/);
  });

  it('explains at the project too why works with a carriageway on "closed" are not shown as closed (2026-12-25)', () => {
    const [note] = checkNotes.checkNotes([{ c: 'langs-werk-project' }], null);
    assert.equal(note.kind, 'reason');
    assert.equal(note.title, 'Waarom niet dicht?');
    assert.match(note.text, /^Rijkswaterstaat zet voor dit werk een rijbaan in de gegevens op afgesloten, maar geeft daar ook regels voor het verkeer dat erlangs rijdt\./);
    assert.match(note.text, /niet elke korte afsluiting staat in de gegevens\. Let ter plaatse op de borden\.$/);
  });

  it('has a short reason for a row, only for a road we show lighter than it was filed', () => {
    const reason = (...chk) => checkNotes.lighterReason(chk);
    assert.equal(reason({ c: 'gevolg-geen', q: 'x' }, { c: 'correctie', q: 'De brug is niet dicht.' }), 'De brug is niet dicht.');
    for (const c of ['langs-werk', 'langs-werk-project']) {
      assert.match(reason({ c }), /^Rijkswaterstaat meldt een rijbaan als afgesloten, maar leidt het verkeer erlangs\. .*wel dicht zijn\.$/, c);
    }
    assert.equal(reason({ c: 'gevolg-dicht', q: 'x' }, { c: 'gevolg-geen', q: 'x' }), null, 'the stricter reading needs no excuse');
    assert.equal(checkNotes.lighterReason(undefined), null);
  });

  // 2 January 2027: 52 meldingen of that day said more in words than in their data (pipeline/src/own-words.js).
  it('quotes the sentence that says more than the data, and says what we show', () => {
    const noteOf = (c, q) => checkNotes.checkNotes([{ c, q }], null)[0];
    const shut = noteOf('tekst-sluit', 'Molenbrug dicht');
    assert.deepEqual([shut.kind, shut.title], ['reason', 'Waarom onduidelijk?']);
    assert.match(shut.text, /^De wegbeheerder schrijft ‘Molenbrug dicht’, maar zet geen afsluiting in de gegevens\. Ga er niet van uit dat je erdoor kunt\. Let ter plaatse op de borden\.$/);
    const group = noteOf('tekst-groep', 'Weg dicht voor fietsers');
    assert.deepEqual([group.kind, group.title], ['reason', 'Niet voor iedereen open']);
    assert.match(group.text, /^De wegbeheerder schrijft ‘Weg dicht voor fietsers’, maar zet dat niet in de gegevens\./);
    const hours = noteOf('tekst-soms', 'Kortdurende stremmingen');
    assert.deepEqual([hours.kind, hours.title], ['reason', 'Niet de hele tijd dicht']);
    assert.match(hours.text, /^De wegbeheerder schrijft ‘Kortdurende stremmingen’, maar zet geen tijden in de gegevens\. Daarom staat de afsluiting hier voor de hele periode\./);
    const part = noteOf('tekst-deel', 'Afsluiting parallelweg');
    assert.deepEqual([part.kind, part.title], ['conflict', 'Melding spreekt zichzelf tegen']);
    assert.match(part.text, /^De wegbeheerder schrijft ‘Afsluiting parallelweg’, maar meldt in de gegevens een afsluiting voor al het verkeer\. Mogelijk is alleen dat deel dicht\./);
    const past = noteOf('tekst-langs', 'Verkeer kan erlangs');
    assert.deepEqual([past.kind, past.title], ['conflict', 'Melding spreekt zichzelf tegen']);
    assert.match(past.text, /^De wegbeheerder schrijft ‘Verkeer kan erlangs’, maar meldt in de gegevens een afsluiting voor al het verkeer\. We tonen de afsluiting\./);
  });

  it('gives a row the words that change what it says, and only the first of them', () => {
    const words = (...chk) => checkNotes.publisherWords(chk);
    for (const c of ['tekst-sluit', 'tekst-groep', 'tekst-soms', 'tekst-deel', 'tekst-langs', 'tekst-fietspad']) {
      assert.equal(words({ c, q: 'Afsluiting parallelweg.' }), 'De wegbeheerder schrijft: ‘Afsluiting parallelweg’', c);
    }
    const none = { c: 'gevolg-geen', q: 'Geen gevolgen voor verkeer' };
    assert.equal(words({ c: 'gevolg-dicht', q: 'Weg dicht' }, none), 'De wegbeheerder geeft als gevolg: ‘Geen gevolgen voor verkeer’');
    assert.equal(words({ c: 'tekst-soms', q: 'Kortdurende stremmingen' }, { c: 'gevolg-langzaam', q: 'Beperking voor langzaam verkeer' }), 'De wegbeheerder schrijft: ‘Kortdurende stremmingen’');
    assert.equal(words({ c: 'gevolg-dicht', q: 'Weg dicht' }, { c: 'tekst-dicht', q: 'De weg is dicht' }), null, 'the row says that itself');
    assert.equal(words({ c: 'tekst-deel' }), null, 'the pipeline left the words out');
    assert.equal(words({ c: 'tekst-deel', q: 'Afsluiting parallelweg, bel 06-12345678' }), null);
    assert.equal(checkNotes.publisherWords(undefined), null);
  });

  it('notes the contradicting labels and skips unknown codes and missing input', () => {
    const notes = checkNotes.checkNotes(
      [
        { c: 'gevolg-geen', q: 'Geen gevolgen voor verkeer' },
        { c: 'gevolg-langzaam', q: 'Beperking voor langzaam verkeer' },
        { c: 'iets-nieuws', q: 'x' },
      ],
      null,
    );
    assert.deepEqual(notes.map((n) => n.kind), ['conflict', 'conflict']);
    assert.deepEqual(checkNotes.checkNotes(undefined, null), []);
  });
});

describe('detail with consistency notes', () => {
  const fakeRoot = () => ({ innerHTML: '', querySelector: () => null });
  const cb = { onBack() {}, onShare() {}, onRetry() {} };
  const NOW = Date.parse('2026-10-12T17:00:00Z');
  const props = {
    id: 'AND01_C1020D9C0FA84C228DBBA388E93364CB', cat: 'afsluiting', sub: 'roadClosed', sev: 1,
    title: `${MERWEDE}., Gorinchem`, roadType: 'lokaal', start: '2026-05-14T19:00:00Z', end: '2032-12-19T16:00:00Z',
    src: 'Waterschap Rivierenland', hind: 'E', imp: 'dicht', veh: ['car'],
  };
  const detail = { id: props.id, src: 'Waterschap Rivierenland', upd: '2026-05-14T19:00:00Z', chk: [{ c: 'tekst-fietspad', q: MERWEDE }] };
  const render = (p, d) => {
    const root = fakeRoot();
    uiDetail.renderDetail(root, { props: p, center: null, detail: d, loading: false, error: false, mode: 'auto' }, NOW, cb);
    return root.innerHTML;
  };

  it('shows the note between the title and the rest, and drops "nauwelijks hinder" under a closure', () => {
    const html = render(props, detail);
    assert.match(html, /class="banner banner--warn detail__check"/);
    assert.ok(html.indexOf('detail__check') > html.indexOf('detail-title'), 'below the title');
    assert.ok(html.indexOf('detail__check') < html.indexOf('detail__when') || !html.includes('detail__when'));
    assert.doesNotMatch(html, /nauwelijks hinder/);
    // without a closure the publisher's hinder class still shows
    assert.match(render({ ...props, imp: 'hinder' }, { ...detail, chk: undefined }), /nauwelijks hinder/);
  });

  it('lists the vehicles the authority filed, never those of our correction (the Steekterbrug, 25 December 2026)', () => {
    const ours = { ...props, veh: ['car', 'lorry', 'bus'] };
    const corrected = { ...detail, chk: [{ c: 'correctie', q: 'De brug is niet dicht.' }] };
    assert.doesNotMatch(render(ours, corrected), /Geldt voor/);
    assert.match(render(ours, { ...corrected, vehicles: ['bicycle'] }), /Geldt voor<\/dt><dd>fietsers</);
  });

  it('shows Melvin\'s gevolg label as the publisher\'s own words', () => {
    const html = render({ ...props, title: 'Banneweg, Gorinchem' }, { ...detail, chk: undefined, gevolg: 'Weg dicht in beide richtingen' });
    assert.match(html, /Volgens wegbeheerder<\/dt><dd>Weg dicht in beide richtingen</);
    assert.doesNotMatch(html, /detail__check/);
  });
});

describe('2026-11-12: why "weg dicht" when the records close one direction', () => {
  it('quotes the text that says both directions are closed', () => {
    const [note] = checkNotes.checkNotes([{ c: 'tekst-beide', q: 'N57 in beide richtingen afgesloten' }], null);
    assert.equal(note.kind, 'reason');
    assert.equal(note.title, 'Waarom in beide richtingen?');
    assert.match(note.text, /‘N57 in beide richtingen afgesloten’/);
    assert.match(note.text, /de afsluiting geldt in beide richtingen/);
  });

  it('does not say that the records shut one direction: most of these shut both (the N214, 25 December 2026)', () => {
    const [note] = checkNotes.checkNotes([{ c: 'tekst-beide', q: 'Weg dicht in beide richtingen' }], null);
    assert.equal(note.title, 'Waarom in beide richtingen?');
    assert.match(note.text, /^De wegbeheerder meldt in de gegevens een afsluiting voor al het verkeer en schrijft ‘Weg dicht in beide richtingen’\./);
    assert.doesNotMatch(note.text, /één rijrichting/);
  });

  it('says for whom, when that is not you', () => {
    // Under "Geldt niet voor auto's (alleen voor het fietspad)" stood "Waarom weg dicht?" (the A2, 25 December 2026).
    const [bikes] = checkNotes.checkNotes([{ c: 'tekst-beide', q: 'Weg dicht in beide richtingen' }], ['bicycle', 'moped']);
    assert.equal(bikes.title, 'Waarom in beide richtingen?');
    assert.match(bikes.text, /een afsluiting voor fietsers en brommers en schrijft/);
  });

  it('explains that each direction was reported on its own', () => {
    const [note] = checkNotes.checkNotes([{ c: 'paar-beide', q: 'RWS01_SP465615_D2' }], null);
    assert.equal(note.kind, 'reason');
    assert.equal(note.title, 'Waarom in beide richtingen?');
    assert.match(note.text, /elke rijrichting apart/);
    assert.match(note.text, /in beide richtingen dicht/);
    assert.doesNotMatch(note.text, /RWS01_/, 'a feed id means nothing to a reader');
  });
});

describe('2026-12-25: why not "dicht" when Rijkswaterstaat files the carriageway as closed', () => {
  it('names what the melding lacks and what it does regulate', () => {
    const [note] = checkNotes.checkNotes([{ c: 'langs-werk' }], null);
    assert.equal(note.kind, 'reason');
    assert.equal(note.title, 'Waarom niet dicht?');
    assert.match(note.text, /geen omleiding/);
    assert.match(note.text, /regels voor het verkeer dat erlangs rijdt/);
    assert.match(note.text, /Daarom tonen we de rijbaan zelf niet als dicht\./, 'a ramp next to it may well be');
    assert.match(note.text, /Een nacht of een weekend kan de weg wel helemaal dicht zijn/, 'the A6 towards Joure, 25–27 September 2026');
    assert.match(note.text, /Let ter plaatse op de borden\.$/);
  });

  it('quotes the sentence when there is one', () => {
    const [note] = checkNotes.checkNotes([{ c: 'langs-werk', q: 'Het verkeer wordt over de andere rijbaan geleid.' }], null);
    assert.match(note.text, /‘Het verkeer wordt over de andere rijbaan geleid’\. Daarom tonen we/, 'one full stop, not two');
    assert.doesNotMatch(note.text, /geen omleiding/, 'there may be one, for the closed ramps');
  });
});

describe('2026-12-25: a sentence with a phone number in it is not quoted', () => {
  it('still says where the verdict comes from', () => {
    const [text] = checkNotes.checkNotes([{ c: 'tekst-dicht' }], null);
    assert.match(text.text, /^De wegbeheerder schrijft dat de weg dicht is, maar zet geen afsluiting in de gegevens\./);
    const [both] = checkNotes.checkNotes([{ c: 'tekst-beide' }], null);
    assert.match(both.text, /en schrijft dat de weg in beide richtingen dicht is\./);
    const [path] = checkNotes.checkNotes([{ c: 'tekst-fietspad' }], null);
    assert.match(path.text, /^De wegbeheerder schrijft over een fiets- of voetpad, maar meldt de afsluiting in de gegevens voor al het verkeer\./);
  });
});

/**
 * The answer card at the top of the panel in road mode ("Kan ik over de A27?"): road badge,
 * the chosen moment, one big verdict line for the chosen mode, at most three specifics and a
 * prominent "× Alle wegen" that leaves road mode. Also used as the headline of /weg/<slug>/, and
 * in place mode on the map ("Kan ik door Almkerk?", "× Alle plaatsen", a link to the place page).
 */
import { BEYOND_HORIZON_HEADLINE, MAX_SPECIFICS, horizonDateLabel, type Answer } from '../data/answer';
import type { RoadType } from '../data/types';
import { VERDICT_META, isNotNamed, modeNoun, type VehicleMode, type VerdictLevel } from '../data/verdict';
import { roadBadge } from './badge';
import { HIDDEN_WORD, unnamedNote } from './copy';
import { esc } from './format';
import { ICONS } from './icons';
import { MODE_LABEL, questionText } from './when-words';

export interface AnswerCardModel {
  /** Road number for road mode / road pages; omit for a gemeente or woonplaats page. */
  road?: string | null;
  roadType?: RoadType | null;
  /** Question subject when there is no road: "de gemeente Utrecht", "Breda". */
  subject?: string;
  /**
   * A bridge page asks about the bridge, not its road: "de Merwedebrug bij Gorinchem" (with its
   * article). The road badge stays; the answer is that of the selected items on the road.
   */
  bridge?: string;
  /** "nu" / "vandaag" / "za 20 sep 14:00" */
  whenLabel: string;
  /**
   * The moment as part of the question, in the display font: "zaterdag 3 oktober om 08:00",
   * "dit weekend (vr 20:00 – ma 06:00)", "nu" (ui/when-words.ts). Without it the card keeps the
   * old kicker "Kan ik over de A27?" with the moment in the small grey line under it.
   */
  questionWhen?: string;
  /** Show "Terug naar nu" (`data-answer-now`; the caller wires it) — set when the moment is not now. */
  backToNow?: boolean;
  mode: VehicleMode;
  answer: Answer;
  /** Total items of the entity in the current data (all moments), for the "niets gemeld" wording. */
  total: number;
  /** Omit the exit button (entity page headline). */
  exit?: boolean;
  /** Visible text of the exit button: "Alle wegen" (default), "Alle plaatsen" in place mode. */
  exitLabel?: string;
  /** What the exit does, as its accessible name: "Alle wegen tonen" (default). */
  exitAction?: string;
  /**
   * Set while the data is older than it should be ("20:17" / "wo 23 sep 21:31"): an answer for
   * "nu" then names the moment it really describes, so it cannot pass for the current situation.
   */
  dataAsOf?: string;
  /**
   * The page that answers the same question per day: "Per dag vooruitkijken op de A27 →" to
   * /weg/a27/?v=…&t=…, "Almkerk per dag bekijken →" to /plaats/almkerk/. Only set when that page
   * exists (data/entity-pages.ts), so the link is never a 404.
   */
  pageHref?: string;
  pageLabel?: string;
  /**
   * False where the page already says it under its own relevance switch (the map panel): the
   * same hidden items counted in two sentences read as twice as many (taal-8). Default true.
   */
  hiddenNote?: boolean;
}

function levelOf(a: Answer): VerdictLevel {
  return a.level ?? 'geen';
}

/**
 * From the day of the planning horizon on, an answer is true for what IS published, but more work for
 * that date may still be announced. Without this line "Rijbaan dicht bij Gorinchem" for a date
 * seven weeks out read exactly as sure as today's answer. A date of which nothing is published
 * already says BEYOND_HORIZON_HEADLINE with its own note.
 */
function horizonLine(a: Answer): string {
  if (!a.beyondHorizon || a.horizonMs === null || a.headline === BEYOND_HORIZON_HEADLINE) return '';
  return cautionLine(`Let op: werk vanaf ${horizonDateLabel(a.horizonMs)} is nog niet allemaal aangemeld. Hierboven staat alleen wat nu al bekend is; er kan meer dicht zijn.`);
}

/** What the answer above it cannot know. */
function cautionLine(text: string): string {
  return `<p class="answer__caution">${ICONS.info}<span>${esc(text)}</span></p>`;
}

/**
 * "Let op: 1 afsluiting noemt auto's, maar geen fietsers.": the answer weighs only what is reported
 * for the reader, so "Geen hinder gemeld" over a road shut for cars would read as a way through.
 */
function unnamedLine(m: AnswerCardModel): string {
  const count = m.answer.hidden.filter((x) => isNotNamed(x.verdict) && ['dicht', 'rijbaan'].includes(x.item.f.properties.imp ?? '')).length;
  if (count === 0) return '';
  return cautionLine(`Let op: ${count === 1 ? '1 afsluiting noemt' : `${count} afsluitingen noemen`} auto's, maar geen ${modeNoun(m.mode)}. ${unnamedNote(m.mode)}`);
}

/** "2 meldingen gelden niet voor fietsers en zijn verborgen." where no list shows them. */
function hiddenLine(m: AnswerCardModel): string {
  const { hidden } = m.answer;
  if (m.hiddenNote === false || hidden.length === 0) return '';
  const isOne = hidden.length === 1;
  const why = hidden.some((x) => isNotNamed(x.verdict)) ? `${isOne ? 'noemt' : 'noemen'} geen ${modeNoun(m.mode)}` : `${isOne ? 'geldt' : 'gelden'} niet ${MODE_LABEL[m.mode]}`;
  return `<p class="answer__hidden">${isOne ? '1 melding' : `${hidden.length} meldingen`} ${esc(why)} en ${isOne ? 'is' : 'zijn'} ${HIDDEN_WORD}.</p>`;
}

/** "nu", or "nu (gegevens van 20:17)" while the data is stale. */
function whenText(m: AnswerCardModel): string {
  return m.dataAsOf && m.whenLabel === 'nu' ? `nu (gegevens van ${m.dataAsOf})` : m.whenLabel;
}

function modeLine(m: AnswerCardModel): string {
  if (m.questionWhen !== undefined) return m.dataAsOf && m.questionWhen === 'nu' ? `${MODE_LABEL[m.mode]} · gegevens van ${m.dataAsOf}` : MODE_LABEL[m.mode];
  return `${MODE_LABEL[m.mode]} · ${whenText(m)}`;
}

/**
 * The headline the card shows. `level === null` means the selection was empty within the data we
 * have; `'onbekend'` with an empty selection means the question was about a date the dataset does
 * not reach yet. The second must not borrow the reassuring wording of the first.
 */
export function cardHeadline(m: Pick<AnswerCardModel, 'answer' | 'total'>): string {
  return m.answer.level === null ? (m.total === 0 ? 'Niets gemeld' : 'Geen hinder gemeld') : m.answer.headline;
}

/**
 * What a screen reader hears after the user changes the question (ui/announce.ts): the subject,
 * the mode, the moment and the card headline — "A27, voor auto's, morgen: Rijbaan dicht bij
 * Gorinchem." Built from the same model as the card, so the spoken answer is never lighter
 * than the one on screen; the stale-data moment is spoken too.
 */
export function answerAnnouncement(m: AnswerCardModel): string {
  const raw = m.bridge ?? m.road ?? m.subject ?? 'dit gebied';
  const subject = raw.charAt(0).toUpperCase() + raw.slice(1);
  return `${subject}, ${MODE_LABEL[m.mode]}, ${whenText(m)}: ${cardHeadline(m).replace(/[.\s]+$/, '')}.`;
}

/** "× Alle wegen" / "× Alle plaatsen": leaves road or place mode (the caller wires `[data-answer-exit]`). */
function exitButton(m: AnswerCardModel): string {
  const action = esc(m.exitAction ?? 'Alle wegen tonen');
  return `<button type="button" class="btn btn--secondary answer__exit" data-answer-exit aria-label="${action}" title="${action}">${ICONS.x}<span class="answer__exit-text">${esc(m.exitLabel ?? 'Alle wegen')}</span></button>`;
}

/** "Tot za 3 okt 10:00" as its own line under the headline (vooruit-4); '' without a phrase. */
function timeLine(a: Answer): string {
  const phrase = a.timePhrase ?? '';
  if (!phrase) return '';
  return `<p class="answer__time">${ICONS.clock}<span>${esc(phrase.charAt(0).toUpperCase() + phrase.slice(1))}</span></p>`;
}

/**
 * "en nog 10 wegen in de lijst ↓" when closures have no line of their own, else "18 meldingen in
 * de lijst ↓" when the card cannot name them all (overzicht-9): three lines while fourteen spots
 * are closed read as "only here". The closures are counted as the headline counts them, the same
 * with and without the detail (data/closed-places.ts). The other number is that of the meldingen the
 * answer weighed — on the map the "18 meldingen op de A2" right under the card, on a road page
 * its "Nu actief" count. It used to be the distinct lines left out ("+ nog 12 plekken"), and
 * those depend on how much detail a view has: the road page tells "Sint Joost–Urmond" from
 * "Urmond–Het Vonderen" where the map has "Bij Born" twice, so the two said 12 and 15 for the
 * same meldingen (review 2026-10-16). No "Alle": a page list also holds "Gepland", and with the
 * relevance switch off the map list shows the meldingen for other traffic too.
 * On the map the link uses the panel's skip-link handling (data-skip, ui/panel-layout.ts); on a
 * road or place page it is a plain jump.
 */
function moreLine(m: AnswerCardModel): string {
  const total = m.answer.items?.length ?? 0;
  const left = m.answer.closedLeft ?? 0;
  if (left === 0 && total <= MAX_SPECIFICS) return '';
  const noun = m.answer.closedUnit === 'weg' ? (left === 1 ? 'weg' : 'wegen') : left === 1 ? 'plek' : 'plekken';
  const what = left > 0 ? `en nog ${left} ${noun}` : `${total} meldingen`;
  const href = m.exit === false ? '#entity-list' : '#list-heading';
  return `<p class="answer__more"><a href="${href}"${m.exit === false ? '' : ' data-skip'}>${what} in de lijst <span aria-hidden="true">↓</span></a></p>`;
}

export function renderAnswerCard(m: AnswerCardModel): string {
  const level = levelOf(m.answer);
  const meta = VERDICT_META[level];
  const headline = cardHeadline(m);
  const specifics = m.answer.specifics.map((s) => `<li>${esc(s)}</li>`).join('');
  const question = esc(questionText(m, m.mode, m.questionWhen ?? ''));
  const kicker = m.questionWhen !== undefined ? 'answer__kicker answer__kicker--when' : 'answer__kicker';
  return `<section class="answer answer--${level}" style="--vpill-color: var(${meta.color})" aria-labelledby="answer-q answer-title">
      <div class="answer__top">
        ${m.road ? roadBadge(m.road, m.roadType ?? null, { size: 'xl' }) : ''}
        <div class="answer__q">
          <p class="${kicker}" id="answer-q">${question} <span class="answer__mode">${esc(modeLine(m))}</span></p>
        </div>
        ${m.exit === false ? '' : exitButton(m)}
      </div>
      <h2 class="answer__headline" id="answer-title" tabindex="-1">${esc(headline)}</h2>
      ${timeLine(m.answer)}
      ${m.answer.subline ? `<p class="answer__sub">${esc(m.answer.subline)}</p>` : ''}
      ${specifics ? `<ul class="answer__specifics">${specifics}</ul>` : ''}
      ${moreLine(m)}
      ${m.pageHref ? `<a class="btn btn--secondary answer__page" href="${esc(m.pageHref)}">${esc(m.pageLabel ?? 'Per dag bekijken →')}</a>` : ''}
      ${unnamedLine(m)}
      ${horizonLine(m.answer)}
      ${m.backToNow ? `<button type="button" class="btn btn--secondary answer__now" data-answer-now>${ICONS.clock}<span>Terug naar nu</span></button>` : ''}
      ${hiddenLine(m)}
    </section>`;
}

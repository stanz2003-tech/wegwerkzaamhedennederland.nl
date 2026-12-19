/**
 * The answer card at the top of the panel in road mode ("Can I get through on the M25?"): road
 * badge, the chosen moment, one big verdict line, at most three specifics and a prominent
 * "× All roads" that leaves road mode. Also used as the headline of /road/<slug>/, and in place
 * mode on the map ("Can I get through Otley?", "× All places", a link to the place page).
 */
import { BEYOND_HORIZON_HEADLINE, MAX_SPECIFICS, NOTHING_LISTED_HEADLINE, horizonDateLabel, type Answer } from '../data/answer';
import type { RoadType } from '../data/types';
import { VERDICT_META, modeNoun, type VehicleMode, type VerdictLevel } from '../data/verdict';
import { roadBadge } from './badge';
import { HIDDEN_WORD } from './copy';
import { esc } from './format';
import { ICONS } from './icons';
import { questionText } from './when-words';

export interface AnswerCardModel {
  /** Road number for road mode / road pages; omit for an area or place page. */
  road?: string | null;
  roadType?: RoadType | null;
  /** Question subject when there is no road: "Leeds", "Otley". */
  subject?: string;
  /** "now" / "today" / "Sat 20 Sep 14:00" */
  whenLabel: string;
  /**
   * The moment as part of the question, in the display font: "Saturday 3 October at 08:00",
   * "this weekend (Fri 20:00 to Mon 06:00)", "now" (ui/when-words.ts). Without it the card keeps
   * the kicker "Can I get through on the M25?" with the moment in the small grey line under it.
   */
  questionWhen?: string;
  /** Show "Back to now" (`data-answer-now`; the caller wires it) — set when the moment is not now. */
  backToNow?: boolean;
  mode: VehicleMode;
  answer: Answer;
  /** Total items of the entity in the current data (all moments), for the "Nothing listed" wording. */
  total: number;
  /** Omit the exit button (entity page headline). */
  exit?: boolean;
  /** Visible text of the exit button: "All roads" (default), "All places" in place mode. */
  exitLabel?: string;
  /** What the exit does, as its accessible name: "Show all roads" (default). */
  exitAction?: string;
  /**
   * Set while the data is older than it should be ("20:17" / "Wed 23 Sep 21:31"): an answer for
   * "now" then names the moment it really describes, so it cannot pass for the current situation.
   */
  dataAsOf?: string;
  /**
   * The page that answers the same question per day: "Look ahead day by day on the M25 →" to
   * /road/m25/, "Otley day by day →" to /place/otley/. Only set when that page exists
   * (data/entity-pages.ts), so the link is never a 404.
   */
  pageHref?: string;
  pageLabel?: string;
  /**
   * False where the page already says it under its own relevance switch (the map panel): the
   * same hidden items counted in two sentences read as twice as many. Default true.
   */
  hiddenNote?: boolean;
}

/** The headline of a card for a subject with nothing listed at all (never "clear" or "open"). */
export const CARD_NOTHING_LISTED = 'Nothing listed';
const NOW_WORD = 'now';

/** "for drivers", "for lorries", "for cyclists". */
function modeLabel(mode: VehicleMode): string {
  return `for ${modeNoun(mode)}`;
}

function levelOf(a: Answer): VerdictLevel {
  return a.level ?? 'geen';
}

/**
 * Past the listings horizon a non-empty answer is true for what IS published, but more work for
 * that date may still be announced. Without this line "Closed in one direction near Swanley" for
 * a date seven weeks out read exactly as sure as today's answer. The empty case already says
 * BEYOND_HORIZON_HEADLINE with its own note.
 */
function horizonLine(a: Answer): string {
  if (!a.beyondHorizon || a.horizonMs === null || a.headline === BEYOND_HORIZON_HEADLINE) return '';
  return `<p class="answer__horizon">${ICONS.info}<span>Note: works after ${esc(horizonDateLabel(a.horizonMs))} have not been published yet. This answer covers only what is known now; more may be closed.</span></p>`;
}

/** "now", or "now (data as of 20:17)" while the data is stale. */
function whenText(m: AnswerCardModel): string {
  return m.dataAsOf && m.whenLabel === NOW_WORD ? `${NOW_WORD} (data as of ${m.dataAsOf})` : m.whenLabel;
}

function modeLine(m: AnswerCardModel): string {
  const mode = modeLabel(m.mode);
  if (m.questionWhen !== undefined) return m.dataAsOf && m.questionWhen === NOW_WORD ? `${mode} · data as of ${m.dataAsOf}` : mode;
  return `${mode} · ${whenText(m)}`;
}

/**
 * The headline the card shows. `level === null` means the selection was empty within the data we
 * have; `'onbekend'` with an empty selection means the question was about a date the dataset does
 * not reach yet. The second must not borrow the reassuring wording of the first.
 */
export function cardHeadline(m: Pick<AnswerCardModel, 'answer' | 'total'>): string {
  return m.answer.level === null ? (m.total === 0 ? CARD_NOTHING_LISTED : NOTHING_LISTED_HEADLINE) : m.answer.headline;
}

/**
 * What a screen reader hears after the user changes the question (ui/announce.ts): the subject,
 * the mode, the moment and the card headline — "M25, for drivers, tomorrow: Closed in one
 * direction near Swanley." Built from the same model as the card, so the spoken answer is never
 * lighter than the one on screen; the stale-data moment is spoken too.
 */
export function answerAnnouncement(m: AnswerCardModel): string {
  const raw = m.road ?? m.subject ?? 'this area';
  const subject = raw.charAt(0).toUpperCase() + raw.slice(1);
  return `${subject}, ${modeLabel(m.mode)}, ${whenText(m)}: ${cardHeadline(m).replace(/[.\s]+$/, '')}.`;
}

/** "× All roads" / "× All places": leaves road or place mode (the caller wires `[data-answer-exit]`). */
function exitButton(m: AnswerCardModel): string {
  const action = esc(m.exitAction ?? 'Show all roads');
  return `<button type="button" class="btn btn--secondary answer__exit" data-answer-exit aria-label="${action}" title="${action}">${ICONS.x}<span class="answer__exit-text">${esc(m.exitLabel ?? 'All roads')}</span></button>`;
}

/** "Until Sat 3 Oct 10:00" as its own line under the headline; '' without a phrase. */
function timeLine(a: Answer): string {
  const phrase = a.timePhrase ?? '';
  if (!phrase) return '';
  return `<p class="answer__time">${ICONS.clock}<span>${esc(phrase.charAt(0).toUpperCase() + phrase.slice(1))}</span></p>`;
}

/**
 * "18 notices in the list ↓" when the card cannot name them all: three lines while fourteen
 * spots are closed read as "only here". The number is that of the notices the answer weighed —
 * on the map the count right under the card, on a road page its "Active now" count. Not the
 * distinct lines left out: those depend on how much detail a view has (the road page tells two
 * stretches apart where the map has "Near Dartford" twice), so map and page disagreed for the
 * same notices. No "All": a page list also holds "Planned", and with the relevance switch off
 * the map list shows the notices for other traffic too.
 * On the map the link uses the panel's skip-link handling (data-skip, ui/panel-layout.ts); on a
 * road or place page it is a plain jump.
 */
function moreLine(m: AnswerCardModel): string {
  const total = m.answer.items?.length ?? 0;
  if (total <= MAX_SPECIFICS) return '';
  const href = m.exit === false ? '#entity-list' : '#list-heading';
  return `<p class="answer__more"><a href="${href}"${m.exit === false ? '' : ' data-skip'}>${total} notices in the list <span aria-hidden="true">↓</span></a></p>`;
}

/** "1 notice doesn't concern drivers and is hidden." / "3 notices don't concern drivers and are hidden." */
export function hiddenSentence(n: number, mode: VehicleMode): string {
  return n === 1
    ? `1 notice doesn't concern ${modeNoun(mode)} and is ${HIDDEN_WORD}.`
    : `${n} notices don't concern ${modeNoun(mode)} and are ${HIDDEN_WORD}.`;
}

export function renderAnswerCard(m: AnswerCardModel): string {
  const level = levelOf(m.answer);
  const meta = VERDICT_META[level];
  const headline = cardHeadline(m);
  const specifics = m.answer.specifics.map((s) => `<li>${esc(s)}</li>`).join('');
  const hidden = m.hiddenNote === false ? 0 : m.answer.hidden.length;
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
      ${m.pageHref ? `<a class="btn btn--secondary answer__page" href="${esc(m.pageHref)}">${esc(m.pageLabel ?? 'View day by day →')}</a>` : ''}
      ${horizonLine(m.answer)}
      ${m.backToNow ? `<button type="button" class="btn btn--secondary answer__now" data-answer-now>${ICONS.clock}<span>Back to now</span></button>` : ''}
      ${hidden > 0 ? `<p class="answer__hidden">${esc(hiddenSentence(hidden, m.mode))}</p>` : ''}
    </section>`;
}

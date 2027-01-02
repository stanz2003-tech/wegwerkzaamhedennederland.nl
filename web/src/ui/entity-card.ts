/**
 * The answer card of a road, place, street or bridge page, for the build (ui/entity-snapshot.ts)
 * and the page script (ui/forecast-block.ts): one model, so the card in the HTML and the live one
 * that replaces it say the same and are as tall.
 */
import type { Answer, AnswerSubject } from '../data/answer';
import type { RoadType } from '../data/types';
import type { VehicleMode } from '../data/verdict';
import type { AnswerCardModel } from './answer-card';

export interface EntityCardInput {
  subject: AnswerSubject;
  roadType?: RoadType | null | undefined;
  /** A bridge, tunnel or street with its article, for the question of the card. */
  bridge?: string | undefined;
  mode: VehicleMode;
  answer: Answer;
  /** All meldingen of the page, for the "niets gemeld" wording. */
  total: number;
  /** The question is about now, not about a picked day or moment. */
  isNow: boolean;
  whenLabel: string;
  questionWhen: string;
  /** "20:17" while the data is not live (AnswerCardModel.dataAsOf). */
  dataAsOf?: string | undefined;
}

export function entityCard(input: EntityCardInput): AnswerCardModel {
  const { subject, isNow } = input;
  return {
    road: subject.kind === 'road' ? subject.name : null,
    roadType: input.roadType ?? null,
    subject: subject.kind === 'gemeente' ? `de gemeente ${subject.name}` : subject.name,
    ...(input.bridge ? { bridge: input.bridge } : {}),
    whenLabel: input.whenLabel,
    questionWhen: input.questionWhen,
    backToNow: !isNow,
    mode: input.mode,
    answer: input.answer,
    total: input.total,
    exit: false,
    // For now the list has a fold with their number ("Geldt niet voor auto's"); a day's list has not.
    hiddenNote: !isNow,
    ...(input.dataAsOf ? { dataAsOf: input.dataAsOf } : {}),
  };
}

/**
 * Entry script for /street/<place>/<street>/ (template `templates/street.html`), the page of one
 * street closed for 14 days or longer (scripts/lib/street-pages.mjs says which streets get one).
 *
 * Loads `gemeenten/<area>.json` of the street's area and keeps the notices that lie on the street
 * and name it (data/street.ts, the same rule the build used), then answers "Is Wyle Cop closed?"
 * with the building blocks of a place page (pages/entity-page.ts). There is no fallback on the
 * index: its rows carry no street. When the closure has ended the page says so and points to the
 * page of the place.
 */
import '../styles/base.css';
import '../styles/chrome.css';
import '../styles/components.css';
import '../styles/answer-card.css';
import '../styles/entity-list.css';
import '../styles/pages.css';
import '../styles/answer-bar.css';

import { horizonMs } from '../data/horizon';
import { onStreet } from '../data/street';
import { readUrlState } from '../data/url-state';
import { renderEntityNotice, renderEntitySkeleton } from '../ui/entity-list';
import { releaseForecastSlot } from '../ui/forecast-slot';
import { DATA_NOTICE, bodyAttr, bootPage, dataAsOfLabel, showListNotice, stampUpdated, startEntityList } from '../ui/page-boot';
import { updateQuestionBlock } from '../ui/question-block';
import { streetQuestions } from '../ui/road-questions';
import { loadEntitySource, pagePoint, runEntityPage } from './entity-page';

const STREET_ZOOM = 15;

const street = bodyAttr('street');
const named = bodyAttr('streetNamed') ?? street;
const place = bodyAttr('placeName');
const areaSlug = bodyAttr('areaSlug');

const listEl = document.getElementById('entity-list');
const forecastEl = document.getElementById('entity-forecast');
startEntityList(listEl, (el) => renderEntitySkeleton(el, 2));

const boot = bootPage();

async function main(): Promise<void> {
  const meta = await boot.meta;
  stampUpdated(meta);
  const dataAsOf = dataAsOfLabel(meta);

  if (!street || !named || !place || !areaSlug) {
    showListNotice(listEl, DATA_NOTICE, renderEntityNotice);
    return;
  }

  const source = await loadEntitySource('gemeente', areaSlug, onStreet(street, place));
  if (!source) {
    showListNotice(listEl, DATA_NOTICE, renderEntityNotice);
    return;
  }

  updateQuestionBlock((now) => streetQuestions(source.items, street, named, now, horizonMs()), meta);

  const point = pagePoint();
  await runEntityPage({
    subject: { kind: 'street', name: street },
    url: readUrlState(),
    source,
    view: point ? { center: point, zoom: STREET_ZOOM } : {},
    listEl,
    forecastEl,
    ...(dataAsOf ? { dataAsOf } : {}),
  });
}

// Whatever happened, the reserved forecast slot must not stay a skeleton.
boot.adsAfter(main().finally(() => releaseForecastSlot(forecastEl)));

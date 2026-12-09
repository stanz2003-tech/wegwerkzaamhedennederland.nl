/**
 * Entry script for /straat/<straat>-<plaats>/ (template `web/templates/street.html`), the page of
 * one closed street (since 2026-12-04; scripts/lib/street-pages.mjs says which streets get one).
 *
 * Loads `gemeenten/<slug>.json` of the street's gemeente and keeps the meldingen that lie on the
 * street and name it (data/street.ts, the same rule the build used), then answers "Kan ik over de
 * Nedereindseweg in Utrecht?" with the building blocks of a place page (pages/entity-page.ts).
 * There is no fallback on the index: its rows carry no street. When the closure has ended the
 * page says so and points to the page of the place.
 */
import '../styles/base.css';
import '../styles/chrome.css';
import '../styles/components.css';
import '../styles/answer-card.css';
import '../styles/entity-list.css';
import '../styles/pages.css';
import '../styles/answer-bar.css';

import { parseCoord } from '../data/entity';
import { PAGE_LAT_RANGE, PAGE_LON_RANGE } from '../data/region';
import { horizonMs } from '../data/horizon';
import { onStreet } from '../data/street';
import { readUrlState } from '../data/url-state';
import { renderEntityNotice, renderEntitySkeleton } from '../ui/entity-list';
import { releaseForecastSlot } from '../ui/forecast-slot';
import { bodyAttr, bootPage, dataAsOfLabel, showListNotice, stampUpdated, startEntityList } from '../ui/page-boot';
import { updateQuestionBlock } from '../ui/question-block';
import { streetQuestions } from '../ui/road-questions';
import { loadEntitySource, runEntityPage } from './entity-page';

const DATA_NOTICE = 'De actuele meldingen konden niet worden geladen. Probeer het later nog eens of bekijk de kaart.';
const STREET_ZOOM = 15;

const street = bodyAttr('street');
const named = bodyAttr('streetNamed') ?? street;
const place = bodyAttr('placeName');
const gemeenteSlug = bodyAttr('gemeenteSlug');

const listEl = document.getElementById('entity-list');
const forecastEl = document.getElementById('entity-forecast');
startEntityList(listEl, (el) => renderEntitySkeleton(el, 2));

const boot = bootPage();

async function main(): Promise<void> {
  const meta = await boot.meta;
  stampUpdated(meta);
  const dataAsOf = dataAsOfLabel(meta);

  if (!street || !named || !place || !gemeenteSlug) {
    showListNotice(listEl, DATA_NOTICE, renderEntityNotice);
    return;
  }

  const source = await loadEntitySource('gemeente', gemeenteSlug, onStreet(street, place));
  if (!source) {
    showListNotice(listEl, DATA_NOTICE, renderEntityNotice);
    return;
  }

  updateQuestionBlock((now) => streetQuestions(source.items, street, named, now, horizonMs()), meta);

  const lon = parseCoord(bodyAttr('lon'), ...PAGE_LON_RANGE);
  const lat = parseCoord(bodyAttr('lat'), ...PAGE_LAT_RANGE);
  const view = lon !== null && lat !== null ? { center: [lon, lat] as [number, number], zoom: STREET_ZOOM } : {};

  await runEntityPage({
    subject: { kind: 'straat', name: street },
    // The card asks about the street the way it asks about a bridge: "Kan ik nu over <straat> in <plaats>?"
    bridge: `${named} in ${place}`,
    url: readUrlState(),
    source,
    view,
    listEl,
    forecastEl,
    ...(dataAsOf ? { dataAsOf } : {}),
  });
}

// Whatever happened, the reserved forecast slot must not stay a skeleton.
boot.adsAfter(main().finally(() => releaseForecastSlot(forecastEl)));

/**
 * The embeddable map of one gemeente: /kaartje/?gemeente=<slug>, made for an iframe on a gemeente
 * or local site. Only the map, a footer line and the label of what you point at; every click opens
 * our gemeente page in a new tab. No ads and no consent dialog (this entry never imports ui/ads),
 * noindex. Design: docs/superpowers/specs/2026-12-21-gemeente-kaartje-design.md.
 */
import '../styles/tokens.css';
import '../styles/fonts.css';
import '../styles/kaartje.css';
import site from '../../site.config.json';
import { sanitizeEntityItems } from '../data/entity-file';
import { DataLoadError, fetchJson, isEntityFile, loadMeta } from '../data/load';
import { placeBbox } from '../data/place-view';
import type { EntityFile, Meta } from '../data/types';
import { DATA_FILES } from '../data/types';
import type { EntityMap } from '../map/entity-map';
import { sendEmbedPing } from '../ui/embed-bar';
import { embedPing, readFrame } from '../ui/frame';
import { prefersReducedMotion } from '../ui/theme';
import { SITE_ORIGIN, countNow, footerText, labelFor, meldingHref, slugFromQuery, updatedLabel, widgetItems, type WidgetFeature } from './model';
import { attachTooltip } from './tooltip';

/** Gemeente sites stay open on office screens: fetch fresh data this often. */
const REFRESH_MS = 10 * 60_000;

const mapEl = document.getElementById('kj-map') as HTMLElement;
const msgEl = document.getElementById('kj-msg') as HTMLElement;
const tipEl = document.getElementById('kj-tip') as HTMLElement;
const listEl = document.getElementById('kj-list') as HTMLElement;
const countEl = document.getElementById('kj-count') as HTMLElement;
const sourceEl = document.getElementById('kj-source') as HTMLAnchorElement;

function showMessage(text: string): void {
  mapEl.hidden = true;
  msgEl.hidden = false;
  msgEl.textContent = text;
}

/** Opens a link in a new tab from a user gesture, so the gemeente page stays where it is. */
function openInNewTab(href: string): void {
  const a = document.createElement('a');
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener';
  a.click();
}

async function loadFile(slug: string): Promise<EntityFile | null> {
  try {
    const file = await fetchJson(DATA_FILES.gemeente(slug), isEntityFile);
    return { ...file, items: sanitizeEntityItems(file) };
  } catch (err) {
    if (err instanceof DataLoadError && err.status === 404) return null;
    throw err;
  }
}

/**
 * When the data was last checked. Not the `generated` of the gemeente file: that one is only
 * uploaded again when something in it changes, so it can be days old while the data is current.
 */
async function loadCheckedAt(): Promise<Meta | null> {
  try {
    return await loadMeta();
  } catch (err) {
    console.warn('[wegwerk] kaartje zonder tijd:', err instanceof Error ? err.message : String(err));
    return null;
  }
}

/** Keyboard and screen-reader route to every melding: the map itself cannot be tabbed through. */
function renderList(slug: string, features: readonly WidgetFeature[], now: number): void {
  const items = features.map((f) => {
    const label = labelFor(f, now);
    const a = document.createElement('a');
    a.href = meldingHref(slug, f.properties.id);
    a.target = '_blank';
    a.rel = 'noopener';
    a.textContent = label.when ? `${label.head} (${label.when})` : label.head;
    return a;
  });
  listEl.replaceChildren(...items);
}

function renderFooter(features: readonly WidgetFeature[], meta: Meta | null): void {
  countEl.textContent = footerText(countNow(features), updatedLabel(meta?.generated, Date.now()));
}

function render(slug: string, file: EntityFile, map: EntityMap | null): WidgetFeature[] {
  const now = Date.now();
  const features = widgetItems(file.items, now);
  map?.setItems(features);
  renderList(slug, features, now);
  return features;
}

async function main(): Promise<void> {
  const slug = slugFromQuery(window.location.search);
  if (!slug) {
    showMessage('Geen gemeente gekozen. Gebruik /kaartje/?gemeente=naam-van-de-gemeente.');
    return;
  }
  sourceEl.href = `${SITE_ORIGIN}/gemeente/${slug}/`;
  const ping = embedPing(readFrame(window), `/kaartje/${slug}/`);
  if (ping) sendEmbedPing(ping);

  const checkedAt = loadCheckedAt();
  const file = await loadFile(slug);
  if (!file) {
    showMessage('Deze gemeente kennen we niet. Kijk op wegwerkzaamhedennederland.nl.');
    return;
  }
  document.title = `Wegwerkzaamheden ${file.key} · kaartje`;
  sourceEl.textContent = `Alle wegwerkzaamheden in ${file.key} · Wegwerkzaamheden Nederland`;

  let features = render(slug, file, null);
  let meta: Meta | null = null;
  renderFooter(features, meta);
  // The time follows when it is there; the map does not wait for it.
  void checkedAt.then((first) => {
    meta ??= first;
    renderFooter(features, meta);
  });
  // Frame every melding the gemeente has, as its page does: the gemeente, not only today's corner.
  const bbox = placeBbox(file.items.map((it) => it.f));
  const theme = new URLSearchParams(window.location.search).get('thema') === 'donker' ? 'dark' : 'light';
  await import('maplibre-gl/dist/maplibre-gl.css');
  const byId = (): Map<string, WidgetFeature> => new Map(features.map((f) => [f.properties.id, f]));
  let index = byId();
  let map: EntityMap | null = null;
  // Started before the map: without WebGL2 the keyboard list and the count still stay current.
  setInterval(() => {
    void Promise.all([loadFile(slug), loadCheckedAt()])
      .then(([next, nextMeta]) => {
        if (!next) return;
        features = render(slug, next, map);
        index = byId();
        meta = nextMeta ?? meta;
      })
      .catch((err: unknown) => console.warn('[wegwerk] kaartje niet ververst:', err instanceof Error ? err.message : String(err)))
      // Also after a failure: a time from yesterday then gets its day.
      .finally(() => renderFooter(features, meta));
  }, REFRESH_MS);

  const { mountEntityMap } = await import('../map/entity-map');
  map = await mountEntityMap(mapEl, features, bbox ? { bbox } : {}, {
    theme,
    attribution: site.attribution,
    reducedMotion: prefersReducedMotion(),
    followTheme: false,
  });
  if (!map) return;
  attachTooltip(map.map, tipEl, {
    label: (id) => {
      const f = index.get(id);
      return f ? labelFor(f, Date.now()) : null;
    },
    open: (id) => openInNewTab(meldingHref(slug, id)),
  });
}

main().catch((err: unknown) => {
  console.warn('[wegwerk] kaartje niet geladen:', err instanceof Error ? err.message : String(err));
  showMessage('De kaart kon niet laden. Kijk op wegwerkzaamhedennederland.nl.');
  // An office screen may show this all day: try again later instead of staying broken.
  setTimeout(() => window.location.reload(), REFRESH_MS);
});

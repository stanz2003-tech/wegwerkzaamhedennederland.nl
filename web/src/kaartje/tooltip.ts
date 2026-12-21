/**
 * Pointer behaviour of the embeddable map: hovering a melding shows its label, a click or a tap
 * opens it on our site, and holding a finger on it (a phone has no hover) only shows the label
 * (Stan, 21 Dec 2026: one tap goes through, a long press explains).
 */
import type { Map as MlMap, PointLike } from 'maplibre-gl';
import { LAYERS } from '../map/layers';
import type { WidgetLabel } from './model';

/** A held finger counts as a long press after this long (the platform's own value is ~500 ms). */
export const LONG_PRESS_MS = 500;
/** How far (px) a finger may wander before the press counts as a pan instead. */
const PRESS_SLOP_PX = 10;
const TIP_OFFSET_PX = 14;
/** A click this soon after a long press ended still belongs to that press. */
const AFTER_PRESS_MS = 700;
/** A double click or double tap opens the melding once, not in two tabs. */
const OPEN_GUARD_MS = 400;

export interface TooltipOptions {
  label(id: string): WidgetLabel | null;
  open(id: string): void;
}

export function renderTip(tip: HTMLElement, label: WidgetLabel, hint: string): void {
  tip.replaceChildren();
  const head = document.createElement('strong');
  head.textContent = label.head;
  tip.append(head);
  if (label.when) {
    const when = document.createElement('span');
    when.textContent = label.when;
    tip.append(when);
  }
  const more = document.createElement('em');
  more.textContent = hint;
  tip.append(more);
}

export function attachTooltip(map: MlMap, tip: HTMLElement, opts: TooltipOptions): void {
  const canvas = map.getCanvas();
  const idAt = (point: PointLike): string | null => {
    const layers = [LAYERS.points, LAYERS.hit].filter((l) => map.getLayer(l));
    if (layers.length === 0) return null;
    const id = map.queryRenderedFeatures(point, { layers })[0]?.properties?.id;
    return typeof id === 'string' ? id : null;
  };

  const place = (x: number, y: number): void => {
    const box = map.getContainer().getBoundingClientRect();
    const w = tip.offsetWidth;
    const h = tip.offsetHeight;
    // Keep the label inside the frame: flip left / up near the right and bottom edges.
    const left = x + TIP_OFFSET_PX + w > box.width ? Math.max(4, x - TIP_OFFSET_PX - w) : x + TIP_OFFSET_PX;
    const top = y + TIP_OFFSET_PX + h > box.height ? Math.max(4, y - TIP_OFFSET_PX - h) : y + TIP_OFFSET_PX;
    tip.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  };
  const show = (id: string, x: number, y: number, hint: string): boolean => {
    const label = opts.label(id);
    if (!label) return false;
    renderTip(tip, label, hint);
    tip.hidden = false;
    place(x, y);
    return true;
  };
  const hide = (): void => {
    tip.hidden = true;
  };

  map.on('mousemove', (e) => {
    const id = idAt(e.point);
    canvas.style.cursor = id ? 'pointer' : '';
    if (id) show(id, e.point.x, e.point.y, 'Klik voor meer informatie');
    else hide();
  });
  canvas.addEventListener('mouseleave', hide);

  // A long press shows the label and swallows the click MapLibre may still send afterwards.
  let pressTimer: ReturnType<typeof setTimeout> | null = null;
  let pressStart: { x: number; y: number } | null = null;
  let swallowClick = false;
  const cancelPress = (): void => {
    if (pressTimer) clearTimeout(pressTimer);
    pressTimer = null;
  };
  map.on('touchstart', (e) => {
    cancelPress();
    swallowClick = false;
    if (e.points.length !== 1) return;
    const p = e.point;
    pressStart = { x: p.x, y: p.y };
    pressTimer = setTimeout(() => {
      const id = idAt(p);
      if (id && show(id, p.x, p.y, 'Tik om verder te lezen')) swallowClick = true;
    }, LONG_PRESS_MS);
  });
  map.on('touchmove', (e) => {
    if (pressStart && Math.hypot(e.point.x - pressStart.x, e.point.y - pressStart.y) > PRESS_SLOP_PX) cancelPress();
  });
  map.on('touchend', () => {
    cancelPress();
    // Most browsers send no click after a long press; don't let the flag eat a later real click.
    if (swallowClick) setTimeout(() => (swallowClick = false), AFTER_PRESS_MS);
  });
  map.on('touchcancel', cancelPress);
  // The browser's own long-press menu would cover the label.
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  let lastOpen = 0;
  map.on('click', (e) => {
    if (swallowClick) {
      swallowClick = false;
      return;
    }
    const id = idAt(e.point);
    if (!id) {
      hide();
      return;
    }
    const at = Date.now();
    if (at - lastOpen < OPEN_GUARD_MS) return;
    lastOpen = at;
    opts.open(id);
  });
  map.on('movestart', hide);
}

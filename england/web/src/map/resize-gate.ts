/**
 * Keeps a resize of the map from cutting off a pinch.
 *
 * MapLibre's `map.resize()` calls `stop()` whenever no camera animation runs, and that resets
 * every gesture handler: a pinch in progress ends on the spot and the rest of the finger movement
 * is ignored. On a phone the page asked for a resize far more often than the map changed size (a
 * window `resize` event, a snap of the sheet, Google's anchor ad arriving or folding), so a pinch
 * sometimes stopped halfway. The gate resizes only when the container really has another size,
 * and while fingers are on the map it waits until the last one is lifted.
 */

export interface ResizeGateEnv {
  /** The container's size now, in CSS px, as MapLibre measures it. */
  size(): readonly [number, number];
  /** Resizes the map to the container. */
  resize(): void;
}

export interface ResizeGate {
  /** The container may have changed size: resize now, or once the gesture is over. */
  request(): void;
  /** The number of fingers on the map, from every touchstart, touchend and touchcancel. */
  touches(count: number): void;
}

export function createResizeGate(env: ResizeGateEnv): ResizeGate {
  let [width, height] = env.size();
  let fingers = 0;
  let pending = false;

  const flush = (): void => {
    pending = false;
    const [w, h] = env.size();
    if (w === width && h === height) return;
    width = w;
    height = h;
    env.resize();
  };

  return {
    request() {
      if (fingers > 0) pending = true;
      else flush();
    },
    touches(count) {
      fingers = count;
      if (fingers === 0 && pending) flush();
    },
  };
}

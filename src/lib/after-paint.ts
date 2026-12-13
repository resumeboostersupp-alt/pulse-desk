// "Run this once the browser has painted what is on screen now", without depending on a paint ever happening.
//
// The page shell (components/desk.tsx) draws a page's title and sections first and its heavy body on the next task
// after that paint. It used requestAnimationFrame alone. A tab that is not in front never gets an animation frame, so
// a page opened in a background tab, or read by a crawler that does not front its tab, stayed on "Loading…" for ever
// (found 2026-12-12). Here a plain timer runs beside the frame request and whichever comes first wins: a visible tab
// still waits for its paint (a frame comes within about 16 ms), a hidden one gets its content when the timer fires.
// Pure, with the clock passed in, tested in after-paint.test.ts.

/** How long to wait for a frame before going ahead without one. */
export const PAINT_FALLBACK_MS = 120;

export type PaintClock = {
  requestAnimationFrame?: (cb: () => void) => number;
  cancelAnimationFrame?: (id: number) => void;
  setTimeout: (cb: () => void, ms: number) => unknown;
  clearTimeout: (id: never) => void;
};

/** Calls `run` once: after the next paint, or after `fallbackMs` when no frame comes. Returns a cancel function. */
export function afterPaint(run: () => void, clock: PaintClock = globalThis as unknown as PaintClock, fallbackMs = PAINT_FALLBACK_MS): () => void {
  let done = false;
  let afterFrame: unknown;
  const once = () => {
    if (done) return;
    done = true;
    run();
  };
  const frame = typeof clock.requestAnimationFrame === "function"
    ? clock.requestAnimationFrame(() => {
        // A task after the frame, so the paint itself is not held up by the heavy render.
        afterFrame = clock.setTimeout(once, 0);
      })
    : null;
  const fallback = clock.setTimeout(once, fallbackMs);
  return () => {
    done = true;
    if (frame != null && typeof clock.cancelAnimationFrame === "function") clock.cancelAnimationFrame(frame);
    clock.clearTimeout(fallback as never);
    if (afterFrame !== undefined) clock.clearTimeout(afterFrame as never);
  };
}

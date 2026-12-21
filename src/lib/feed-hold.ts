// tabs22: the desk's start-up feeds for OTHER tabs answer while the open page is still drawing. Each answer re-rendered
// the whole desk at React's default priority, and React's retry of a part that has shown its "Loading…" placeholder runs
// at a lower priority that never expires, so a steady run of answers kept the open page's own parts from mounting until
// the queue was empty (live check 50713420589: Options' cards asked for their data at 6.0-6.2 s, a stock page's name
// settled at 7.3 s). A hold lets those reads run as before and draws their answers together, once, when it is released.
// Pure apart from the timer, which is passed in for tests.

export type FeedHold = {
  /** From now on, reads passed to wrap() are held until release(). */
  start: () => void;
  /** Draws everything held now; later reads pass straight through. Safe to call more than once. */
  release: () => void;
  /** The read, or (while holding) a promise that settles the same way once the hold is released. */
  wrap: <T>(read: Promise<T>) => Promise<T>;
  /** The last read wrap() held, settled and never failing, once; null when none was held since the last call. */
  takeHeld: () => Promise<void> | null;
  holding: () => boolean;
};

type Timers = { setTimeout: (fn: () => void, ms: number) => unknown; clearTimeout: (id: never) => void };

/** At the latest, a hold lets go after `maxMs` (a queue that never ends must not hide answers for good). */
export function feedHold(maxMs: number, timers: Timers = globalThis as unknown as Timers): FeedHold {
  let holding = false;
  let released = false;
  let open: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    open = resolve;
  });
  let timer: unknown = null;
  let last: Promise<void> | null = null;
  const release = () => {
    if (released) return;
    released = true;
    holding = false;
    if (timer != null) timers.clearTimeout(timer as never);
    open();
  };
  return {
    start: () => {
      if (released || holding) return;
      holding = true;
      timer = timers.setTimeout(release, maxMs);
    },
    release,
    wrap: <T,>(read: Promise<T>): Promise<T> => {
      if (!holding) return read;
      last = read.then(() => undefined, () => undefined);
      return read.then(
        (v) => gate.then(() => v),
        (e: unknown) => gate.then(() => Promise.reject(e)),
      );
    },
    takeHeld: () => {
      const p = last;
      last = null;
      return p;
    },
    holding: () => holding,
  };
}

/** How long a hold may last: past the open page's usual settle (2-4 s) with room for a slow runner, well under a feed's 45 s deadline. */
export const FEED_HOLD_MS = 12_000;

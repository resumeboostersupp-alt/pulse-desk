// A read that never answers must not leave a section saying "Reading…" for good (clientwatch, owner 2026-12-14: the
// Today page stuck on "Reading…"). withDeadline races a promise against a timer: past the deadline it rejects with a
// DeadlineError, whose message is a plain sentence a section can show ("… did not answer in 25 s"), and the
// section's own catch draws its honest message. The read itself is not cancelled (a server function cannot be), so a
// late answer is simply dropped by the caller's `live` flag as before. Pure; tested in deadline.test.ts.

/** How long a Today section waits for its read before saying it did not answer. Store-only reads answer in < 3 s. */
export const SECTION_DEADLINE_MS = 25_000;
/** The price board, which every other start-up feed waits behind: past this, the feeds start without it. */
export const BOARD_DEADLINE_MS = 30_000;
/** One start-up feed in the desk's queue: past this, its lane moves on and the feed is marked failed. */
export const FEED_DEADLINE_MS = 45_000;

export class DeadlineError extends Error {
  readonly ms: number;
  constructor(what: string, ms: number) {
    super(`${what} did not answer in ${Math.round(ms / 1000)} s`);
    this.name = "DeadlineError";
    this.ms = ms;
  }
}

export function isDeadlineError(e: unknown): e is DeadlineError {
  return e instanceof DeadlineError || (!!e && typeof e === "object" && (e as { name?: unknown }).name === "DeadlineError");
}

type Timers = { set: (fn: () => void, ms: number) => unknown; clear: (id: unknown) => void };
const realTimers: Timers = { set: (fn, ms) => setTimeout(fn, ms), clear: (id) => clearTimeout(id as ReturnType<typeof setTimeout>) };

/** The promise's own outcome if it settles within `ms`, else a DeadlineError naming `what`. */
export function withDeadline<T>(promise: Promise<T>, ms: number, what: string, timers: Timers = realTimers): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let done = false;
    const id = timers.set(() => {
      if (done) return;
      done = true;
      reject(new DeadlineError(what, ms));
    }, ms);
    promise.then(
      (v) => {
        if (done) return;
        done = true;
        timers.clear(id);
        resolve(v);
      },
      (e) => {
        if (done) return;
        done = true;
        timers.clear(id);
        reject(e);
      },
    );
  });
}

/** The sentence a section shows for a failed read: the deadline's own words, else the fallback. */
export function failedWords(e: unknown, fallback: string): string {
  return isDeadlineError(e) ? (e as Error).message : fallback;
}

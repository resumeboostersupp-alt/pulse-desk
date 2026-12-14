// A time budget for a read the page waits on (dataaudit5 D3: the currency page sat on "Loading history…" past the live
// check's 15 s in two runs of 12-14, the last load of each, while the same page on the phone loaded in 4.5 s: one slow
// answer, not a broken page). Pure: tested in dataaudit5.test.ts.
//
// The read starts once; if it has not answered after `askAgainMs`, a second read starts beside it (the first is kept)
// and the first good answer wins. Past `totalMs` the wait ends with an error that says so, so the page shows a plain
// message and a way to ask again instead of loading for ever.

export class BudgetExceeded extends Error {
  readonly totalMs: number;
  readonly tries: number;
  constructor(totalMs: number, tries: number) {
    super(`did not arrive within ${Math.round(totalMs / 1000)} seconds (asked ${tries === 1 ? "once" : `${tries} times`})`);
    this.name = "BudgetExceeded";
    this.totalMs = totalMs;
    this.tries = tries;
  }
}

export function withTimeBudget<T>(read: () => Promise<T>, opts: { askAgainMs: number; totalMs: number; maxTries?: number; /** dataaudit8 H0: an answer that lands after the budget ran out is handed here (once). */ onLate?: (v: T) => void }, timers: { set: (f: () => void, ms: number) => unknown; clear: (h: unknown) => void } = { set: (f, ms) => setTimeout(f, ms), clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) }): Promise<T> {
  const maxTries = Math.max(1, opts.maxTries ?? 2);
  return new Promise<T>((resolve, reject) => {
    let done = false;
    let tries = 0;
    let failed = 0;
    let lastError: unknown = null;
    let lateTaken = false;
    const handles: unknown[] = [];
    const finish = (fn: () => void) => {
      if (done) return;
      done = true;
      for (const h of handles) timers.clear(h);
      fn();
    };
    const start = () => {
      if (done || tries >= maxTries) return;
      tries++;
      read().then(
        (v) => {
          if (done) {
            if (!lateTaken && opts.onLate) {
              lateTaken = true;
              opts.onLate(v);
            }
            return;
          }
          finish(() => resolve(v));
        },
        (e) => {
          failed++;
          lastError = e;
          // Every read started has failed: a further try starts now if one is left, else the error is the answer.
          if (failed === tries) {
            if (tries < maxTries) start();
            else finish(() => reject(lastError));
          }
        },
      );
    };
    start();
    handles.push(timers.set(start, opts.askAgainMs));
    handles.push(timers.set(() => finish(() => reject(new BudgetExceeded(opts.totalMs, tries))), opts.totalMs));
  });
}

/**
 * The live check's 15 s runs from navigation, not from when the page asks for its history (12-14 live check 49262789768:
 * the currency page still on "Loading history…" at 15 s with a 14 s budget started after hydration). On the page's first
 * read the budget is what is left of `totalMs` since navigation, never below `floorMs`; later reads (another market
 * picked) get the whole budget. Pure: tested in dataaudit5.test.ts.
 */
export function budgetLeft(totalMs: number, sinceNavMs: number | null, floorMs = 4_000): number {
  if (sinceNavMs == null || !Number.isFinite(sinceNavMs) || sinceNavMs <= 0) return totalMs;
  return Math.max(floorMs, Math.min(totalMs, totalMs - sinceNavMs));
}

/**
 * dataaudit8 H0 (live checks 49278990828, 49284715820, 49293105938, 49296639324): the currency page still said
 * "Loading history…" at 15 s in four runs, clearing 15.1-15.6 s after navigation, about 1-1.6 s after the 14 s deadline
 * fired: a 1 s margin was too thin for a page that draws 13,000 words on a loaded runner (the deadline's timer and the
 * redraw both wait behind that work). The first read of a visit now ends by 11 s from navigation (floor 3 s for a late
 * hydration); a later read gets the whole 11 s. A market asked again while its deadline is still ahead (the read
 * effect ran again) keeps that deadline, so a second start never buys a fresh budget. Returns the ms left to wait;
 * `held` maps a market id to its deadline on the navigation clock (performance.now()). Pure: tested in dataaudit8.test.ts.
 */
export const HISTORY_BUDGET_MS = 11_000;
export const HISTORY_FLOOR_MS = 3_000;
export function historyDeadline(held: Map<string, number>, id: string, nowMs: number): number {
  const had = held.get(id);
  if (had != null && had > nowMs) return had - nowMs;
  const first = held.size === 0;
  const deadline = first ? Math.max(nowMs + HISTORY_FLOOR_MS, HISTORY_BUDGET_MS) : nowMs + HISTORY_BUDGET_MS;
  held.set(id, deadline);
  return deadline - nowMs;
}

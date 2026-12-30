// For tests of what an open record says BEFORE its registered judge date. Past that date the site rightly answers
// something else ("too few to tell", "did not pass"), so such a test must not run on a later clock: the calendar walk
// (scripts/clock-ahead.mjs) reached 2027-11-25 and nine of them failed there with nothing wrong in the site.
//
// While the clock is before `day` nothing changes, so the walk still tries every nearer date on the real thing. From
// `day` on, the clock is moved back by whole days to `HELD`, keeping the time of day and still running. Call it right
// after the imports, before the first Date.now(). Test files only.
export const HELD = "2026-12-30";
const DAY = 86_400_000;

export function holdClockBefore(day: string): void {
  const Real = globalThis.Date;
  if (Real.now() < Real.parse(`${day}T00:00:00Z`)) return;
  const back = Math.floor(Real.now() / DAY) * DAY - Real.parse(`${HELD}T00:00:00Z`);
  class Held extends Real {
    constructor(...args: unknown[]) {
      if (args.length === 0) super(Real.now() - back);
      else super(...(args as [number]));
    }
    static now(): number {
      return Real.now() - back;
    }
    static [Symbol.hasInstance](x: unknown): boolean {
      return x instanceof Real;
    }
  }
  globalThis.Date = new Proxy(Held, { apply: () => new Real(Real.now() - back).toString() }) as unknown as DateConstructor;
}

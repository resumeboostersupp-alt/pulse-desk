// The time-bomb guard's clock (ops1, 2026-12-19): loaded with `NODE_OPTIONS="--import <this file>"`, it moves the
// wall clock CLOCK_AHEAD_DAYS (default 120) days ahead for everything in the process: Date.now(), new Date() with no
// argument, and Date() called as a function. A date built from a value (new Date(ms), new Date("2026-12-14"),
// Date.parse, Date.UTC) is unchanged, so fixed test dates stay fixed and only "what time is it" moves. Time zones are
// untouched: the shift is a whole number of milliseconds on the UTC clock. PGlite's now() reads the same clock, so a
// row written with SQL now() and a check against Date.now() stay consistent.
//
// CI runs the full suite a second time under this clock (.github/workflows/ci.yml, job "clock-ahead"): a test that
// passes today but depends on today's date fails there long before the real calendar gets to it.
const days = Number(process.env.CLOCK_AHEAD_DAYS || 120);
if (!Number.isFinite(days)) throw new Error("CLOCK_AHEAD_DAYS must be a number of days");
const SHIFT = Math.round(days * 86_400_000);
const Real = globalThis.Date;
const realNow = Real.now.bind(Real);

class Shifted extends Real {
  constructor(...args) {
    if (args.length === 0) super(realNow() + SHIFT);
    else super(...args);
  }
  static now() {
    return realNow() + SHIFT;
  }
  // A date made before this file ran, or by code holding the real constructor, is still a Date.
  static [Symbol.hasInstance](x) {
    return x instanceof Real;
  }
}

globalThis.Date = new Proxy(Shifted, {
  // Date() without `new` returns the current time as a string.
  apply: () => new Real(realNow() + SHIFT).toString(),
});
globalThis.__clockAheadDays = days;

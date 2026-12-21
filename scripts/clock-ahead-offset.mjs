// cicd1: the time-bomb guard's offset (CI job "clock-ahead"). A whole number of days ahead keeps the time of day, so a
// test that fails only at some hours (sources5's CourtListener read rotated with the clock's 2-hour read index and
// failed on main at 22:50 UTC on 2026-12-20) passed every clock-ahead run until the wall clock got there. The nightly
// run now also moves the time of day: 120 days plus (3 x day number mod 8) eighths of a day, so eight nights at 04:17
// UTC test the clock at 04, 13, 22, 07, 16, 01, 10 and 19 o'clock. The upkeep's catch-up of a dropped nightly start (a
// hand start on main with no offset given) counts as the nightly run. Pushes and pull requests keep exactly 120 days
// (their verdict must not depend on the hour they ran). A hand start may name any offset (input clock_days).
//   node scripts/clock-ahead-offset.mjs   prints CLOCK_AHEAD_DAYS=<days> for $GITHUB_ENV
import { fileURLToPath } from "node:url";

export const BASE_DAYS = 120;

/** The offset in days for an event, a hand-given value and a time (ms). */
export function clockAheadDays(event, given, nowMs, ref = "main") {
  const g = String(given ?? "").trim();
  if (g) {
    const n = Number(g);
    if (!Number.isFinite(n) || n < 0 || n > 3650) throw new Error(`clock_days must be a number of days from 0 to 3650, not ${g}`);
    return n;
  }
  const nightly = event === "schedule" || (event === "workflow_dispatch" && ref === "main");
  if (!nightly) return BASE_DAYS;
  const day = Math.floor(nowMs / 86_400_000);
  return BASE_DAYS + ((day * 3) % 8) / 8;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  console.log(`CLOCK_AHEAD_DAYS=${clockAheadDays(process.env.GITHUB_EVENT_NAME, process.env.CLOCK_DAYS_INPUT, Date.now(), process.env.GITHUB_REF_NAME)}`);
}

// tests2 (the audit of all tests, round 2): what the pages say about earnings weeks, counted over every listed report.
// The registered test counted a report only when trading that day was at least 1.5 times usual, which is known only
// afterwards; its own file also holds the count with no such condition ("ungated"), and that is the one shown. The
// verdict is the registered one. Pure; every figure is the results file's own.
import { catalystRangeResults as r } from "../catalyst-range-results.ts";

const p = (x: number) => (x * 100).toFixed(1);
export const EARNINGS_WEEKS = { weeks: r.ungated.n, held: r.ungated.cov80!, other: r.coverage.clean.cov80!, gapPoints: r.ungated.gapPoints! } as const;
export const EARNINGS_WHY = `Before 2026-12-29 this said ${p(r.coverage.event.cov80!)}% and ${r.gap.points!.toFixed(1)} points: it counted a report only when trading that day was 1.5 times usual, which nobody can know beforehand.`;
const names = Object.keys(r.medianMoveByName).length;
export const EARNINGS_HEADLINE = `In ${EARNINGS_WEEKS.weeks.toLocaleString("en-US")} earnings weeks of ${names} large US stocks (${r.weeks.from.slice(0, 4)}-${r.weeks.to.slice(0, 4)}), counting every listed report, the 80% weekly range held ${p(EARNINGS_WEEKS.held)}% of the time against ${p(EARNINGS_WEEKS.other)}% in weeks without one, a gap of ${EARNINGS_WEEKS.gapPoints.toFixed(1)} points. Passed in part: earnings weeks break the range more often, but the widening that was tried did not repair it.`;

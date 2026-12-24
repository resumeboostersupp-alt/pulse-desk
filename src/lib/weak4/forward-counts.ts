// weak4 W3: counts of the four price-free forward challengers' rows (weak3's two, weak4's four), for the dry route
// /api/bets14?mode=challengers&dry=1. Counts only: rows, due days, how many are graded and how many are past due. No
// hit, outcome or Brier is read, so nothing here can peek at a result before its judge date (2027-02-15; gas and rain 2027-06-30). Pure.
import { weak4ChallengerParams } from "./challengers-params.ts";

export type CountRow = { made_at: string; due_at: string; graded: boolean; group: string | null; ours: number | null; oursObs?: number | null; oursInj?: number | null; oursGas?: number | null; oursRain?: number | null; oursRain2?: number | null; rainDaysLeft?: number | null; oursNws?: number | null; oursNwsWhy?: string | null; nwsV?: string | null };
export type Cell = { rows: number; dueDays: number; graded: number; pastDue: number; firstMade: string | null; lastMade: string | null };
export type ChallengerCounts = Record<"weak3Weather" | "weak3Props" | "weak4Weather" | "weak4Props" | "weak4PropsChanged" | "weak4Gas" | "weak4Rain" | "weak7Rain" | "weak7RainEarly" | "models1Weather", Cell> & {
  /** models2: Weather rows written by a build carrying wx-nws-v1 (they name nwsV) where it was silent, by its stated reason. */
  models1WeatherSilent: { rows: number; why: Record<string, number> };
  at: string;
  note: string;
};

/** weak3's forward rows start here (src/lib/weak3/challengers-params.ts forwardFrom). */
export const WEAK3_FORWARD_FROM = "2026-12-24T06:00Z";

function cell(rows: CountRow[], now: number): Cell {
  const made = rows.map((r) => r.made_at).sort();
  return {
    rows: rows.length,
    dueDays: new Set(rows.map((r) => r.due_at.slice(0, 10))).size,
    graded: rows.filter((r) => r.graded).length,
    pastDue: rows.filter((r) => !r.graded && Date.parse(r.due_at) < now).length,
    firstMade: made[0] ?? null,
    lastMade: made.at(-1) ?? null,
  };
}

function silent(rows: CountRow[]): { rows: number; why: Record<string, number> } {
  const why: Record<string, number> = {};
  for (const r of rows) why[r.oursNwsWhy ?? "no reason stored"] = (why[r.oursNwsWhy ?? "no reason stored"] ?? 0) + 1;
  return { rows: rows.length, why };
}

export function challengerCounts(rows: CountRow[], now: number): ChallengerCounts {
  const from3 = Date.parse(WEAK3_FORWARD_FROM);
  const w3 = rows.filter((r) => Date.parse(r.made_at) >= from3 && r.ours != null);
  const diff = weak4ChallengerParams.props.minDiff;
  return {
    at: new Date(now).toISOString(),
    weak3Weather: cell(w3.filter((r) => r.group === "Weather"), now),
    weak3Props: cell(w3.filter((r) => r.group === "Props"), now),
    weak4Weather: cell(rows.filter((r) => r.group === "Weather" && r.oursObs != null), now),
    weak4Props: cell(rows.filter((r) => r.group === "Props" && r.oursInj != null), now),
    weak4PropsChanged: cell(rows.filter((r) => r.group === "Props" && r.oursInj != null && r.ours != null && Math.abs(r.oursInj - r.ours) >= diff), now),
    weak4Gas: cell(rows.filter((r) => r.group === "Economy" && r.oursGas != null), now),
    weak4Rain: cell(rows.filter((r) => r.group === "Climate" && r.oursRain != null), now),
    // weak7: rain-month-v2 (register 2026-12-24-weak7-rain-month-normals-forward); its judged cell is the rows with more
    // than 7 days of the month left, where v1 is silent.
    weak7Rain: cell(rows.filter((r) => r.group === "Climate" && r.oursRain2 != null), now),
    weak7RainEarly: cell(rows.filter((r) => r.group === "Climate" && r.oursRain2 != null && r.rainDaysLeft != null && r.rainDaysLeft > 7), now),
    // models1: wx-nws-v1 (register 2026-12-24-models1-weather-nws-blend-forward), judged 2027-02-15.
    models1Weather: cell(rows.filter((r) => r.group === "Weather" && r.oursNws != null), now),
    models1WeatherSilent: silent(rows.filter((r) => r.group === "Weather" && r.nwsV != null && r.oursNws == null)),
    note: "Counts only (rows, due days, graded, past due); no outcome is read. Weather and Props judged once on 2027-02-15, gas and rain on 2027-06-30.",
  };
}

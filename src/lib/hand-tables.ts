// Hand-kept tables with a date on them (jobs1, 2026-12-20; pipeline12: their tests no longer fail on the calendar,
// FRED fills BLS dates past the table and network rows date themselves). Two tests used to fail when a table needed re-reading
// (the clock-ahead job lists them as reminders, scripts/clock-ahead-run.mjs REMINDERS): left alone they would turn
// main's CI red on that day with no warning. Each is a /api/health item instead, well before the day:
//   amber from WARN_DAYS before the test would fail, red from RED_DAYS before (one GitHub issue to the owner), with
//   what to re-read and where. Pure.
//
//   bls      src/lib/catalysts.ts BLS_TABLE: CPI, jobs and PPI release dates. The test wants 60 days ahead of each
//            kind. www.bls.gov is refused from the site (refused-hosts.ts), so the table is extended by a person from
//            BLS's published schedule (docs/OWNER-RUNBOOK.md, "Hand-kept tables").
//   network  src/lib/coin-catalysts.ts NETWORK_UPGRADES, re-read by a person from each row's cited source; the test
//            wants TABLE_CHECKED within 60 days.
import { BLS_TABLE } from "./catalysts.ts";
import { TABLE_CHECKED } from "./coin-catalysts.ts";

export const WARN_DAYS = 45;
export const RED_DAYS = 14;
/** The horizon the BLS test wants covered, and the age the network test allows (their own numbers). */
export const BLS_AHEAD_DAYS = 60;
export const NETWORK_MAX_AGE_DAYS = 60;

const DAY = 86_400_000;
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T12:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / DAY);

/** `after`: what happens on `failsOn` (default: its test turns CI red). */
export type HandTable = { id: string; label: string; failsOn: string; todo: string; after?: string };
export type HandTableItem = { id: string; level: "green" | "amber" | "red"; text: string; todo: string; failsOn: string };

/** The day each table's test first fails on the real calendar. */
export function handTables(): HandTable[] {
  const kinds = ["cpi", "jobs", "ppi"] as const;
  const ends = kinds.map((k) => BLS_TABLE.filter((r) => r.kind === k).map((r) => r.date).sort().at(-1) ?? "1970-01-01").sort();
  return [
    { id: "bls", label: "the BLS release dates (CPI, jobs, PPI)", failsOn: addDays(ends[0], -BLS_AHEAD_DAYS + 1), todo: `Extend BLS_TABLE in src/lib/catalysts.ts from BLS's published release schedule (it ends ${ends[0]} for the first kind to run out); www.bls.gov is refused from the site, so a person copies the dates. docs/OWNER-RUNBOOK.md, "Hand-kept tables".`, after: "past the table the CPI, jobs and PPI dates rest on FRED's stored copy alone (feed:bls-dates-fred)" },
    { id: "network", label: "the coin network upgrade table", failsOn: addDays(TABLE_CHECKED, NETWORK_MAX_AGE_DAYS + 1), todo: `Re-read each row of NETWORK_UPGRADES in src/lib/coin-catalysts.ts from its cited source and set TABLE_CHECKED (last ${TABLE_CHECKED}). docs/OWNER-RUNBOOK.md, "Hand-kept tables".`, after: "its rows say \"not re-checked\" and read as estimated" },
  ];
}

export function handTableItems(today: string, tables: HandTable[] = handTables()): HandTableItem[] {
  return tables.map((t) => {
    const left = daysBetween(today, t.failsOn);
    const level = left <= RED_DAYS ? "red" : left <= WARN_DAYS ? "amber" : "green";
    const when = left > 0 ? `in ${left} day${left === 1 ? "" : "s"} (${t.failsOn})` : `since ${t.failsOn}`;
    return { id: t.id, level, failsOn: t.failsOn, todo: t.todo, text: `${t.label[0].toUpperCase()}${t.label.slice(1)} need${left > 0 ? "s" : "ed"} re-reading: ${t.after ?? "its test turns CI red"} ${when}.` };
  });
}

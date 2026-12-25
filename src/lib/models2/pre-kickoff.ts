// models2 (register 2026-12-25-models2-injury-report-pre-kickoff-read, owner YES 2026-12-25): when the NFL desk's core
// loader makes its one extra read of the injury report on a game day, and what changed between the two reports.
// Pure, so the node test runs it.
import type { Injury } from "../nfl-data.ts";

const MIN = 60_000;
/** The read is due when the day's first unplayed kickoff is more than 90 and at most 125 minutes ahead. */
export const PRE_KICKOFF_FROM_MS = 90 * MIN;
export const PRE_KICKOFF_TO_MS = 125 * MIN;

const nyDay = (ms: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));

/**
 * The kickoff (ms) the pre-kickoff read is for, or null when none is due: the first unplayed kickoff of the New York day
 * of the soonest unplayed game, when it is 90 to 125 minutes ahead and the last pre-kickoff read is older than its span.
 */
export function preKickoffDue(matchups: Array<{ kickoff: number | null; played?: boolean }>, now: number, lastPreAt: number | null): number | null {
  const kicks = matchups
    .filter((m) => !m.played)
    .map((m) => m.kickoff)
    .filter((k): k is number => k != null && Number.isFinite(k) && k > now)
    .sort((a, b) => a - b);
  if (!kicks.length) return null;
  const day = nyDay(kicks[0]);
  // The day's first kickoff: an earlier kickoff of the same New York day already passed means the day's read is behind us.
  const first = matchups
    .map((m) => m.kickoff)
    .filter((k): k is number => k != null && Number.isFinite(k) && nyDay(k) === day)
    .sort((a, b) => a - b)[0];
  if (first == null || first <= now) return null;
  const ahead = first - now;
  if (ahead <= PRE_KICKOFF_FROM_MS || ahead > PRE_KICKOFF_TO_MS) return null;
  if (lastPreAt != null && lastPreAt > first - PRE_KICKOFF_TO_MS) return null;
  return first;
}

const keyOf = (r: Injury) => `${r.team}|${r.id || r.name}`;

/** How many players' report or practice status differs between two reports (latest week of each team), both ways. */
export function reportChanges(before: Injury[] | undefined, after: Injury[]): number {
  const a = new Map((before ?? []).map((r) => [keyOf(r), `${r.week}|${r.status}|${r.practice}`]));
  const b = new Map(after.map((r) => [keyOf(r), `${r.week}|${r.status}|${r.practice}`]));
  let n = 0;
  for (const [k, v] of b) if (a.get(k) !== v) n++;
  for (const k of a.keys()) if (!b.has(k)) n++;
  return n;
}

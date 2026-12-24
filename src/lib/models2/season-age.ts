// models2 (brief item 3, models1 W4): the Props season record's age guard. From 2026-12-01 to 12-20 the player histories
// stayed at week 12 while three weeks were played, and neither the Props card nor its ledger rows said so (models1
// measured the cost at 0.0026 Brier). Now the board counts the finished games the record lacks, with the same rule as
// the daily health item (nfl-season-health.ts: a game the schedule finished more than two days ago), and the card and
// each Props row carry it. Pure.
import { NFL_SEASON_LAG_MS, type NflSeasonFacts } from "../nfl-season-health.ts";

export type SeasonBehind = { missing: number; oldestKickoff: string | null; days: number | null };

/** Finished games past the lag that the season record lacks; null when the schedule was not there to compare with. */
export function seasonBehind(facts: Pick<NflSeasonFacts, "missing" | "schedule">, now: number): SeasonBehind | null {
  if (!facts.schedule) return null;
  const late = facts.missing.filter((m) => now - m.kickoff > NFL_SEASON_LAG_MS);
  const oldest = late[0]?.kickoff ?? null;
  return { missing: late.length, oldestKickoff: oldest == null ? null : new Date(oldest).toISOString(), days: oldest == null ? null : Math.floor((now - oldest) / 86400_000) };
}

/** The card's line, or null when nothing is missing. */
export function seasonBehindText(b: SeasonBehind | null | undefined, throughWeek: number): string | null {
  if (!b || b.missing <= 0) return null;
  return `The player histories behind these chances run through week ${throughWeek} and lack ${b.missing} finished game${b.missing === 1 ? "" : "s"}${b.days != null ? `, the oldest from ${b.days} days ago` : ""}, so our chances here miss those games.`;
}

// bp9 item 4: the practice status of nflverse's injury report, kept as read (migration 0359, nfl_practice_status).
// Store only: written by the NFL injury step from the report copy the site already holds, once per new read; no
// request, no page, no chance. bp8 found that the final practice word splits how often a Questionable skill player sits
// (full 0.21, limited 0.38, did not practise 0.57 in 2024-25); the stored copy kept only the latest report, so what
// was known at each write was lost a few hours later. A later registered version may read this table.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import type { Injury } from "../nfl-data.ts";
import { playerKeyOf, practiceOf, statusOf } from "../nfl-injury.ts";

export type PracticeRow = { week: number; team: string; player_key: string; name: string; pos: string; practice: string; status: string };

/** The report's rows with a practice word or a game status, one per player and week (the last listed wins). Pure. */
export function practiceRows(report: readonly Injury[]): PracticeRow[] {
  const out = new Map<string, PracticeRow>();
  for (const x of report) {
    const row = { week: x.week, team: x.team, player_key: playerKeyOf(x), name: x.name, pos: x.pos, practice: practiceOf(x.practice), status: statusOf(x.status) };
    if (!Number.isInteger(row.week) || !row.team || (!row.practice && !row.status)) continue;
    out.set(`${row.week}|${row.team}|${row.player_key}`, row);
  }
  return [...out.values()];
}

/**
 * One read of the report into the table: a player whose words differ from his newest row (or who has none) gets a new
 * row; otherwise his newest row's last_read_at moves. A read no newer than a player's newest row changes nothing for
 * him. Two statements; returns how many rows were added and confirmed.
 */
export async function writePractice(sql: Sql, season: number, report: readonly Injury[], readAt: number): Promise<{ added: number; same: number }> {
  const rows = practiceRows(report);
  if (!rows.length) return { added: 0, same: 0 };
  const args = [JSON.stringify(rows), season, new Date(readAt).toISOString()];
  const incoming = `with i as (select * from jsonb_to_recordset($1::jsonb) as x(week int, team text, player_key text, name text, pos text, practice text, status text)),
    n as (select distinct on (p.week, p.team, p.player_key) p.* from nfl_practice_status p
          where p.season = $2::int and p.week in (select distinct week from i) order by p.week, p.team, p.player_key, p.first_read_at desc)`;
  const same = await sql.query(
    `${incoming} update nfl_practice_status t set last_read_at = $3::timestamptz from n join i using (week, team, player_key)
     where t.season = $2::int and t.week = n.week and t.team = n.team and t.player_key = n.player_key and t.first_read_at = n.first_read_at
       and n.practice = i.practice and n.status = i.status and n.last_read_at < $3::timestamptz returning 1 as ok`, args);
  const added = await sql.query(
    `${incoming} insert into nfl_practice_status (season, week, team, player_key, name, pos, practice, status, first_read_at, last_read_at)
     select $2::int, i.week, i.team, i.player_key, i.name, i.pos, i.practice, i.status, $3::timestamptz, $3::timestamptz
     from i left join n using (week, team, player_key)
     where n.player_key is null or ((n.practice <> i.practice or n.status <> i.status) and n.last_read_at < $3::timestamptz)
     on conflict do nothing returning 1 as ok`, args);
  return { added: added.length, same: same.length };
}

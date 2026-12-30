// algo26: what game-start.ts needs from the database. Store only.
import type { Sql } from "./db.ts";
import { BOOK_SOURCES } from "./game-start.ts";

/** True once a column of a later migration is there; a writer leaves it out until then, so a deploy ahead of its migration still writes. */
export async function hasColumn(sql: Sql, table: string, column: string): Promise<boolean> {
  const rows = (await sql.query(`select 1 as ok from information_schema.columns where table_schema = current_schema() and table_name = $1 and column_name = $2`, [table, column])) as unknown[];
  return rows.length > 0;
}

/** When the newest bookmaker chance on each bet was stored, keyed "venue|id": it shows the game had not started then. */
export async function newestLines(sql: Sql): Promise<Map<string, string>> {
  const rows = (await sql.query(`select venue, id, max(at) as at from outside_marks where source = any($1::text[]) and chance is not null group by venue, id`, [[...BOOK_SOURCES]])) as unknown as Array<{ venue: string; id: string; at: unknown }>;
  return new Map(rows.map((r) => [`${r.venue}|${r.id}`, new Date(r.at as string).toISOString()]));
}

// kpm166: whether migration 0400 has run here. False when it cannot be read, so no other query ever names a table that is not there.
import type { Sql } from "../db.ts";
import { hasColumn } from "../game-start.server.ts";
export const lineTables = (sql: Sql): Promise<boolean> => hasColumn(sql, "game_line_marks", "starts_at").catch(() => false);

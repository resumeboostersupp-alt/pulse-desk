// kpm158: whether migration 0397 has run here. False when it cannot be read, so no other query ever names a table that is not there.
import type { Sql } from "../db.ts";
import { hasColumn } from "../game-start.server.ts";
export const coinTable = (sql: Sql): Promise<boolean> => hasColumn(sql, "coin_chances", "settles_at").catch(() => false);

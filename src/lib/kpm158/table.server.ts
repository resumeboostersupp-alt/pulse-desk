// kpm158: whether migration 0397 has run here. False when it cannot be read, so no other query ever names a table that is not there.
import type { Sql } from "../db.ts";
import { hasColumn } from "../game-start.server.ts";
/** card1: the same for the cards that were written down (bet_shown, migration 0399). */
export const cardTable = (sql: Sql): Promise<boolean> => hasColumn(sql, "bet_shown", "got_at").catch(() => false);
export const coinTable = (sql: Sql): Promise<boolean> => hasColumn(sql, "coin_chances", "settles_at").catch(() => false);

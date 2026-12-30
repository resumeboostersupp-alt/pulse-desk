// algo22: a kept answer as the pages read it. It works nothing out: no answer kept, null.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import { keptLook } from "../algo7/looks.server.ts";
import { algo11Params } from "../algo11/params.ts";
import type { CheapTally } from "./cheap-line.ts";
import { ids } from "./ids.ts";

type Kept = { cell: { rows: number; own?: Record<string, string> }; also?: { read?: Record<string, number | null> } };
export async function keptCheapYes(sql: Sql, venue: string): Promise<NonNullable<CheapTally["kept"]> | null> {
  const k = await keptLook<Kept>(sql, `${algo11Params.keyPrefix}${ids.cheapYes}#${venue}:0`), r = k?.also?.read;
  const [mean, t, priced, asked, cameTrue] = [r?.mean, r?.t, r?.priced, r?.asked, r?.cameTrue];
  return k && mean != null && t != null && priced != null && asked != null && cameTrue != null ? { word: String(k.cell.own?.verdict ?? ""), mean, t, priced, asked, cameTrue, bets: k.cell.rows } : null;
}

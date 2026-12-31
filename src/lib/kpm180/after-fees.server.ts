// kpm180: how many bets each after-fee test has bought on paper, and on how many days. COUNTS OF ROWS ONLY, over the same rows its
// judge takes; no statement names an ending, not even whether one is stored (after-fees.server.test.ts). Asked by card42's step
// while its switch is on, at most every three hours, and kept in its one small value. Store only.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { FORWARD as SCORE } from "../algo29/ids.ts";
import type { Sql } from "../db.ts";
import { hasColumn } from "../game-start.server.ts";
import { VERSION as COIN_VERSION } from "../kpm158/chance.ts";
import { coinTable } from "../kpm158/table.server.ts";
import { RULE as LINE_RULE } from "../kpm166/ids.ts";
import { lineTables } from "../kpm166/table.server.ts";
import { src7Params } from "../src7/params.ts";
import type { FeeCount, FeeId } from "./after-fees.ts";

type Row = { id: FeeId; cases: number; days: number };
/** One row a question: the judge takes a question's first flagged row (algo11/eight.server.ts flags). */
const OWN = `select case when kind = 'crowd' and detail->>'group' = 'Props' then 'fees-props' else 'fees-weather' end as id, count(distinct subject)::int as cases, count(distinct (due_at at time zone 'UTC')::date)::int as days
  from estimates where ((kind = 'crowd' and detail->>'group' in ('Weather', 'Props')) or kind = $1) and made_at < due_at and detail->>'feesSide' is not null and jsonb_typeof(detail->'feesCost') = 'number' group by 1`;
const COINS = `select 'fees-coins' as id, count(side)::int as cases, count(distinct (closes_at at time zone 'UTC')::date) filter (where side is not null)::int as days from coin_chances where version = $1 and not early`;
const LINES = `select 'fees-lines' as id, count(side)::int as cases, count(distinct (starts_at at time zone 'UTC')::date) filter (where side is not null)::int as days from game_line_marks where version = $1 and not early`;
const HOCKEY = `select 'fees-hockey-' || phase as id, count(distinct (venue, id, buy_side))::int as cases, count(distinct split_part(game, '|', 2))::int as days
  from score_chances where league = 'NHL' and not early and split_part(game, '|', 2) <= $1 and buy_side is not null group by phase`;

export async function feeCounts(sql: Sql): Promise<Partial<Record<FeeId, FeeCount>>> {
  const none = { cases: 0, days: 0 }, out: Partial<Record<FeeId, FeeCount>> = { "fees-weather": none, "fees-props": none, "fees-coins": none, "fees-hockey-before": none, "fees-hockey-during": none, "fees-lines": none };
  const [coins, lines, games] = [await coinTable(sql), await lineTables(sql), await hasColumn(sql, "score_chances", "p_pace")];
  const rows: Row[] = [
    ...((await sql.query(OWN, [src7Params.more.kind])) as Row[]),
    ...(coins ? ((await sql.query(COINS, [COIN_VERSION])) as Row[]) : []),
    ...(lines ? ((await sql.query(LINES, [LINE_RULE.version])) as Row[]) : []),
    ...(games ? ((await sql.query(HOCKEY, [SCORE.NHL.through])) as Row[]) : []),
  ];
  for (const r of rows) out[r.id] = { cases: Number(r.cases), days: Number(r.days) };
  return out;
}

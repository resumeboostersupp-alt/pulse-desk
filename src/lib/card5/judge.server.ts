// card5: the judge of 2026-12-31-card5-btc15-after-fees-forward, read by /api/jobs?mode=looks. Once, on 2027-07-08, and only after both
// older tests of the same windows have had their one read. Before that it counts: whether a window has a result, never which.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { OnceEntry } from "../algo11/once.server.ts";
import { algo11Params } from "../algo11/params.ts";
import { keptLook, type Counts } from "../algo7/looks.server.ts";
import { quoteTest } from "../algo21/btc-quote.ts";
import { BTC_ID, BTC_RULE, FORWARD_FROM } from "../chance-record.ts";
import type { Sql } from "../db.ts";
import { alsoOf, cellOf, type Ended, type Side } from "./buys.ts";
import { BUYS_ID, JUDGE, VERSION } from "./ids.ts";
import { buysTable } from "./record.server.ts";

const SCOPE = "b.version = $1 and b.starts_at >= $2::timestamptz and b.ends_at <= $3::timestamptz", ARGS = [VERSION, JUDGE.from, JUDGE.endsBy];
/** The ended windows a later btc15 row lists, for the days of this record. */
const PAST = `estimates l, jsonb_array_elements(case when jsonb_typeof(l.detail->'kxPast') = 'array' then l.detail->'kxPast' else '[]'::jsonb end) x where l.kind = 'btc15' and l.made_at >= $1::timestamptz and x->>'result' in ('yes', 'no')`;

export async function buysCounts(sql: Sql): Promise<Counts> {
  if (!(await buysTable(sql))) return { units: 0, graded: 0, dueDays: 0, note: "its table is not there yet" };
  const rows = (await sql.query(`select b.ticker, to_char(b.starts_at at time zone 'UTC', 'YYYY-MM-DD') as day, b.side is not null as called, b.price is not null as bought from btc15_buys b where ${SCOPE}`, ARGS)) as Array<{ ticker: string; day: string; called: boolean; bought: boolean }>;
  // Joined here and not in the statement: the database cannot tell how many tickers the lists hold and picks a slow way.
  const done = new Set(((await sql.query(`select distinct x->>'ticker' as t from ${PAST} union select id from bet_results where venue = 'kalshi' and id like 'KXBTC15M-%' and yes is not null`, ARGS.slice(1, 2))) as Array<{ t: string }>).map((r) => r.t));
  const bought = rows.filter((r) => r.bought), graded = bought.filter((r) => done.has(r.ticker));
  return { units: bought.length, graded: graded.length, dueDays: new Set(graded.map((r) => r.day)).size, note: `units are buys; ${rows.length} windows written, ${rows.filter((r) => r.called).length} called` };
}
/** Read only by the open look: every call with the exchange's own result, a later row's list first, else the stored result. */
async function endedCalls(sql: Sql): Promise<Ended[]> {
  const rows = (await sql.query(
    `select b.ticker, to_char(b.starts_at at time zone 'UTC', 'YYYY-MM-DD') as day, b.side, case when b.side = 'yes' then b.first_ask else round((1 - b.first_bid)::numeric, 6)::float8 end as first_price, b.price, b.fee, b.line / nullif(b.strike, 0) - 1 as off
       from btc15_buys b where ${SCOPE} and b.side is not null order by b.starts_at`, ARGS)) as Array<Record<string, unknown>>;
  const stored = (await sql.query("select id as t, yes from bet_results where venue = 'kalshi' and id like 'KXBTC15M-%' and yes is not null")) as Array<{ t: string; yes: boolean }>;
  const past = (await sql.query(`select x->>'ticker' as t, x->>'result' = 'yes' as yes, min(l.made_at) as at from ${PAST} group by 1, 2 order by 3 desc`, ARGS.slice(1, 2))) as Array<{ t: string; yes: boolean }>;
  // Written last wins: the stored results, then the rows' lists with the earliest row at the end.
  const said = new Map([...stored, ...past].map((r) => [r.t, r.yes === true] as const)), n = (x: unknown) => (x == null ? null : Number(x));
  return rows.flatMap((r) => { const yes = said.get(String(r.ticker)); return yes == null ? [] : [{ day: String(r.day), side: r.side as Side, firstPrice: Number(r.first_price), price: n(r.price), fee: n(r.fee), yes, off: n(r.off) }]; });
}
/** Why the judge must still wait: a window belongs to the older tests until each has had its read. */
export async function olderFirst(sql: Sql): Promise<string | null> {
  if (!(await keptLook(sql, `${algo11Params.keyPrefix}${quoteTest.registerId}:0`))) return `waits for ${quoteTest.registerId}, which has not been read`;
  const [m] = await sql<{ n: number }>`select count(*)::int as n from estimates where kind = 'btc15' and made_at >= ${FORWARD_FROM[BTC_ID]}::timestamptz and hit is not null`;
  return Number(m.n) < BTC_RULE.readAt ? `waits for ${BTC_ID}, which has not reached its count` : null;
}
export function buysJudge(sql: Sql, _now: number): OnceEntry {
  let kept: Promise<Ended[]> | null = null;
  const rows = () => (kept ??= endedCalls(sql));
  return { id: BUYS_ID, date: JUDGE.on, bar: "register", counts: () => buysCounts(sql), waits: () => olderFirst(sql), cell: async () => cellOf(await rows()), also: async () => alsoOf(await rows()) };
}

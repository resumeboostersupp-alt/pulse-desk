// learn7: the bets mark-fill study's read (register 2026-12-21-learn7-bets-mark-fill-study; bets-mark-fill.ts is the
// pure rule). Read only, on the deployed server, through /api/jobs?bets=mark-fill: the stored quotes of the markets
// that have a stored trade tape, their tapes and their known results. No exchange or other host is asked, nothing is
// written, and nothing here can place an order.
import type { Sql } from "./db.ts";
import { markFillStudy, type MarkFillStudy } from "./bets-mark-fill.ts";
import type { TapeTrade, Tick } from "./bets-strategy.ts";

export async function readMarkFillStudy(sql: Sql, now = Date.now()): Promise<MarkFillStudy & { readAt: string; since: string | null }> {
  const { ticks, trades, results } = await readMarkFillInputs(sql);
  const study = markFillStudy(ticks, trades, results);
  return { ...study, readAt: new Date(now).toISOString(), since: ticks.length ? new Date(ticks[0].at).toISOString().slice(0, 10) : null };
}

/** The study's inputs, read only (also bets11's described-only re-read, bets11-mark-fill.ts). */
export async function readMarkFillInputs(sql: Sql): Promise<{ ticks: Tick[]; trades: TapeTrade[]; results: Map<string, boolean> }> {
  // Only markets with a tape can tell a fill, so their ticks alone are read.
  const tickRows = (await sql.query(
    `select t.venue, t.id, extract(epoch from t.at) * 1000 as at, t.bid, t.ask from bet_ticks t
     where exists (select 1 from bet_trades x where x.venue = t.venue and x.id = t.id) order by t.at`,
  )) as unknown as Array<{ venue: string; id: string; at: number; bid: number | null; ask: number | null }>;
  const ticks: Tick[] = tickRows.map((t) => ({ venue: t.venue, id: t.id, at: Number(t.at), bid: t.bid == null ? null : Number(t.bid), ask: t.ask == null ? null : Number(t.ask) }));
  const tradeRows = (await sql.query(`select venue, id, trade_id, extract(epoch from at) * 1000 as at, yes_price, size, taker_side from bet_trades order by at`)) as unknown as Array<{ venue: string; id: string; trade_id: string; at: number; yes_price: number; size: number; taker_side: string }>;
  const trades: TapeTrade[] = tradeRows.map((t) => ({ venue: t.venue, id: t.id, tradeId: t.trade_id, at: Number(t.at), yesPrice: Number(t.yes_price), size: Number(t.size), takerSide: t.taker_side === "yes" ? "yes" : "no" }));
  const keys = [...new Set(trades.map((t) => `${t.venue}|${t.id}`))].map((k) => [k.slice(0, k.indexOf("|")), k.slice(k.indexOf("|") + 1)]);
  const results = new Map<string, boolean>();
  if (keys.length) {
    const res = (await sql.query(
      `select r.venue, r.id, r.yes from bet_results r join unnest($1::text[], $2::text[]) as k(venue, id) on r.venue = k.venue and r.id = k.id where r.yes is not null`,
      [keys.map((x) => x[0]), keys.map((x) => x[1])],
    )) as unknown as Array<{ venue: string; id: string; yes: boolean }>;
    for (const r of res) results.set(`${r.venue}|${r.id}`, r.yes === true);
  }
  return { ticks, trades, results };
}

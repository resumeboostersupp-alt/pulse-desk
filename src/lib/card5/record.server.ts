// card5 (register 2026-12-31-card5-btc15-after-fees-forward): the live record, behind the collector's btc step. OFF until switched on
// (/api/jobs?mode=btc15-buys-on). It runs after the window's btc15 row is written, so that row is made exactly as before. The first
// price comes out of the answer that row's own write already asked for; one more request goes out only where that price calls for a buy.
// Nothing here reads how a window ended.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Kx } from "../bp4/btc-quote.ts";
import type { Sql } from "../db.ts";
import { hasColumn } from "../game-start.server.ts";
import { buyOf, callOf, feeEach, quoteOf, type Quote } from "./buys.ts";
import { BUYS_ID, JUDGE, RULE, VERSION } from "./ids.ts";

export const SWITCH = "card5-btc15-buys-switch";
/** Loaded late: that file names others by "@/", and the judge, which loads this one, is run where only relative paths are known. */
const readSwitch = async (sql: Sql, key: string) => (await import("../kpm156/reading.server.ts")).readSwitch(sql, key);
const setSwitch = async (sql: Sql, key: string, on: boolean) => (await import("../kpm156/reading.server.ts")).setSwitch(sql, key, on);
export const buysTable = (sql: Sql): Promise<boolean> => hasColumn(sql, "btc15_buys", "pay_up_to").catch(() => false);
export async function setBuys(sql: Sql, on: boolean) {
  if (on && !(await buysTable(sql))) return { ok: false, on: false, note: "migration 0405 has not run" };
  return { ok: true, ...(await setSwitch(sql, SWITCH, on)) };
}
const HOST = "https://api.elections.kalshi.com/trade-api/v2", MIN = 60_000, iso = (t: number) => new Date(t).toISOString();
/** The open window only: a list that ends with it and begins after the one before it, so no ended window is in the answer. */
export function laterPath(settle: string): string {
  const end = Math.floor(Date.parse(settle) / 1000);
  return `/markets?series_ticker=KXBTC15M&min_close_ts=${end - 60}&max_close_ts=${end + 60}&limit=5`;
}
export type Written = { settle: string; pAbove: number; line: number; kx: Kx | null; /** the answer the quote came from */ answer: unknown };
export type Deps = { getJson: (url: string, ms: number) => Promise<unknown>; clock?: () => number; sleep?: (ms: number) => Promise<void> };

/** One window. Returns a few words for the step's note, or null when there is nothing to say. */
export async function recordBuy(sql: Sql, w: Written, d: Deps): Promise<string | null> {
  if (!(await readSwitch(sql, SWITCH)).on || !(await buysTable(sql))) return null;
  const clock = d.clock ?? Date.now, ends = Date.parse(w.settle), starts = ends - RULE.windowSec * 1000, kx = w.kx;
  if (!(starts >= Date.parse(JUDGE.from)) || ends > Date.parse(JUDGE.endsBy)) return null;
  if (!kx || kx.up !== true) return "buy record: no price of the window";
  // The chance must be the one on the window's own row: a second run in one window writes no row and gets none here.
  const [row] = await sql<{ made: string; p: number | null }>`select made_at as made, (detail->>'pAbove')::float8 as p from estimates where kind = 'btc15' and subject = 'BTC-USD' and slot = ${w.settle}`;
  if (!row || Math.abs(Number(row.p) - w.pAbove) > 1e-9) return null;
  const made = new Date(row.made).getTime(), firstAt = Date.parse(kx.at), q = quoteOf(w.answer, kx.ticker);
  const call = Math.abs(firstAt - made) > RULE.firstWithinSec * 1000 ? { side: null, why: "price read too far from our chance" } as const : !q ? { side: null, why: "no bid or no ask" } as const : callOf(w.pAbove, q);
  let later: Quote | null = null, laterAt: number | null = null;
  if (call.side) {
    await (d.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms))))(Math.max(0, firstAt + (RULE.laterFromSec + 1) * 1000 - clock()));
    try {
      const answer = await d.getJson(`${HOST}${laterPath(w.settle)}`, 6000), t = clock();
      if (t < ends) { later = quoteOf(answer, kx.ticker); laterAt = later ? t : null; }
    } catch { /* no later price: the row says so */ }
  }
  const buy = call.side ? buyOf(call, later, laterAt == null ? null : (laterAt - firstAt) / 1000) : null;
  const why = call.side == null ? call.why : buy!.price == null ? (buy as { why: string }).why : null;
  await sql.query(
    `insert into btc15_buys (version, ticker, starts_at, ends_at, made_at, p, line, strike, first_bid, first_ask, first_bid_size, first_ask_size, first_at, side, why, pay_up_to, later_bid, later_ask, later_bid_size, later_ask_size, later_at, price, fee)
     values ($1, $2, $3::timestamptz, $4::timestamptz, $5::timestamptz, $6, $7, $8, $9, $10, $11, $12, $13::timestamptz, $14, $15, $16, $17, $18, $19, $20, $21::timestamptz, $22, $23) on conflict do nothing`,
    [VERSION, kx.ticker, iso(starts), iso(ends), iso(made), w.pAbove, w.line, kx.strike, q?.bid ?? null, q?.ask ?? null, q?.bidSize ?? null, q?.askSize ?? null, iso(firstAt), call.side, why, call.side ? call.payUpTo : null, later?.bid ?? null, later?.ask ?? null, later?.bidSize ?? null, later?.askSize ?? null, laterAt == null ? null : iso(laterAt), buy?.price ?? null, buy && buy.price != null ? buy.fee : null],
  );
  if (clock() > Date.parse(JUDGE.on) + JUDGE.keepDays * 1440 * MIN) await sql.query("delete from btc15_buys where version = $1", [VERSION]);
  return `buy record: ${buy?.price != null ? "bought on paper" : call.side ? "called, not bought" : "not called"}`;
}

/** The row on /api/health, amber at worst. Null while off, before the first window and after the last. */
export async function buysCheck(sql: Sql, now = Date.now()): Promise<{ id: string; ok: boolean; level: "green" | "amber"; ageHours: number | null; limitHours: number; text: string } | null> {
  const s = await readSwitch(sql, SWITCH), limitHours = 3, from = Math.max(Date.parse(JUDGE.from), Date.parse(s.since ?? "") || 0);
  if (!s.on || now < from + limitHours * 60 * MIN || now > Date.parse(JUDGE.endsBy) + limitHours * 60 * MIN) return null;
  const [r] = (await buysTable(sql)) ? ((await sql.query("select max(made_at) as last from btc15_buys where version = $1", [VERSION])) as Array<{ last: string | null }>) : [];
  const age = r?.last ? (now - new Date(r.last).getTime()) / (60 * MIN) : null, ok = age != null && age <= limitHours;
  return { id: "btc15-buys", ok, level: ok ? "green" : "amber", ageHours: age == null ? null : Math.round(age * 10) / 10, limitHours, text: `Bitcoin in 15 minutes, buys on paper: ${age == null ? "no window was ever written down" : `the last window was written down ${age.toFixed(1)} hours ago (limit ${limitHours})`}.` };
}

const spread = "percentile_cont(array[0.1, 0.5, 0.9]) within group (order by", days = 14;
/** Counts only: windows, calls, buys, why not, prices, spreads and sizes. Never how a window ended, and no gain. `before`: also what the older
 *  record and the stored lists can say about the days before the switch. */
export async function buysStatus(sql: Sql, now = Date.now()) {
  const [on, table] = [await readSwitch(sql, SWITCH), await buysTable(sql)];
  const q = async <T,>(text: string, args: unknown[] = []) => (await sql.query(text, args)) as unknown as T[];
  const record = !table ? "migration 0405 has not run" : {
    byDay: await q(`select to_char(starts_at at time zone 'UTC', 'YYYY-MM-DD') as day, count(*)::int as windows, count(side)::int as called, count(price)::int as bought from btc15_buys where version = $1 group by 1 order by 1 desc limit ${days}`, [VERSION]),
    all: (await q(`select count(*)::int as windows, count(side)::int as called, count(price)::int as bought, count(distinct (starts_at at time zone 'UTC')::date) filter (where price is not null)::int as days_with_a_buy, count(*) filter (where side = 'yes')::int as called_yes, max(made_at) as last from btc15_buys where version = $1`, [VERSION]))[0],
    whyNot: await q("select why, count(side) > 0 as called, count(*)::int as windows from btc15_buys where version = $1 and why is not null group by why order by 3 desc", [VERSION]),
    figures: (await q(`select ${spread} first_ask - first_bid) as bid_to_ask, ${spread} first_ask_size) as on_offer_yes, ${spread} first_bid_size) as on_offer_no, ${spread} price) as price_paid, ${spread} fee) as fee, ${spread} extract(epoch from later_at - first_at)) as waited_seconds, ${spread} abs(line / nullif(strike, 0) - 1)) as start_from_target from btc15_buys where version = $1`, [VERSION]))[0],
  };
  // The btc15 rows of the last two weeks: our chance and the stored price. What each later learned about ended windows is not selected.
  const rows = await q<{ day: string; made: string; p: number | null; bid: number | null; ask: number | null; age: number | null }>(
    `select to_char(made_at at time zone 'UTC', 'YYYY-MM-DD') as day, made_at as made, (detail->>'pAbove')::float8 as p, (detail->'kx'->>'bid')::float8 as bid, (detail->'kx'->>'ask')::float8 as ask, abs(extract(epoch from (made_at - (detail->'kx'->>'at')::timestamptz)))::float8 as age
       from estimates where kind = 'btc15' and made_at > $1::timestamptz order by made_at`, [iso(now - days * 1440 * MIN)]);
  const before = new Map<string, { windows: number; priceUnder2MinOld: number; bothSides: number; atMost10CentsApart: number; called: number }>(), wide: number[] = [];
  for (const r of rows) {
    const d = before.get(r.day) ?? { windows: 0, priceUnder2MinOld: 0, bothSides: 0, atMost10CentsApart: 0, called: 0 };
    d.windows++;
    if (r.age != null && r.age <= RULE.firstWithinSec) d.priceUnder2MinOld++;
    if (r.bid != null && r.ask != null) {
      d.bothSides++; wide.push(r.ask - r.bid);
      if (r.ask - r.bid <= RULE.maxSpread + 1e-9) d.atMost10CentsApart++;
      // The number on offer was not stored before this record: taken as enough, so this is the most there can be.
      if (r.p != null && r.age != null && r.age <= RULE.firstWithinSec && callOf(r.p, { bid: r.bid, ask: r.ask, bidSize: RULE.contracts, askSize: RULE.contracts }).side) d.called++;
    }
    before.set(r.day, d);
  }
  wide.sort((a, b) => a - b);
  const at = (f: number) => (wide.length ? Math.round(wide[Math.min(wide.length - 1, Math.floor(wide.length * f))] * 1e4) / 1e4 : null);
  // Other coins: what the stored lists of both exchanges hold now, by name and count.
  const short = await q(
    `select venue, case when venue = 'kalshi' then split_part(id, '-', 1) else regexp_replace(event, '\\s*[-(].*$', '') end as name, count(*)::int as rows, count(*) filter (where bid is not null and ask is not null)::int as with_both_prices, max(closes_at) as last_close, max(seen_at) as last_seen
       from bets where closes_at > $1::timestamptz and ((venue = 'kalshi' and id ~ '^KX[A-Z0-9]+15M-') or event ~* 'up or down') group by 1, 2 order by 3 desc limit 60`, [iso(now - 2 * 1440 * MIN)]);
  return {
    ok: true, register: BUYS_ID, record: on, judgedOn: JUDGE.on, countsFrom: JUDGE.from, needs: { buys: JUDGE.buys, days: JUDGE.days }, written: record,
    olderRecord: { note: "the btc15 rows of the last 14 days; 'called' takes the number on offer as enough", byDay: [...before].map(([day, d]) => ({ day, ...d })).reverse(), bidToAsk: { tenth: at(0.1), middle: at(0.5), ninetieth: at(0.9) } },
    feeAtPrice: [0.05, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 0.95].map((price) => ({ price, feeOnOneOfTen: feeEach(price) })),
    shortQuestionsStored: short, note: "Counts only. How the windows ended is read once, on the registered day.",
  };
}

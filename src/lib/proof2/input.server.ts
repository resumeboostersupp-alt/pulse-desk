// proof2 (register 2027-01-01-proof1-what-happened-to-our-picks): GET /api/jobs?mode=pick-input, the stored rows the count of what
// happened to our picks is made from. Reads only, a page at a time, for the project's own count: no host is asked and no row changed.
//   what=coverage              counts alone: picks by list and how many are old enough; never which way one went
//   what=picks[&after=N]       the picks, and on the first page the listing changes and the stocks that left
//   what=prices&symbols=A,B    the stored rows of up to PAGE.stocks stocks
// No statement here takes a result a judge filled in (input.server.test.ts).
import type { Sql } from "../db.ts";
import { lastClosedSession } from "../nyse-calendar.ts";
import { after, WINDOWS as SESSIONS } from "../proof1/after.ts";
import { readLists } from "../proof1/counts.server.ts";
import { page, PROOF_ID, WINDOWS } from "../proof1/lists.ts";
import { buildInput, FROM, pickRows, tickersOf, type Left, type ListingEvent, type PickRow, type Stock, type WindowRow } from "./input.ts";

export const PAGE = { picks: 2500, stocks: 150 } as const;
const json = <T,>(v: unknown): T => (typeof v === "string" ? JSON.parse(v) : v) as T;
const day10 = (x: unknown) => (x instanceof Date ? x.toISOString() : String(x)).slice(0, 10), dayOr = (x: unknown) => (x == null ? null : day10(x));
const num = (x: unknown) => (x == null ? null : Number(x));

async function readPicks(sql: Sql): Promise<{ rows: PickRow[]; failed: string[] }> {
  const { read, failed } = await readLists(sql);
  const w = (await sql.query(`select subject, split_part(slot, '|', 1) as day, made_at, quoted from estimates where kind = $1 order by slot, subject`, [WINDOWS.kind])) as Array<{ subject: string; day: string; made_at: unknown; quoted: unknown }>;
  return { rows: pickRows(read, w.map((r): WindowRow => ({ symbol: page(r.subject), day: r.day, at: new Date(r.made_at as string).toISOString(), price: num(r.quoted) }))), failed };
}
async function readListings(sql: Sql): Promise<{ events: ListingEvent[]; left: Left[] }> {
  const ev = (await sql.query(`select day::text as day, symbol, event, detail from listing_events where day >= $1::date and event in ('listed', 'delisted', 'ticker-change') order by day, symbol`, [FROM])) as Array<{ day: string; symbol: string; event: string; detail: unknown }>;
  const gone = (await sql.query(`select page_symbol as symbol, left_on::text as left_on, last_day::text as last_day, stopped_on::text as stopped_on, ending from stopped_listings where back_on is null and left_on >= $1::date order by left_on, page_symbol`, [FROM])) as Array<Record<string, unknown>>;
  return {
    events: ev.map((e) => { const d = json<{ from?: string; to?: string; name?: string } | null>(e.detail) ?? {}; return { day: day10(e.day), symbol: e.symbol, event: e.event, ...(d.from ? { from: d.from } : {}), ...(d.to ? { to: d.to } : {}), ...(d.name ? { name: d.name } : {}) }; }),
    left: gone.map((g) => ({ symbol: String(g.symbol), leftOn: day10(g.left_on), lastDay: dayOr(g.last_day), stoppedOn: dayOr(g.stopped_on), why: g.ending && g.ending !== "none" ? String(g.ending) : null })),
  };
}
/** The stored rows of these tickers, each store asked under every spelling it may use. The day a close was read is New York's: a read late in
 * the evening comes before the next morning's split. */
export async function readStocks(sql: Sql, tickers: readonly string[]): Promise<Stock[]> {
  const by = new Map(tickers.map((s): [string, Stock] => [s, { s, eod: [], daily: [], splits: [], payouts: [], found: [] }]));
  const spelled = [...new Set(tickers.flatMap((s) => [s, s.replace(/-/g, "."), s.replace(/-/g, "/")]))], ask = [spelled, FROM];
  const [eod, daily, splits, payouts, found] = (await Promise.all([
    sql.query(`select symbol, day::text as day, open, high, low, close, split_factor as sf, dividend as dv from marketstack_eod where symbol = any($1::text[]) and day >= $2::date order by symbol, day`, ask),
    sql.query(`select symbol, day::text as day, close, to_char(read_at at time zone 'America/New_York', 'YYYY-MM-DD') as read_on from closes_daily where symbol = any($1::text[]) and day >= $2::date order by symbol, day`, ask),
    sql.query(`select symbol, day::text as day, factor from marketstack_splits where symbol = any($1::text[]) and day >= $2::date order by symbol, day`, ask),
    sql.query(`select symbol, ex_day::text as day, amount from marketstack_dividends where symbol = any($1::text[]) and ex_day >= $2::date order by symbol, ex_day`, ask),
    sql.query(`select symbol, effective::text as day, factor from price_adjustments where symbol = any($1::text[]) and effective >= $2::date and kind = 'split' order by symbol, effective`, ask),
  ])) as Array<Array<Record<string, unknown>>>;
  const of = (r: Record<string, unknown>) => by.get(page(String(r.symbol)));
  for (const r of eod) of(r)?.eod.push([day10(r.day), num(r.open), num(r.high), num(r.low), Number(r.close), num(r.sf), num(r.dv)]);
  for (const r of daily) of(r)?.daily.push([day10(r.day), Number(r.close), day10(r.read_on)]);
  for (const r of splits) of(r)?.splits.push([day10(r.day), Number(r.factor)]);
  for (const r of payouts) of(r)?.payouts.push([day10(r.day), Number(r.amount)]);
  for (const r of found) of(r)?.found.push([day10(r.day), 1 / Number(r.factor)]); // kept there as what an old close is multiplied by
  return [...by.values()];
}

/** Picks by list, and how many sessions they have behind them. Worked out by the sums themselves; what a price did is not handed out. */
async function coverage(sql: Sql, now: number) {
  const { rows, failed } = await readPicks(sql), { events, left } = await readListings(sql), tickers = tickersOf(rows, events), stocks: Stock[] = [];
  for (let i = 0; i < tickers.length; i += 500) stocks.push(...(await readStocks(sql, tickers.slice(i, i + 500))));
  const { input, apart, none } = buildInput({ picks: rows, stocks, events, left, lastClosed: lastClosedSession(now) }), { picks, table } = after({ ...input, payouts: [] }); // how old a pick is does not hang on payouts
  return {
    through: input.through, openChecked: input.openChecked, tickers: tickers.length, noPriceAtAll: none.length, closesApart: apart.length, splits: input.splits.length, payouts: input.payouts.length,
    renames: input.renames.length, taken: input.taken.length, ends: input.ends.length, failed,
    lists: Object.entries(table).map(([list, t]) => {
      const mine = picks.filter((p) => p.list === list), live = mine.filter((p) => p.state === "followed");
      return {
        list, picks: mine.length, notBought: t[1].notBought, waiting: t[1].waiting, atOpen: live.filter((p) => p.start!.at === "open").length, atClose: live.filter((p) => p.start!.at === "close").length,
        noCloseOnNewest: live.filter((p) => !p.gone && p.start!.day < input.through && p.newest?.[1] !== input.through).length, left: mine.filter((p) => p.gone).length,
        oldEnough: Object.fromEntries(SESSIONS.map((h) => [h, mine.length - t[h].notBought - t[h].waiting - t[h].tooEarly])),
      };
    }),
  };
}

export type Ask = { what: string | null; after: string | null; symbols: string | null };
export async function pickInput(sql: Sql, q: Ask, now = Date.now()) {
  const head = { ok: true as const, register: PROOF_ID, at: new Date(now).toISOString(), lastClosed: lastClosedSession(now) };
  if (q.what === "coverage") return { ...head, ...(await coverage(sql, now)) };
  if (q.what === "picks") {
    const from = Math.max(0, Math.floor(Number(q.after) || 0)), { rows, failed } = await readPicks(sql), part = rows.slice(from, from + PAGE.picks);
    return { ...head, total: rows.length, next: from + part.length < rows.length ? from + part.length : null, failed, picks: part, ...(from ? {} : await readListings(sql)) };
  }
  if (q.what === "prices") {
    const asked = [...new Set((q.symbols ?? "").split(",").map(page).filter((s) => /^[A-Z0-9][A-Z0-9-]{0,14}$/.test(s)))];
    if (!asked.length || asked.length > PAGE.stocks) return { ok: false as const, note: `name 1 to ${PAGE.stocks} stocks` };
    return { ...head, stocks: await readStocks(sql, asked) };
  }
  return { ok: false as const, note: "what=coverage, picks or prices" };
}

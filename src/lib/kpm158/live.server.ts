// kpm158: the live part of our own coin chance (register 2026-12-30-kpm158-coins-own-chance-forward). A last step of the BUY job
// (bet-verdict-job.server.ts, twice an hour), OFF until switched on (/api/jobs?mode=kpm158-on&what=record). From the site's own
// stored coin prices it works out a chance for every open question both readings take, keeps them in one stored value, and once a
// question, 12 to 15 hours before it settles, writes the chance beside the price. It changes no call.
// Requests: none. No bet's price, book line or option price enters the chance.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import type { BoardBet } from "../bets-board.ts";
import { fillFor } from "../bets6.ts";
import { flagFor } from "../bet-models/mismatch.ts";
import { hasColumn } from "../game-start.server.ts";
import { HOUR, NEED, OLD_MIN, ownChance, pastOf, VERSION, type Past } from "./chance.ts";
import { CHOSEN, FITTED, SHOWN } from "./fitted.ts";
import { FORWARD, RULE } from "./ids.ts";
import { isRead, readCoin } from "./question.ts";
import { lineFor, type CoinLine, type KeptCoins } from "./show.ts";

export const SWITCH = "kpm158-switch", KEPT = "kpm158-coins";
const TABLE = "coin_chances", MIN = 60_000, DAY = 24 * HOUR, WEEK_H = 168;
export type Switch = { record: boolean; show: boolean };
const kv = async <T,>(sql: Sql, key: string): Promise<T | null> => { const [r] = await sql<{ value: unknown }>`select value from kv where key = ${key}`; return ((typeof r?.value === "string" ? JSON.parse(r.value) : r?.value) ?? null) as T | null; };
const put = (sql: Sql, key: string, value: unknown) => sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
export const tableThere = (sql: Sql) => hasColumn(sql, TABLE, "settles_at");

export async function coinSwitch(sql: Sql): Promise<Switch> {
  const v = await kv<Partial<Switch>>(sql, SWITCH);
  return { record: v?.record === true, show: v?.show === true };
}
export async function setCoinSwitch(sql: Sql, what: string | null, on: boolean) {
  if (what !== "record" && what !== "show") return { ok: false, note: "what must be record (work out and keep the chances) or show (the sentence on a bet)" };
  if (on && !(await tableThere(sql))) return { ok: false, note: "migration 0397 has not run" };
  const now = { ...(await coinSwitch(sql)), [what]: on };
  await put(sql, SWITCH, now);
  return { ok: true, ...now };
}

type Listing = { venue: string; id: string; event: string; outcome: string; bid: number | null; ask: number | null; bid_size: number | null; ask_size: number | null; fee_rate: number | null; closes: string; seen: string; rule: string | null };
export type CoinRun = { on: boolean; read: number; chances: number; written: number; flags: number; noPrice: number; full: boolean; note: string };
const add = (o: Record<string, number>, k: string) => { o[k] = (o[k] ?? 0) + 1; };
const iso = (t: number) => new Date(t).toISOString();

/** One run. `board`: the rows the BUY job has just read; a newer bid and ask there stand before the stored ones. */
export async function runCoinStep(sql: Sql, board: readonly BoardBet[], now: number): Promise<CoinRun> {
  const run: CoinRun = { on: false, read: 0, chances: 0, written: 0, flags: 0, noPrice: 0, full: false, note: "" };
  const say = (note: string): CoinRun => ({ ...run, note: `our coin chance (kpm158): ${note}` });
  if (!(await coinSwitch(sql)).record) return say("off");
  if (!(await tableThere(sql))) return say("its table is not there yet");
  run.on = true;

  // The coin's own prices: the newest one and the 30 days before it.
  const points = await sql<{ symbol: string; at: string; price: number }>`select symbol, at, price::float8 as price from price_points where symbol in ('BTC-USD', 'ETH-USD') and at > ${iso(now - (NEED.moves + 3) * HOUR)}::timestamptz and at <= ${iso(now)}::timestamptz order by at`;
  const past: Record<string, Past | null> = {}, coins: KeptCoins["coins"] = {};
  for (const c of ["BTC", "ETH"]) {
    const p = pastOf(points.filter((x) => x.symbol === `${c}-USD`).map((x) => ({ at: new Date(x.at).getTime(), price: Number(x.price) })));
    past[c] = p && now - p.at <= OLD_MIN * MIN ? p : null;
    coins[c] = p ? { price: Math.exp(p.hourly[0]!), at: iso(p.at) } : null;
  }

  const listed = await sql<Listing>`
    select b.venue, b.id, b.event, b.outcome, b.bid::float8 as bid, b.ask::float8 as ask, b.bid_size::float8 as bid_size, b.ask_size::float8 as ask_size, b.fee_rate::float8 as fee_rate, b.closes_at as closes, b.seen_at as seen, r.rule
    from bets b left join bet_rules r on r.venue = b.venue and r.id = b.id
    where b.closes_at > ${iso(now)}::timestamptz and b.closes_at < ${iso(now + (WEEK_H + 1) * HOUR)}::timestamptz and b.event ~* '\\m(bitcoin|btc|ethereum|ether|eth)\\M'
    order by b.closes_at, b.venue, b.id limit 4000`;
  const before = await kv<KeptCoins>(sql, KEPT), waiting = new Set<string>();
  const newer = new Map(board.map((b) => [`${b.venue}|${b.id}`, b]));
  const kept: KeptCoins = { at: iso(now), version: VERSION, coins, rows: {}, waiting: [], missed: before?.missed ?? 0, counts: { listed: listed.length, read: 0, withChance: 0, left: {}, unsure: {}, noChance: {}, by: {} } };
  const outside = new Map(((await import("../bet-models/reference.server.ts").then((m) => m.liveKept(sql, now)).catch(() => null))?.refs ?? []).filter((r) => r.family === "crypto").map((r) => [`${r.venue}|${r.id}`, r]));
  const rows: Array<Record<string, string | number | boolean | null>> = [];
  for (const b of listed) {
    const closes = iso(new Date(b.closes).getTime()), q = readCoin({ venue: b.venue, event: b.event, outcome: b.outcome, closes, rule: b.rule });
    if (!isRead(q)) { if ("left" in q) add(kept.counts.left, q.left); else add(kept.counts.unsure, q.unsure); continue; }
    kept.counts.read++;
    const from = past[q.coin], own = from && q.end > now ? ownChance(CHOSEN, q, from, q.end, FITTED) : null;
    if (!from || !own || !SHOWN[own.group]) { add(kept.counts.noChance, !from ? "no fresh coin price" : !own ? "under an hour or over a week left, or too few past prices" : "this many hours left did not hold up on past prices"); continue; }
    const key = `${b.venue}|${b.id}`, r4 = (x: number) => Math.round(x * 1e4) / 1e4;
    kept.rows[key] = [r4(own.p), r4(own.low), r4(own.high), q.end];
    add(kept.counts.by, `${b.venue} ${q.coin} ${q.lo == null ? "below" : q.hi == null ? "above" : "between"}`);

    const left = (q.end - now) / HOUR;
    if (left < RULE.fromHours || left > RULE.toHours) continue;
    waiting.add(key);
    const n = newer.get(key), late = n && Date.parse(n.seenAt ?? "") > new Date(b.seen).getTime() ? n : null;
    const quote = late ? { bid: late.bid, ask: late.ask, bidSize: late.bidSize, askSize: late.askSize, feeRate: late.feeRate ?? b.fee_rate } : { bid: b.bid, ask: b.ask, bidSize: b.bid_size, askSize: b.ask_size, feeRate: b.fee_rate };
    const seen = late ? Date.parse(late.seenAt!) : new Date(b.seen).getTime();
    if (quote.bid == null || quote.ask == null || !(quote.bid > 0) || !(quote.ask < 1) || !(quote.ask > quote.bid) || now - seen > RULE.quoteMin * MIN) { run.noPrice++; continue; }
    const f = flagFor(b.venue, own, quote), flag = f && fillFor(quote, f.side)?.fills !== false ? f : null, o = outside.get(key);
    rows.push({ venue: b.venue, id: b.id, at: iso(now), version: VERSION, coin: q.coin, lo: q.lo, hi: q.hi, source: q.source, settles_at: iso(q.end), closes_at: closes, early: Date.parse(closes) < Date.parse(RULE.firstDay), price: Math.exp(from.hourly[0]!), price_at: iso(from.at), p: own.p, low: own.low, high: own.high, outside: o?.p ?? null, outside_at: o?.at ?? null, bid: quote.bid, ask: quote.ask, quote_at: iso(seen), fee_rate: quote.feeRate, side: flag?.side ?? null, cost: flag?.cost ?? null });
  }
  kept.counts.withChance = run.chances = Object.keys(kept.rows).length;
  run.read = kept.counts.read;

  if (rows.length) {
    const [{ n }] = await sql<{ n: number }>`select count(*)::int as n from coin_chances`;
    const room = Math.max(0, Math.min(RULE.perRun, RULE.ceiling - Number(n)));
    run.full = RULE.ceiling - Number(n) <= 0;
    const cols = "venue text, id text, at timestamptz, version text, coin text, lo float8, hi float8, source text, settles_at timestamptz, closes_at timestamptz, early boolean, price float8, price_at timestamptz, p float8, low float8, high float8, outside float8, outside_at timestamptz, bid float8, ask float8, quote_at timestamptz, fee_rate float8, side text, cost float8";
    const names = cols.split(", ").map((c) => c.split(" ")[0]).join(", ");
    // Rows already written are left out before the limit a run, so a full run never blocks the ones behind it.
    const wrote = room ? ((await sql.query(`insert into coin_chances (${names}) select ${names} from jsonb_to_recordset($1::jsonb) as x(${cols}) where not exists (select 1 from coin_chances c where c.venue = x.venue and c.id = x.id) order by x.settles_at, x.venue, x.id limit ${room} on conflict do nothing returning side`, [JSON.stringify(rows)])) as unknown as Array<{ side: string | null }>) : [];
    run.written = wrote.length;
    run.flags = wrote.filter((r) => r.side).length;
  }
  // Questions whose hours went by without a price on both sides: counted once, on the first run after them.
  const gone = (before?.waiting ?? []).filter((k) => !waiting.has(k));
  if (gone.length) { const [{ n }] = await sql.query<{ n: number }>(`select count(*)::int as n from coin_chances where venue || '|' || id = any($1::text[])`, [gone]); kept.missed += gone.length - Number(n); }
  kept.waiting = [...waiting];
  await put(sql, KEPT, kept);
  const last = FORWARD.sequential.checkpoints[FORWARD.sequential.checkpoints.length - 1].date;
  if (now > Date.parse(last) + RULE.keepDays * DAY) await sql`delete from coin_chances`;
  return say(`${run.read} questions read, ${run.chances} with a chance; ${run.written} written beside the price, ${run.flags} of them flagged; ${run.noPrice} without a fresh price on both sides${run.full ? "; THE TABLE IS AT ITS CEILING, nothing more is written" : ""}`);
}

/** The chances the last run kept; null when older than an hour. */
async function fresh(sql: Sql, now: number): Promise<KeptCoins | null> {
  const v = await kv<KeptCoins>(sql, KEPT);
  return v && v.version === VERSION && now - Date.parse(v.at) < HOUR ? v : null;
}
/** What the pages show while the switch is on. */
export async function shownCoins(sql: Sql, now: number): Promise<KeptCoins | null> {
  return (await coinSwitch(sql)).show ? fresh(sql, now) : null;
}
/** The chances themselves, whatever the show switch says: for the group "Coins" and for practice cards. */
export async function coinLines(sql: Sql, now: number): Promise<ReadonlyMap<string, CoinLine>> {
  const v = await fresh(sql, now);
  return new Map(Object.keys(v?.rows ?? {}).map((k) => { const [venue, ...id] = k.split("|"); return [k, lineFor(v!, venue, id.join("|"))!]; }));
}
/** The open Kalshi questions with a chance of ours, for the free places of the re-reads (kpm156). */
export async function coinKalshiIds(sql: Sql, now: number = Date.now()): Promise<string[]> {
  return [...(await coinLines(sql, now)).keys()].filter((k) => k.startsWith("kalshi|")).map((k) => k.slice(7));
}

/** Counts only: what was read, left out and written. Never how a question ended. */
export async function coinStatus(sql: Sql, now: number = Date.now()) {
  const on = await coinSwitch(sql);
  if (!(await tableThere(sql))) return { ok: true, switch: on, note: "migration 0397 has not run" };
  const v = await kv<KeptCoins>(sql, KEPT), hours: Record<string, number> = {};
  for (const r of Object.values(v?.rows ?? {})) { const h = (r[3] - now) / HOUR; add(hours, h <= 0 ? "settled since" : h <= 6 ? "up to 6 hours left" : h <= 24 ? "6 to 24" : h <= 72 ? "24 to 72" : "72 to 168"); }
  const written = await sql`select venue, coin, early, count(*)::int as rows, count(side)::int as flags, count(outside)::int as with_outside, count(distinct (settles_at at time zone 'UTC')::date)::int as days, max(at) as last, round(avg(extract(epoch from at - price_at) / 60)::numeric, 1)::float8 as coin_price_age_min, round(avg(extract(epoch from at - quote_at) / 60)::numeric, 1)::float8 as quote_age_min from coin_chances group by 1, 2, 3 order by 1, 2, 3`;
  const [size] = await sql<{ bytes: number }>`select pg_total_relation_size('coin_chances')::float8 as bytes`;
  return { ok: true, switch: on, chances: v ? { at: v.at, minutesOld: Math.round((now - Date.parse(v.at)) / MIN), coins: v.coins, ...v.counts, hoursLeft: hours, inTheirHoursNow: v.waiting.length, passedWithoutAPrice: v.missed } : null, written, megabytes: Math.round((Number(size.bytes) / 1e6) * 100) / 100, note: "Counts only. How these questions ended is read by the judge alone, on a look's day." };
}

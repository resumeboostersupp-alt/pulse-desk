// rise8: "these stocks moved with it". Two halves. Once a week /api/jobs?rise=movers&go=1 works out, from closes the site
// already stores, which 20 stocks moved most like each stock (themes.ts, the study's own code) and keeps the answer as one
// small row. A page then reads that row and one day's stored closes. No outside request; no name for a group, no reason.
import { gunzipSync, gzipSync } from "node:zlib";
import type { Sql } from "../db.ts";
import { sessionNumber } from "./bars.ts";
import { closesOf } from "./in-falls.server.ts";
import { MOVED } from "./moved-days.ts";
import { DAY0 } from "./beside-words.ts";
import type { MovedWith } from "./moved-words.ts";
import { middle, START, usualDollars } from "./rises.ts";
import { COIN_FUND, GOODS } from "./causes.ts";
import { THEME, companyOf, movesOf, nearest } from "./themes.ts";

export const dot = (s: string): string => s.toUpperCase().replace(/[-/]/g, ".");
const SESSIONS = 312, KEEP = 60, OLD_DAYS = 45, TAIL = 60, DAY_MS = 86_400_000;
type Body = { s: string[]; f: string; l: string; m: number[][] };

/** Every listed stock's name and industry, by the site's own lists. */
export async function listed(): Promise<Map<string, { name: string; ind: string | null }>> {
  const [{ universe }, { cheapUniverse }] = await Promise.all([import("../universe-data.ts"), import("../cheap-universe-data.ts")]), out = new Map<string, { name: string; ind: string | null }>();
  for (const m of [...universe.markets, ...cheapUniverse.markets]) { const s = dot(m.s); if (!out.has(s)) out.set(s, { name: m.n, ind: m.ind?.trim() || null }); }
  return out;
}

/** One stock's stored closes and volumes laid on the market's days. */
export type Lane = { s: string; c: Float64Array; v: Float64Array };
/** The list for the close of the last day. Pure, so a test can run it on made-up closes. */
export function listOf(lanes: readonly Lane[], spy: Float64Array, names: ReadonlyMap<string, { name: string; ind: string | null }>): Body {
  const T = spy.length, a = T - 1, may = lanes.map((x) => x.c[a] >= START.price && usualDollars(x.c, x.v)[a] >= START.dollars);
  const x = movesOf({ C: lanes.map((l) => l.c), spy, may: (j) => may[j], shut: (t) => t < 1, company: lanes.map((l) => companyOf(names.get(l.s)?.name ?? l.s) || l.s), industry: lanes.map((l) => names.get(l.s)?.ind ?? null) });
  const f = lanes.map((_, i) => { for (let t = a; t > a - 5 && t > 0; t--) { const k = x.fifth[i * T + t]; if (k < THEME.fifths) return String(k); } return "9"; });
  return { s: lanes.map((l) => l.s), f: f.join(""), l: may.map((m) => (m ? "1" : "0")).join(""), m: lanes.map((_, i) => nearest(x, i, a)?.ids ?? []) };
}

type Closed = Map<string, number>;
/** One series of closes with the days it lacks from a second store, only while the two agree on the newest days both hold (one share basis). */
export function filled(first: Closed, second: Closed): Closed {
  const both = [...second.keys()].filter((d) => first.has(d)).sort().slice(-10);
  if (!both.length || both.some((d) => Math.abs((first.get(d) as number) / (second.get(d) as number) - 1) > 0.01)) return first;
  const out = new Map(first);
  for (const [d, c] of second) if (!out.has(d)) out.set(d, c);
  return out;
}
/** The nightly scan's closes on today's share basis (closes_daily; it stores no volume). */
async function dailyCloses(sql: Sql, symbols: readonly string[], from: string): Promise<Map<string, Closed>> {
  const rows = await sql.query<{ symbol: string; d: string[]; c: number[] }>("select symbol, array_agg(day::text order by day) as d, array_agg((close * adj_factor)::float8 order by day) as c from closes_daily where symbol = any($1::text[]) and day >= $2::date group by symbol", [symbols, from]);
  return new Map(rows.map((r) => [String(r.symbol), new Map(r.d.map((d, k) => [String(d).slice(0, 10), Number(r.c[k])]))]));
}
/** SPY from every store that holds it: the long history can end days before the newest session. */
async function spyCloses(sql: Sql, long: Closed): Promise<Closed> {
  const [{ readPacks }, daily] = await Promise.all([import("../screener-every.server.ts"), dailyCloses(sql, ["SPY"], "2011-01-01")]), p = (await readPacks(sql, ["SPY"])).get("SPY")?.pack;
  return [daily.get("SPY") ?? new Map(), new Map((p?.d ?? []).map((d, k) => [d, (p as { c: number[] }).c[k]] as const))].reduce<Closed>((x, y) => (x.size ? filled(x, y) : y), long);
}

/**
 * Works the list out; stores it only with `go`. Says its size either way, and why stocks fell out. `to`: as it stood at an
 * earlier close, for the days before the first weekly run. Where the figures are (rise8b, 2026-12-30):
 *   closes   universe_bars for the listings read long; closes_daily for the nightly scan's stocks, whose packs start 2026-12-18.
 *   volumes  packs since that day; marketstack_eod for the most traded; the long histories (marketstack_bars) before it.
 */
export async function buildMovers(sql: Sql, o: { go: boolean; until: number; to?: string | null; /** Stocks a list must cover to be kept; tests only. */ least?: number; now?: () => number }): Promise<Record<string, unknown>> {
  const now = o.now ?? Date.now, t0 = now(), long = await closesOf(sql, "SPY"), spyAll = await spyCloses(sql, new Map((long?.d ?? []).map((d, k) => [d, (long as { c: number[] }).c[k]])));
  let days = [...spyAll.keys()].filter((d) => !o.to || d <= o.to).sort().slice(-SESSIONS);
  if (days.length < SESSIONS) return { stored: false, why: "no stored history of SPY that is long enough", sessions: days.length };
  const { readPacks } = await import("../screener-every.server.ts"), { packParts } = await import("../screener-every.ts"), names = await listed();
  const at = new Map(days.map((d, i) => [d, i])), by = new Map<string, Lane>(), from = { packs: 0, dailyCloses: 0 };
  const all = (await sql.query<{ symbol: string }>("select symbol from universe_bars order by symbol", [])).map((r) => String(r.symbol)).filter((s) => names.has(dot(s)));
  const count = (l: Lane) => l.c.reduce((n, x) => n + (x > 0 ? 1 : 0), 0), late = (what: string) => ({ stored: false, why: `out of time: ${what}` });
  for (let i = 0; i < all.length; i += 500) {
    if (now() > o.until) return late(`${i} of ${all.length} price packs read`);
    const part = all.slice(i, i + 500), daily = await dailyCloses(sql, part, days[0]);
    for (const [symbol, p] of await readPacks(sql, part)) {
      const bars = packParts(p.pack).bars, own: Closed = new Map(bars.filter((b) => b.close > 0).map((b) => [b.day, b.close])), other = daily.get(symbol) ?? new Map<string, number>();
      const inside = (m: Closed) => [...m.keys()].filter((d) => at.has(d)).length, scan = inside(other) > inside(own), c = new Float64Array(days.length).fill(Number.NaN), v = new Float64Array(days.length).fill(Number.NaN);
      for (const [d, x] of scan ? filled(other, own) : filled(own, other)) { const t = at.get(d); if (t !== undefined && x > 0) c[t] = x; }
      // a volume in shares of the close used here, from the dollars of its own row, so a split between two stores cannot matter
      for (const b of bars) { const t = at.get(b.day); if (t !== undefined && c[t] > 0 && b.volume != null && b.close > 0) v[t] = (b.close * b.volume) / c[t]; }
      const lane = { s: dot(symbol), c, v }, had = by.get(lane.s);
      if (had && count(had) >= count(lane)) continue;
      by.set(lane.s, lane);
      if (scan) from.dailyCloses++; else from.packs++;
    }
  }
  const lanes = [...by.values()], have = new Int32Array(days.length);
  for (const l of lanes) for (let t = 0; t < days.length; t++) if (l.c[t] > 0) have[t]++;
  // the last session most of the stocks have a close for: a half-read evening is not used
  let a = days.length - 1; while (a > 0 && have[a] < 0.9 * have[Math.max(0, a - 5)]) a--;
  days = days.slice(0, a + 1);
  if (days.length < 150) return { stored: false, why: "fewer than 150 sessions to that day" };
  const spy = Float64Array.from(days, (d) => spyAll.get(d) as number), cut = lanes.map((l) => ({ s: l.s, c: l.c.slice(0, a + 1), v: l.v.slice(0, a + 1) }));
  const lacking = () => cut.filter((l) => l.c[a] >= START.price && !Number.isFinite(usualDollars(l.c, l.v)[a])), first = Math.max(0, a - START.usual + 1);
  const put = (l: Lane | undefined, day: string, dollars: number) => { const t = at.get(day); if (l && t !== undefined && t >= first && t <= a && l.c[t] > 0 && !(l.v[t] > 0) && dollars > 0) l.v[t] = dollars / l.c[t]; };
  const lacked = [lacking()];
  if (lacked[0].length) {
    const of = new Map(lacked[0].map((l) => [l.s, l]));
    for (const r of await sql.query<{ symbol: string; day: string; usd: number }>("select symbol, day::text as day, (close * volume)::float8 as usd from marketstack_eod where symbol = any($1::text[]) and day between $2::date and $3::date and volume > 0", [[...of.keys()], days[first], days[a]])) put(of.get(String(r.symbol)), String(r.day).slice(0, 10), Number(r.usd));
    lacked.push(lacking());
    const want = lacked[1];
    for (let i = 0; i < want.length; i += 100) {
      if (now() > o.until) return late(`${i} of ${want.length} long histories read for volumes`);
      const part = new Map(want.slice(i, i + 100).map((l) => [l.s, l]));
      for (const r of await sql.query<{ symbol: string; b: string }>("select symbol, encode(body, 'base64') as b from marketstack_bars where symbol = any($1::text[]) and last_day >= $2::date", [[...part.keys()], days[first]])) {
        const p = JSON.parse(gunzipSync(Buffer.from(r.b, "base64")).toString("utf8")) as { d: string[]; c: number[]; vol: Array<number | null> };
        for (let k = p.d.length - 1; k >= 0 && p.d[k] >= days[first]; k--) put(part.get(String(r.symbol)), p.d[k], p.c[k] * (p.vol[k] ?? 0));
      }
    }
    lacked.push(lacking());
  }
  const none = lacked[lacked.length - 1], body = listOf(cut, spy, names), buf = gzipSync(Buffer.from(JSON.stringify(body), "utf8")), whole = body.m.filter((m) => m.length).length, day = days[a], priced = cut.filter((l) => l.c[a] > 0).length, five = cut.filter((l) => l.c[a] >= START.price).length, may = [...body.l].filter((x) => x === "1").length;
  const few = cut.filter((l) => l.c.subarray(Math.max(0, a - THEME.window)).filter((x) => x > 0).length <= THEME.least).length;
  const said = {
    to: day, stocks: body.s.length, withLikeMovers: whole, mayStand: may, closesFrom: from,
    volumes: { fromPacks: five - lacked[0].length, withDailyStore: lacked[0].length - (lacked[1]?.length ?? 0), withLongHistory: (lacked[1]?.length ?? 0) - (lacked[2]?.length ?? 0) },
    /** Why a stock may not stand among another's 20, each stock counted once. */
    mayNotStand: { noCloseThatDay: cut.length - priced, under5Dollars: priced - five, volumeOnFewerThan15Of20: none.length, under1MillionADay: five - none.length - may, volumeExamples: none.slice(0, 12).map((l) => l.s) },
    /** Why a stock has no 20 of its own. */
    noListOfItsOwn: { fewerThan100Closes: few, other: body.s.length - whole - few },
    bytes: buf.length, seconds: Math.round((now() - t0) / 1000), example: Object.fromEntries(["NVDA", "OKLO", "XOM"].map((s) => [s, (body.m[body.s.indexOf(s)] ?? []).slice(0, 8).map((j) => body.s[j])])),
  };
  // a list far shorter than the site's own would silently answer "not known" for the rest
  if (whole < (o.least ?? 2_000)) return { stored: false, why: "too few stocks could be measured", ...said };
  if (!o.go) return { stored: false, dry: true, ...said };
  await sql.query("insert into like_movers (to_day, stocks, body) values ($1::date, $2, decode($3, 'base64')) on conflict (to_day) do update set stocks = excluded.stocks, body = excluded.body, made_at = now()", [day, body.s.length, buf.toString("base64")]);
  await sql.query("delete from like_movers where to_day not in (select to_day from like_movers order by to_day desc limit $1)", [KEEP]);
  kept.clear();
  return { stored: true, ...said };
}

const kept = new Map<string, Body>();
/** The newest list that ends before the day: a day never chooses the stocks it is measured on. */
export async function listBefore(sql: Sql, day: string): Promise<{ to: string; body: Body } | null> {
  const [r] = await sql<{ to: string }>`select to_day::text as to from like_movers where to_day < ${day}::date order by to_day desc limit 1`;
  if (!r || Date.parse(day) - Date.parse(r.to) > OLD_DAYS * DAY_MS) return null;
  let body = kept.get(r.to);
  if (!body) {
    const [b] = await sql<{ b: string }>`select encode(body, 'base64') as b from like_movers where to_day = ${r.to}::date`;
    if (!b) return null;
    body = JSON.parse(gunzipSync(Buffer.from(b.b, "base64")).toString("utf8")) as Body;
    if (kept.size >= 4) kept.clear();
    kept.set(r.to, body);
  }
  return { to: r.to, body };
}

export type DayMove = { symbol: string; g: number; p: number; usd: number };
const daysKept = new Map<string, { at: number; rows: DayMove[] }>();
type Tail = Map<string, { c: number; usd: number }>;
let tails: { at: number; of: Map<string, Tail> } | null = null;
const FUNDS = [...Object.values(GOODS).flat(), COIN_FUND, "SPY"];
/** Every stock a page may ask about, in both spellings the stores use (BRK.B, BRK-B). */
const asked = async (): Promise<string[]> => [...new Set([...(await listed()).keys(), ...FUNDS].flatMap((s) => [s, s.replace(/\./g, "-")]))];
/** Each listed stock's newest sessions from the stored packs (all of them since 2026-12-18), read once for every day asked. */
async function packTails(sql: Sql, now: number): Promise<Map<string, Tail>> {
  if (tails && now - tails.at < 600_000) return tails.of;
  const [{ readPacks }, { packParts }, want] = await Promise.all([import("../screener-every.server.ts"), import("../screener-every.ts"), asked()]), of = new Map<string, Tail>();
  for (let i = 0; i < want.length; i += 1_000) for (const [s, p] of await readPacks(sql, want.slice(i, i + 1_000))) of.set(dot(s), new Map(packParts(p.pack).bars.slice(-TAIL).map((b) => [b.day, { c: b.close, usd: b.close * (b.volume ?? 0) }])));
  tails = { at: now, of };
  return of;
}
/**
 * Every listed stock's move between two stored closes. The scan's stocks from closes_daily, whose factor takes a split out;
 * the rest from the packs, unless a split is recorded that day; what is left from Marketstack's daily rows, which hold only
 * the most traded names after every session (612 listings on 2026-12-29). Kept for ten minutes.
 */
export async function movesBetween(sql: Sql, a: string, t: string, now = Date.now()): Promise<DayMove[]> {
  const k = `${a}|${t}`, had = daysKept.get(k);
  if (had && now - had.at < 600_000) return had.rows;
  const [packs, eod, splits] = await Promise.all([
    packTails(sql, now),
    sql<DayMove>`select y.symbol, (y.close * coalesce(nullif(y.split_factor, 0), 1) / x.close - 1)::float8 as g, x.close::float8 as p, (x.close * coalesce(x.volume, 0))::float8 as usd from marketstack_eod x join marketstack_eod y on y.symbol = x.symbol and y.day = ${t}::date where x.day = ${a}::date and x.close > 0 and y.close > 0`,
    sql<{ symbol: string }>`select symbol from price_adjustments where effective > ${a}::date and effective <= ${t}::date`,
  ]);
  const daily = await sql.query<{ symbol: string; g: number; p: number }>("select x.symbol, (y.close * y.adj_factor / (x.close * x.adj_factor) - 1)::float8 as g, (x.close * x.adj_factor)::float8 as p from closes_daily x join closes_daily y on y.symbol = x.symbol and y.day = $3::date where x.symbol = any($1::text[]) and x.day = $2::date", [await asked(), a, t]);
  const split = new Set(splits.map((r) => dot(String(r.symbol)))), of = new Map<string, DayMove>(eod.map((r) => [dot(r.symbol), { ...r, symbol: dot(r.symbol) }]));
  for (const [s, x] of packs) { const p = x.get(a), q = x.get(t); if (p && q && !split.has(s)) of.set(s, { symbol: s, g: q.c / p.c - 1, p: p.c, usd: p.usd || (of.get(s)?.usd ?? 0) }); }
  for (const r of daily) { const s = dot(String(r.symbol)); of.set(s, { symbol: s, g: Number(r.g), p: Number(r.p), usd: packs.get(s)?.get(a)?.usd || (of.get(s)?.usd ?? 0) }); }
  const rows = [...of.values()];
  if (daysKept.size >= 12) daysKept.clear();
  daysKept.set(k, { at: now, rows });
  return rows;
}

export type Together = { up: boolean; over: number; priced: number; rose: string[] };
/** The study's rule on one stored day. Null: the stock is not on the list, or fewer than 15 of the 20 have both closes. */
export function together(body: Body, symbol: string, rows: readonly DayMove[], spy: number): Together | null {
  const i = body.s.indexOf(symbol), ids = i < 0 ? [] : body.m[i];
  if (ids.length < THEME.near) return null;
  const g = new Map(rows.map((r) => [r.symbol, (1 + r.g) / (1 + spy) - 1])), of: number[][] = Array.from({ length: THEME.fifths }, () => []);
  body.s.forEach((s, j) => { const v = g.get(s), k = Number(body.f[j]); if (v !== undefined && k < THEME.fifths && body.l[j] === "1") of[k].push(v); });
  const mid = of.map((x) => (x.length ? middle(x.sort((p, q) => p - q)) : Number.NaN)), on = ids.filter((j) => g.has(body.s[j]) && Number.isFinite(mid[Number(body.f[j])]));
  if (on.length < THEME.priced) return null;
  const move = (j: number) => g.get(body.s[j]) as number, over = middle(on.map(move).sort((p, q) => p - q)), clear = middle(on.map((j) => move(j) - mid[Number(body.f[j])]).sort((p, q) => p - q));
  return { up: over >= THEME.line && clear >= THEME.line, over, priced: on.length, rose: on.filter((j) => move(j) >= THEME.line).map((j) => body.s[j]) };
}

let studiedDays: Map<string, { rose: number; names: string[] }> | null = null;
/** The study's own answer for a rise to its last day: how many of the 20 rose 3% or more over SPY, and the six most alike of those. */
export function studiedMoved(symbol: string, day: string): { rose: number; names: string[] } | null {
  if (!studiedDays) {
    studiedDays = new Map();
    for (const l of MOVED.trim().split("\n")) { const [s, x] = l.split(":"); for (const z of x.split(",")) { const [k, ...names] = z.split("+"); studiedDays.set(`${s}|${new Date(Date.parse(DAY0) + parseInt(k.slice(0, 3), 36) * DAY_MS).toISOString().slice(0, 10)}`, { rose: parseInt(k.slice(3), 36), names }); } }
  }
  return studiedDays.get(`${symbol}|${day}`) ?? null;
}

/** For a page: the stocks that moved with one stock on a day (its newest stored day when none is given). */
export async function movedWith(sql: Sql, symbol: string, day: string | null): Promise<MovedWith> {
  const s = dot(symbol), names = await listed(), row = (x: string, move: number | null) => ({ symbol: x, name: names.get(x)?.name ?? x, move }), past = day ? studiedMoved(s, day) : null;
  if (day && past) {
    const rows = await Promise.all(past.names.map(async (x) => { const c = await closesOf(sql, x), t = c?.d.indexOf(day) ?? -1; return row(x, c && t > 0 && sessionNumber(day) - sessionNumber(c.d[t - 1]) === 1 ? c.c[t] / c.c[t - 1] - 1 : null); }));
    return { state: "group", day, rose: past.rose, over: null, rows };
  }
  // the sessions SPY has a close for, in any of the three stores (its row in marketstack_eod can be days old)
  const held = await sql<{ d: string }>`select day::text as d from marketstack_eod where symbol = 'SPY' union select day::text from closes_daily where symbol = 'SPY'`, all = [...new Set([...held.map((r) => String(r.d).slice(0, 10)), ...((await packTails(sql, Date.now())).get("SPY")?.keys() ?? [])])].sort(), k = day ? all.indexOf(day) : all.length - 1, t = k < 0 ? null : { t: all[k], a: all[k - 1] ?? null };
  if (!t?.a || sessionNumber(t.t) - sessionNumber(t.a) !== 1) return { state: "no prices", day, rose: 0, over: null, rows: [] };
  const list = await listBefore(sql, t.t);
  if (!list) return { state: "no list", day: t.t, rose: 0, over: null, rows: [] };
  const moves = await movesBetween(sql, t.a, t.t), spy = moves.find((m) => m.symbol === "SPY")?.g;
  if (spy === undefined) return { state: "no prices", day: t.t, rose: 0, over: null, rows: [] };
  const r = together(list.body, s, moves, spy), g = new Map(moves.map((m) => [m.symbol, m.g]));
  if (!r) return { state: list.body.m[list.body.s.indexOf(s)]?.length ? "no prices" : "no list", day: t.t, rose: 0, over: null, rows: [] };
  return { state: r.up ? "group" : "none", day: t.t, rose: r.rose.length, over: r.over, rows: r.up ? r.rose.slice(0, THEME.shown).map((x) => row(x, g.get(x) ?? null)) : [] };
}
/** Tests only. */
export const forgetMovers = (): void => { kept.clear(); daysKept.clear(); tails = null; };

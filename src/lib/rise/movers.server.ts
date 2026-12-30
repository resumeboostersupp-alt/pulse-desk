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
import { THEME, companyOf, movesOf, nearest } from "./themes.ts";

export const dot = (s: string): string => s.toUpperCase().replace(/[-/]/g, ".");
const SESSIONS = 312, KEEP = 60, OLD_DAYS = 45, DAY_MS = 86_400_000;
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

/** Works the list out; stores it only with `go`. Says its size either way. `to`: as it stood at an earlier close, for the days before the first weekly run. */
export async function buildMovers(sql: Sql, o: { go: boolean; until: number; to?: string | null; /** Stocks a list must cover to be kept; tests only. */ least?: number; now?: () => number }): Promise<Record<string, unknown>> {
  const now = o.now ?? Date.now, t0 = now(), spyAll = await closesOf(sql, "SPY");
  if (!spyAll || spyAll.d.length < SESSIONS) return { stored: false, why: "no stored history of SPY" };
  const { readPacks } = await import("../screener-every.server.ts"), { packParts } = await import("../screener-every.ts"), names = await listed(), end = o.to ? spyAll.d.filter((d) => d <= (o.to as string)).length : spyAll.d.length;
  let days = spyAll.d.slice(Math.max(0, end - SESSIONS), end), spy = Float64Array.from(spyAll.c.slice(Math.max(0, end - SESSIONS), end));
  const at = new Map(days.map((d, i) => [d, i])), lanes: Lane[] = [], have = new Int32Array(days.length);
  const all = (await sql.query<{ symbol: string }>("select symbol from universe_bars order by symbol", [])).map((r) => String(r.symbol)).filter((s) => names.has(dot(s)));
  for (let i = 0; i < all.length; i += 500) {
    if (now() > o.until) return { stored: false, why: `out of time after ${i} of ${all.length} price packs` };
    for (const [symbol, p] of await readPacks(sql, all.slice(i, i + 500))) {
      const c = new Float64Array(days.length).fill(Number.NaN), v = new Float64Array(days.length).fill(Number.NaN);
      for (const b of packParts(p.pack).bars) { const t = at.get(b.day); if (t !== undefined && b.close > 0) { c[t] = b.close; v[t] = b.volume ?? Number.NaN; have[t]++; } }
      lanes.push({ s: dot(symbol), c, v });
    }
  }
  // the last session most of the stocks have a close for: a half-read evening is not used
  let a = days.length - 1; while (a > 0 && have[a] < 0.9 * have[Math.max(0, a - 5)]) a--;
  days = days.slice(0, a + 1); spy = spy.slice(0, a + 1);
  const cut = lanes.map((l) => ({ s: l.s, c: l.c.slice(0, a + 1), v: l.v.slice(0, a + 1) })), missing = cut.filter((l) => l.c[a] >= START.price && !Number.isFinite(usualDollars(l.c, l.v)[a]));
  if (days.length < 150) return { stored: false, why: "fewer than 150 sessions to that day" };
  if (missing.length) { // packs without enough volumes: the end-of-day store
    const { storedDollarVolumes } = await import("../sig1/dollar-volume.server.ts"), dv = await storedDollarVolumes(sql, missing.map((l) => l.s), days.slice(-START.usual));
    for (const l of missing) { const d = dv.get(l.s)?.dv; if (d != null && d > 0) for (let t = Math.max(0, a - START.usual + 1); t <= a; t++) l.v[t] = d / l.c[t]; }
  }
  const body = listOf(cut, spy, names), buf = gzipSync(Buffer.from(JSON.stringify(body), "utf8")), whole = body.m.filter((m) => m.length).length, day = days[a];
  const said = { to: day, stocks: body.s.length, withLikeMovers: whole, mayStand: [...body.l].filter((x) => x === "1").length, volumesFromTheOtherStore: missing.length, bytes: buf.length, seconds: Math.round((now() - t0) / 1000), example: Object.fromEntries(["NVDA", "OKLO", "XOM"].map((s) => [s, (body.m[body.s.indexOf(s)] ?? []).slice(0, 8).map((j) => body.s[j])])) };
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
/** Every stock's move between two stored closes, a split of the second day taken out. Kept for ten minutes. */
export async function movesBetween(sql: Sql, a: string, t: string, now = Date.now()): Promise<DayMove[]> {
  const k = `${a}|${t}`, had = daysKept.get(k);
  if (had && now - had.at < 600_000) return had.rows;
  const rows = await sql<DayMove>`select y.symbol, (y.close * coalesce(nullif(y.split_factor, 0), 1) / x.close - 1)::float8 as g, x.close::float8 as p, (x.close * coalesce(x.volume, 0))::float8 as usd from marketstack_eod x join marketstack_eod y on y.symbol = x.symbol and y.day = ${t}::date where x.day = ${a}::date and x.close > 0 and y.close > 0`;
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
  const [t] = await sql<{ t: string; a: string | null }>`select y.day::text as t, (select max(x.day)::text from marketstack_eod x where x.symbol = 'SPY' and x.day < y.day) as a from marketstack_eod y where y.symbol = 'SPY' and (${day}::date is null or y.day = ${day}::date) order by y.day desc limit 1`;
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
export const forgetMovers = (): void => { kept.clear(); daysKept.clear(); };

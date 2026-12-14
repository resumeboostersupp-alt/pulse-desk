// learn1: the daily rating job (/api/jobs?mode=learn1-ratings, .github/workflows/learn1-ratings.yml, once a day inside
// the database's write window). Not a collector step: the grade lane is untouched. Store only, no outside host.
//
// Reads every scanned stock's stored closes (the union of screen_days and closes_daily the Signal card reads,
// closes-daily.server.ts loadUnion) and SPY's, computes the model's 21 inputs with the same code the model was tested
// with (src/lib/learn/wl-model.ts featureRow), ranks them among the day's stocks and applies the shipped champion
// (src/lib/learn/wl-model-results.ts). Writes, once per stored session:
//   kv "learn1-ratings"   the page's one read: every rated stock's chance and shown rating;
//   estimates kind "learn1-wl-day" (subject "stocks", slot = session): the forward record of register
//   2026-12-14-learn1-wl-model-forward; on conflict nothing is rewritten.
import type { Sql } from "../db.ts";
import { WINDOW, WL_FORWARD_ID, WL_VERSION, chanceOf, featureRow, rankDate, ratingOf, regimesNow, shownRating, type Rating, type Regime } from "./wl-model.ts";
import type { WlResults } from "./wl-results-type.ts";

export const RATINGS_KEY = "learn1-ratings";
export const WL_DAY_KIND = "learn1-wl-day";

export const RATING_CODE: Record<Rating, number> = { "STRONG BUY": 2, BUY: 1, HOLD: 0, SELL: -1, "STRONG SELL": -2 };
export const CODE_RATING: Record<number, Rating> = { 2: "STRONG BUY", 1: "BUY", 0: "HOLD", [-1]: "SELL", [-2]: "STRONG SELL" };

export type RatingsView = {
  day: string;
  at: string;
  version: string;
  /** The champion's fit: its last calibration date. */
  through: string | null;
  regimes: Regime[];
  rated: number;
  counts: Record<Rating, number>;
  /** Raw calls held back to HOLD because the held-out test did not support them. */
  heldBack: number;
  /** symbol -> [chance at 20 sessions, shown rating code, raw call code, chance at 5 sessions or null]. */
  rows: Record<string, [number, number, number, number | null]>;
};

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const r4 = (x: number) => Math.round(x * 1e4) / 1e4;

/** Rates one day's stocks from their closes. Pure: the job and the tests call it. */
export function rateAll(results: WlResults, series: ReadonlyMap<string, { d: readonly string[]; c: readonly number[] }>, spy: { d: readonly string[]; c: readonly number[] }, day: string): Omit<RatingsView, "at"> {
  const spyBy = new Map(spy.d.map((d, i) => [d.slice(0, 10), spy.c[i]]));
  const raw: Float64Array[] = [];
  const who: string[] = [];
  for (const [s, ser] of series) {
    if (s === "SPY") continue;
    const n = ser.d.length;
    if (n < WINDOW || ser.d[n - 1].slice(0, 10) !== day || !(ser.c[n - 1] >= 1)) continue;
    const c = ser.c.slice(n - WINDOW);
    const sp = ser.d.slice(n - WINDOW).map((d) => spyBy.get(d.slice(0, 10)) ?? NaN);
    const f = featureRow(c, sp);
    if (!f) continue;
    raw.push(f);
    who.push(s);
  }
  const ranks = raw.length >= 30 ? rankDate(raw) : [];
  const h20 = results.horizons.find((h) => h.h === 20) ?? null;
  const h5 = results.horizons.find((h) => h.h === 5) ?? null;
  const spyCloses = spy.d.map((d, i) => [d.slice(0, 10), spy.c[i]] as const).filter(([d]) => d <= day).map(([, c]) => c);
  const regimes = regimesNow(spyCloses.slice(-64));
  const counts: Record<Rating, number> = { "STRONG BUY": 0, BUY: 0, HOLD: 0, SELL: 0, "STRONG SELL": 0 };
  const rows: RatingsView["rows"] = {};
  let heldBack = 0;
  if (h20) {
    for (let i = 0; i < ranks.length; i++) {
      const p = chanceOf(h20.final.champion, ranks[i]);
      const shown = shownRating(p, h20.cuts, h20.report.bands, regimes);
      const rawCall = ratingOf(p, h20.cuts);
      if (shown.heldBack) heldBack++;
      counts[shown.rating]++;
      rows[who[i]] = [r4(p), RATING_CODE[shown.rating], RATING_CODE[rawCall], h5 ? r4(chanceOf(h5.final.champion, ranks[i])) : null];
    }
  }
  return { day, version: WL_VERSION, through: h20?.final.through ?? null, regimes, rated: Object.keys(rows).length, counts, heldBack, rows };
}

export type RatingsRun = { ok: boolean; note: string };

export async function runRatings(sql: Sql, opts: { now?: Date; force?: boolean } = {}): Promise<RatingsRun> {
  const { wlResults } = await import("./wl-model-results.ts");
  if (!wlResults || wlResults.smoke) return { ok: false, note: "no model shipped yet (the history run's result is not in the build)" };
  const [meta] = await sql<{ day: string | null }>`select max(day)::text as day from screen_days`;
  const day = meta?.day ? String(meta.day).slice(0, 10) : null;
  if (!day) return { ok: false, note: "no scan stored yet" };
  const [prev] = await sql<{ value: unknown }>`select value from kv where key = ${RATINGS_KEY}`;
  const had = prev ? asJson<RatingsView>(prev.value) : null;
  if (had?.day === day && had.version === WL_VERSION && !opts.force) return { ok: true, note: `ratings done for ${day}` };
  const { loadUnion } = await import("../closes-daily.server.ts");
  const union = await loadUnion(sql, day);
  let spy = union.series.get("SPY") ?? null;
  if (!spy || !spy.d.length) {
    const { closeSeries } = await import("../close-series.server.ts");
    const from = new Date(Date.parse(`${day}T00:00:00Z`) - 430 * 86_400_000).toISOString().slice(0, 10);
    const xs = await closeSeries(sql, "SPY", from, day).catch(() => []);
    spy = { d: xs.map((p) => p.day), c: xs.map((p) => p.close) } as typeof spy;
  }
  if (!spy || spy.d.length < 64) return { ok: false, note: "SPY's stored closes are too few" };
  const view: RatingsView = { ...rateAll(wlResults, union.series, spy, day), at: (opts.now ?? new Date()).toISOString() };
  if (view.rated < 30) return { ok: false, note: `only ${view.rated} stocks had ${WINDOW} closes through ${day}` };
  await sql`insert into kv (key, value, at) values (${RATINGS_KEY}, ${JSON.stringify(view)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  const recRows = Object.entries(view.rows).map(([s, [p, shown, rawCall]]) => [s, p, rawCall, shown, union.series.get(s)!.c.at(-1)!]);
  const due = new Date(Date.parse(`${day}T21:00:00Z`) + 35 * 86_400_000).toISOString();
  const got = await sql<{ id: number }>`insert into estimates (kind, subject, slot, due_at, quoted, detail)
    values (${WL_DAY_KIND}, ${"stocks"}, ${day}, ${due}::timestamptz, ${recRows.length}::float8, ${JSON.stringify({ registerId: WL_FORWARD_ID, version: WL_VERSION, day, regimes: view.regimes, cols: ["symbol", "chance20", "rawCall", "shown", "close"], rows: recRows })}::jsonb)
    on conflict (kind, subject, slot) do nothing returning id`;
  const c = view.counts;
  return { ok: true, note: `ratings ${day}: ${view.rated} stocks (${c["STRONG BUY"]} strong buy, ${c.BUY} buy, ${c.HOLD} hold, ${c.SELL} sell, ${c["STRONG SELL"]} strong sell; ${view.heldBack} held back to HOLD); forward record ${got.length ? "written" : "already written"}` };
}

export async function readRatings(sql: Sql): Promise<RatingsView | null> {
  const [r] = await sql<{ value: unknown }>`select value from kv where key = ${RATINGS_KEY}`;
  return r ? asJson<RatingsView>(r.value) : null;
}

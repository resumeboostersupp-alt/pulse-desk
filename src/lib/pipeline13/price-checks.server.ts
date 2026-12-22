// pipeline13 (brief item 2), the census of conflicting copies and unexplained jumps, and its kept verdicts.
//   GET /api/collect?only=pipeline7&step=price-checks[&apply=1]   (a dry run unless apply=1; apply writes only kv
//   "pipeline13-price-checks", in the database window; no stored price is changed)
// Reads every Screener pack (universe_bars), the every-stock rows (universe_names), Marketstack's stored bars and the
// long store (closes_daily) near each day, and both split lists. The verdicts (price-checks.ts) are what the pages and
// the ratings read: a jump that is not a real move shows no day change and is never counted as a gain.
import type { Sql } from "../db.ts";
import { addDays, sessionsBetween } from "../nyse-calendar.ts";
import { otherStores } from "../pipeline12/bar-spikes.server.ts";
import { spikeVerdict, spikesOf, type Spike } from "../pipeline12/bar-spikes.ts";
import { JUMP, PRICE_CHECKS_KEY, judgeCopies, judgeJump, type Copies, type Jump, type PriceChecks } from "./price-checks.ts";

/** How many of a pack's newest bars are looked at for a level step. */
export const STEP_BARS = 20;
const LIST = 300;
const near = (a: string, b: string) => (a < b ? sessionsBetween(a, b) : sessionsBetween(b, a));

/** The newest step of more than JUMP times between two neighbouring closes in the last STEP_BARS bars (a one-bar spike undone the next bar is bar-spikes' case, not this one). */
export function newestStep(d: readonly string[], c: readonly number[]): { k: number } | null {
  for (let k = d.length - 1; k >= Math.max(1, d.length - STEP_BARS); k--) {
    const x = c[k], p = c[k - 1];
    if (!(x > 0 && p > 0)) continue;
    if (Math.max(x / p, p / x) <= JUMP) continue;
    const undone = k + 1 < d.length && c[k + 1] > 0 && Math.max(c[k + 1] / p, p / c[k + 1]) <= JUMP;
    if (undone) continue;
    return { k };
  }
  return null;
}

export async function priceChecks(sql: Sql, opts: { apply: boolean; now: () => number; until: number }): Promise<Record<string, unknown>> {
  const { readPacks } = await import("../screener-every.server.ts");
  const { anyListSplits } = await import("../pipeline7/scan-repair.server.ts");
  const all = (await sql.query<{ symbol: string }>("select symbol from universe_bars order by symbol", [])).map((r) => String(r.symbol));
  const uni = new Map((await sql.query<{ symbol: string; day: string; price: number; prev: number | null }>("select symbol, price_day::text as day, price, prev_close as prev from universe_names where price > 0 and price_day is not null", [])).map((r) => [String(r.symbol), { day: String(r.day).slice(0, 10), price: Number(r.price), prev: r.prev == null ? null : Number(r.prev) }]));
  const cands = new Map<string, { day: string; before: number; after: number; volAfter: number | null; volBefore: Array<number | null>; from: "pack" | "row" }>();
  const pairs: Array<{ symbol: string; day: string; row: number; pack: number }> = [];
  const spikes: Array<{ symbol: string } & Spike> = [];
  let read = 0;
  let stoppedEarly = false;
  for (let i = 0; i < all.length; i += 1000) {
    if (opts.now() > opts.until) { stoppedEarly = true; break; }
    const packs = await readPacks(sql, all.slice(i, i + 1000));
    for (const [symbol, p] of packs) {
      read++;
      const { d, c, v } = p.pack;
      // formulas2: the interior one-session spikes, judged against the other stores below.
      for (const sp of spikesOf(d, c)) if (sp.after != null) spikes.push({ symbol, ...sp });
      const st = newestStep(d, c);
      if (st) cands.set(symbol, { day: d[st.k], before: c[st.k - 1], after: c[st.k], volAfter: v[st.k] ?? null, volBefore: v.slice(Math.max(0, st.k - 5), st.k), from: "pack" });
      const u = uni.get(symbol);
      if (u) {
        const k = d.lastIndexOf(u.day);
        if (k >= 0 && c[k] > 0 && Math.max(c[k] / u.price, u.price / c[k]) > JUMP) pairs.push({ symbol, day: u.day, row: u.price, pack: c[k] });
        // The row's own jump (its price against its previous close), with the pack's volumes of the same sessions.
        if (!cands.has(symbol) && u.prev && u.prev > 0 && Math.max(u.price / u.prev, u.prev / u.price) > JUMP) {
          cands.set(symbol, { day: u.day, before: u.prev, after: u.price, volAfter: k >= 0 ? (v[k] ?? null) : null, volBefore: k > 0 ? v.slice(Math.max(0, k - 5), k) : [], from: "row" });
        }
      }
    }
  }
  // Rows with no pack at all.
  const packed = new Set(all);
  for (const [symbol, u] of uni) if (!cands.has(symbol) && u.prev && u.prev > 0 && Math.max(u.price / u.prev, u.prev / u.price) > JUMP && !packed.has(symbol)) cands.set(symbol, { day: u.day, before: u.prev, after: u.price, volAfter: null, volBefore: [], from: "row" });
  const syms = [...cands.keys()];
  const splits = new Map<string, Array<{ day: string; ratio: number }>>();
  for (let i = 0; i < syms.length; i += 500) for (const [k, list] of await anyListSplits(sql, syms.slice(i, i + 500))) splits.set(k, list);
  const jumps: Record<string, Jump & { from: string }> = {};
  for (const [s, c] of cands) jumps[s] = { ...judgeJump({ ...c, splits: splits.get(s) ?? [], daysNear: near }), from: c.from };
  // The two copies beside the other stores near the day.
  const copies: Record<string, Copies> = {};
  for (const p of pairs) {
    const lo = addDays(p.day, -8), hi = addDays(p.day, 8);
    const ms = await sql.query<{ day: string; close: number }>("select e.day::text as day, e.close from marketstack_queue q join marketstack_eod e on e.symbol = q.ms_symbol where q.symbol = any($1::text[]) and e.day between $2::date and $3::date order by e.day", [[p.symbol, p.symbol.replace(/-/g, ".")], lo, hi]);
    const long = await sql.query<{ day: string; close: number }>("select day::text as day, close * adj_factor as close from closes_daily where symbol = $1 and day between $2::date and $3::date order by day", [p.symbol, lo, hi]);
    const others = [...ms.map((r) => ({ store: "Marketstack", day: String(r.day).slice(0, 10), close: Number(r.close) })), ...long.map((r) => ({ store: "closes_daily", day: String(r.day).slice(0, 10), close: Number(r.close) }))];
    const j = jumps[p.symbol];
    copies[p.symbol] = judgeCopies(p.symbol, { day: p.day, row: p.row, pack: p.pack, others, packJump: j && j.from === "pack" ? j : null });
  }
  // formulas2: a spike another store holds too is confirmed and stays in the figures; every other is left out of them.
  const other = await otherStores(sql, spikes);
  const spikesConfirmed: Record<string, string[]> = {};
  for (const sp of spikes) if (spikeVerdict(sp, other.get(`${sp.symbol} ${sp.day}`) ?? {}) === "another store shows it too") (spikesConfirmed[sp.symbol] ??= []).push(sp.day);
  const spikeCount = { found: spikes.length, confirmed: Object.values(spikesConfirmed).reduce((s, d) => s + d.length, 0) };
  const list = Object.entries(jumps).map(([symbol, j]) => ({ symbol, ...j }));
  const by: Record<string, number> = {};
  for (const j of list) by[j.verdict] = (by[j.verdict] ?? 0) + 1;
  const kept: PriceChecks = { at: new Date(opts.now()).toISOString(), rule: `a close more than ${JUMP}x from the one before (the newest ${STEP_BARS} bars of each pack, and each every-stock row against its previous close), and two copies of one day more than ${JUMP}x apart`, jumps: Object.fromEntries(list.map((x) => [x.symbol, { day: x.day, before: x.before, after: x.after, times: x.times, verdict: x.verdict, why: x.why, shareVolRatio: x.shareVolRatio, moneyRatio: x.moneyRatio }])), copies, spikesConfirmed, spikeCount };
  let wrote = false;
  if (opts.apply) {
    await sql.query("insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at", [PRICE_CHECKS_KEY, JSON.stringify(kept)]);
    wrote = true;
  }
  return {
    rule: kept.rule, apply: opts.apply, wrote, packs: all.length, read, stoppedEarly,
    jumps: list.length, byVerdict: by, spikes: spikeCount, spikesConfirmed,
    notAGain: list.filter((j) => j.verdict !== "real move").map((j) => j.symbol).sort(),
    rows: list.sort((a, b) => b.times - a.times).slice(0, LIST),
    copies: Object.values(copies),
  };
}

/** The kept verdicts (null before the first apply). Never throws. */
export async function readPriceChecks(sql: Sql): Promise<PriceChecks | null> {
  try {
    const [r] = await sql.query<{ value: unknown }>("select value from kv where key = $1", [PRICE_CHECKS_KEY]);
    if (!r) return null;
    const v = typeof r.value === "string" ? JSON.parse(r.value) : r.value;
    return v && typeof v === "object" && "jumps" in (v as object) ? (v as PriceChecks) : null;
  } catch {
    return null;
  }
}

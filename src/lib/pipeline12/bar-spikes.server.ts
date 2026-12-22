// pipeline12 (brief item 1), read only: every Screener stored close (universe_bars) more than 3x away from both of its
// neighbours, with what the long store (closes_daily x adj_factor) and Marketstack (as traded) hold for the same day.
//   GET /api/collect?only=pipeline7&step=bar-spikes[&s=MECPF]   (nothing written; s= also prints those stocks' last bars)
// A pack is never changed here: a bad bar is listed for a repair of its own.
import type { Sql } from "../db.ts";
import { SPIKE, spikeVerdict, spikesOf, type Spike } from "./bar-spikes.ts";

const LIST = 500;

/** The same day of each spike in the two other stores: the long store (closes_daily x adj_factor) and Marketstack (as traded), keyed "SYMBOL day". */
export async function otherStores(sql: Sql, found: ReadonlyArray<{ symbol: string; day: string }>): Promise<Map<string, { long?: number; ms?: number }>> {
  const syms = [...new Set(found.map((f) => f.symbol))];
  const days = [...new Set(found.map((f) => f.day))];
  const other = new Map<string, { long?: number; ms?: number }>();
  const key = (s: string, d: string) => `${s} ${d}`;
  if (!syms.length) return other;
  const long = await sql.query<{ symbol: string; day: string; x: number }>("select symbol, day::text as day, close * adj_factor as x from closes_daily where symbol = any($1::text[]) and day = any($2::date[])", [syms, days]);
  for (const r of long) other.set(key(String(r.symbol), String(r.day).slice(0, 10)), { ...other.get(key(String(r.symbol), String(r.day).slice(0, 10))), long: Number(r.x) });
  const ms = await sql.query<{ symbol: string; day: string; x: number }>("select u.symbol, e.day::text as day, e.close as x from universe_names u join marketstack_eod e on e.symbol = u.ms_symbol where u.symbol = any($1::text[]) and e.day = any($2::date[])", [syms, days]);
  for (const r of ms) other.set(key(String(r.symbol), String(r.day).slice(0, 10)), { ...other.get(key(String(r.symbol), String(r.day).slice(0, 10))), ms: Number(r.x) });
  return other;
}

export async function barSpikes(sql: Sql, opts: { until: number; now: () => number; symbols?: readonly string[] }): Promise<Record<string, unknown>> {
  const { readPacks } = await import("../screener-every.server.ts");
  const all = (await sql.query<{ symbol: string }>("select symbol from universe_bars order by symbol", [])).map((r) => String(r.symbol));
  const found: Array<{ symbol: string } & Spike> = [];
  // The every-stock row's own close beside the pack's close of the same day (MECPF 2026-12-18: the row 0.005, the
  // pack 0.11; GLTR: 151.7 against 15.17). Two Yahoo copies of one session more than 3x apart.
  const uni = new Map((await sql.query<{ symbol: string; day: string; price: number }>("select symbol, price_day::text as day, price from universe_names where price > 0 and price_day is not null", [])).map((r) => [String(r.symbol), { day: String(r.day).slice(0, 10), price: Number(r.price) }]));
  const apart: Array<{ symbol: string; day: string; row: number; pack: number; times: number }> = [];
  let read = 0;
  let stoppedEarly = false;
  for (let i = 0; i < all.length; i += 1000) {
    if (opts.now() > opts.until) {
      stoppedEarly = true;
      break;
    }
    const packs = await readPacks(sql, all.slice(i, i + 1000));
    for (const [symbol, p] of packs) {
      read++;
      for (const s of spikesOf(p.pack.d, p.pack.c)) found.push({ symbol, ...s });
      const u = uni.get(symbol);
      const k = u ? p.pack.d.lastIndexOf(u.day) : -1;
      const c = k >= 0 ? p.pack.c[k] : null;
      if (u && c != null && c > 0 && Math.max(c / u.price, u.price / c) > SPIKE) apart.push({ symbol, day: u.day, row: u.price, pack: c, times: Math.round(Math.max(c / u.price, u.price / c) * 10) / 10 });
    }
  }
  const other = await otherStores(sql, found);
  const rows = found.map((f) => {
    const o = other.get(`${f.symbol} ${f.day}`) ?? {};
    const verdict = spikeVerdict(f, o);
    // Under a cent a one-tick move can be 3x (0.001 to 0.003); such rows are marked, not dropped.
    const subCent = Math.max(f.close, f.before.close, f.after?.close ?? 0) < 0.01;
    return { ...f, longStore: o.long ?? null, marketstack: o.ms ?? null, subCent, verdict };
  });
  const by = (v: string) => rows.filter((r) => r.verdict === v).length;
  const shown: Record<string, unknown> = {};
  if (opts.symbols?.length) {
    const p = await readPacks(sql, opts.symbols);
    for (const s of opts.symbols) {
      const k = p.get(s)?.pack;
      shown[s] = k ? k.d.map((d, j) => [d, k.c[j]] as const).slice(-12) : "no pack";
    }
  }
  return {
    rule: `a close more than ${SPIKE}x above or below both neighbouring closes in one stock's pack (the newest bar: more than ${SPIKE}x from the one before)`,
    packs: all.length, read, stoppedEarly, spikes: rows.length,
    byVerdict: { "bad bar": by("bad bar"), "another store shows it too": by("another store shows it too"), "no second store holds the day": by("no second store holds the day"), "newest bar, not yet undone": by("newest bar, not yet undone") },
    stocks: new Set(found.map((f) => f.symbol)).size,
    subCent: rows.filter((r) => r.subCent).length,
    rows: rows.sort((a, b) => b.times - a.times).slice(0, LIST),
    shown,
    rowVsPack: { rule: `the every-stock row's close (universe_names) and the pack's close of the same day more than ${SPIKE}x apart`, count: apart.length, rows: apart.sort((a, b) => b.times - a.times).slice(0, LIST) },
  };
}

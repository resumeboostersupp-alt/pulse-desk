// ratings2: the Screener's stored rows checked against the stores they are made of (screener-audit.ts), run by a person as
// /api/collect?only=audit1&family=screener[&n=50][&s=A,B]. Store reads only, no outside host, nothing written. Each part is
// read on its own: one that fails says so and the rest still run.
import type { Sql } from "../db.ts";
import { auditRow, expectedOf, tally, type Audited, type Bar, type Expected, type Shown } from "./screener-audit.ts";

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const num = (x: unknown): number | null => (x == null || !Number.isFinite(Number(x)) ? null : Number(x));
const dayOf = (x: unknown) => (x == null ? null : String(x).slice(0, 10));

/** A $1B+ stock's closes from closes_daily (split-adjusted), any other listing's from its own pack: symbol -> bars. */
async function barsFor(sql: Sql, rows: ReadonlyArray<{ symbol: string; inScan: boolean }>): Promise<Map<string, { bars: Bar[]; from: string }>> {
  const out = new Map<string, { bars: Bar[]; from: string }>();
  const { readPacks } = await import("../screener-every.server.ts");
  const { packBars } = await import("../screener-every.ts");
  const packs = await readPacks(sql, rows.filter((r) => !r.inScan).map((r) => r.symbol));
  for (const [s, p] of packs) out.set(s, { bars: packBars(p.pack).map((b) => ({ day: b.day, close: b.close, volume: b.volume ?? null })), from: "pack" });
  const big = rows.filter((r) => r.inScan).map((r) => r.symbol);
  for (const r of await sql<{ symbol: string; d: string[]; c: number[] }>`select symbol, array_agg(day::text order by day) as d, array_agg(close * adj_factor order by day) as c from closes_daily
    where symbol = any(${big}::text[]) and day > current_date - 800 group by symbol`) out.set(String(r.symbol), { bars: r.d.map((day, i) => ({ day: String(day).slice(0, 10), close: Number(r.c[i]), volume: null })), from: "closes_daily" });
  return out;
}

type Row = Record<string, unknown>;
const shownOf = (r: Row): Shown => ({
  symbol: String(r.symbol), day: dayOf(r.day), close: num(r.close), ret1: num(r.ret1), ret5: num(r.ret5), ret20: num(r.ret20), z: num(r.z), range52: num(r.range52), high52: r.high52 as boolean | null,
  high63: r.high63 as boolean | null, low63: r.low63 as boolean | null, reading: (r.reading as string | null) ?? null, dollarVol: num(r.dollar_vol), relVol: num(r.rel_vol), why: (r.why as string | null) ?? null, inScan: Boolean(r.in_scan),
});

/** What a member of each one-tap screen must be, on the recomputed figures; null where the closes cannot say. */
const MUST: Partial<Record<string, (e: Expected, r: Shown) => boolean | null>> = {
  buy: (e) => (e.reading == null ? null : e.reading === "buy"),
  recorded: (e, r) => (e.reading == null ? null : e.reading === "buy" && (r.dollarVol ?? 0) >= 1_000_000),
  cheapup: (e) => (e.range52 == null || e.ret20 == null ? null : e.range52 <= 0.355 && e.ret20 > -0.002),
  breakout: (e) => (e.range52 == null ? null : e.range52 >= 0.945),
  under10: (e) => (e.close == null ? null : e.close <= 10.01),
  high52: (e) => (e.close == null ? null : e.high52 === true),
  volume: (e) => (e.relVol == null ? null : e.relVol >= 1.9),
};

export async function screenerAudit(sql: Sql, o: { n?: number; symbols?: readonly string[] } = {}): Promise<unknown> {
  const { cleanEveryQuery, ORDER_SQL, PRESETS, whereOf } = await import("../screener-every.ts");
  const { previousSession } = await import("../nyse-calendar.ts");
  const [top] = await sql<{ day: string | null }>`select max(day)::text as day from screener_rows`;
  const last = dayOf(top?.day);
  if (!last) return { ok: false, error: "no Screener rows" };
  let week = last;
  for (let i = 0; i < 4; i++) week = previousSession(week);
  const part = async <T,>(f: () => Promise<T>): Promise<T | { error: string }> => f().catch((e: unknown) => ({ error: e instanceof Error ? e.message.slice(0, 200) : "failed" }));
  const spyBars: Bar[] = (await sql<{ day: string; c: number }>`select day::text as day, close * adj_factor as c from closes_daily where symbol = 'SPY' and day > ${last}::date - 200 order by day`).map((r) => ({ day: String(r.day).slice(0, 10), close: Number(r.c), volume: null }));
  const n = Math.max(1, Math.min(200, o.n ?? 50));

  const sample = async () => {
    // Two in five from the $1B+ scan, the rest from every other stock and ADR; the same names for the same session.
    const rows = o.symbols?.length
      ? await sql<Row>`select *, day::text as day from screener_rows where symbol = any(${[...o.symbols]}::text[])`
      : await sql<Row>`select * from (select *, row_number() over (partition by in_scan order by md5(symbol || ${last}::text)) as k from (select *, day::text as day_text from screener_rows where kind in ('stock', 'adr') and day = ${last}::date) x) y
          where k <= case when in_scan then ${Math.round(n * 0.4)}::int else ${n - Math.round(n * 0.4)}::int end order by in_scan desc, k`;
    const shown = rows.map((r) => shownOf({ ...r, day: r.day_text ?? r.day }));
    const bars = await barsFor(sql, shown);
    const audited: Audited[] = shown.map((r) => auditRow(r, bars.get(r.symbol)?.bars ?? [], spyBars, bars.get(r.symbol)?.from ?? "none"));
    return { of: audited.length, columns: tally(audited), off: audited.filter((a) => a.off.length).map((a) => ({ symbol: a.symbol, inScan: a.inScan, bars: a.bars, off: a.off, why: shown.find((r) => r.symbol === a.symbol)?.why ?? null })), symbols: audited.map((a) => a.symbol) };
  };

  const presets = async () => {
    const out: Record<string, unknown> = {};
    for (const [id, label, patch] of PRESETS) {
      const q = cleanEveryQuery(patch);
      const w = whereOf(q, last, week);
      const [c] = await sql.query<{ n: number }>(`select count(*)::int as n from screener_rows ${w.sql}`, w.params);
      const rows = (await sql.query<Row>(`select *, day::text as day_text from screener_rows ${w.sql} order by ${ORDER_SQL[q.sort]} limit 12`, w.params)).map((r) => shownOf({ ...r, day: r.day_text }));
      const bars = await barsFor(sql, rows);
      const must = MUST[id];
      let [right, wrong, cannot] = [0, 0, 0];
      const wrongOnes: string[] = [];
      for (const r of rows) {
        const own = (bars.get(r.symbol)?.bars ?? []).filter((b) => r.day != null && b.day <= r.day);
        const v = must && own[own.length - 1]?.day === r.day ? must(expectedOf(own, spyBars.filter((b) => b.day <= r.day!)), r) : null;
        if (v == null) cannot++;
        else if (v) right++;
        else { wrong++; wrongOnes.push(r.symbol); }
      }
      out[id] = { label, members: Number(c?.n ?? 0), sampled: rows.length, right, wrong, cannot, wrongOnes };
    }
    return out;
  };

  // Every row on the newest session: which moves are empty, how many of those say why, and the reasons in words.
  const empties = async () => ({
    counts: await sql<Row>`select in_scan, count(*)::int as rows, count(*) filter (where ret1 is null)::int as no_ret1, count(*) filter (where ret5 is null)::int as no_ret5, count(*) filter (where ret20 is null)::int as no_ret20,
      count(*) filter (where z is null)::int as no_z, count(*) filter (where range52 is null)::int as no_range52, count(*) filter (where verdict is null)::int as no_reading, count(*) filter (where z is null and ret5 is null)::int as unmeasured,
      count(*) filter (where (ret1 is null or ret5 is null or ret20 is null or z is null or verdict is null) and why is null)::int as empty_without_reason
      from screener_rows where day = ${last}::date and kind in ('stock', 'adr') group by 1 order by 1`,
    unmeasuredWhy: await sql<Row>`select in_scan, regexp_replace(left(coalesce(why, '(no reason)'), 60), '[0-9]{4}-[0-9]{2}-[0-9]{2}|[0-9]+', '#', 'g') as why, count(*)::int as n from screener_rows
      where day = ${last}::date and z is null and ret5 is null group by 1, 2 order by 3 desc limit 16`,
    // Rows with 6 closes or more that show neither a 5-session move nor × usual. Before 2026-12-21 the 5-session move was
    // counted in stored closes, so each of these showed one, whatever sessions were missing in between.
    heldBack: await sql<Row>`select in_scan, count(*)::int as n, count(*) filter (where ret1 is null)::int as no_close_the_session_before, count(*) filter (where liquidity = 'liquid')::int as liquid, count(*) filter (where venue = 'otc')::int as otc,
      count(*) filter (where kind in ('stock', 'adr'))::int as stocks, percentile_disc(0.5) within group (order by bars) as median_bars from screener_rows where day = ${last}::date and z is null and ret5 is null and bars >= 6 group by 1`,
    withoutReason: await sql<Row>`select symbol, in_scan, bars, ret1, ret5, ret20, z, verdict from screener_rows where day = ${last}::date and kind in ('stock', 'adr') and why is null and (ret1 is null or ret5 is null or ret20 is null or z is null) order by dollar_vol desc nulls last limit 12`,
    flatHighs: (await sql<Row>`select count(*)::int as highs, count(*) filter (where ret5 = 0 and ret20 = 0)::int as unmoved from screener_rows where day = ${last}::date and high52 and kind in ('stock', 'adr')`)[0],
  });

  // The same stock's rating in two places: the Screener's row, the Signal card's view, the Undervalued list, the model.
  const ratings = async () => {
    const [sig] = await sql<{ value: unknown }>`select value from kv where key = 'signals1-today'`;
    const view = sig ? asJson<{ day?: string; all?: Record<string, [string, number, number?]> }>(sig.value) : null;
    const rows = await sql<Row>`select symbol, day::text as day, in_scan, verdict, reading, liquidity, sector, name from screener_rows where verdict is not null and kind in ('stock', 'adr') and day = ${last}::date`;
    const by = new Map(rows.map((r) => [String(r.symbol), r]));
    const card = { day: view?.day ?? null, both: 0, differ: [] as string[] };
    for (const [s, x] of Object.entries(view?.all ?? {})) {
      const r = by.get(s);
      if (!r || !r.in_scan || view?.day !== last) continue;
      card.both++;
      if (x[2] != null && Number(r.verdict) !== x[2]) card.differ.push(s);
    }
    const value = await sql<Row>`select symbol, day::text as day, not_buy, signal from value_rows`;
    const under = { rows: value.length, day: dayOf(value[0]?.day), both: 0, signalDiffers: [] as string[], buyThere: 0, buyThereSellHere: [] as string[] };
    for (const v of value) {
      const r = by.get(String(v.symbol));
      if (Number(v.not_buy) === 0) under.buyThere++;
      if (!r) continue;
      if (Number(v.not_buy) === 0 && r.reading === "sell") under.buyThereSellHere.push(String(v.symbol));
      if (dayOf(v.day) !== last || v.signal == null) continue;
      under.both++;
      if (v.signal !== r.reading) under.signalDiffers.push(String(v.symbol));
    }
    const [wl] = await sql<{ slot: string; detail: unknown }>`select slot::text as slot, detail from estimates where kind = 'learn1-wl-day' and subject = 'stocks' order by slot desc limit 1`;
    const model = { day: dayOf(wl?.slot), buysHereRatedSellThere: [] as string[], buysHere: 0 };
    if (wl && model.day === last) for (const x of asJson<{ rows?: Array<[string, number, number, number]> }>(wl.detail).rows ?? []) {
      const r = by.get(String(x[0]));
      if (!r || !(Number(r.verdict) > 0)) continue;
      model.buysHere++;
      if (x[2] < 0 || x[3] < 0) model.buysHereRatedSellThere.push(String(x[0]));
    }
    // Concentration: the tradable BUYs by sector against every tradable listing read, and one company listed twice.
    const liquid = rows.filter((r) => r.liquidity === "liquid");
    const count = (xs: readonly Row[]) => Object.fromEntries(Object.entries(xs.reduce<Record<string, number>>((a, r) => ((a[String(r.sector ?? "none")] = (a[String(r.sector ?? "none")] ?? 0) + 1), a), {})).sort((a, b) => b[1] - a[1]));
    const buys = liquid.filter((r) => Number(r.verdict) > 0);
    const seen = new Map<string, string[]>();
    for (const r of buys) {
      const k = String(r.name).toLowerCase().replace(/\b(class|common|ordinary|american depositary|series)\b.*$/, "").replace(/[^a-z0-9]+/g, " ").trim();
      if (k) seen.set(k, [...(seen.get(k) ?? []), String(r.symbol)]);
    }
    return { card, under, model, concentration: { tradableRead: liquid.length, tradableBuys: buys.length, read: count(liquid), buys: count(buys), oneCompanyTwice: [...seen.values()].filter((x) => x.length > 1) } };
  };

  // How old each input behind the columns is (judged against tab-freshness.ts: a session store may miss one session).
  const inputs = async () => ({
    ...(await sql<Row>`select max(sector_asof)::text as sector, max(earnings_asof)::text as earnings, max(si_day)::text as shorts, max(insider_day)::text as insiders, max(built_at)::text as built from screener_rows`)[0],
    ...(await sql<Row>`select max(day)::text as undervalued, max(built_at)::text as undervalued_built from value_rows`)[0],
    stores: await sql<Row>`select key, at::text as at, value->>'day' as day from kv where key = any(${["signals1-today", "spikes", "day-quotes", "board-today", "catalysts-calendar", "screener4-best-card", "screener4-best-rules", "screener2-wide-record", "screener3-opps-record"]}::text[]) order by key`,
    records: await sql<Row>`select kind, count(*)::int as sessions, count(graded_at)::int as graded, min(slot)::text as first, max(slot)::text as last, max(quoted) as newest_names from estimates
      where kind = any(${["signals1-day", "screener2-wide-day", "screener3-opps-day", "screener4-best-day", "learn1-wl-day", "learn5-formula-day", "learn2-laggard-list", "value1-month"]}::text[]) group by kind order by kind`,
  });

  return { ok: true, at: new Date().toISOString(), family: "screener", day: last, spy: spyBars.length, sample: await part(sample), presets: await part(presets), empties: await part(empties), ratings: await part(ratings), inputs: await part(inputs) };
}

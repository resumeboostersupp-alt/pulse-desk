// ratings2: the Screener's stored rows checked against the stores they are made of (screener-audit.ts), run by a person as
// /api/collect?only=audit1&family=screener[&n=50][&s=A,B]. Store reads only, no outside host, nothing written. Each part is
// read on its own: one that fails says so and the rest still run.
import type { Sql } from "../db.ts";
import type { ChallengerRow } from "../ratings4/challengers.ts";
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
  // formulas2: the same one-session spikes left out as the row's own build (formulas2/spikes.ts).
  const confirmed = (await (await import("../pipeline13/price-checks.server.ts")).readPriceChecks(sql))?.spikesConfirmed ?? {};
  for (const [s, p] of packs) out.set(s, { bars: packBars(p.pack, confirmed[s]).map((b) => ({ day: b.day, close: b.close, volume: b.volume ?? null })), from: "pack" });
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

/**
 * ratings4 part c: the two BUY challengers beside the incumbent (register 2026-12-22-ratings4-buy-challengers-forward).
 * Each formation session's kept share, and once its 20th NYSE session is stored, each cell's difference against all BUYs
 * (labels and costs as signals/forward.ts). Read-only: the judgement is worked out here when due, never stored.
 */
async function challengerReport(sql: Sql): Promise<unknown> {
  const { BAR, CHALLENGER_KIND, bothCells, cellReport, keeps, sessionDiff } = await import("../ratings4/challengers.ts");
  const { cost } = await import("../signals/forward.ts");
  const { nextSession } = await import("../nyse-calendar.ts");
  const recs = await sql<{ slot: string; detail: unknown }>`select slot::text as slot, detail from estimates where kind = ${CHALLENGER_KIND} and subject = 'stocks' order by slot`;
  const [top] = await sql<{ day: string | null }>`select max(day)::text as day from closes_daily where symbol = 'SPY'`;
  const stored = dayOf(top?.day);
  const out = { sessions: recs.length, first: dayOf(recs[0]?.slot), formation: [] as unknown[], avoid: [] as Array<{ diff: number; kept: number; of: number }>, abstain: [] as Array<{ diff: number; kept: number; of: number }> };
  for (const r of recs) {
    const d = dayOf(r.slot)!;
    const rows = asJson<{ rows?: ChallengerRow[] }>(r.detail).rows ?? [];
    let h = d;
    for (let i = 0; i < BAR.horizon; i++) h = nextSession(h);
    out.formation.push({ day: d, buys: rows.length, avoidKeeps: rows.filter((x) => keeps("avoid", x) === true).length, avoidApplies: !rows.some((x) => x[4] == null), abstainKeeps: rows.filter((x) => keeps("abstain", x) === true).length, labelsOn: h });
    // algo12: judged once, so only the sessions labelled by the entry's last day and the first 60 of a cell are ever read.
    if (!stored || h > stored || h > BAR.judgeBy || !rows.length) continue;
    const syms = [...rows.map((x) => x[0]), "SPY"];
    const cl = await sql<{ symbol: string; day: string; c: number }>`select symbol, day::text as day, close * adj_factor as c from closes_daily where symbol = any(${syms}::text[]) and day = any(${[d, h]}::date[])`;
    const at = new Map(cl.map((x) => [`${x.symbol}|${dayOf(x.day)}`, Number(x.c)]));
    const spy0 = at.get(`SPY|${d}`), spy1 = at.get(`SPY|${h}`);
    if (!spy0 || !spy1) continue;
    const excess = new Map<string, number>();
    for (const x of rows) {
      const a = at.get(`${x[0]}|${d}`), b = at.get(`${x[0]}|${h}`);
      if (a && b) excess.set(x[0], b / a - 1 - (spy1 / spy0 - 1) - cost(x[5]));
    }
    const av = sessionDiff("avoid", rows, excess), ab = sessionDiff("abstain", rows, excess);
    if (av && out.avoid.length < BAR.minSessions) out.avoid.push(av);
    if (ab && out.abstain.length < BAR.minSessions) out.abstain.push(ab);
  }
  const today = new Date().toISOString().slice(0, 10);
  return { registerId: "2026-12-22-ratings4-buy-challengers-forward", label: "challenger, not tested yet", sessions: out.sessions, first: out.first, formation: out.formation.slice(-10), ...bothCells(cellReport("avoid", out.avoid, today), cellReport("abstain", out.abstain, today)) };
}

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
    // sig11 (G4): the stored dollar volume and its liquidity line from each row's own stored pack (sig11/dollar-check.ts).
    const dollarVol = await part(async () => {
      const [{ readPacks }, { dvCheckRow, dvTally }] = await Promise.all([import("../screener-every.server.ts"), import("../sig11/dollar-check.ts")]);
      const packs = await readPacks(sql, shown.map((r) => r.symbol));
      return dvTally(rows.map((r) => dvCheckRow({ symbol: String(r.symbol), dollarVol: num(r.dollar_vol), dvBasis: (r.dv_basis as string | null) ?? null, liquidity: (r.liquidity as string | null) ?? null }, packs.get(String(r.symbol))?.pack ?? null)));
    });
    return { of: audited.length, columns: tally(audited), dollarVol, off: audited.filter((a) => a.off.length).map((a) => ({ symbol: a.symbol, inScan: a.inScan, bars: a.bars, off: a.off, why: shown.find((r) => r.symbol === a.symbol)?.why ?? null })), symbols: audited.map((a) => a.symbol) };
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
    // ratings3: the Undervalued list by quality tier and verdict, so a change in its BUY count can be read to its cause.
    const tiers = await sql<Row>`select tier, not_buy, count(*)::int as n, min(built_at)::text as built from value_rows group by 1, 2 order by 1, 2`.catch(() => []);
    // ratings4: why the BUY count moves. The list's order is quality tier first, then score, and BUY is the top fifth of
    // that order, so while fewer stocks pass quality than a fifth of the list, every passing stock not read Sell is a
    // BUY whatever its score. byScoreAlone: the BUYs' places when the list is ordered by value score alone. newlyRead:
    // BUYs whose SEC copy was read after the monthly record's formation day (the count's growth from coverage).
    // filedAfterDay: rows whose newest twelve-month figure was filed after the session the list is built for.
    const [cohort] = await sql<{ day: string | null }>`select detail->>'day' as day from estimates where kind = 'value1-month' and subject = 'stocks' order by slot desc limit 1`.catch(() => []);
    const explain = await sql<Row>`with r as (select symbol, not_buy, tier, score, rank, day, row->'asOf'->>'filed' as filed, row->'asOf'->>'secRead' as sec_read,
        rank() over (order by score desc) as by_score, count(*) over () as n from value_rows)
      select count(*) filter (where not_buy = 0)::int as buys, max(n)::int as n, ceil(max(n) / 5.0)::int as top_fifth,
        count(*) filter (where tier = 'passes')::int as passes,
        count(*) filter (where not_buy = 0 and by_score > ceil(n / 5.0))::int as buys_outside_top_fifth_by_score,
        percentile_disc(0.5) within group (order by by_score) filter (where not_buy = 0) as buys_median_place_by_score,
        min(score) filter (where not_buy = 0) as buys_lowest_score,
        count(*) filter (where not_buy = 0 and sec_read::timestamptz > ${cohort?.day ?? "9999-12-31"}::date + 1)::int as buys_sec_read_after_cohort,
        count(*) filter (where filed > day::text)::int as filed_after_day, count(*) filter (where not_buy = 0 and filed > day::text)::int as buys_filed_after_day
      from r`.catch((e: unknown) => [{ error: e instanceof Error ? e.message.slice(0, 160) : "failed" }]);
    Object.assign(under, { tiers, explain: { cohortDay: cohort?.day ?? null, ...(explain[0] ?? {}) } });
    const [wl] = await sql<{ slot: string; detail: unknown }>`select slot::text as slot, detail from estimates where kind = 'learn1-wl-day' and subject = 'stocks' order by slot desc limit 1`;
    const model = { day: dayOf(wl?.slot), buysHereRatedSellThere: [] as string[], buysHere: 0 };
    if (wl && model.day === last) for (const x of asJson<{ rows?: Array<[string, number, number, number]> }>(wl.detail).rows ?? []) {
      const r = by.get(String(x[0]));
      if (!r || !(Number(r.verdict) > 0)) continue;
      model.buysHere++;
      if (x[2] < 0 || x[3] < 0) model.buysHereRatedSellThere.push(String(x[0]));
    }
    // ratings4: buysHereRatedSellThere above is the model's RAW call, which no page shows (every raw call is held to
    // HOLD while its history test has not passed). What a visitor sees is the shown rating (kv learn1-ratings rows:
    // [chance, shown code, raw code, chance5]): shownSellHere lists Screener BUYs the page shows as SELL or STRONG SELL.
    const [lr] = await sql<{ value: unknown }>`select value from kv where key = 'learn1-ratings'`.catch(() => []);
    const lv = lr ? asJson<{ day?: string; rows?: Record<string, [number, number, number, number | null]> }>(lr.value) : null;
    const shown = { day: lv?.day ?? null, rated: 0, notHold: 0, shownSellHere: [] as string[], rawSellHere: 0 };
    for (const [sym, x] of Object.entries(lv?.rows ?? {})) {
      shown.rated++;
      if (x[1] !== 0) shown.notHold++;
      const r = by.get(sym);
      if (!r || !(Number(r.verdict) > 0)) continue;
      if (x[1] < 0) shown.shownSellHere.push(sym);
      if (x[2] < 0) shown.rawSellHere++;
    }
    Object.assign(model, { shown });
    // Concentration: the tradable BUYs by sector against every tradable listing read, and one company listed twice.
    const liquid = rows.filter((r) => r.liquidity === "liquid");
    const count = (xs: readonly Row[]) => Object.fromEntries(Object.entries(xs.reduce<Record<string, number>>((a, r) => ((a[String(r.sector ?? "none")] = (a[String(r.sector ?? "none")] ?? 0) + 1), a), {})).sort((a, b) => b[1] - a[1]));
    const buys = liquid.filter((r) => Number(r.verdict) > 0);
    const seen = new Map<string, string[]>();
    for (const r of buys) {
      const k = String(r.name).toLowerCase().replace(/\b(class|common|ordinary|american depositary|series)\b.*$/, "").replace(/[^a-z0-9]+/g, " ").trim();
      if (k) seen.set(k, [...(seen.get(k) ?? []), String(r.symbol)]);
    }
    const challengers = await challengerReport(sql).catch((e: unknown) => ({ error: e instanceof Error ? e.message.slice(0, 160) : "failed" }));
    return { card, under, model, challengers, concentration: { tradableRead: liquid.length, tradableBuys: buys.length, read: count(liquid), buys: count(buys), oneCompanyTwice: [...seen.values()].filter((x) => x.length > 1) } };
  };

  // How old each input behind the columns is (judged against tab-freshness.ts: a session store may miss one session).
  const inputs = async () => ({
    ...(await sql<Row>`select max(sector_asof)::text as sector, max(earnings_asof)::text as earnings, max(si_day)::text as shorts, max(insider_day)::text as insiders, max(built_at)::text as built from screener_rows`)[0],
    ...(await sql<Row>`select max(day)::text as undervalued, max(built_at)::text as undervalued_built from value_rows`)[0],
    stores: await sql<Row>`select key, at::text as at, value->>'day' as day from kv where key = any(${["signals1-today", "spikes", "day-quotes", "board-today", "catalysts-calendar", "screener4-best-card", "screener4-best-rules", "screener2-wide-record", "screener3-opps-record"]}::text[]) order by key`,
    records: await sql<Row>`select kind, count(*)::int as sessions, count(graded_at)::int as graded, min(slot)::text as first, max(slot)::text as last, max(quoted) as newest_names from estimates
      where kind = any(${["signals1-day", "screener2-wide-day", "screener3-opps-day", "screener4-best-day", "learn1-wl-day", "learn5-formula-day", "learn2-laggard-list", "value1-month"]}::text[]) group by kind order by kind`,
  });

  // ratings3: one stock's rating in three places. (1) Each forward record of the newest session against the Screener
  // rows it was taken from; (2) the Best buys record's top ten against the BUYs of its own session; (3) the stock's own
  // page: its Signal card worked out on the server exactly as the page does (assetSignalFor, then the same pure steps),
  // as of the row's session, for up to 16 rows (8 BUYs, 8 others) drawn by hash, or the symbols asked for.
  const agree = async () => {
    const { isBuyCode, indicatorRead, indicatorRule, cardReading, verdictOf } = await import("../signals/asset-signal.ts");
    const { assetSignalFor } = await import("../signals/asset-signal.server.ts");
    const { fnv1a } = await import("../signals/forward.ts");
    const rows = await sql<Row>`select symbol, verdict, reading, in_scan, why from screener_rows where day = ${last}::date and kind in ('stock', 'adr')`;
    const by = new Map(rows.map((r) => [String(r.symbol), r]));
    const rowBuy = (r: Row | undefined) => (r ? isBuyCode(r.verdict == null ? null : Number(r.verdict)) : null);
    const recs = await sql<{ kind: string; slot: string; detail: unknown }>`select kind, slot::text as slot, detail from estimates
      where kind = any(${["signals1-day", "screener2-wide-day", "screener3-opps-day"]}::text[]) and subject = 'stocks' and slot = ${last}`;
    const records: Record<string, { rows: number; onScreener: number; buyBoth: number; differ: string[] }> = {};
    for (const r of recs) {
      const list = asJson<{ rows?: unknown[][] }>(r.detail).rows ?? [];
      const t = { rows: list.length, onScreener: 0, buyBoth: 0, differ: [] as string[] };
      for (const x of list) {
        const row = by.get(String(x[0]));
        if (!row) continue;
        t.onScreener++;
        // signals1-day: [symbol, reading, ...]; screener2-wide-day: [symbol, reading, verdict, ...]; screener3-opps-day: every row is a BUY.
        const recBuy = r.kind === "screener3-opps-day" ? true : r.kind === "screener2-wide-day" ? isBuyCode(Number(x[2])) : x[1] === "buy";
        if (recBuy && rowBuy(row)) t.buyBoth++;
        if (recBuy !== rowBuy(row)) t.differ.push(String(x[0]));
      }
      records[r.kind] = { ...t, differ: t.differ.slice(0, 20) };
    }
    const [best] = await sql<{ slot: string; detail: unknown }>`select slot::text as slot, detail from estimates where kind = 'screener4-best-day' and subject = 'stocks' order by slot desc limit 1`;
    let bestTop: unknown = "no Best buys session written yet";
    if (best) {
      const top = (asJson<{ top?: unknown[][] }>(best.detail).top ?? []).map((x) => String(x[0]));
      const same = await sql<Row>`select symbol, verdict from screener_rows where day = ${dayOf(best.slot)}::date and symbol = any(${top}::text[])`;
      const of = new Map(same.map((r) => [String(r.symbol), r]));
      bestTop = { day: dayOf(best.slot), top: top.length, buyOnScreener: top.filter((x) => rowBuy(of.get(x))).length, notBuy: top.filter((x) => rowBuy(of.get(x)) === false), notFound: top.filter((x) => !of.has(x)) };
    }
    const picked = o.symbols?.length
      ? [...o.symbols]
      : (() => {
          const order = [...rows].sort((a, b) => fnv1a(`${String(a.symbol)}|${last}`) - fnv1a(`${String(b.symbol)}|${last}`));
          return [...order.filter((r) => rowBuy(r)).slice(0, 8), ...order.filter((r) => rowBuy(r) === false).slice(0, 8)].map((r) => String(r.symbol));
        })();
    const asOf = new Date(`${last}T23:59:00Z`);
    const page: Array<{ symbol: string; row: number | null; page: number | null; bars: number; same: boolean; sameCode: boolean; rowWhy: unknown }> = [];
    for (const s of picked.slice(0, 16)) {
      const a = await assetSignalFor(sql, { kind: "equity", id: s }, asOf).catch(() => null);
      const read = a?.bars ? indicatorRead(a.bars, "equity", a.bench) : null;
      const rule = read ? indicatorRule(read.facts, read.bars) : null;
      const v = a ? verdictOf(cardReading(rule, a.firing, a.ruleRecord), rule, read?.facts ?? null) : null;
      const row = by.get(s);
      const rv = row?.verdict == null ? null : Number(row.verdict);
      // ratings4: the page's "not enough data" (-7) and a Screener row with no reading say the same thing, and the
      // reason code must match too (SITM on 2026-12-21: the row read Sell, -1, the page other, -6: both NOT A BUY).
      const noneBoth = rv == null && v?.code === -7;
      page.push({ symbol: s, row: rv, page: v?.code ?? null, bars: a?.bars?.length ?? 0, same: noneBoth || (v != null && rv != null && isBuyCode(v.code) === isBuyCode(rv)), sameCode: noneBoth || (v != null && rv === v.code), rowWhy: rv == null ? (row?.why ?? null) : null });
    }
    // The Signal card's closes are the scan's rows joined to closes_daily (closes-daily.ts unionSeries). Where the two
    // disagree and no clean change of share basis is found, the scan's own close wins: SITM on 2026-12-21 read Sell on
    // closes three times too high before its split. The join's own tally of such stocks, as last kept.
    const [u] = await sql<{ value: unknown; at: string }>`select value, at::text as at from kv where key = 'closes-daily-union'`.catch(() => []);
    const union = u ? { at: u.at, ...asJson<Record<string, unknown>>(u.value) } : null;
    // ratings4 (register 2026-12-22-ratings4-union-long-store-wins): the stocks the tally names, each day the two stores
    // disagree, with Marketstack's stored bar where it has the day. Since the amendment the long store's close is used.
    const named = [...new Set((((union as { examples?: unknown } | null)?.examples as string[] | undefined) ?? []).map((e) => e.split(":")[0]).filter((x) => /^[A-Z0-9.\-]{1,12}$/.test(x)))].slice(0, 8);
    const unionDays = named.length
      ? await sql<Row>`select s.symbol, s.day::text as day, s.close as scan, c.close * c.adj_factor as long, m.close as marketstack from screen_days s
          join closes_daily c on c.symbol = s.symbol and c.day = s.day
          left join marketstack_queue q on q.symbol = s.symbol left join marketstack_eod m on m.symbol = q.ms_symbol and m.day = s.day
          where s.symbol = any(${named}::text[]) and s.day > ${last}::date - 60 and abs(ln(c.close * c.adj_factor / nullif(s.close, 0))) > 0.005 order by 1, 2`.catch((e: unknown) => [{ error: e instanceof Error ? e.message.slice(0, 160) : "failed" }])
      : [];
    return { records, bestTop, union, unionDays, page: { checked: page.length, sameBuy: page.filter((x) => x.same).length, sameCode: page.filter((x) => x.sameCode).length, differ: page.filter((x) => !x.same || !x.sameCode), rows: page } };
  };

  return { ok: true, at: new Date().toISOString(), family: "screener", day: last, spy: spyBars.length, sample: await part(sample), presets: await part(presets), empties: await part(empties), ratings: await part(ratings), inputs: await part(inputs), agree: await part(agree) };
}

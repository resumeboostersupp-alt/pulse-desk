// Collector step "range record" (models5 stage A, 2026-12-12; rules in range-record.ts; register
// 2026-12-12-m5-shown-ranges-forward and 2026-12-12-m5-conformal-stocks-forward).
//
// Each run:
//   1. writes one "m5-range" row for every cross-asset and stock-fund range the pages issue for the open week or
//      month (the same issuing functions the pages call: Yahoo's daily chart, the readers' own hour-long cache), at
//      most once every 6 hours;
//   2. on the last closed session of a week, writes the week's "m5-stock-ranges-day" row from closes_daily, the stored
//      earnings calendar and the swing step's stored view (store only);
//   3. grades rows that are due: ranges from the issuing reader's series, the weekly stock row from closes_daily;
//   4. keeps the running record in kv "m5-range-record" for the page.
// A stock's 12-month range is written by the price-target read when a person opens the stock (writeOwnRange).
// Nothing is ever rewritten; a missed period is not back-filled.
import { RANGE_MARKETS, seriesFromChart, type Series, type YahooChart } from "./ranges.ts";
import { fundSeriesFromChart, type FundChart, type FundSeries } from "./stock-ranges-live.ts";
import { lastClosedSession, nextSession, sessionsBetween, SPECIAL_CLOSURES } from "./nyse-calendar.ts";
import { LIST_WAIT, noPricesNote, realSessionAfter } from "./audit37/due-day.ts";
import { parseYahooMonthly, type OwnTarget } from "./price-target.ts";
import type { FrozenTable } from "./conformal.ts";
import { ASSETS_FWD_ID, CONFORMAL_FWD_ID, CONFORMAL_STOCK_RULE, conformalGroups, RANGE_KIND, RECORD_RULE, SHOWN_ID, STOCK_DAY_KIND, gradeRange, gradeStockDay, modelRecord, rangeRow, stockDay, type Closes, type Drawer, type ModelRecord, type RangeDetail, type RangeOutcome, type StockDayDetail, type StockDayOutcome, type Tally } from "./range-record.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;
type Fetcher = typeof fetch;

export const RECORD_KEY = "m5-range-record";
const STAMP_KEY = "m5-range-written";
const REFUSAL_KEY = "m5-range-refusal";
const HOURS = 3600_000;
const UA = "Mozilla/5.0 (compatible; PulseDesk/1.0)";
const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

async function kvGet<T>(sql: Sql, key: string): Promise<T | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return row ? asJson<T>(row.value) : null;
}
async function kvSet(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}

/** The session `n` sessions after `day`. */
export function sessionsAfter(day: string, n: number): string {
  let d = day;
  for (let i = 0; i < n; i++) d = nextSession(d);
  return d;
}

type Row = { subject: string; slot: string; dueAt: string; quoted: number; detail: unknown };
async function insertRows(sql: Sql, kind: string, rows: Row[]): Promise<number> {
  if (!rows.length) return 0;
  const written = await sql<{ id: number }>`
    insert into estimates (kind, subject, slot, due_at, quoted, detail)
    select ${kind}, r.subject, r.slot, r.due_at::timestamptz, r.quoted, r.detail
    from jsonb_to_recordset(${JSON.stringify(rows.map((r) => ({ subject: r.subject, slot: r.slot, due_at: r.dueAt, quoted: r.quoted, detail: r.detail })))}::jsonb) as r(subject text, slot text, due_at text, quoted float8, detail jsonb)
    on conflict (kind, subject, slot) do nothing
    returning id`;
  return written.length;
}

// ------------------------------------------------------------------ 1. the shown ranges

/** Writes the open period's ranges as the pages issue them. At most once every 6 hours. */
export async function writeShownRanges(sql: Sql, now = Date.now()): Promise<string> {
  const stamp = await kvGet<{ at: string }>(sql, STAMP_KEY);
  if (stamp?.at && now - Date.parse(stamp.at) < 6 * HOURS) return "ranges: written in the last 6 hours";
  const iso = new Date(now).toISOString();
  const rows: Row[] = [];
  const [{ rangesNow }, { fundRangesNow }] = await Promise.all([import("./ranges.functions.ts"), import("./stock-ranges-live.functions.ts")]);
  const x = await rangesNow();
  for (const m of x.markets)
    for (const h of m.horizons) {
      const r = rangeRow({ model: "xasset", market: m.yahoo, horizon: h.horizon, origin: h.issued.originDate, target: h.issued.targetDate, period: h.issued.targetPeriod, originValue: h.issued.priceAtOrigin, ranges: h.issued.ranges, now: iso });
      if (r) rows.push(r);
    }
  const f = await fundRangesNow();
  for (const m of f.markets) {
    if (!m.issued) continue;
    const r = rangeRow({ model: "stock-fund", market: m.symbol, horizon: "week", origin: m.issued.originDate, target: m.issued.targetFriday, period: m.issued.targetWeek, originValue: m.issued.closeAtOrigin, ranges: m.issued.ranges, now: iso });
    if (r) rows.push(r);
  }
  // The conformal asset ranges (2026-12-13-m5-conformal-assets-forward): one row per market, horizon and origin bar.
  const { conformalAssetsNow } = await import("./conformal-assets.functions.ts");
  const ca = await conformalAssetsNow();
  for (const m of ca.markets)
    for (const a of m.ranges) {
      const r = rangeRow({ model: "conformal-asset", market: m.yahoo, horizon: `${a.h} bars`, origin: a.origin, target: a.target, period: a.origin, originValue: a.close, ranges: a.ranges.map((x) => [x[0], x[1], x[2]]), now: iso, group: a.group, tableThrough: a.through });
      if (r) rows.push(r);
    }
  const wrote = await insertRows(sql, RANGE_KIND, rows);
  await kvSet(sql, STAMP_KEY, { at: iso, issued: rows.length, wrote });
  return `ranges: ${wrote} new of ${rows.length} issued`;
}

/** A stock's own 12-month range, written once a month when its page is read (price-target.server.ts). Never throws. */
export async function writeOwnRange(sql: Sql, symbol: string, own: OwnTarget, now: Date): Promise<void> {
  try {
    const lo = Math.log(own.r80[0] / own.setClose), hi = Math.log(own.r80[1] / own.setClose);
    const lo50 = Math.log(own.r50[0] / own.setClose), hi50 = Math.log(own.r50[1] / own.setClose);
    if (![lo, hi, lo50, hi50].every(Number.isFinite) || !(hi > lo)) return;
    // The target month's last day; the row is due a week into the month after it, when that month's bar is finished.
    const [y, m] = own.forMonth.split("-").map(Number);
    const target = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
    const detail: RangeDetail = { test: SHOWN_ID, model: "price-12m", market: symbol, horizon: "12 months", origin: own.setAt, target, edges: [{ level: 0.5, lo: lo50, hi: hi50 }, { level: 0.8, lo, hi }], originValue: own.setClose, writtenAt: now.toISOString() };
    await insertRows(sql, RANGE_KIND, [{ subject: `price-12m:${symbol}`, slot: own.setAt, dueAt: new Date(Date.parse(`${target}T22:00:00Z`) + 7 * 86400_000).toISOString(), quoted: 0.8, detail }]);
  } catch {
    // The card never fails for its record.
  }
}

type Got = { json: unknown } | { refused: number } | null;
async function get(url: string, fetchImpl: Fetcher): Promise<Got> {
  try {
    const res = await fetchImpl(url, { headers: { Accept: "application/json", "User-Agent": UA }, signal: AbortSignal.timeout(15000) });
    const type = res.headers.get("content-type") ?? "";
    if (res.status === 403 || res.status === 418 || res.status === 429 || res.status === 451 || /text\/html/i.test(type)) return { refused: res.status };
    if (res.status !== 200) return null;
    return { json: await res.json() };
  } catch {
    return null;
  }
}

/** Grades due "m5-range" rows. One read per market; stops for a day at the first refusal. */
export async function gradeShownRanges(sql: Sql, now = Date.now(), fetchImpl: Fetcher = fetch, until = now + 20_000): Promise<string> {
  const due = await sql<{ id: number; subject: string; detail: unknown }>`select id, subject, detail from estimates where kind = ${RANGE_KIND} and graded_at is null and due_at <= ${new Date(now).toISOString()}::timestamptz order by due_at limit 60`;
  if (!due.length) return "ranges: nothing due";
  const refusal = await kvGet<{ at: string }>(sql, REFUSAL_KEY);
  if (refusal?.at && now - Date.parse(refusal.at) < 24 * HOURS) return `ranges: ${due.length} due; the price source refused a request in the last day, so nothing is asked`;
  const today = new Date(now).toISOString().slice(0, 10);
  const byMarket = new Map<string, Array<{ id: number; detail: RangeDetail }>>();
  for (const r of due) {
    const d = asJson<RangeDetail>(r.detail);
    const key = `${d.model}|${d.market}`;
    byMarket.set(key, [...(byMarket.get(key) ?? []), { id: r.id, detail: d }]);
  }
  let graded = 0, waiting = 0, asked = 0;
  for (const [key, list] of byMarket) {
    if (Date.now() >= until || asked >= 12) break;
    const [model, market] = key.split("|");
    asked++;
    const monthly = model === "price-12m";
    const got = await get(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(market)}?${monthly ? "interval=1mo&range=5y" : `period1=0&period2=${Math.floor(now / 1000)}&interval=1d${model === "stock-fund" ? "&events=div" : ""}`}`, fetchImpl);
    if (got && "refused" in got) {
      await kvSet(sql, REFUSAL_KEY, { host: "query1.finance.yahoo.com", status: got.refused, at: new Date(now).toISOString() });
      return `ranges: graded ${graded}; the price source refused (${got.refused}); not asked again for a day`;
    }
    if (!got) { waiting += list.length; continue; }
    let series: { dates: readonly string[]; ret: ArrayLike<number> } | null = null;
    try {
      if (monthly) {
        // Months as dates (the month's last day) and log moves between finished monthly bars.
        const bars = parseYahooMonthly(got.json, today.slice(0, 7));
        series = { dates: bars.map((b) => b.month), ret: bars.map((b, i) => (i ? Math.log(b.close / bars[i - 1].close) : 0)) };
      } else if (model === "stock-fund") {
        const s: FundSeries | null = fundSeriesFromChart(got.json as FundChart);
        series = s ? { dates: s.dates, ret: s.ret } : null;
      } else {
        const kind = RANGE_MARKETS.find((m) => m.yahoo === market)?.kind;
        const s: Series | null = kind ? seriesFromChart(got.json as YahooChart, kind) : null;
        series = s ? { dates: s.dates, ret: s.ret } : null;
      }
    } catch {
      series = null;
    }
    if (!series) { waiting += list.length; continue; }
    for (const r of list) {
      // The 12-month range's origin and target are months: compare on months.
      const d = monthly ? { ...r.detail, target: r.detail.target.slice(0, 7) } : r.detail;
      const out: RangeOutcome | null = gradeRange(d, series, monthly ? today.slice(0, 7) : today);
      if (!out) { waiting++; continue; }
      const hit = "dropped" in out ? null : out.side === "inside";
      await sql`update estimates set graded_at = now(), hit = ${hit}, outcome = ${JSON.stringify(out)}::jsonb where id = ${r.id} and graded_at is null`;
      graded++;
    }
  }
  return `ranges: graded ${graded} of ${due.length} due${waiting ? `, ${waiting} waiting for the period's last row` : ""}`;
}

// ------------------------------------------------------------------ 2. the week's stock row

async function closesBetween(sql: Sql, from: string, to: string, symbols?: readonly string[]): Promise<Map<string, Closes>> {
  const rows = symbols
    ? await sql<{ symbol: string; d: string[]; c: number[] }>`select symbol, array_agg(day::text order by day) as d, array_agg(close * adj_factor order by day) as c from closes_daily where symbol = any(${symbols as string[]}::text[]) and day >= ${from}::date and day <= ${to}::date group by symbol`
    : await sql<{ symbol: string; d: string[]; c: number[] }>`select symbol, array_agg(day::text order by day) as d, array_agg(close * adj_factor order by day) as c from closes_daily where day >= ${from}::date and day <= ${to}::date group by symbol`;
  return new Map(rows.map((r) => [String(r.symbol).toUpperCase(), { d: r.d.map((x) => String(x).slice(0, 10)), c: r.c.map(Number) }]));
}

/** The frozen conformal tables, when the history test's verdict lets a range be issued. */
export async function conformalTables(): Promise<{ h5: FrozenTable; h20: FrozenTable } | null> {
  const { m5Stocks } = await import("./models5-ranges-results.ts");
  if (m5Stocks.verdict !== "passed" && m5Stocks.verdict !== "passed in part") return null;
  const of = (h: number) => {
    const r = m5Stocks.horizons.find((x) => x.h === h);
    return r && (r.verdict === "passed" || r.verdict === "passed in part") && r.frozen ? (r.frozen as unknown as FrozenTable) : null;
  };
  const h5 = of(5), h20 = of(20);
  return h5 && h20 ? { h5, h20 } : null;
}

type SwingView = { day?: string; rows?: Array<{ s: string; ret?: { lo: number; hi: number } | null; swing20?: number | null; horizons?: Record<string, number> }> };

/** Writes the week's row once, on the week's last closed session. Store only. */
export async function writeStockDay(sql: Sql, now = Date.now()): Promise<string> {
  const day = lastClosedSession(now);
  const next = nextSession(day);
  // The last session of its week: the next session falls in a later Monday-to-Sunday week.
  const monday = (d: string) => { const t = Date.parse(`${d}T00:00:00Z`); return t - ((new Date(t).getUTCDay() + 6) % 7) * 86400_000; };
  if (monday(next) === monday(day)) return `stock ranges: ${day} is not the last session of its week`;
  const had = await sql<{ id: number }>`select id from estimates where kind = ${STOCK_DAY_KIND} and subject = 'stocks' and slot = ${day} limit 1`;
  if (had.length) return `stock ranges: ${day} already written`;
  const stored = await sql<{ n: number }>`select count(*)::int as n from closes_daily where day = ${day}::date`;
  if ((stored[0]?.n ?? 0) < RECORD_RULE.minUniverse) return `stock ranges: waits for the closes of ${day} (${stored[0]?.n ?? 0} stored)`;
  const from = new Date(Date.parse(`${day}T00:00:00Z`) - 600 * 86400_000).toISOString().slice(0, 10);
  const series = await closesBetween(sql, from, day);
  const next45 = await kvGet<{ recs?: Record<string, { e?: [string, string, 0 | 1] }> }>(sql, "catalysts-next");
  const earnings = new Map<string, string>();
  for (const [s, r] of Object.entries(next45?.recs ?? {})) if (Array.isArray(r?.e) && /^\d{4}-\d{2}-\d{2}$/.test(String(r.e[0]))) earnings.set(s.toUpperCase(), r.e[0]);
  const view = await kvGet<SwingView>(sql, "swing2-today");
  const drawer = new Map<string, Drawer>();
  if (view?.day === day)
    for (const r of view.rows ?? []) {
      const ret = r.ret && Number.isFinite(r.ret.lo) && Number.isFinite(r.ret.hi) ? r.ret : null;
      const hit5 = r.horizons?.hit5 ?? null, dd5 = r.horizons?.dd5 ?? null;
      if (ret || hit5 != null || dd5 != null) drawer.set(r.s.toUpperCase(), { lo: ret?.lo ?? null, hi: ret?.hi ?? null, swing: ret ? (r.swing20 ?? null) : null, hit5, dd5 });
    }
  const tables = await conformalTables().catch(() => null);
  const detail: StockDayDetail = stockDay({ day, series, earnings, windowEnd: { h5: sessionsAfter(day, 5), h20: sessionsAfter(day, 20) }, tables, drawer, now: new Date(now).toISOString() });
  if (!detail.rows.length) return `stock ranges: nothing to write for ${day} (${detail.universe} stocks stored)`;
  const due = new Date(Date.parse(`${sessionsAfter(day, 20)}T22:30:00Z`)).toISOString();
  const wrote = await insertRows(sql, STOCK_DAY_KIND, [{ subject: "stocks", slot: day, dueAt: due, quoted: 0.8, detail }]);
  return wrote ? `stock ranges: ${day} written (${detail.rows.length} stocks${detail.conformal ? "" : "; drawer figures only"}; ${drawer.size} with the swing drawer's interval)` : `stock ranges: ${day} already written`;
}

export async function gradeStockDays(sql: Sql, now = Date.now(), closed: ReadonlySet<string> = SPECIAL_CLOSURES): Promise<string> {
  const due = await sql<{ id: number; slot: string; detail: unknown }>`select id, slot, detail from estimates where kind = ${STOCK_DAY_KIND} and subject = 'stocks' and graded_at is null and due_at <= ${new Date(now).toISOString()}::timestamptz order by slot limit 2`;
  let graded = 0, waiting = 0;
  const shut: string[] = [];
  for (const rec of due) {
    const d = asJson<StockDayDetail>(rec.detail);
    // kpm185 (audit37 before it): a day on the list of closed days is not one of the 5 or 20 sessions (audit37/due-day.ts).
    const out5 = realSessionAfter(rec.slot, 5, closed), out20 = realSessionAfter(rec.slot, 20, closed);
    const have = await sql<{ n: number }>`select count(*)::int as n from closes_daily where day = ${out20}::date`;
    if ((have[0]?.n ?? 0) < RECORD_RULE.minUniverse) {
      waiting++;
      const [later] = await sql<{ n: number }>`select count(*)::int as n from closes_daily where day = ${nextSession(out20)}::date`;
      if (!(have[0]?.n ?? 0) && Number(later?.n ?? 0) >= RECORD_RULE.minUniverse) shut.push(out20);
      continue;
    }
    // kpm185: a session inside the 20 without a single price, and not on the list: a person looks first, for LIST_WAIT sessions at the most.
    const stored = new Set((await sql<{ day: string }>`select distinct day::text as day from closes_daily where day > ${rec.slot}::date and day < ${out20}::date`).map((r) => r.day));
    const bare = Array.from({ length: 19 }, (_, i) => realSessionAfter(rec.slot, i + 1, closed)).filter((x) => !stored.has(x));
    if (bare.length && sessionsBetween(out20, new Date(now).toISOString().slice(0, 10)) <= LIST_WAIT) {
      waiting++;
      shut.push(...bare);
      continue;
    }
    const series = await closesBetween(sql, rec.slot, out20, d.rows.map((r) => r[0]));
    const out: StockDayOutcome = gradeStockDay(d, series, out5, out20);
    await sql`update estimates set graded_at = now(), hit = null, outcome = ${JSON.stringify(out)}::jsonb where id = ${rec.id} and graded_at is null`;
    graded++;
  }
  return `stock ranges: graded ${graded}${waiting ? `, ${waiting} waiting for closes` : ""}${[...new Set(shut)].map((d) => `; ${noPricesNote(d)}`).join("")}`;
}

// ------------------------------------------------------------------ 4. the running record

export type RangeRecord = { at: string; models: ModelRecord[]; challenger: { n: number; conformalHeld: number | null; drawerHeld: number | null; conformalScore: number | null; drawerScore: number | null; line: string } | null; tests: string[] };

export async function buildRecord(sql: Sql, now = Date.now()): Promise<RangeRecord> {
  const rows = await sql<{ model: string; written: number; graded: number; held: number; below: number; above: number; periods: number; first: string | null; last: string | null }>`
    select detail->>'model' as model, count(*)::int as written,
      count(*) filter (where hit is not null)::int as graded,
      count(*) filter (where hit)::int as held,
      count(*) filter (where outcome->>'side' = 'below')::int as below,
      count(*) filter (where outcome->>'side' = 'above')::int as above,
      count(distinct slot) filter (where hit is not null)::int as periods,
      min(detail->>'target') as first, max(detail->>'target') as last
    from estimates where kind = ${RANGE_KIND} and detail->>'model' <> 'conformal-asset' group by 1`;
  const models: ModelRecord[] = [];
  for (const id of ["xasset", "stock-fund", "price-12m"] as const) {
    const r = rows.find((x) => x.model === id);
    // dataaudit9 G2: model 3 (price-12m) reads at 60 graded stocks, with no floor on distinct periods (the entry's rule).
    models.push(modelRecord(id, { n: r?.graded ?? 0, held: r?.held ?? 0, below: r?.below ?? 0, above: r?.above ?? 0 }, r?.written ?? 0, r?.periods ?? 0, r?.first ?? null, r?.last ?? null, id === "price-12m" ? { readPeriods: 1 } : {}));
  }
  // The conformal asset ranges, per horizon; periods are distinct origin weeks (the entry's read rule).
  const ca = await sql<{ h: string; written: number; graded: number; held: number; below: number; above: number; periods: number; first: string | null; last: string | null }>`
    select detail->>'horizon' as h, count(*)::int as written,
      count(*) filter (where hit is not null)::int as graded,
      count(*) filter (where hit)::int as held,
      count(*) filter (where outcome->>'side' = 'below')::int as below,
      count(*) filter (where outcome->>'side' = 'above')::int as above,
      count(distinct date_trunc('week', (detail->>'origin')::date)) filter (where hit is not null)::int as periods,
      min(detail->>'target') as first, max(detail->>'target') as last
    from estimates where kind = ${RANGE_KIND} and detail->>'model' = 'conformal-asset' group by 1`;
  for (const h of [5, 20] as const) {
    const r = ca.find((x) => x.h === `${h} bars`);
    models.push(modelRecord(`conformal-asset-${h}`, { n: r?.graded ?? 0, held: r?.held ?? 0, below: r?.below ?? 0, above: r?.above ?? 0 }, r?.written ?? 0, r?.periods ?? 0, r?.first ?? null, r?.last ?? null, { readAt: 120 }));
  }
  const days = await sql<{ slot: string; outcome: unknown }>`select slot, outcome from estimates where kind = ${STOCK_DAY_KIND} and subject = 'stocks' order by slot`;
  const outs = days.filter((d) => d.outcome != null).map((d) => asJson<StockDayOutcome>(d.outcome));
  const sum = (f: (o: StockDayOutcome) => Tally): Tally => outs.reduce((t, o) => { const x = f(o); return { n: t.n + x.n, held: t.held + x.held, below: t.below + x.below, above: t.above + x.above }; }, { n: 0, held: 0, below: 0, above: 0 });
  const first = days[0]?.slot ?? null, last = days.at(-1)?.slot ?? null;
  models.push(modelRecord("drawer-interval", sum((o) => o.drawer), days.length, outs.filter((o) => o.drawer.n).length, first, last));
  const sw = outs.reduce((t, o) => ({ n: t.n + o.swing.n, within: t.within + o.swing.within }), { n: 0, within: 0 });
  models.push(modelRecord("drawer-swing", { n: sw.n, held: sw.within, below: 0, above: sw.n - sw.within }, days.length, outs.filter((o) => o.swing.n).length, first, last, { level: false }));
  // dataaudit9 G1: the conformal stock ranges are read under their own entry's rule (CONFORMAL_STOCK_RULE), groups included.
  const groupsOf = (pick: (o: StockDayOutcome) => Record<string, Tally>): Record<string, Tally> => {
    const all: Record<string, Tally> = {};
    for (const o of outs) for (const [k, x] of Object.entries(pick(o) ?? {})) {
      const t = (all[k] ??= { n: 0, held: 0, below: 0, above: 0 });
      t.n += x.n; t.held += x.held; t.below += x.below; t.above += x.above;
    }
    return all;
  };
  const C = CONFORMAL_STOCK_RULE;
  const conformalOpts = (byGroup: Record<string, Tally>) => ({ readAt: C.readAt, readPeriods: C.readPeriods, holding: C.holding, groups: conformalGroups(byGroup), groupHolding: C.groupHolding, groupMin: C.groupMin });
  models.push(modelRecord("conformal-5", sum((o) => o.conformal5), days.length, outs.filter((o) => o.conformal5.n).length, first, last, conformalOpts(groupsOf((o) => o.byGroup5))));
  models.push(modelRecord("conformal-20", sum((o) => o.conformal20), days.length, outs.filter((o) => o.conformal20.n).length, first, last, conformalOpts(groupsOf((o) => o.byGroup20))));
  const both = outs.reduce((t, o) => ({ n: t.n + o.both.n, c: t.c + o.both.conformalHeld, d: t.d + o.both.drawerHeld, cs: t.cs + o.both.conformalScore, ds: t.ds + o.both.drawerScore }), { n: 0, c: 0, d: 0, cs: 0, ds: 0 });
  const challenger = both.n
    ? { n: both.n, conformalHeld: both.c / both.n, drawerHeld: both.d / both.n, conformalScore: both.cs / both.n, drawerScore: both.ds / both.n, line: `On the ${both.n.toLocaleString("en-US")} stock-ranges that have both: the conformal range held ${Math.round((both.c / both.n) * 100)} in 100, the drawer's interval ${Math.round((both.d / both.n) * 100)} in 100.` }
    : null;
  return { at: new Date(now).toISOString(), models, challenger, tests: [SHOWN_ID, CONFORMAL_FWD_ID, ASSETS_FWD_ID] };
}

/** The page's read: the kept record, or null before the step has run. */
export async function readRangeRecord(sql: Sql): Promise<RangeRecord | null> {
  return kvGet<RangeRecord>(sql, RECORD_KEY);
}

/** The collector step. Never throws past its own note. */
export async function runRangeRecord(sql: Sql, until: number, now = Date.now(), fetchImpl: Fetcher = fetch): Promise<string> {
  const note = async (name: string, p: () => Promise<string>) => p().catch((e) => `${name} failed: ${e instanceof Error ? e.message : String(e)}`);
  const parts: string[] = [];
  parts.push(await note("stock ranges write", () => writeStockDay(sql, now)));
  parts.push(await note("stock ranges grade", () => gradeStockDays(sql, now)));
  if (until - Date.now() > 25_000) {
    parts.push(await note("ranges write", () => writeShownRanges(sql, now)));
    parts.push(await note("ranges grade", () => gradeShownRanges(sql, now, fetchImpl, Math.min(until - 3_000, Date.now() + 20_000))));
  } else parts.push("ranges skipped: out of time");
  parts.push(await note("stage b", async () => (await import("./stage-b.server.ts")).runStageB(sql, now, fetchImpl)));
  await note("record", async () => { await kvSet(sql, RECORD_KEY, await buildRecord(sql, now)); return ""; });
  return parts.join("; ");
}

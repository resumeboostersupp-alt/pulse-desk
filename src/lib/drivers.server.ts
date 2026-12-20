// "What's pushing this stock": the stored readings per stock, assembled from stores other readers already write.
// No new host is read here. Reads: kv "explosive-board" (the board's rows and assets), the squeeze watch view, the
// Under $10 context (cheap-context.server.ts) and lists (cheap-forward.server.ts), the catalyst index, the
// analyst-insider snapshots (api.nasdaq.com reader, its shared refusal record), stored halts, and the Live tab's
// sector-fund spark (live-now.server.ts loadIntraday: the one Yahoo reader it already uses, kept 5 minutes).
// The stock page may also read one stock's catalysts through loadStockCatalysts (its own rule) and its options lean.
//
// Forward record (register 2026-12-07-drivers-ensemble-forward): collectDriversRecord writes one row a session from
// the Explosive board's charted rows; gradeDriversRecord grades it 5 sessions later through the board's spark reader.
import type { Sql } from "./db.ts";
import { catalystsFor, recordOfLite, sectorTag, type Catalyst } from "./catalysts.ts";
import { pileDirection } from "./cash-pile.ts";
import { addDays, isSession, lastClosedSession, newYorkNow, nextSession } from "./nyse-calendar.ts";
import { afterClose, SETTLE_MINUTES } from "./collector-rules.ts";
import { FEATURE_IDS, FORWARD_ID, VERSION, chanceWith, percentileRanksOf, type FeatureId } from "./drivers.ts";
import { liveFeatures, type DriverInput, type Sourced } from "./drivers-live.ts";
import type { BoardRow } from "./explosive-board.ts";
import { LEAN_WORDS } from "./cheap-context.ts";
import type { ExplosiveBoard as BoardT } from "./explosive-board.server.ts";
import { packDriversView, type PackedDriversView } from "./drivers-pack.ts";

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const src = <T,>(v: T | null | undefined, s: string, at: string | null): Sourced<T> | null => (v == null || (typeof v === "number" && !Number.isFinite(v)) ? null : { v, src: s, at });

export type DriversList = "explosive" | "under10";

export type DriversView = {
  list: DriversList;
  day: string | null;
  builtAt: string;
  rows: DriverInput[];
  /** Each stock's percentile among the list's rows (frozen-fit inputs; display of a chance only if a horizon passed). */
  ranks: Record<string, { dtc: number | null; calls: number | null }>;
  notes: string[];
  /** The SEC history test's judged result, once (kv sec-history-results); each equity row's card reads it. */
  secHistory?: import("./drivers-live.ts").SecHistoryForCard | null;
};

type Ctx = {
  today: string;
  board: BoardT | null;
  squeeze: Map<string, import("./squeeze.server.ts").SqueezeViewRow>;
  siDate: string | null;
  context: import("./cheap-context.server.ts").CheapContextView | null;
  arms: Map<string, { close: number; ret20: number; volumeMultiple: number; name: string }>;
  armsDay: string | null;
  lites: Record<string, import("./catalysts.ts").Lite>;
  releases: import("./catalysts.ts").StoredRelease[];
  analyst: Map<string, import("./analyst-insider.ts").Reading>;
  halts: Map<string, { count: number; last: string }>;
  haltsSince: string;
  sectors: Record<string, { five: number | null; at: number | null }> | null;
  sectorOf: Map<string, { sec: string; ind: string }>;
  notes: string[];
};

const safe = async <T,>(p: Promise<T>, note: string, notes: string[]): Promise<T | null> => {
  try {
    return await p;
  } catch (e) {
    notes.push(`${note}: ${e instanceof Error ? e.message : "not read"}`);
    return null;
  }
};

async function readCtx(sql: Sql, list: DriversList | null, now: number): Promise<Ctx> {
  const notes: string[] = [];
  const today = newYorkNow(now).day;
  const [{ readExplosiveBoard }, { readSqueezeView }, { loadCatalystIndex }, { loadAnalystInsiderFrom }, { cheapUniverse }] = await Promise.all([
    import("./explosive-board.server.ts"),
    import("./squeeze.server.ts"),
    import("./catalysts.server.ts"),
    import("./analyst-insider.server.ts"),
    import("./cheap-universe-data.ts"),
  ]);
  const haltsSince = addDays(today, -60);
  const [board, sq, idx, ai, haltRows, intraday, ctxView, arms] = await Promise.all([
    safe(readExplosiveBoard(sql), "Explosive board", notes),
    safe(readSqueezeView(sql), "Squeeze watch", notes),
    safe(loadCatalystIndex(sql, now), "Catalysts", notes),
    safe(loadAnalystInsiderFrom(sql, new Date(now)), "Analyst and insider tables", notes),
    safe(sql<{ subject: string; slot: string }>`select subject, slot from estimates where kind = 'halt' and slot >= ${haltsSince}`, "Halts", notes),
    safe(import("./live-now.server.ts").then((m) => m.loadIntraday()), "Sector funds", notes),
    list === "explosive" ? Promise.resolve(null) : safe(import("./cheap-context.server.ts").then((m) => m.loadCheapContext(now, { sql })), "Under $10 context", notes),
    list === "explosive" ? Promise.resolve(null) : safe(import("./cheap-forward.server.ts").then((m) => m.loadCheapRecord(new Date(now))), "Under $10 lists", notes),
  ]);
  const halts = new Map<string, { count: number; last: string }>();
  for (const h of haltRows ?? []) {
    const k = h.subject.toUpperCase().replace(/[./ ]/g, "-");
    const day = h.slot.slice(0, 10);
    const c = halts.get(k);
    halts.set(k, { count: (c?.count ?? 0) + 1, last: c && c.last > day ? c.last : day });
  }
  const armMap = new Map<string, { close: number; ret20: number; volumeMultiple: number; name: string }>();
  for (const a of arms?.arms ?? []) for (const r of a.rows) armMap.set(r.symbol, { close: r.close, ret20: r.ret20, volumeMultiple: r.volumeMultiple, name: r.name });
  return {
    today,
    board: board?.board ?? null,
    squeeze: new Map((sq?.view?.rows ?? []).map((r) => [r.s, r])),
    siDate: sq?.view?.siDate ?? null,
    context: ctxView,
    arms: armMap,
    armsDay: arms?.day ?? null,
    lites: idx?.recs ?? {},
    releases: idx?.releases ?? [],
    analyst: new Map((ai?.rows ?? []).map((r) => [r.symbol.toUpperCase(), r])),
    halts,
    haltsSince,
    sectors: intraday?.data?.sectors ?? null,
    sectorOf: new Map(cheapUniverse.markets.map((m) => [m.s.toUpperCase(), { sec: m.sec, ind: m.ind }])),
    notes,
  };
}

const FUND: Record<string, string> = {
  Technology: "XLK",
  "Health Care": "XLV",
  Finance: "XLF",
  Energy: "XLE",
  Industrials: "XLI",
  "Consumer Discretionary": "XLY",
  "Consumer Staples": "XLP",
  Utilities: "XLU",
  "Real Estate": "XLRE",
  Telecommunications: "XLC",
  "Basic Materials": "XLB",
};

/** One stock's readings from everything stored. `boardRow` and the context row are used when the stock is on them. */
export function inputFor(symbol: string, c: Ctx, lists: DriversList[], extra: { catalysts?: Catalyst[] } = {}): DriverInput {
  const s = symbol.toUpperCase();
  const b: BoardRow | undefined = c.board?.rows.find((r) => r.s === s);
  const q = c.squeeze.get(s);
  const ctx = c.context?.rows[s];
  const arm = c.arms.get(s);
  const uni = c.sectorOf.get(s);
  const sec = b?.sec || ctx?.sector || uni?.sec || null;
  const ind = b?.ind || ctx?.industry || uni?.ind || null;
  const chartDay = b?.charted ? c.board?.day ?? null : q?.day ?? c.armsDay;
  const chartSrc = b?.charted ? "Yahoo daily chart (Explosive board)" : q?.day ? "Yahoo daily chart (squeeze watch)" : "Under $10 list";
  const lite = c.lites[s];
  const cats = extra.catalysts ?? catalystsFor({ from: c.today, rec: lite ? recordOfLite(s, lite) : null, tag: sectorTag(sec, ind), macro: c.releases });
  const ai = c.analyst.get(s);
  const fund = sec ? FUND[sec] : null;
  const fRow = fund ? c.sectors?.[fund] : null;
  const spy = c.sectors?.SPY;
  const halts = c.halts.get(s);
  const h = b?.health ?? null;
  const ctxDil = ctx ? ctx.dilution : null;
  return {
    symbol: s,
    name: b?.n || q?.name || arm?.name || s,
    kind: "equity",
    lists,
    sector: sec,
    price: src(b?.price ?? q?.price ?? arm?.close ?? null, b ? "Day's listing (Explosive board)" : chartSrc, c.board?.day ?? chartDay),
    chg: src(b?.chg ?? q?.chg ?? null, chartSrc, chartDay),
    ret20: src(b?.ret20 ?? arm?.ret20 ?? null, b?.charted ? chartSrc : "Under $10 list", b?.charted ? chartDay : c.armsDay),
    fromHigh: src(b?.fromHigh ?? ctx?.fromHigh ?? null, b?.fromHigh != null ? chartSrc : "Under $10 context (closes)", b?.fromHigh != null ? chartDay : ctx?.readAt.chart ?? null),
    rvol: src(b?.rvol ?? null, b?.rvolBasis === "stored" ? "Listing volumes, all exchanges (stored sessions)" : chartSrc, chartDay),
    above20: src(b?.sq?.above20 ?? q?.inputs.above20 ?? null, chartSrc, chartDay),
    rvol2in5: src(b?.sq?.rvol2in5 ?? q?.inputs.rvol2 ?? null, chartSrc, chartDay),
    up5: src(b?.sq?.up5 ?? q?.inputs.up5 ?? null, chartSrc, chartDay),
    gap: src(b?.gap ?? null, chartSrc, chartDay),
    dollarVol: src(b?.dollarVol ?? ctx?.dollarVolume20 ?? null, b?.dollarVol != null ? "Day's listing (last sale x volume)" : "Under $10 context (20 sessions)", b?.dollarVol != null ? c.board?.day ?? null : ctx?.readAt.chart ?? null),
    highTightFlag: b ? src(b.tested.includes("highTightFlag"), chartSrc, chartDay) : null,
    squeeze: q
      ? { score: q.score, band: q.band, watch: q.watch, dtc: q.si?.daysToCover ?? b?.dtc ?? null, siChange: q.si?.change ?? b?.siChange ?? null, siPctOut: q.siPctOut, siDate: q.si?.settlement ?? c.siDate, regSho: b?.regSho ?? null, stagesOn: q.stages.filter((x) => x.on === true).length, stagesRead: q.stages.filter((x) => x.on != null).length }
      : b && (b.dtc != null || b.regSho != null)
        ? { score: null, band: null, watch: false, dtc: b.dtc, siChange: b.siChange, siPctOut: null, siDate: b.siDate, regSho: b.regSho, stagesOn: 0, stagesRead: 0 }
        : null,
    options: b?.options && b.options.label !== "–" ? { share: b.options.share, pct: b.options.pct, label: b.options.label, topFifth: b.options.topFifth, day: b.options.day } : ctx?.lean && ctx.lean.lean !== "thin" ? { share: ctx.lean.callShare, pct: null, label: LEAN_WORDS[ctx.lean.lean], topFifth: false, day: ctx.lean.day } : null,
    media: b?.media && b.media.tone !== "–" ? { tone: b.media.tone, count: b.media.count, attention: b.media.attention, at: b.media.readAt } : null,
    health: h ? { yoy: h.yoy, rises: h.rises, steps: h.steps, runway: h.runway, noBurn: h.noBurn, quarterEnd: h.quarterEnd, newerReported: h.newerReported ?? null, readAt: h.readAt, pileDirection: pileDirection(h.pile ?? null) } : null,
    analyst: ai ? { estimates: ai.estimates?.direction ?? null, estFrom: ai.estimates?.from ?? null, estTo: ai.estimates?.to ?? null, insider: ai.insider?.direction ?? null, buys: ai.insider?.buys ?? null, sells: ai.insider?.sells ?? null, day: ai.day } : null,
    supply: ctx
      ? { sharesGrowth: ctx.shares?.growth ?? null, offerings365: ctx.filings?.offerings365 ?? null, dilution: ctxDil, reverseSplit: ctx.reverseSplit ? { day: ctx.reverseSplit.day, ratio: `1-for-${Math.round(ctx.reverseSplit.denominator / Math.max(1, ctx.reverseSplit.numerator))}`, daysAgo: ctx.reverseSplit.daysAgo } : null, concern: ctx.concern?.hits ?? null, listingNotice: ctx.filings?.listingNotice?.date ?? null, at: ctx.readAt.sec }
      : q?.dilution
        ? { sharesGrowth: q.dilution.growth, offerings365: q.dilution.offerings365, dilution: (q.dilution.growth ?? 0) >= 0.2 || (q.dilution.offerings365 ?? 0) > 0 ? "seen" : q.dilution.growth != null && q.dilution.offerings365 != null ? "none seen" : null, reverseSplit: null, concern: null, listingNotice: null, at: null }
        : null,
    halts: halts ? { count60: halts.count, last: halts.last, since: c.haltsSince } : { count60: 0, last: null, since: c.haltsSince },
    sectorRel5: fRow?.five != null && spy?.five != null ? { v: fRow.five - spy.five, src: `Yahoo spark: ${fund} vs SPY (Live tab reader)`, at: fRow.at ? new Date(fRow.at).toISOString().slice(0, 10) : null } : null,
    catalysts: cats,
    today: c.today,
  };
}

function assetInputs(c: Ctx): DriverInput[] {
  const out: DriverInput[] = [];
  for (const a of c.board?.assets ?? []) {
    const kind = a.cls === "coin" ? "coin" : a.cls === "commodity" ? "commodity" : "currency";
    out.push({
      symbol: a.chart,
      name: a.name,
      kind,
      lists: ["explosive"],
      sector: null,
      price: null,
      chg: null,
      ret20: null,
      fromHigh: null,
      rvol: null,
      above20: null,
      rvol2in5: null,
      up5: null,
      gap: null,
      dollarVol: null,
      highTightFlag: null,
      squeeze: null,
      options: null,
      media: null,
      health: null,
      analyst: null,
      supply: null,
      halts: null,
      sectorRel5: null,
      catalysts: catalystsFor({ from: c.today, rec: null, macro: c.releases }),
      today: c.today,
      assetReadings: a.readings.map((r) => ({ label: r.label, value: r.value, date: r.date, source: r.source, lean: r.lean })),
    });
  }
  return out;
}

function ranksFor(rows: readonly DriverInput[]): Record<string, { dtc: number | null; calls: number | null }> {
  const dtc = percentileRanksOf(rows.map((r) => r.squeeze?.dtc ?? null));
  const calls = percentileRanksOf(rows.map((r) => r.options?.share ?? null));
  return Object.fromEntries(rows.map((r, i) => [r.symbol, { dtc: dtc[i], calls: calls[i] }]));
}

// tabs18 (brief item 4): Under $10 › Drivers left "20 sessions" empty on 31 of 40 rows in the live check of c15ba125:
// the change came only from the Explosive board's chart or the Under $10 list. A row with neither now takes it from
// the closes the site already stores (closes_daily on the newest share basis, screen_days_adj for a day it lacks), the
// same series close-series.server.ts reads. The Explosive list is left as it was: its rows feed the drivers forward
// record (register 2026-12-07-drivers-ensemble-forward), whose inputs are not changed here.
export const STORED_RET20_SRC = "Stored daily closes (closes_daily, newest share basis)";

/** The 20-session change from a day-sorted close series, or null with fewer than 21 closes or a newest close more than 10 days old. Pure. */
export function ret20FromCloses(pts: ReadonlyArray<{ day: string; close: number }>, today: string): { v: number; at: string } | null {
  if (pts.length < 21) return null;
  const last = pts[pts.length - 1];
  const base = pts[pts.length - 21];
  if (!(last.close > 0) || !(base.close > 0) || addDays(last.day, 10) < today) return null;
  return { v: last.close / base.close - 1, at: last.day };
}

/** The scan's spelling of a symbol (BRK-B), which closes_daily keys by. */
const scanKey = (s: string) => s.toUpperCase().replace(/[./ ]/g, "-");

/** Fills `ret20` on rows that have none, from stored closes (two aggregated reads); failure-silent with a note. */
export async function fillStoredRet20(sql: Sql, rows: DriverInput[], today: string, notes: string[]): Promise<number> {
  const want = rows.filter((r) => r.kind === "equity" && !r.ret20).map((r) => scanKey(r.symbol));
  if (!want.length) return 0;
  type Agg = { symbol: string; d: unknown[]; c: number[] };
  const dayOf = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));
  const from = addDays(today, -60);
  try {
    const long = await sql<Agg>`select symbol, array_agg(day order by day) as d, array_agg(close * adj_factor order by day) as c from closes_daily where symbol = any(${want}::text[]) and day >= ${from}::date group by symbol`;
    const scan = await sql<Agg>`select symbol, array_agg(day order by day) as d, array_agg(close_adj order by day) as c from screen_days_adj where symbol = any(${want}::text[]) and day >= ${from}::date group by symbol`.catch(() => [] as Agg[]);
    const series = new Map<string, Map<string, number>>();
    // closes_daily wins on a shared day (close-series.server.ts mergeCloses).
    for (const [list, first] of [[scan, false], [long, true]] as const)
      for (const a of list) {
        const m = series.get(a.symbol) ?? new Map<string, number>();
        (a.d ?? []).forEach((d, i) => {
          const day = dayOf(d);
          const c = Number(a.c[i]);
          if (Number.isFinite(c) && c > 0 && (first || !m.has(day))) m.set(day, c);
        });
        series.set(a.symbol, m);
      }
    let filled = 0;
    for (const r of rows) {
      if (r.kind !== "equity" || r.ret20) continue;
      const m = series.get(scanKey(r.symbol));
      if (!m) continue;
      const pts = [...m].sort((x, y) => (x[0] < y[0] ? -1 : 1)).map(([day, close]) => ({ day, close }));
      const got = ret20FromCloses(pts, today);
      if (!got) continue;
      r.ret20 = { v: got.v, src: STORED_RET20_SRC, at: got.at };
      filled += 1;
    }
    return filled;
  } catch (e) {
    notes.push(`Stored closes (20-session change): ${e instanceof Error ? e.message : "not read"}`);
    return 0;
  }
}

let memo: Map<DriversList, { at: number; view: DriversView }> = new Map();

/** One list's rows: the Explosive board's stock rows and assets, or the Under $10 lists and context. Kept 5 minutes. */
export async function readDriversView(sql: Sql, list: DriversList, now = Date.now()): Promise<DriversView> {
  const kept = memo.get(list);
  if (kept && now - kept.at < 5 * 60_000) return kept.view;
  const c = await readCtx(sql, list, now);
  let rows: DriverInput[] = [];
  if (list === "explosive") {
    rows = (c.board?.rows ?? []).map((r) => inputFor(r.s, c, ["explosive"]));
    rows.push(...assetInputs(c));
  } else {
    const syms = new Set<string>([...c.arms.keys(), ...Object.keys(c.context?.rows ?? {}), ...[...c.squeeze.values()].filter((r) => r.lists.includes("under10")).map((r) => r.s)]);
    rows = [...syms].sort().map((s) => inputFor(s, c, ["under10"]));
    await fillStoredRet20(sql, rows, c.today, c.notes);
  }
  // The SEC history test's result (2026-12-07-sec-fundamentals-history): null until judged; failure-silent.
  const secHistory = await sql<{ value: unknown }>`select value from kv where key = ${"sec-history-results"}`
    .then(([row]) => (row ? ((typeof row.value === "string" ? JSON.parse(row.value) : row.value) as import("./drivers-live.ts").SecHistoryForCard) : null))
    .catch(() => null);
  if (secHistory) rows = rows.map((r) => (r.kind === "equity" ? { ...r, secHistory } : r));
  const view: DriversView = { list, day: list === "explosive" ? c.board?.day ?? null : c.armsDay ?? c.context?.day ?? null, builtAt: new Date(now).toISOString(), rows, ranks: ranksFor(rows.filter((r) => r.kind === "equity")), notes: c.notes, secHistory };
  memo.set(list, { at: now, view });
  if (memo.size > 4) memo = new Map([...memo].slice(-2));
  return view;
}

// ------------------------------------------------------------------ the stored page copy (speed round 2026-12-07)

/** kv rows the collector writes after the board: each list's view, packed (drivers-pack.ts), for one read per page. */
export const VIEW_KEY_PREFIX = "drivers-view:";
/** A stored copy older than this, or from an earlier New York day, is rebuilt on the page instead. */
export const VIEW_FRESH_MS = 60 * 60_000;
/** The collector rebuilds a list's copy when it is older than this (each copy is a few hundred KB, so not every pass). */
export const VIEW_REBUILD_MS = 20 * 60_000;
/** Outside 4 a.m. to 8 p.m. New York on a trading day the inputs barely move, so the copy is rebuilt less often (still inside VIEW_FRESH_MS, so the page keeps using it). */
export const VIEW_REBUILD_QUIET_MS = 55 * 60_000;

/** How old a stored copy may get before the collector rebuilds it, at this moment. */
export function viewRebuildMs(now: number): number {
  const { day, minute } = newYorkNow(now);
  return isSession(day) && minute >= 4 * 60 && minute < 20 * 60 ? VIEW_REBUILD_MS : VIEW_REBUILD_QUIET_MS;
}

async function writeView(sql: Sql, list: DriversList, now: number): Promise<PackedDriversView> {
  memo.delete(list);
  const packed = packDriversView(await readDriversView(sql, list, now));
  await sql`insert into kv (key, value, at) values (${VIEW_KEY_PREFIX + list}, ${JSON.stringify(packed)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  return packed;
}

const freshFor = (v: PackedDriversView | null, now: number): v is PackedDriversView => {
  const built = v?.builtAt ? Date.parse(v.builtAt) : NaN;
  return Number.isFinite(built) && now - built >= 0 && now - built < VIEW_FRESH_MS && newYorkNow(built).day === newYorkNow(now).day;
};

/** Collector step "drivers views": both lists' page copies, rebuilt when older than twenty minutes in trading hours, fifty-five otherwise. No host of its own; the Live tab's sector-fund feed it reads keeps its own five-minute rule. */
export async function collectDriversViews(sql: Sql, opts: { now?: number } = {}): Promise<string> {
  const now = opts.now ?? Date.now();
  const rows = await sql<{ key: string; value: unknown }>`select key, value->>'builtAt' as value from kv where key in (${VIEW_KEY_PREFIX + "explosive"}, ${VIEW_KEY_PREFIX + "under10"})`;
  const builtAt = new Map(rows.map((r) => [r.key, typeof r.value === "string" ? Date.parse(r.value) : NaN]));
  const out: string[] = [];
  for (const list of ["explosive", "under10"] as const) {
    const b = builtAt.get(VIEW_KEY_PREFIX + list);
    if (b != null && Number.isFinite(b) && now - b < viewRebuildMs(now) && newYorkNow(b).day === newYorkNow(now).day) {
      out.push(`${list} up to date`);
      continue;
    }
    const v = await writeView(sql, list, now);
    out.push(`${list} ${v.rows.length} rows`);
  }
  return `drivers views: ${out.join(", ")}`;
}

/**
 * The page's read: the stored copy in one kv read when it is fresh (built this New York day, within the hour);
 * otherwise the view is assembled here as before and stored for the next page.
 */
export async function loadDriversPage(sql: Sql, list: DriversList, now = Date.now()): Promise<{ view: PackedDriversView; stored: boolean }> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${VIEW_KEY_PREFIX + list}`;
  const kept = row ? asJson<PackedDriversView>(row.value) : null;
  if (freshFor(kept, now)) return { view: kept, stored: true };
  const packed = packDriversView(await readDriversView(sql, list, now));
  await sql`insert into kv (key, value, at) values (${VIEW_KEY_PREFIX + list}, ${JSON.stringify(packed)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`.catch(() => undefined);
  return { view: packed, stored: false };
}

/** One stock for its page: its list rows when it is on one, plus its own catalysts and options lean. */
export async function readDriversStock(sql: Sql, symbolIn: string, now = Date.now()): Promise<{ input: DriverInput; notes: string[] }> {
  const symbol = String(symbolIn ?? "").trim().toUpperCase().slice(0, 12);
  const c = await readCtx(sql, "under10", now);
  const notes = [...c.notes];
  const stock = await safe(import("./catalysts.server.ts").then((m) => m.loadStockCatalysts(sql, symbol, now)), "This stock's catalysts", notes);
  const lists: DriversList[] = [];
  if (c.board?.rows.some((r) => r.s === symbol)) lists.push("explosive");
  if (c.arms.has(symbol) || c.context?.rows[symbol]) lists.push("under10");
  const input = inputFor(symbol, c, lists, { catalysts: stock?.list });
  if (!input.options) {
    const leans = await safe(import("./options-lean.server.ts").then((m) => m.readLeans(sql, [symbol])), "Options lean", notes);
    const l = leans?.[symbol];
    if (l && l.word !== "no options record") input.options = { share: l.callShare, pct: null, label: l.word, topFifth: false, day: l.day };
  }
  return { input, notes };
}

// ------------------------------------------------------------------ the forward record (2026-12-07-drivers-ensemble-forward)

export const DAY_KIND = "drivers-day";
export const TALLY_KEY = "drivers-forward-tally";
export const FIRST_RECORD_DAY = "2026-12-07";
export const HORIZON = 5;

export type RecordRow = { s: string; close: number; p: number; m: number; filled: FeatureId[] };
export type RecordDay = { version: string; registerId: string; day: string; b: number; rows: RecordRow[]; fitMonth: string | null };

/** The frozen h = 5 fits from the results file, or null before the history test is scored. */
export async function frozenFive(): Promise<{ fit: import("./drivers.ts").FrozenFit; mom: import("./drivers.ts").FrozenFit; base: number } | null> {
  const { driversHistory: h } = await import("./drivers-results.ts");
  const r = h.status === "scored" ? h.horizons.find((x) => x.h === HORIZON) : null;
  return r?.fit && r.momentumFit && r.frozenBase != null ? { fit: r.fit, mom: r.momentumFit, base: r.frozenBase } : null;
}

/** The session's record from the board's charted rows (pure apart from the frozen fits). */
export function recordFrom(view: DriversView, fz: { fit: import("./drivers.ts").FrozenFit; mom: import("./drivers.ts").FrozenFit; base: number }, day: string): RecordDay {
  const rows: RecordRow[] = [];
  for (const d of view.rows) {
    if (d.kind !== "equity" || !d.price || !d.ret20 || d.chg?.at !== day) continue;
    const r = view.ranks[d.symbol] ?? { dtc: null, calls: null };
    const f = liveFeatures(d, r.dtc, r.calls);
    const filled = FEATURE_IDS.filter((id) => f[id] == null || !Number.isFinite(f[id] as number));
    rows.push({ s: d.symbol, close: d.price.v, p: chanceWith(fz.fit, FEATURE_IDS, f), m: chanceWith(fz.mom, ["ret20"], f), filled });
  }
  return { version: VERSION, registerId: FORWARD_ID, day, b: fz.base, rows, fitMonth: fz.fit.month };
}

/** Collector step "drivers record": after the board for the last closed session is written. Never rewrites a day. */
export async function collectDriversRecord(sql: Sql, opts: { now?: Date } = {}): Promise<string> {
  const now = opts.now ?? new Date();
  const fz = await frozenFive();
  if (!fz) return "drivers record: the history test has not been scored; nothing to record";
  const day = lastClosedSession(now.getTime(), SETTLE_MINUTES);
  if (day < FIRST_RECORD_DAY) return `drivers record: first record is ${FIRST_RECORD_DAY}`;
  if (!afterClose(now.getTime())) return "drivers record: waiting for the close";
  // Written down before the next session opens (13:30 UTC), as the register entry says.
  if (now.toISOString() >= `${nextSession(day)}T13:30:00.000Z`) return `drivers record: the window for ${day} has shut`;
  const [have] = await sql<{ n: number }>`select count(*)::int as n from estimates where kind = ${DAY_KIND} and slot = ${day}`;
  if ((have?.n ?? 0) > 0) return `drivers record: ${day} already written`;
  memo.delete("explosive");
  const view = await readDriversView(sql, "explosive", now.getTime());
  if (view.day !== day) return `drivers record: the Explosive board is for ${view.day ?? "no day"}, not ${day}; waiting`;
  const rec = recordFrom(view, fz, day);
  if (!rec.rows.length) return `drivers record: no charted rows for ${day}`;
  const due = dueAt(day);
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${DAY_KIND}, ${"drivers"}, ${day}, ${due}::timestamptz, ${rec.rows.length}::float8, ${JSON.stringify(rec)}::jsonb) on conflict (kind, subject, slot) do nothing`;
  return `drivers record: ${rec.rows.length} stocks written for ${day}`;
}

/** Graded from 21:00 UTC on the 6th session after D. */
export function dueAt(day: string): string {
  let d = day;
  for (let k = 0; k < HORIZON + 1; k++) d = nextSession(d);
  return `${d}T21:00:00.000Z`;
}

export type Graded = { day: string; n: number; gainBase: number | null; gainMom: number | null; ys: Array<0 | 1>; ps: number[]; b: number };

/** Labels for one record from closes by symbol: UP_5 = close of D+5 strictly above D's close. Rows without both closes are left out. */
export function gradeRecord(rec: RecordDay, closes: ReadonlyMap<string, { days: string[]; closes: number[] }>): Graded {
  const ys: Array<0 | 1> = [];
  const ps: number[] = [];
  let gb = 0;
  let gm = 0;
  for (const r of rec.rows) {
    const c = closes.get(r.s);
    if (!c) continue;
    const i = c.days.indexOf(rec.day);
    if (i < 0 || i + HORIZON >= c.closes.length) continue;
    const y: 0 | 1 = c.closes[i + HORIZON] > r.close ? 1 : 0;
    ys.push(y);
    ps.push(r.p);
    gb += (rec.b - y) ** 2 - (r.p - y) ** 2;
    gm += (r.m - y) ** 2 - (r.p - y) ** 2;
  }
  return { day: rec.day, n: ys.length, gainBase: ys.length ? gb / ys.length : null, gainMom: ys.length ? gm / ys.length : null, ys, ps, b: rec.b };
}

/** Collector step "grade drivers record": due records, Yahoo closes through the Explosive board's spark reader. */
export async function gradeDriversRecord(sql: Sql, opts: { now?: Date; budgetMs?: number } = {}): Promise<string> {
  const now = opts.now ?? new Date();
  const until = Date.now() + (opts.budgetMs ?? 60_000);
  const due = await sql<{ slot: string; detail: unknown }>`select slot, detail from estimates where kind = ${DAY_KIND} and graded_at is null and due_at <= ${now.toISOString()}::timestamptz order by slot limit 2`;
  if (!due.length) return "grade drivers record: nothing due";
  const eb = await import("./explosive-board.server.ts");
  const stop = await eb.yahooStop(sql, now.getTime());
  if (stop) return `grade drivers record: ${stop}`;
  let graded = 0;
  for (const row of due) {
    const rec = asJson<RecordDay>(row.detail);
    if (Date.parse(`${rec.day}T00:00:00Z`) < now.getTime() - 30 * 86400000) {
      await sql`update estimates set graded_at = ${now.toISOString()}::timestamptz, outcome = ${JSON.stringify({ gaveUp: true })}::jsonb where kind = ${DAY_KIND} and slot = ${row.slot}`;
      continue;
    }
    const closes = new Map<string, { days: string[]; closes: number[] }>();
    const syms = rec.rows.map((r) => r.s);
    for (let i = 0; i < syms.length && Date.now() < until; i += 20) {
      try {
        const got = await eb.spark((u, init) => fetch(u, init), syms.slice(i, i + 20));
        for (const [k, v] of got) closes.set(k, v);
      } catch (e) {
        return `grade drivers record: ${e instanceof Error ? e.message : "spark refused"}; stopped`;
      }
      await new Promise((r) => setTimeout(r, 1000));
    }
    if (closes.size < syms.length * 0.5) return `grade drivers record: only ${closes.size} of ${syms.length} closes read for ${rec.day}; try later`;
    const g = gradeRecord(rec, closes);
    await sql`update estimates set graded_at = ${now.toISOString()}::timestamptz, outcome = ${JSON.stringify({ n: g.n, gainBase: g.gainBase, gainMom: g.gainMom, ys: g.ys, ps: g.ps })}::jsonb where kind = ${DAY_KIND} and slot = ${row.slot}`;
    graded++;
  }
  return `grade drivers record: ${graded} session${graded === 1 ? "" : "s"} graded`;
}

/** The running record for the page: sessions written and graded, and the mean gains so far (nothing is judged here). */
export async function readDriversTally(sql: Sql): Promise<{ written: number; graded: number; stockSessions: number; meanGainBase: number | null; meanGainMom: number | null; first: string | null } | null> {
  const rows = await sql<{ slot: string; outcome: unknown }>`select slot, outcome from estimates where kind = ${DAY_KIND} order by slot`;
  if (!rows.length) return { written: 0, graded: 0, stockSessions: 0, meanGainBase: null, meanGainMom: null, first: null };
  let graded = 0;
  let ss = 0;
  const gb: number[] = [];
  const gm: number[] = [];
  for (const r of rows) {
    const o = r.outcome == null ? null : asJson<{ n?: number; gainBase?: number | null; gainMom?: number | null }>(r.outcome);
    if (!o || o.n == null || o.n < 20) continue;
    graded++;
    ss += o.n;
    if (o.gainBase != null) gb.push(o.gainBase);
    if (o.gainMom != null) gm.push(o.gainMom);
  }
  const mean = (xs: number[]) => (xs.length ? xs.reduce((a, x) => a + x, 0) / xs.length : null);
  return { written: rows.length, graded, stockSessions: ss, meanGainBase: mean(gb), meanGainMom: mean(gm), first: rows[0].slot };
}

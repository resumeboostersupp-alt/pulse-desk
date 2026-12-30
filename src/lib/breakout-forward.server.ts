// The breakout forward test (register 2026-12-05-breakout-rules-forward): the collector step, the grader and the
// loaders behind the Explosion radar, the Breakout watchlist and the Breakout checklist. The arithmetic is in
// breakout-forward.ts and breakout-rules.ts.
//
// WHO IS READ, AND WHEN. Never on a radar page view: the radar reads the store only. The collector step reads
// query1.finance.yahoo.com only: one daily chart (range 2y) per market on the frozen list (breakout-forward-list.ts),
// one request at a time with a pause, at most `budgetMs` (20 s) a run, between 21:30 UTC on session D and 13:30 UTC
// on the next session. It waits while the exploder forward test's weekly read is running (kv "exploder-forward-stage"),
// so one reader asks that host at a time. A 403, 418, 429, 451 or a web page is a refusal: kv
// "breakout-forward-refusal", no Yahoo read by this step (or the checklist) for 24 hours, no other host or client
// tried, and a session not finished in its window is written SKIPPED. A market's read that fails is tried again on
// later runs; after 3 failures in a session it is left out of that session and named.
//
// Each read also grades: the same 2-year series carries the 60 later bars of every earlier stored session, so no
// extra request is made for grading.
//
// SEC: in the finishing run, at most GROWTH_PER_RUN stocks have their quarters refreshed through
// company-fundamentals.server.ts (its own day-long copy and the shared SEC refusal). FINRA: the stored short-interest
// readings (short-interest.server.ts readingsFor), no read.
//
// Stored: estimates kind "breakout-day" (subject "day", slot D): the session's DayRecord, written before any outcome
// exists, graded once by adding `outcome`. kv "breakout-radar" (the page's rows), "breakout-forward-stage",
// "breakout-forward-reads:<D>" (deleted when D is written), "breakout-forward-grades:<D>" (deleted when D is graded),
// "breakout-forward-tally", "breakout-growth", "breakout-growth-tried".
import type { Sql } from "@/lib/db";
import { breakoutForwardList } from "./breakout-forward-list.ts";
import { parseYahooBars, type BreakoutBars, type Growth } from "./breakout-rules.ts";
import {
  FIRST_DAY,
  FORWARD_ID,
  OPENS_UTC_MINUTE,
  SHUTS_UTC_MINUTE,
  dayRecord,
  fillGrowth,
  forwardTally,
  gradeFrom,
  growthFromQuarters,
  keepJudged,
  radarRows,
  readMarket,
  GROWTH_PER_RUN,
  type DayRecord,
  type Extras,
  type ForwardTally,
  type Graded,
  type GradedDay,
  type ListKind,
  type MarketRead,
  type RadarRow,
} from "./breakout-forward.ts";
export { GROWTH_PER_RUN };
import { lastClosedSession, nextSession, previousSession } from "./nyse-calendar.ts";
import { ASSET_READINGS_KEY, assetGroup, assetRowsOf, readingFromBars, type AssetStore } from "./explosive-v3.ts";
import { assetSignalRows, storedFactsOf } from "./signals/asset-signal.ts";
import { ASSETS_KEY as SIGNALS1_ASSETS_KEY, type AssetsStore } from "./signals/today.server.ts";
import { bbAssetRows, bbKeptOf, type BbAssetsStore } from "./catboll/bb-assets.ts";
import { breakRecord } from "./catboll/bb-break-record.ts";
import { BB_ASSETS_KEY } from "./catboll/bb-keys.ts";
import { isFundSymbol } from "./catboll/funds.ts";
import { E4_ASSETS_KEY, assetE4FromBars } from "./explosive4.ts";
import { assetStoreOf } from "./explosive4.server.ts";

export const DAY_KIND = "breakout-day";
const HOST = "query1.finance.yahoo.com";
const HEADERS = { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)" };
export const STAGE_KEY = "breakout-forward-stage";
export const RADAR_KEY = "breakout-radar";
export const REFUSAL_KEY = "breakout-forward-refusal";
export const TALLY_KEY = "breakout-forward-tally";
export const GROWTH_KEY = "breakout-growth";
/** tabs25: when a stock whose SEC copy could not be read was last tried (ms), so it waits behind the others. */
export const GROWTH_TRIED_KEY = "breakout-growth-tried";
export const BOUGHT_OUT_KEY = "breakout-forward-bought-out";
const READS_PREFIX = "breakout-forward-reads:";
const GRADES_PREFIX = "breakout-forward-grades:";
const EXPLODER_STAGE_KEY = "exploder-forward-stage";
const COOL_OFF_MS = 24 * 3600_000;
const PAUSE_MS = 400;
const MAX_TRIES = 3;
const GROWTH_EVERY_MS = 7 * 24 * 3600_000;
/** tabs15: a stock stored with no growth is asked again after a day (it used to wait the full week). */
const GROWTH_NONE_EVERY_MS = 24 * 3600_000;
const REFUSAL_STATUS = new Set([403, 418, 429, 451]);

export type Fetcher = (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<Response>;
export type ForwardDeps = {
  fetch?: Fetcher;
  pauseMs?: number;
  /** Narrows the frozen list (tests only). */
  markets?: ReadonlyArray<[string, string, string, ListKind]>;
  /** SEC quarters for a stock, oldest first; null when none; undefined when the SEC copy could not be read (tried again next run). */
  quarters?: (symbol: string, now: number) => Promise<ReadonlyArray<{ end: string; epsDiluted: number | null; revenue: number | null }> | null | undefined>;
  /** tabs19: the SEC copies already kept, by symbol (default: one kv query); no request is made for these. */
  keptQuarters?: (symbols: readonly string[]) => Promise<KeptQuarters>;
  /** Stored FINRA readings for the symbols. */
  shortReadings?: (symbols: readonly string[]) => Promise<Map<string, { daysToCover: number | null; short: number; date: string }>>;
};

type Stage = { day: string; shutsAt: string; cursor: number; tries: Record<string, number>; failed: string[]; note: string | null };
type Refusal = { status: number; at: string; host: string };
type GrowthStore = Record<string, { at: number; growth: Growth | null }>;

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
async function kvGet<T>(sql: Sql, key: string): Promise<T | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return row ? asJson<T>(row.value) : null;
}
async function kvSet(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}
async function kvDel(sql: Sql, key: string): Promise<void> {
  await sql`delete from kv where key = ${key}`;
}

export class Refused extends Error {
  readonly status: number;
  constructor(status: number) {
    super(`${HOST} refused (${status})`);
    this.status = status;
  }
}

const chartUrl = (yahoo: string) => `https://${HOST}/v8/finance/chart/${encodeURIComponent(yahoo)}?interval=1d&range=2y`;

/** One chart as bars cut at the session's end. Throws Refused (stop), or Error (try again later). Null: no data. */
export async function readChart(fetcher: Fetcher, yahoo: string, kind: ListKind, through: string): Promise<BreakoutBars | null> {
  const res = await fetcher(chartUrl(yahoo), { headers: HEADERS, signal: AbortSignal.timeout(10_000) });
  const type = res.headers.get("content-type") ?? "";
  if (REFUSAL_STATUS.has(res.status) || /text\/html/i.test(type)) {
    await res.body?.cancel().catch(() => undefined);
    throw new Refused(res.status);
  }
  if (res.status === 404) {
    await res.body?.cancel().catch(() => undefined);
    return null;
  }
  if (!res.ok) {
    await res.body?.cancel().catch(() => undefined);
    throw new Error(`status ${res.status}`);
  }
  const json = await res.json();
  const bars = parseYahooBars(json, kind, through);
  // Coins: the breakout rules use no coin volume (VOLUME_KINDS), but explosive round 3's tested coin reading (relative
  // volume, 2026-12-07-explosive-assets-history A4) needs it; the same answer's volume column, aligned by day.
  if (bars && kind === "crypto") {
    const eq = parseYahooBars(json, "equity", through);
    if (eq?.volume) {
      const byDay = new Map(eq.days.map((d, k) => [d, eq.volume![k]]));
      const vol = bars.days.map((d) => byDay.get(d) ?? NaN);
      if (vol.every((x) => Number.isFinite(x))) return Object.assign(bars, { coinVolume: vol });
    }
  }
  return bars;
}

/** The last bar day a market's read may keep for session D: D for stocks and futures; the UTC day before `now` for coins. */
export function throughFor(kind: ListKind, day: string, nowMs: number): string {
  if (kind !== "crypto") return day;
  return new Date(nowMs - 86400_000).toISOString().slice(0, 10);
}

/** The session the read is for and its window, or null when no window is open now. */
export function windowAt(nowMs: number): { day: string; opensAt: number; shutsAt: number } | null {
  const day = lastClosedSession(nowMs);
  const opensAt = Date.parse(`${day}T00:00:00Z`) + OPENS_UTC_MINUTE * 60_000;
  const shutsAt = Date.parse(`${nextSession(day)}T00:00:00Z`) + SHUTS_UTC_MINUTE * 60_000;
  return nowMs >= opensAt && nowMs < shutsAt ? { day, opensAt, shutsAt } : null;
}

async function refusedNow(sql: Sql, nowMs: number): Promise<Refusal | null> {
  const r = await kvGet<Refusal>(sql, REFUSAL_KEY);
  return r && nowMs - Date.parse(r.at) < COOL_OFF_MS ? r : null;
}

async function exploderReading(sql: Sql, nowMs: number): Promise<boolean> {
  const s = await kvGet<{ phase?: string; shutsAt?: string }>(sql, EXPLODER_STAGE_KEY);
  return !!s && (s.phase === "market" || s.phase === "stocks") && !!s.shutsAt && nowMs < Date.parse(s.shutsAt);
}

/** Every stored session, oldest first (skipped ones included). */
async function storedDays(sql: Sql): Promise<Array<{ slot: string; detail: DayRecord; outcome: Array<Graded | null> | null }>> {
  const rows = await sql<{ slot: string; detail: unknown; outcome: unknown }>`select slot, detail, outcome from estimates where kind = ${DAY_KIND} order by slot`;
  return rows.map((r) => ({ slot: r.slot, detail: asJson<DayRecord>(r.detail), outcome: r.outcome == null ? null : asJson<{ o: Array<Graded | null> }>(r.outcome).o }));
}

async function writeDay(sql: Sql, rec: DayRecord): Promise<void> {
  const due = new Date(Date.parse(`${rec.day}T00:00:00Z`) + 100 * 86400_000).toISOString();
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${DAY_KIND}, ${"day"}, ${rec.day}, ${due}::timestamptz, ${rec.ids.length}::float8, ${JSON.stringify(rec)}::jsonb) on conflict (kind, subject, slot) do nothing`;
}

/** Sessions from FIRST_DAY up to (not including) `day` with no stored row: written SKIPPED with the reason. */
async function fillSkipped(sql: Sql, day: string, stored: ReadonlySet<string>, reason: string): Promise<number> {
  let n = 0;
  for (let d = previousSession(day); d >= FIRST_DAY; d = previousSession(d)) {
    if (stored.has(d)) break;
    await writeDay(sql, { day: d, ids: [], kinds: [], barDays: [], closes: [], sharp: [], flags: [], listed: 0, failed: [], skipped: reason });
    n++;
  }
  return n;
}

const sleep = (ms: number) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());

/**
 * One collector run. Returns a plain note for the run record. `now`/`budgetMs`/`deps` are for tests.
 */
export async function collectBreakoutForward(sql: Sql, opts: { now?: Date; budgetMs?: number; deps?: ForwardDeps } = {}): Promise<string> {
  const nowMs = (opts.now ?? new Date()).getTime();
  // A wall-clock deadline: nowMs is the session's clock (tests pass a fixed one), the budget is real time.
  const until = Date.now() + (opts.budgetMs ?? 20_000);
  const deps = opts.deps ?? {};
  const { clockNotes, seeing } = await import("./audit32/clocks.server.ts");
  const clocks = clockNotes(nowMs);
  const fetcher: Fetcher = seeing<Fetcher>(deps.fetch ?? ((url, init) => fetch(url, init)), clocks.see);
  const markets = deps.markets ?? breakoutForwardList.markets;
  const win = windowAt(nowMs);
  if (!win) return "breakout forward waits for the close";
  if (win.day < FIRST_DAY) return `breakout forward starts with the session of ${FIRST_DAY}`;
  const all = await storedDays(sql);
  const have = new Set(all.map((d) => d.slot));
  if (have.has(win.day)) {
    const more = await topUpGrowth(sql, nowMs, until - 5_000, deps).catch(() => "");
    return `breakout forward: ${win.day} already written${more}`;
  }
  const refusal = await refusedNow(sql, nowMs);
  if (refusal) return `breakout forward paused for a day: ${refusal.host} turned a request down (${refusal.status}) at ${refusal.at}`;
  if (await exploderReading(sql, nowMs)) return "breakout forward waits: the exploder forward test is reading the same host";

  let stage = await kvGet<Stage>(sql, STAGE_KEY);
  if (!stage || stage.day !== win.day) {
    if (stage && !have.has(stage.day) && stage.day < win.day) {
      await writeDay(sql, { day: stage.day, ids: [], kinds: [], barDays: [], closes: [], sharp: [], flags: [], listed: markets.length, failed: [], skipped: "not finished before the next session opened" });
      have.add(stage.day);
      await kvDel(sql, READS_PREFIX + stage.day);
    }
    await fillSkipped(sql, win.day, have, "no run reached this session's window");
    stage = { day: win.day, shutsAt: new Date(win.shutsAt).toISOString(), cursor: 0, tries: {}, failed: [], note: null };
  }
  const reads = (await kvGet<Record<string, MarketRead>>(sql, READS_PREFIX + stage.day)) ?? {};
  // Sessions waiting for their outcome.
  const open = all.filter((d) => d.outcome == null && !d.detail.skipped && d.slot < win.day);
  const grades = new Map<string, Record<string, Graded>>();
  for (const d of open) grades.set(d.slot, (await kvGet<Record<string, Graded>>(sql, GRADES_PREFIX + d.slot)) ?? {});
  const boughtOut = new Set(Object.keys((await kvGet<Record<string, string>>(sql, BOUGHT_OUT_KEY)) ?? {}));
  const gradeWith = (id: string, bars: BreakoutBars | null) => {
    for (const d of open) {
      const i = d.detail.ids.indexOf(id);
      if (i < 0) continue;
      const g = grades.get(d.slot) as Record<string, Graded>;
      if (g[String(i)] != null) continue;
      const got = gradeFrom(d.detail, i, bars, win.day, boughtOut);
      if (got != null) g[String(i)] = got;
    }
  };

  let readNow = 0;
  let refusedBy: Refused | null = null;
  while (stage.cursor < markets.length && Date.now() < until) {
    const [id, yahoo, name, kind] = markets[stage.cursor];
    try {
      const bars = await readChart(fetcher, yahoo, kind, throughFor(kind, stage.day, nowMs));
      if (bars) {
        const r = readMarket(id, name, kind, bars);
        if (r && kind !== "equity") {
          try {
            r.x3 = readingFromBars(bars as typeof bars & { coinVolume?: number[] }, kind);
          } catch {
            r.x3 = null; // display only: a failed reading never stops the test
          }
          try {
            const e4 = assetE4FromBars(bars as typeof bars & { coinVolume?: number[] }, assetGroup(id, kind));
            r.x4 = e4 ? { ...e4, yahoo } : null;
          } catch {
            r.x4 = null; // explosive round 4's vector: display and its own record only
          }
        }
        if (r && (kind !== "equity" || id === "SPY")) {
          try {
            r.s1 = storedFactsOf({ days: bars.days, close: bars.close, volume: bars.volume }, kind, id === "SPY");
          } catch {
            r.s1 = null; // signals1's readings: display only, a failed reading never stops the test
          }
        }
        if (r) {
          try {
            r.bb = bbKeptOf({ days: bars.days, close: bars.close, volume: bars.volume }, kind);
            if (id === "SPY") r.bbSpy = { d: bars.days.slice(-300), c: bars.close.slice(-300) };
          } catch {
            r.bb = null; // catboll's Bollinger rows: display only, a failed reading never stops the test
          }
        }
        if (r) reads[id] = r;
        gradeWith(id, bars);
      } else {
        if (!stage.failed.includes(id)) stage.failed.push(id);
        gradeWith(id, null);
      }
      stage.cursor++;
      readNow++;
    } catch (e) {
      if (e instanceof Refused) {
        refusedBy = e;
        break;
      }
      stage.tries[id] = (stage.tries[id] ?? 0) + 1;
      if (stage.tries[id] >= MAX_TRIES) {
        if (!stage.failed.includes(id)) stage.failed.push(id);
        stage.cursor++;
      } else break; // try it again next run
    }
    await sleep(deps.pauseMs ?? PAUSE_MS);
  }
  for (const [slot, g] of grades) await kvSet(sql, GRADES_PREFIX + slot, g);
  await clocks.keep(sql);
  if (refusedBy) {
    await kvSet(sql, REFUSAL_KEY, { status: refusedBy.status, at: new Date(nowMs).toISOString(), host: HOST } satisfies Refusal);
    stage.note = `refused (${refusedBy.status})`;
    await kvSet(sql, STAGE_KEY, stage);
    await kvSet(sql, READS_PREFIX + stage.day, reads);
    return `breakout forward paused for a day: ${HOST} turned a request down (${refusedBy.status})`;
  }
  if (stage.cursor < markets.length) {
    await kvSet(sql, STAGE_KEY, stage);
    await kvSet(sql, READS_PREFIX + stage.day, reads);
    return `breakout forward reading ${stage.day}: ${stage.cursor} of ${markets.length} markets`;
  }

  // Every market tried: finish the session.
  const values = Object.values(reads);
  const symbols = values.filter((r) => r.kind === "equity").map((r) => r.id);
  const extras = await extrasFor(sql, symbols, nowMs, until, deps);
  const rows = radarRows(values, extras);
  const rec = dayRecord(stage.day, rows, markets.length, stage.failed);
  await writeDay(sql, rec);
  await kvSet(sql, RADAR_KEY, { day: stage.day, at: new Date(nowMs).toISOString(), listed: markets.length, failed: stage.failed, rows } satisfies RadarStore);
  // Display only, so a failed write never stops the test; but it is said in the step's note ("could not" reads as a
  // failed step on the daily check), not swallowed (bug sweep 2026-12-07: a silent .catch hid an empty Explosive list).
  let assetsNote = "";
  try {
    await kvSet(sql, ASSET_READINGS_KEY, { day: stage.day, at: new Date(nowMs).toISOString(), rows: assetRowsOf(values) } satisfies AssetStore);
    await kvSet(sql, E4_ASSETS_KEY, assetStoreOf(stage.day, new Date(nowMs).toISOString(), values));
    await kvSet(sql, SIGNALS1_ASSETS_KEY, { day: stage.day, at: new Date(nowMs).toISOString(), rows: assetSignalRows(stage.day, values) } satisfies AssetsStore);
    const spy = values.find((r) => r.id === "SPY")?.bbSpy ?? null;
    const bbRows = bbAssetRows(values, spy, breakRecord(), isFundSymbol);
    await kvSet(sql, BB_ASSETS_KEY, { day: stage.day, at: new Date(nowMs).toISOString(), listed: markets.length, read: bbRows.length, rows: bbRows, spy } satisfies BbAssetsStore);
  } catch (e) {
    assetsNote = `; the coin and futures readings could not be stored (${e instanceof Error ? e.message.slice(0, 120) : "unknown"})`;
  }
  await kvDel(sql, READS_PREFIX + stage.day);
  await kvSet(sql, STAGE_KEY, { ...stage, note: "written" });

  // Close every open session whose markets all have an outcome (or never will: failed today, past 90 days).
  let graded = 0;
  for (const d of open) {
    const g = grades.get(d.slot) as Record<string, Graded>;
    for (let i = 0; i < d.detail.ids.length; i++) if (g[String(i)] == null && stage.failed.includes(d.detail.ids[i])) {
      const got = gradeFrom(d.detail, i, null, win.day, boughtOut);
      if (got != null) g[String(i)] = got;
    }
    if (d.detail.ids.every((_, i) => g[String(i)] != null)) {
      const o = d.detail.ids.map((_, i) => g[String(i)]);
      await sql`update estimates set graded_at = now(), outcome = ${JSON.stringify({ o })}::jsonb where kind = ${DAY_KIND} and subject = ${"day"} and slot = ${d.slot} and graded_at is null`;
      await kvDel(sql, GRADES_PREFIX + d.slot);
      graded++;
    } else await kvSet(sql, GRADES_PREFIX + d.slot, g);
  }
  if (graded) await refreshTally(sql, win.day);
  return `breakout forward wrote ${stage.day}: ${rows.length} markets read, ${stage.failed.length} not answered${graded ? `, ${graded} earlier session${graded === 1 ? "" : "s"} graded` : ""}${assetsNote}`;
}

/** Recounts the tally from every graded session; a judged verdict is kept as judged. */
export async function refreshTally(sql: Sql, nowDay: string): Promise<ForwardTally> {
  const days: GradedDay[] = (await storedDays(sql)).filter((d) => d.outcome && !d.detail.skipped).map((d) => ({ rec: d.detail, outcomes: d.outcome as Array<Graded | null> }));
  const next = keepJudged(await kvGet<ForwardTally>(sql, TALLY_KEY), forwardTally(days, nowDay));
  await kvSet(sql, TALLY_KEY, next);
  return next;
}

type KeptQuarters = Map<string, { at: number; quarters: ReadonlyArray<{ end: string; epsDiluted: number | null; revenue: number | null }> }>;

/** The quarters of the SEC copies company-fundamentals keeps (kv sec-fundamentals:<SYM>), by the symbol asked. Store only. */
async function keptQuarters(sql: Sql, symbols: readonly string[]): Promise<KeptQuarters> {
  const out: KeptQuarters = new Map();
  if (!symbols.length) return out;
  const { secSymbol } = await import("./company-fundamentals.server.ts");
  const keyOf = new Map<string, string>();
  for (const s of symbols) {
    const sec = secSymbol(s);
    if (sec) keyOf.set(`sec-fundamentals:${sec}`, s);
  }
  const keys = [...keyOf.keys()];
  if (!keys.length) return out;
  const rows = await sql<{ key: string; value: unknown }>`select key, value from kv where key = any(${keys}::text[])`;
  for (const r of rows) {
    const v = (typeof r.value === "string" ? JSON.parse(r.value) : r.value) as { at?: number; data?: { quarters?: Array<{ end: string; epsDiluted: number | null; revenue: number | null }> } | null } | null;
    const s = keyOf.get(r.key);
    const q = v?.data?.quarters;
    if (!s || !Array.isArray(q) || typeof v?.at !== "number") continue;
    out.set(s, { at: v.at, quarters: q.map((x) => ({ end: x.end, epsDiluted: x.epsDiluted ?? null, revenue: x.revenue ?? null })) });
  }
  return out;
}

/**
 * Growth (SEC quarters) for the stocks that are due: first from the kept SEC copies (no request), then at most
 * GROWTH_PER_RUN asked. tabs25: this ran once a session, at its end, so six of the list's 208 stocks were asked a day while
 * each answer lasts a week: at most 30 could ever carry growth from a request, and PANW, CRWD and FTNT read "not read yet"
 * for good. It now also runs on the passes after the session is written (topUpGrowth), in the order given (the watchlist
 * first), and a stock whose SEC copy could not be read goes to the back of the line instead of holding its place.
 */
async function refreshGrowth(sql: Sql, symbols: readonly string[], nowMs: number, until: number, deps: ForwardDeps): Promise<{ store: GrowthStore; asked: number; read: number; due: number }> {
  const store = (await kvGet<GrowthStore>(sql, GROWTH_KEY)) ?? {};
  const tried = (await kvGet<Record<string, number>>(sql, GROWTH_TRIED_KEY)) ?? {};
  const quarters =
    deps.quarters ??
    (async (symbol: string, now: number) => {
      const { loadFundamentals } = await import("./company-fundamentals.server.ts");
      const v = await loadFundamentals(symbol, null, now, { sql });
      // tabs15: "unread" (an SEC pause or a failed read) is not "no quarters": it was stored as no growth for a week,
      // which left EPS and Sales on a year ago empty on 27% of the Breakout watchlist's cells.
      return v.status === "ok" && v.data ? v.data.quarters : v.status === "unread" ? undefined : null;
    });
  const every = (s: string) => (store[s]?.growth ? GROWTH_EVERY_MS : GROWTH_NONE_EVERY_MS);
  const isDue = (s: string) => !store[s] || nowMs - store[s].at >= every(s);
  // tabs19 (item 3): growth first from the SEC copies already kept in the store (sec-fundamentals:<SYM>, read for the
  // Undervalued tab and the company pages), one query and no request, for every stock that is due. Only the six a
  // run were ever asked before, so PANW, META, CSCO and 18 more of the watchlist's 30 had no growth stored at all on
  // 2026-12-19 (their EPS, Sales and Growth leg cells empty), while a copy of most of them sat in the store.
  const keptOf = deps.keptQuarters ?? ((syms: readonly string[]) => keptQuarters(sql, syms));
  const kept = await keptOf(symbols.filter(isDue)).catch(() => new Map<string, { at: number; quarters: ReadonlyArray<{ end: string; epsDiluted: number | null; revenue: number | null }> }>());
  let copied = 0;
  for (const [s, k] of kept) {
    if (!k.quarters.length || (store[s] && store[s].at >= k.at)) continue;
    store[s] = { at: k.at, growth: growthFromQuarters(k.quarters) };
    copied++;
  }
  const due = [...symbols].filter(isDue).sort((a, b) => Math.max(store[a]?.at ?? 0, tried[a] ?? 0) - Math.max(store[b]?.at ?? 0, tried[b] ?? 0));
  let asked = 0;
  let read = 0;
  for (const s of due.slice(0, GROWTH_PER_RUN)) {
    if (Date.now() > until) break;
    asked++;
    tried[s] = nowMs;
    try {
      const q = await quarters(s, nowMs);
      if (q === undefined) continue;
      store[s] = { at: nowMs, growth: q && q.length ? growthFromQuarters(q) : null };
      delete tried[s];
      read++;
    } catch {
      /* tried again after the others */
    }
  }
  if (copied || read || !Object.keys(store).length) await kvSet(sql, GROWTH_KEY, store);
  if (asked) await kvSet(sql, GROWTH_TRIED_KEY, tried);
  return { store, asked, read, due: due.length };
}

/** tabs25: the passes after a session is written read growth for more of its stocks, the watchlist first. "" when none is due. */
async function topUpGrowth(sql: Sql, nowMs: number, until: number, deps: ForwardDeps): Promise<string> {
  if (Date.now() > until) return "";
  const radar = await kvGet<RadarStore>(sql, RADAR_KEY);
  const rows = (radar?.rows ?? []).filter((r) => r.kind === "equity");
  if (!rows.length) return "";
  const symbols = [...rows].sort((a, b) => Number(b.flags.watchlist === true) - Number(a.flags.watchlist === true) || (b.rsPercentile ?? 0) - (a.rsPercentile ?? 0)).map((r) => r.id);
  const g = await refreshGrowth(sql, symbols, nowMs, until, deps);
  return g.asked ? `; growth read for ${g.read} of ${g.asked} stocks asked, ${g.due - g.read} still due` : "";
}

/** Growth and days to cover (stored FINRA) for a session's stocks. */
async function extrasFor(sql: Sql, symbols: readonly string[], nowMs: number, until: number, deps: ForwardDeps): Promise<Map<string, Extras>> {
  const { store } = await refreshGrowth(sql, symbols, nowMs, until + 10_000, deps);
  let shorts = new Map<string, { daysToCover: number | null; short: number; date: string }>();
  try {
    shorts = deps.shortReadings ? await deps.shortReadings(symbols) : await (await import("./short-interest.server.ts")).readingsFor(symbols);
  } catch {
    /* no stored readings */
  }
  const out = new Map<string, Extras>();
  for (const s of symbols) {
    const r = shorts.get(s.replace(/[./ ]/g, "-").toUpperCase());
    out.set(s, { growth: store[s]?.growth ?? null, growthAt: store[s]?.at ?? null, daysToCover: r?.daysToCover ?? null, shortShare: null, shortDate: r?.date ?? null });
  }
  return out;
}

// ------------------------------------------------------------------ loaders

export type RadarStore = { day: string; at: string; listed: number; failed: string[]; rows: RadarRow[] };

export type BreakoutRadarView = {
  radar: RadarStore | null;
  /** Coins' and futures' explosive round-3 readings from the same session's reads (display only). */
  assets: AssetStore | null;
  tally: ForwardTally | null;
  daysWritten: number;
  daysSkipped: number;
  daysGraded: number;
  firstDay: string;
  refusal: { status: number; at: string } | null;
  stage: { day: string; read: number; of: number; shutsAt: string; note: string | null } | null;
  registerId: string;
};

export async function loadBreakoutRadar(sqlIn?: Sql, nowMs: number = Date.now()): Promise<BreakoutRadarView> {
  const sql = sqlIn ?? (await (await import("@/lib/db")).getSql());
  // Two reads side by side (speed round 2026-12-07; it was five, one after another): the day counts, and the four kv rows.
  const [[counts], kvRows] = await Promise.all([
    sql<{ written: number; skipped: number; graded: number }>`
    select count(*) filter (where detail->>'skipped' is null)::int as written,
           count(*) filter (where detail->>'skipped' is not null)::int as skipped,
           count(*) filter (where graded_at is not null)::int as graded
    from estimates where kind = ${DAY_KIND}`,
    sql<{ key: string; value: unknown }>`select key, value from kv where key = any(${[STAGE_KEY, REFUSAL_KEY, RADAR_KEY, TALLY_KEY, ASSET_READINGS_KEY, GROWTH_KEY]}::text[])`,
  ]);
  const by = new Map(kvRows.map((r) => [r.key, r.value]));
  const read = <T,>(k: string): T | null => (by.has(k) ? asJson<T>(by.get(k)) : null);
  const radar = read<RadarStore>(RADAR_KEY);
  const growth = read<GrowthStore>(GROWTH_KEY);
  const stage = read<Stage>(STAGE_KEY);
  const r = read<Refusal>(REFUSAL_KEY);
  const refusal = r && nowMs - Date.parse(r.at) < COOL_OFF_MS ? r : null;
  return {
    radar: radar && growth ? { ...radar, rows: fillGrowth(radar.rows, new Map(Object.entries(growth))) } : radar,
    assets: read<AssetStore>(ASSET_READINGS_KEY),
    tally: read<ForwardTally>(TALLY_KEY),
    daysWritten: Number(counts?.written ?? 0),
    daysSkipped: Number(counts?.skipped ?? 0),
    daysGraded: Number(counts?.graded ?? 0),
    firstDay: FIRST_DAY,
    refusal: refusal ? { status: refusal.status, at: refusal.at } : null,
    stage: stage && stage.note !== "written" ? { day: stage.day, read: stage.cursor, of: breakoutForwardList.markets.length, shutsAt: stage.shutsAt, note: stage.note } : null,
    registerId: FORWARD_ID,
  };
}

export type ChecklistView = {
  id: string;
  kind: ListKind;
  /** "radar": from the stored session; "read": read for this page (not on the list); null row: nothing could be read. */
  source: "radar" | "read" | null;
  row: RadarRow | null;
  note: string | null;
  /** Rank rules for a market off the list are ranked against the list's same-class markets. */
  rankedAgainstList: boolean;
};

const CHECK_PREFIX = "breakout-check:";

/** The checklist for one market: the stored radar row when it is on the list, else one read (memoised for the day). */
export async function loadBreakoutChecklist(id: string, kind: ListKind, name: string, deps: ForwardDeps & { sql?: Sql; now?: number } = {}): Promise<ChecklistView> {
  const sql = deps.sql ?? (await (await import("@/lib/db")).getSql());
  const nowMs = deps.now ?? Date.now();
  const radar = await kvGet<RadarStore>(sql, RADAR_KEY);
  const onList = radar?.rows.find((r) => r.id === id) ?? null;
  if (onList) return { id, kind, source: "radar", row: onList, note: null, rankedAgainstList: false };
  const day = lastClosedSession(nowMs);
  const memo = await kvGet<{ day: string; view: ChecklistView }>(sql, CHECK_PREFIX + id);
  if (memo && memo.day === day) return memo.view;
  const refusal = await refusedNow(sql, nowMs);
  if (refusal) return { id, kind, source: null, row: null, note: `The price feed turned a request down at ${refusal.at.slice(0, 16).replace("T", " ")} UTC, so the site is not asking it for a day.`, rankedAgainstList: false };
  const fetcher: Fetcher = deps.fetch ?? ((url, init) => fetch(url, init));
  // A coin off the list is not read: Yahoo's plain <COIN>-USD can be a different token of the same ticker, and the
  // list holds every coin whose Yahoo history the site has checked.
  if (kind === "crypto") return { id, kind, source: null, row: null, note: "Breakout rules are read for the coins whose daily history the site has checked on Yahoo; this coin is not one of them.", rankedAgainstList: false };
  const yahoo = id;
  let view: ChecklistView;
  try {
    const bars = await readChart(fetcher, yahoo, kind, throughFor(kind, day, nowMs));
    const read = bars ? readMarket(id, name, kind, bars) : null;
    if (!read) view = { id, kind, source: null, row: null, note: "Fewer than 300 daily bars, so the breakout rules cannot be read for this market.", rankedAgainstList: false };
    else {
      const peers = (radar?.rows ?? []).filter((r) => r.kind === kind);
      const extras = kind === "equity" ? await extrasFor(sql, [id], nowMs, Date.now() + 8000, deps) : new Map<string, Extras>();
      // Ranked against the list's own markets of the class, as stored for the session.
      const row = radarRows([read], extras, peers)[0];
      if (row && !peers.length) {
        // Nothing to rank against yet: the rank rules cannot be read.
        row.rsPercentile = null;
        row.flags.trendTemplate = null;
        row.flags.watchlist = null;
        row.flags.watchlistGrowth = null;
      }
      view = { id, kind, source: "read", row: row ?? null, note: null, rankedAgainstList: !!peers.length };
    }
  } catch (e) {
    if (e instanceof Refused) {
      await kvSet(sql, REFUSAL_KEY, { status: e.status, at: new Date(nowMs).toISOString(), host: HOST } satisfies Refusal);
      return { id, kind, source: null, row: null, note: "The price feed turned the request down, so the site is not asking it for a day.", rankedAgainstList: false };
    }
    return { id, kind, source: null, row: null, note: "The price history could not be read just now.", rankedAgainstList: false };
  }
  await kvSet(sql, CHECK_PREFIX + id, { day, view }).catch(() => undefined);
  return view;
}

// Who is tied to each commodity, and how their shares have moved with it: the store side (shortages stage B,
// 2026-12-13; research/shortages-design.md section 7).
//
// FEED feed:commod-sensitivity (kept warm by the warm job "commodity companies", once in 20 hours at most): Yahoo spark daily
// closes, two years, for every company, fund and comparison fund in the list, each group's commodity series and the
// S&P 500 fund (the request shape the Commodities tab's price feed already makes; twenty symbols a request, two
// requests at a time). Kept: each link's measured sensitivity (250 and 60 sessions), its last close, and the last 90
// sessions of closes for the registered test's panel. A page view reads the kept copy only.
//
// EVENTS kv shortages:producer-events (register 2026-12-12-shortage-producers-forward): written by the step right
// after a weekday's forward record of the tightness score, from that record and the one before it, then filled from
// the kept panel. A figure once written is never rewritten (fillEvent).
import type { Sql } from "./db.ts";
import { loadFeed, type FeedDeps, type FeedView } from "./feed-cache.server.ts";
import type { Close } from "./tab-extras.ts";
import { COMMODITY_COMPANIES, COMPANIES_CHECKED, type CompanyGroup, type CompanyLink } from "./commodity-companies-data.ts";
import {
  BENEFIT_ROLES, JUDGE_BY, JUDGE_EVENTS, MARKET_SYMBOL, REGISTER_PRODUCERS, WINDOW_LONG, WINDOW_SHORT,
  basketOf, exposuresOf, fillEvent, panelSymbols, producerEvents, producerTally, rankScore, sensRow, symbolsToRead,
  type ClosePanel, type DayClose, type Exposure, type ProducerEvent, type ProducerTally, type SensRow,
} from "./commodity-companies.ts";
import { LEVELS, type Level } from "./shortages.ts";

const HOUR = 3_600_000;
export const SENS_KEY = "feed:commod-sensitivity";
export const EVENTS_KEY = "shortages:producer-events";
export const PANEL_SESSIONS = 90;
const SENS_SOURCE = "Yahoo Finance (daily closes of the listed companies, funds and futures)";

export type SensData = {
  /** group id -> ticker -> measured figures. */
  sens: Record<string, Record<string, SensRow>>;
  /** The last 90 sessions on the S&P 500 fund's calendar, for the registered test's entries and exits. */
  panel: ClosePanel;
  /** Symbols asked and symbols that answered with closes. */
  asked: number;
  answered: number;
  missing: string[];
};

const dayOf = (t: number) => new Date(t * (t < 1e12 ? 1000 : 1)).toISOString().slice(0, 10);
export const toDays = (xs: readonly Close[] | undefined): DayClose[] => {
  if (!xs?.length) return [];
  const m = new Map<string, number>();
  for (const x of xs) if (Number.isFinite(x.c) && x.c > 0) m.set(dayOf(x.t), x.c);
  return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([d, c]) => ({ d, c }));
};

/** Every figure the page and the test need, from one read of closes. Pure. */
export function buildSensData(closes: ReadonlyMap<string, Close[]>, groups: readonly CompanyGroup[] = COMMODITY_COMPANIES): SensData {
  const days = new Map<string, DayClose[]>();
  for (const [k, v] of closes) days.set(k, toDays(v));
  const market = days.get(MARKET_SYMBOL);
  const sens: SensData["sens"] = {};
  for (const g of groups) {
    const series = days.get(g.series.symbol);
    sens[g.id] = {};
    for (const l of g.links) {
      // A company that is itself the group's measuring series (MOS for fertiliser, URNM, LIT, REMX, LIN) read beta 1.00
      // and correlation 1.00 against itself and ranked first (dataaudit2 W3): it keeps its close, not a measure.
      if (l.ticker === g.series.symbol) {
        const own = days.get(l.ticker);
        const lastBar = own?.length ? own[own.length - 1] : null;
        sens[g.id][l.ticker] = { long: null, short: null, last: lastBar?.c ?? null, lastDay: lastBar?.d ?? null, self: true };
        continue;
      }
      // Roll days of a futures series are left out (dataaudit3 item 3; futures-roll.ts).
      sens[g.id][l.ticker] = sensRow(days.get(l.ticker), series, market, g.series.symbol);
    }
  }
  const cal = (market ?? []).map((x) => x.d).slice(-PANEL_SESSIONS);
  const by: ClosePanel["by"] = {};
  for (const s of panelSymbols(groups)) {
    const m = new Map((days.get(s) ?? []).map((x) => [x.d, x.c]));
    by[s] = cal.map((d) => m.get(d) ?? null);
  }
  const asked = symbolsToRead(groups);
  const missing = asked.filter((s) => !(days.get(s)?.length));
  return { sens, panel: { days: cal, by }, asked: asked.length, answered: asked.length - missing.length, missing };
}

/** The daily read (at most once in 20 hours; a refusal pauses it, as every feed). */
export function loadCommoditySensitivity(deps: FeedDeps = {}): Promise<FeedView<SensData>> {
  return loadFeed<SensData>({
    key: SENS_KEY, source: SENS_SOURCE, refreshMs: 20 * HOUR, budgetMs: 40_000,
    read: async (get) => {
      const { sparkAll } = await import("./commodities.server.ts");
      const closes = await sparkAll(get, symbolsToRead(), "2y", "1d");
      if (!closes.get(MARKET_SYMBOL)?.length) return null;
      return buildSensData(closes);
    },
  }, deps);
}

// ------------------------------------------------------------------ kv

const asJson = <T,>(v: unknown): T | null => {
  if (v == null) return null;
  if (typeof v !== "string") return v as T;
  try {
    return JSON.parse(v) as T;
  } catch {
    return null;
  }
};
async function kvGet<T>(sql: Sql, key: string): Promise<T | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return row ? asJson<T>(row.value) : null;
}
async function kvSet(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}

export type EventStore = { events: ProducerEvent[]; /** Recorded days already looked at for a crossing. */ seen: string[]; skipped: Array<{ day: string; group: string; why: string }> };
export const emptyEvents = (): EventStore => ({ events: [], seen: [], skipped: [] });

type DayLevels = { day: string; levels: Map<string, Level | null> };

/**
 * One step of the registered record, pure: new events for each recorded day not yet looked at (against the recorded
 * day before it), then every event filled from the panel. Skips are written down with their reason.
 */
export function stepEvents(store: EventStore, recorded: readonly DayLevels[], panel: ClosePanel | null, groups: readonly CompanyGroup[] = COMMODITY_COMPANIES): EventStore {
  const sorted = [...recorded].sort((a, b) => a.day.localeCompare(b.day));
  let events = [...store.events];
  const seen = new Set(store.seen);
  const skipped = [...store.skipped];
  for (let i = 0; i < sorted.length; i++) {
    const now = sorted[i];
    if (seen.has(now.day)) continue;
    seen.add(now.day);
    const prev = i > 0 ? sorted[i - 1] : null;
    const made = producerEvents(prev, now, events, groups);
    // Reported only: groups that crossed but made no event, and why.
    if (prev) {
      for (const g of groups) {
        if (made.some((e) => e.group === g.id)) continue;
        const was = g.rows.filter((id) => prev.levels.has(id)), is = g.rows.filter((id) => now.levels.has(id));
        const tightNow = is.some((id) => ["Tight", "Shortage signals"].includes(now.levels.get(id) ?? ""));
        const tightBefore = was.some((id) => ["Tight", "Shortage signals"].includes(prev.levels.get(id) ?? ""));
        if (!tightNow || tightBefore || !was.length) continue;
        skipped.push({ day: now.day, group: g.id, why: basketOf(g).length < 3 ? "basket too small" : "inside the 90-day gap" });
      }
    }
    events = [...events, ...made];
  }
  if (panel) events = events.map((e) => fillEvent(e, panel));
  return { events, seen: [...seen].sort().slice(-500), skipped: skipped.slice(-500) };
}

/** Recorded days of levels from the tightness forward record (futures rows only, as written). */
export function recordedLevels(rows: ReadonlyArray<{ day: string; id: string; level: Level | null }>): DayLevels[] {
  const by = new Map<string, Map<string, Level | null>>();
  for (const r of rows) {
    if (!by.has(r.day)) by.set(r.day, new Map());
    by.get(r.day)!.set(r.id, r.level);
  }
  return [...by.entries()].map(([day, levels]) => ({ day, levels }));
}

/**
 * Called by the shortages step after its forward record. Reads kept copies only (the closes are kept warm by the warm
 * job "commodity companies"). Never throws; returns a short note.
 */
export async function collectCompanies(sql: Sql, forwardRows: ReadonlyArray<{ day: string; id: string; level: Level | null }>): Promise<string> {
  try {
    const kept = await kvGet<{ at?: number; data?: SensData }>(sql, SENS_KEY).catch(() => null);
    const sens = kept?.data ?? null;
    const before = (await kvGet<EventStore>(sql, EVENTS_KEY).catch(() => null)) ?? emptyEvents();
    const after = stepEvents(before, recordedLevels(forwardRows), sens?.panel ?? null);
    if (JSON.stringify(after) !== JSON.stringify(before)) await kvSet(sql, EVENTS_KEY, after);
    const made = after.events.length - before.events.length;
    return `companies: closes kept for ${sens?.answered ?? 0} of ${sens?.asked ?? symbolsToRead().length} symbols; ${after.events.length} producer event${after.events.length === 1 ? "" : "s"}${made ? ` (${made} new)` : ""}`;
  } catch (e) {
    return `companies failed: ${e instanceof Error ? e.message : "unknown"}`;
  }
}

// ------------------------------------------------------------------ the view

type Uni = { n: string; ind: string | null; capM: number | null };
let uniMemo: Promise<Map<string, Uni>> | null = null;
function universe(): Promise<Map<string, Uni>> {
  uniMemo ??= import("./cheap-universe-data.ts").then(({ cheapUniverse }) => new Map(cheapUniverse.markets.map((m) => [m.s.toUpperCase(), { n: m.n, ind: m.ind || null, capM: Number.isFinite(m.cap) ? m.cap : null }])));
  return uniMemo;
}
export const UNIVERSE_BUILT = "2026-12-02";

export type CompanyRow = CompanyLink & { name: string; industry: string | null; capM: number | null; sens: SensRow | null; rank: number };
export type GroupView = {
  id: string; name: string; note: string | null; series: { symbol: string; label: string }; benchmark: string;
  /** The highest level among the group's tightness rows on the last run; null when none has a level. */
  level: Level | null; rows: string[];
  benefit: CompanyRow[]; hurt: CompanyRow[]; basket: string[];
};
export type CompaniesView = {
  at: string;
  checked: string;
  universeBuilt: string;
  readAt: string | null;
  note: string | null;
  asked: number; answered: number;
  windows: { long: number; short: number };
  groups: GroupView[];
  test: { registerId: string; events: number; tallies: ProducerTally[]; judgeBy: string; judgeEvents: number; skipped: number };
};

const levelRank = (l: Level | null) => (l ? LEVELS.indexOf(l) : -1);

export function buildGroups(sens: SensData | null, levels: Record<string, Level | null>, uni: ReadonlyMap<string, Uni>, groups: readonly CompanyGroup[] = COMMODITY_COMPANIES): GroupView[] {
  return groups.map((g) => {
    const rows = g.links.map((l): CompanyRow => {
      const s = sens?.sens[g.id]?.[l.ticker] ?? null;
      const u = uni.get(l.ticker);
      return { ...l, name: l.name ?? u?.n ?? l.ticker, industry: u?.ind ?? null, capM: u?.capM ?? null, sens: s, rank: rankScore(l, s) };
    });
    const by = (a: CompanyRow, b: CompanyRow) => b.rank - a.rank || a.ticker.localeCompare(b.ticker);
    const lv = g.rows.map((id) => levels[id] ?? null).reduce<Level | null>((best, l) => (levelRank(l) > levelRank(best) ? l : best), null);
    return {
      id: g.id, name: g.name, note: g.note ?? null, series: g.series, benchmark: g.benchmark, level: lv, rows: g.rows,
      benefit: rows.filter((r) => BENEFIT_ROLES.includes(r.role)).sort(by),
      hurt: rows.filter((r) => r.role === "hurt").sort(by),
      basket: basketOf(g),
    };
  });
}

export async function loadCompaniesView(sqlIn?: Sql, nowMs = Date.now()): Promise<CompaniesView> {
  const sql = sqlIn ?? (await (await import("./db.ts")).getSql());
  const [feed, store, lv, uni] = await Promise.all([
    loadCommoditySensitivity({ sql, now: nowMs, storeOnly: true }).catch(() => null),
    kvGet<EventStore>(sql, EVENTS_KEY).catch(() => null),
    kvGet<{ last?: Record<string, Level | null> }>(sql, "shortages:levels").catch(() => null),
    universe(),
  ]);
  const sens = feed?.data ?? null;
  const events = store?.events ?? [];
  return {
    at: new Date(nowMs).toISOString(),
    checked: COMPANIES_CHECKED,
    universeBuilt: UNIVERSE_BUILT,
    readAt: feed?.readAt ?? null,
    note: feed?.note ?? null,
    asked: sens?.asked ?? symbolsToRead().length,
    answered: sens?.answered ?? 0,
    windows: { long: WINDOW_LONG, short: WINDOW_SHORT },
    groups: buildGroups(sens, lv?.last ?? {}, uni),
    test: { registerId: REGISTER_PRODUCERS, events: events.length, tallies: [producerTally(events, 20), producerTally(events, 60)], judgeBy: JUDGE_BY, judgeEvents: JUDGE_EVENTS, skipped: store?.skipped.length ?? 0 },
  };
}

export type ExposureView = { symbol: string; readAt: string | null; items: Array<Exposure & { sens: SensRow | null; level: Level | null }> };

/** A company page's "Exposed to" lines. Null figures when nothing is kept. */
export async function loadExposureView(symbolIn: string, sqlIn?: Sql, nowMs = Date.now()): Promise<ExposureView> {
  const symbol = symbolIn.trim().toUpperCase();
  const ex = exposuresOf(symbol);
  if (!ex.length) return { symbol, readAt: null, items: [] };
  const sql = sqlIn ?? (await (await import("./db.ts")).getSql());
  const [feed, lv] = await Promise.all([
    loadCommoditySensitivity({ sql, now: nowMs, storeOnly: true }).catch(() => null),
    kvGet<{ last?: Record<string, Level | null> }>(sql, "shortages:levels").catch(() => null),
  ]);
  const levels = lv?.last ?? {};
  return {
    symbol,
    readAt: feed?.readAt ?? null,
    items: ex.map((e) => {
      const g = COMMODITY_COMPANIES.find((x) => x.id === e.group);
      const level = (g?.rows ?? []).map((id) => levels[id] ?? null).reduce<Level | null>((best, l) => (levelRank(l) > levelRank(best) ? l : best), null);
      return { ...e, sens: feed?.data?.sens[e.group]?.[symbol] ?? null, level };
    }),
  };
}

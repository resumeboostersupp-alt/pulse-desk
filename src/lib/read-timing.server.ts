// tabs26: the pages a timing read can measure (GET /api/jobs?timing=stock|calendar|kalshi|polymarket, cron secret,
// database window only). Each stage is the page's own loader; outside requests are refused and nothing is written.
import type { Sql } from "./db.ts";
import { withoutOutside } from "./no-outside.ts";
import { timeStages, type StageNote } from "./read-timing.ts";

export const TIMING_PAGES = ["stock", "calendar", "kalshi", "polymarket"] as const;
export type TimingPage = (typeof TIMING_PAGES)[number];
type Stage = { stage: string; run: (sql: Sql) => Promise<unknown> };

const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);

function stockStages(symbol: string, now: number): Stage[] {
  return [
    { stage: "evidence", run: async (sql) => (await import("./evidence.server.ts")).evidenceFor(sql, symbol, now) },
    { stage: "evidence again (shared parts in memory)", run: async (sql) => (await import("./evidence.server.ts")).evidenceFor(sql, symbol, now) },
    { stage: "growth card", run: async (sql) => (await import("./growth-card.server.ts")).growthCardFor(symbol, { sql: sql as never }) },
    { stage: "politicians' trades", run: async (sql) => (await import("./congress-trades.server.ts")).loadCongressPageFrom(sql, { ticker: symbol, limit: 100 }, now) },
    { stage: "chart events", run: async (sql) => (await import("./chart-catalysts.server.ts")).chartCatalysts(sql, symbol, day(now - 3653 * 86_400_000), day(now + 366 * 86_400_000), { kind: "equity" }) },
  ];
}

function betStages(venue: "kalshi" | "polymarket"): Stage[] {
  return [
    { stage: "questions", run: async (sql) => (await import("./bets.server.ts")).searchQuestions(sql, { venue }) },
    { stage: "record", run: async (sql) => (await import("./bets.server.ts")).betRecord(sql, venue) },
    { stage: "picks, built", run: async (sql) => (await import("./outside-ledger.server.ts")).picksBoard(sql, venue) },
    { stage: "prices checked against each other", run: async (sql) => (await import("./mispriced.server.ts")).wrongBoard(sql, venue) },
    { stage: "market board", run: async (sql) => (await import("./bets-board.server.ts")).marketBoard(sql, { venue }) },
  ];
}

export type CalendarSection = { section: string; readAt: string | null; ageMinutes: number | null; everyMinutes: number; stale: boolean; bytes: number };

/** The Economy calendar's kept sections: how old each is and whether the next visit would ask its source again. */
async function calendarSections(sql: Sql, now: number): Promise<CalendarSection[]> {
  const M = await import("./macro-extra.server.ts");
  const rows = await sql<{ key: string; value: unknown }>`select key, value from kv where key like 'macro-extra:%'`;
  const by = new Map(rows.map((r) => [r.key, typeof r.value === "string" ? (JSON.parse(r.value) as unknown) : r.value]));
  return M.SECTION_KEYS.map((section) => {
    const v = by.get(M.storeKey(section)) as { readAt?: unknown } | undefined;
    const readAt = typeof v?.readAt === "string" ? v.readAt : null;
    const age = readAt ? now - Date.parse(readAt) : null;
    return { section, readAt, ageMinutes: age == null ? null : Math.round(age / 60_000), everyMinutes: Math.round(M.FRESH_MS[section] / 60_000), stale: age == null || age >= M.FRESH_MS[section], bytes: v ? JSON.stringify(v).length : 0 };
  });
}

export type TimingRead = { ok: true; page: TimingPage; symbol: string | null; at: string; stages: StageNote[]; sections?: CalendarSection[]; outsideRefused: number };

export async function readTiming(sql: Sql, page: TimingPage, symbolIn: string, now = Date.now()): Promise<TimingRead> {
  const symbol = /^[A-Z][A-Z0-9.-]{0,9}$/.test(symbolIn.trim().toUpperCase()) ? symbolIn.trim().toUpperCase() : "AAPL";
  let sections: CalendarSection[] | undefined;
  const stages: Stage[] =
    page === "stock" ? stockStages(symbol, now)
    : page === "calendar" ? [{ stage: "kept sections", run: async (s) => void (sections = await calendarSections(s, now)) }]
    : betStages(page);
  const r = await withoutOutside(() => timeStages(sql, stages));
  if (!r.ok) throw r.error;
  return { ok: true, page, symbol: page === "stock" ? symbol : null, at: new Date(now).toISOString(), stages: r.value, ...(sections ? { sections } : {}), outsideRefused: r.refused };
}

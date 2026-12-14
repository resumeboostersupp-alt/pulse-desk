// Small-company deals: what the JSON route reads (smalldeals stage B). Store only.
import { BAND_WORDS } from "./band.ts";
import { SAMPLE_KEY, SAMPLE_PLAN_KEY, STATE_KEY, type SampleDoc } from "./reader.server.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

async function kvValue<T>(sql: Sql, key: string): Promise<{ value: T | null; at: string | null }> {
  const [row] = await sql<{ value: unknown; at: string | null }>`select value, at::text as at from kv where key = ${key}`;
  const v = row?.value;
  return { value: (typeof v === "string" ? JSON.parse(v) : v ?? null) as T | null, at: row?.at ?? null };
}

export type Counts = {
  at: string | null;
  band: string;
  switches: Array<{ name: string; on: boolean; words: string }>;
  byClass: Record<string, number>;
  byMonth: Array<{ month: string; cls: string; confidence: string; n: number }>;
  queued: number;
  nextDay: string | null;
};

export async function loadCounts(sql: Sql): Promise<Counts> {
  const { switchLines } = await import("../history/switches.ts");
  const switches = (await switchLines(sql)).filter((s) => /^Small-company/.test(s.name));
  const byMonth = await sql<{ month: string; cls: string; confidence: string; n: number }>`
    select to_char(filed, 'YYYY-MM') as month, cls, confidence, count(*)::int as n from small_deals group by 1, 2, 3 order by 1 desc, 2, 3`;
  const byClass: Record<string, number> = {};
  for (const r of byMonth) byClass[r.cls] = (byClass[r.cls] ?? 0) + r.n;
  const state = await kvValue<{ next?: string; queue?: unknown[] }>(sql, STATE_KEY);
  const [last] = await sql<{ at: string | null }>`select max(first_seen)::text as at from small_deals`;
  return { at: last?.at ?? state.at, band: BAND_WORDS, switches, byClass, byMonth, queued: state.value?.queue?.length ?? 0, nextDay: state.value?.next ?? null };
}

export type Sample = { at: string | null; planned: number; stored: number; items: SampleDoc[]; note: string };

export async function loadSample(sql: Sql): Promise<Sample> {
  const plan = await kvValue<{ rows: unknown[] }>(sql, SAMPLE_PLAN_KEY);
  const kept = await kvValue<{ items: SampleDoc[] }>(sql, SAMPLE_KEY);
  const items = kept.value?.items ?? [];
  return {
    at: kept.at,
    planned: plan.value?.rows?.length ?? 0,
    stored: items.length,
    items,
    note: "Public SEC text kept for hand labelling; labels are written before any classifier rule is scored on it. Split: accession ending in an even digit = dev, odd = held out.",
  };
}

// ---------------------------------------------------------------- the tab and the company block (stage C)

/** Rows the tab loads at most (newest first); the counts above say how many are stored in all. */
export const DEALS_LIMIT = 600;

export type DealsLoad = { counts: Counts; rows: import("./deals-view.ts").DealRow[]; stored: number; limit: number };


/** The tab's read: the counts and switches, and the newest stored deals. Store only: no host is asked. */
export async function loadDeals(sql: Sql, limit = DEALS_LIMIT): Promise<DealsLoad> {
  const { rowFromDb } = await import("./deals-view.ts");
  const counts = await loadCounts(sql);
  const raw = await sql<Record<string, unknown>>`
    select accession, symbol, cik, form, filed::text as filed, items, cls, confidence, reasons, counterparty, terms, numbers, docs,
      prior_close, prior_close_day::text as prior_close_day, sector, benchmark, first_seen::text as first_seen
    from small_deals order by filed desc, accession limit ${limit}`;
  const stored = Object.values(counts.byClass).reduce((a, b) => a + b, 0);
  return { counts, rows: raw.map(rowFromDb).filter((r): r is NonNullable<typeof r> => r != null), stored, limit };
}

/** One company's stored deals, newest first, for its market page. */
export async function loadDealsFor(sql: Sql, symbol: string, limit = 40): Promise<import("./deals-view.ts").DealRow[]> {
  const { rowFromDb } = await import("./deals-view.ts");
  const raw = await sql<Record<string, unknown>>`
    select accession, symbol, cik, form, filed::text as filed, items, cls, confidence, reasons, counterparty, terms, numbers, docs,
      prior_close, prior_close_day::text as prior_close_day, sector, benchmark, first_seen::text as first_seen
    from small_deals where symbol = ${symbol} order by filed desc, accession limit ${limit}`;
  return raw.map(rowFromDb).filter((r): r is NonNullable<typeof r> => r != null);
}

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

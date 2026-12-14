// Collector step "bb squeeze" (bbsqueeze stage a, 2026-12-14; rules in src/lib/bb-squeeze.ts): the Swing setups tab's
// "Tightest Bollinger bands" list, from the store only. No outside host is asked.
//
// Reads: every scanned stock's stored closes over the last 430 days (the same union of screen_days and closes_daily the
// Swing ranking reads, closes-daily.server.ts loadUnion), and the last 20 stored daily volumes from marketstack_eod
// where that store holds the stock (closes_daily carries no volume). Writes: kv "bb-squeeze", once per stored session
// (rebuilt when the newest stored session changes). Nothing is recorded as a forecast: the list is descriptive.
import type { Sql } from "./db.ts";
import { BB_VIEW_KEY, buildView, meanVolume20, type BbView } from "./bb-squeeze.ts";
import { toMs } from "./marketstack.ts";

type Market = { s: string; n: string; sec: string };
type Opts = { now?: Date; /** Tests pass a small universe; default src/lib/universe-data.ts. */ markets?: readonly Market[]; force?: boolean };

/** True when Marketstack's store does NOT hold 20 volumes for the stock (so FINRA's figure is asked for). */
const lacksVolume = (v: readonly number[] | undefined): boolean => meanVolume20(v ?? []) == null;

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

/** The last 20 stored volumes a stock from marketstack_eod, through `day` (an empty map when the store is not there). */
async function volumesFor(sql: Sql, symbols: readonly string[], day: string): Promise<Map<string, number[]>> {
  const out = new Map<string, number[]>();
  if (!symbols.length) return out;
  const back = new Map(symbols.map((s) => [toMs(s), s]));
  try {
    const rows = await sql<{ symbol: string; v: number[] }>`
      select symbol, array_agg(volume order by day) as v from (
        select symbol, day, volume, row_number() over (partition by symbol order by day desc) as k
        from marketstack_eod where symbol = any(${[...back.keys()]}::text[]) and day <= ${day}::date and day > ${day}::date - 45 and volume is not null
      ) x where k <= 20 group by symbol`;
    for (const r of rows) {
      const s = back.get(r.symbol);
      if (s) out.set(s, (r.v ?? []).map(Number));
    }
  } catch {
    /* the Marketstack store is not there: no volume column values */
  }
  return out;
}

/**
 * dataaudit8 A2: FINRA's average daily volume from each stock's newest short-interest report settled in the last 40 days
 * (short_interest_reports, written by the history keeper from the stored FINRA files). An empty map when the store is not there.
 */
async function finraVolumes(sql: Sql, symbols: readonly string[], day: string): Promise<Map<string, { v: number; day: string }>> {
  const out = new Map<string, { v: number; day: string }>();
  if (!symbols.length) return out;
  const back = new Map(symbols.map((s) => [s.replace(/-/g, "."), s]));
  try {
    const rows = await sql<{ symbol: string; v: number; day: string }>`
      select distinct on (symbol) symbol, avg_daily_volume as v, settle_date::text as day from short_interest_reports
      where symbol = any(${[...back.keys()]}::text[]) and settle_date <= ${day}::date and settle_date > ${day}::date - 40 and avg_daily_volume > 0
      order by symbol, settle_date desc`;
    for (const r of rows) {
      const s = back.get(r.symbol);
      if (s) out.set(s, { v: Number(r.v), day: String(r.day).slice(0, 10) });
    }
  } catch {
    /* the store is not there */
  }
  return out;
}

export async function collectBbSqueeze(sql: Sql, opts: Opts = {}): Promise<string> {
  const now = opts.now ?? new Date();
  const [meta] = await sql<{ day: string | null }>`select max(day)::text as day from screen_days`;
  const day = meta?.day ? String(meta.day).slice(0, 10) : null;
  if (!day) return "bb squeeze: no scan stored yet";
  const [prev] = await sql<{ value: unknown }>`select value from kv where key = ${BB_VIEW_KEY}`;
  const had = prev ? asJson<BbView>(prev.value) : null;
  if (had?.day === day && !opts.force) return `bb squeeze done for ${day}`;
  const markets = opts.markets ?? (await import("./universe-data.ts")).universe.markets;
  const [have] = await sql<{ n: number }>`select count(*)::int as n from screen_days where day = ${day}::date`;
  if (Number(have?.n ?? 0) < markets.length * 0.6) return `bb squeeze waits for the scan of ${day} (${have?.n ?? 0} of ${markets.length} stored)`;
  const { loadUnion } = await import("./closes-daily.server.ts");
  const union = await loadUnion(sql, day);
  const first = buildView(union.series, markets, day, new Map(), now);
  const vols = await volumesFor(sql, first.rows.map((r) => r.s), day);
  const finra = await finraVolumes(sql, first.rows.filter((r) => lacksVolume(vols.get(r.s))).map((r) => r.s), day);
  const view: BbView = vols.size || finra.size ? buildView(union.series, markets, day, vols, now, finra) : first;
  await sql`insert into kv (key, value, at) values (${BB_VIEW_KEY}, ${JSON.stringify(view)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  return `bb squeeze ${day}: ${view.eligible} of ${view.scanned} stocks read (${view.short} short of a year, ${view.under5} under $5, ${view.suspect} with an unexplained jump); ${view.inSqueeze} in their narrowest 20%; ${vols.size} with stored volume, ${finra.size} more with FINRA's average daily volume`;
}

/** The page's one read. */
export async function readBbSqueeze(sql: Sql): Promise<BbView | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${BB_VIEW_KEY}`;
  return row ? asJson<BbView>(row.value) : null;
}

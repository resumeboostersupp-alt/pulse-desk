// The macro readings (Today tab and the drivers panel): Yahoo daily closes and FRED series, the same reads as before.
// Speed round 2026-12-07: the readings are kept in one kv row for half an hour, so a page view on any server instance
// is one database read; only when the kept copy is older does a page read the sources (and store the result).
import type { Sql } from "./db.ts";
import { cleanBars } from "./price-quality.ts";
import { fredSeries } from "./fred.ts";
import { MACRO_SERIES, MACRO_STATES, usableIndex, type Point } from "./macro.ts";
import type { MacroReading } from "./macro.functions.ts";

export const MACRO_KEY = "macro-readings";
export const MACRO_FRESH_MS = 30 * 60 * 1000;

async function yahooSeries(symbol: string): Promise<Point[]> {
  const res = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=2y`, {
    headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)" },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`Yahoo ${res.status}`);
  const result = ((await res.json()) as { chart?: { result?: Array<{ timestamp?: number[]; indicators?: { quote?: Array<{ close?: Array<number | null> }> } }> } }).chart?.result?.[0];
  const closes = result?.indicators?.quote?.[0]?.close ?? [];
  // Through the shared bad-print filter (src/lib/price-quality.ts): no zero closes, repeats, disorder or one-day spikes.
  const rows = (result?.timestamp ?? []).map((stamp, i) => ({ t: stamp * 1000, c: closes[i] as number }));
  return cleanBars(rows).bars.map((bar) => ({ d: new Date(bar.t).toISOString().slice(0, 10), v: bar.c }));
}

// These series change once a day at most, so one read serves half an hour of page loads.
let cache: { at: number; rows: MacroReading[] } | null = null;

/** Every series read now (no store). */
export async function computeMacro(now = Date.now()): Promise<MacroReading[]> {
  const today = new Date(now).toISOString().slice(0, 10);
  const rows: MacroReading[] = [];
  await Promise.all(MACRO_SERIES.map(async (series) => {
    try {
      // A year and a half is enough for the longest window any state uses.
      const read = series.source === "fred" ? await fredSeries(series.id) : { points: await yahooSeries(series.id), source: "live" as const, takenAt: undefined };
      const points = read.points.slice(-420);
      const values = points.map((point) => point.v);
      // The same lag the scoring used: nothing newer than what was public is read.
      const i = usableIndex(points, today, series.lagDays);
      if (i < 0) return;
      rows.push({
        id: series.id,
        name: series.name,
        unit: series.unit,
        note: series.note,
        value: values[i],
        date: points[i].d,
        snapshotAt: read.source === "snapshot" ? read.takenAt ?? null : null,
        states: MACRO_STATES.filter((state) => state.series === series.id).map((state) => ({ id: state.id, label: state.label, on: state.on(values, i) })),
      });
    } catch { /* one series can fail */ }
  }));
  rows.sort((a, b) => MACRO_SERIES.findIndex((s) => s.id === a.id) - MACRO_SERIES.findIndex((s) => s.id === b.id));
  return rows;
}

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

/** The kept readings when under half an hour old (memory, then kv); otherwise a new read, stored for every instance. */
export async function readMacro(deps: { sql?: Sql | null; now?: number; compute?: (now: number) => Promise<MacroReading[]> } = {}): Promise<MacroReading[]> {
  const now = deps.now ?? Date.now();
  if (cache && now - cache.at >= 0 && now - cache.at < MACRO_FRESH_MS) return cache.rows;
  const sql = deps.sql ?? null;
  if (sql) {
    try {
      const [row] = await sql<{ value: unknown }>`select value from kv where key = ${MACRO_KEY}`;
      const kept = row ? asJson<{ at: number; rows: MacroReading[] }>(row.value) : null;
      if (kept && Array.isArray(kept.rows) && kept.rows.length && now - kept.at >= 0 && now - kept.at < MACRO_FRESH_MS) {
        cache = kept;
        return kept.rows;
      }
    } catch {
      /* no store: read the sources */
    }
  }
  const rows = await (deps.compute ?? computeMacro)(now);
  if (rows.length) {
    cache = { at: now, rows };
    if (sql) await sql`insert into kv (key, value, at) values (${MACRO_KEY}, ${JSON.stringify(cache)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`.catch(() => undefined);
  }
  return rows;
}

/** Test hook: forget the in-memory copy. */
export function forgetMacroMemo(): void {
  cache = null;
}

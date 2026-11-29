import { createServerFn } from "@tanstack/react-start";
import { MACRO_SERIES, MACRO_STATES, usableIndex, type Point } from "@/lib/macro";

export type MacroReading = {
  id: string;
  name: string;
  unit: string;
  note: string;
  value: number;
  date: string;
  states: Array<{ id: string; label: string; on: boolean | null }>;
};

async function fredSeries(id: string): Promise<Point[]> {
  const res = await fetch(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}`, {
    headers: { "User-Agent": "PulseDesk/1.0 (research)" },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`FRED ${res.status}`);
  return (await res.text()).trim().split(/\r?\n/).slice(1).map((line) => line.split(","))
    .filter(([, v]) => v && v !== ".")
    .map(([d, v]) => ({ d, v: Number(v) }))
    .filter((point) => Number.isFinite(point.v));
}

async function yahooSeries(symbol: string): Promise<Point[]> {
  const res = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=2y`, {
    headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)" },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`Yahoo ${res.status}`);
  const result = ((await res.json()) as { chart?: { result?: Array<{ timestamp?: number[]; indicators?: { quote?: Array<{ close?: Array<number | null> }> } }> } }).chart?.result?.[0];
  const closes = result?.indicators?.quote?.[0]?.close ?? [];
  const out: Point[] = [];
  (result?.timestamp ?? []).forEach((stamp, i) => {
    const c = closes[i];
    if (c != null && Number.isFinite(c) && c > 0) out.push({ d: new Date(stamp * 1000).toISOString().slice(0, 10), v: c });
  });
  return out;
}

// These series change once a day at most, so one fetch serves half an hour of page loads.
let cache: { at: number; rows: MacroReading[] } | null = null;

export const loadMacro = createServerFn({ method: "GET" }).handler(async (): Promise<MacroReading[]> => {
  if (cache && Date.now() - cache.at < 30 * 60 * 1000) return cache.rows;
  const today = new Date().toISOString().slice(0, 10);
  const rows: MacroReading[] = [];
  await Promise.all(MACRO_SERIES.map(async (series) => {
    try {
      // A year and a half is enough for the longest window any state uses.
      const points = (series.source === "fred" ? await fredSeries(series.id) : await yahooSeries(series.id)).slice(-420);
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
        states: MACRO_STATES.filter((state) => state.series === series.id).map((state) => ({ id: state.id, label: state.label, on: state.on(values, i) })),
      });
    } catch { /* one series can fail */ }
  }));
  rows.sort((a, b) => MACRO_SERIES.findIndex((s) => s.id === a.id) - MACRO_SERIES.findIndex((s) => s.id === b.id));
  if (rows.length) cache = { at: Date.now(), rows };
  return rows;
});

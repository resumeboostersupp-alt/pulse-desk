import { ensureEnvAliases } from "./outside/env-alias.ts";
// Reads a FRED series from a server, three ways, in order:
//
//   1. the official API, when FRED_API_KEY is set (works from any host);
//   2. the public CSV download, which FRED refuses from some cloud hosts;
//   3. a snapshot committed by `npm run macro:update`, so a page still has a
//      dated reading when both live routes fail.
//
// Every caller is told which route answered, and shows the observation date.
import type { Point } from "@/lib/macro";

export type FredRead = { points: Point[]; source: "api" | "csv" | "snapshot"; takenAt?: string };

const clean = (rows: Array<[string, string]>): Point[] =>
  rows.filter(([, v]) => v && v !== ".").map(([d, v]) => ({ d, v: Number(v) })).filter((point) => Number.isFinite(point.v));

export async function fredSeries(id: string): Promise<FredRead> {
  ensureEnvAliases();
  const key = process.env.FRED_API_KEY;
  if (key) {
    try {
      const res = await fetch(`https://api.stlouisfed.org/fred/series/observations?series_id=${id}&api_key=${key}&file_type=json&sort_order=desc&limit=500`, { signal: AbortSignal.timeout(12000) });
      if (res.ok) {
        const data = (await res.json()) as { observations?: Array<{ date: string; value: string }> };
        const points = clean((data.observations ?? []).map((row) => [row.date, row.value] as [string, string])).reverse();
        if (points.length) return { points, source: "api" };
      }
    } catch { /* fall through */ }
  }
  try {
    const res = await fetch(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}`, { headers: { "User-Agent": "PulseDesk/1.0 (research)" }, signal: AbortSignal.timeout(8000) });
    if (res.ok) {
      const points = clean((await res.text()).trim().split(/\r?\n/).slice(1).map((line) => line.split(",") as [string, string]));
      if (points.length) return { points, source: "csv" };
    }
  } catch { /* fall through */ }
  const { macroSnapshot } = await import("@/lib/macro-snapshot");
  const points = macroSnapshot.series[id];
  if (!points?.length) throw new Error(`FRED ${id} unavailable`);
  return { points, source: "snapshot", takenAt: macroSnapshot.takenAt };
}

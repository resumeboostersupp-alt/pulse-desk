import { ensureEnvAliases } from "./outside/env-alias.ts";
// Reads a FRED series from a server, two ways, in order:
//
//   1. the official API, when FRED_API_KEY is set (works from any host);
//   2. a snapshot of the readings (macro.yml stores it in the database each weekday; the copy committed before by
//      `npm run macro:update` is the fallback), so a page still has a dated reading when the API fails.
//
// The public CSV download (fred.stlouisfed.org/graph/fredgraph.csv) was the second route until feeds round 2
// (2026-12-08): it has not answered this deployment since 2026-12-02 and is on the site's refused-host list, so it is
// no longer asked. The API serves every series id the CSV did (both take FRED's own series ids).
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
  // snapdb (2026-12-14): the snapshot is the newer of the database copy (macro.yml stores it through /api/jobs, no
  // commit) and the file committed before (src/lib/macro-snapshot.ts, the fallback when the database does not answer).
  const { macroCopy } = await import("@/lib/saved-snapshots.server");
  const snapshot = await macroCopy();
  const points = snapshot.series[id];
  if (!points?.length) throw new Error(`FRED ${id} unavailable`);
  return { points, source: "snapshot", takenAt: snapshot.takenAt };
}

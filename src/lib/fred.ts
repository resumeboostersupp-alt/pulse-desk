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

/** FRED's own series ids: capitals, digits and underscores (the route below takes nothing else). */
export const FRED_ID = /^[A-Z0-9_]{1,30}$/;

/**
 * One series from the official API only (no CSV, no snapshot), oldest first. `full` asks for the whole history (the
 * backtests); otherwise the newest 500 observations. null when there is no key, the API fails, or it has no points.
 */
export async function fredApiPoints(id: string, opts: { full?: boolean; key?: string | null; fetcher?: typeof fetch } = {}): Promise<Point[] | null> {
  ensureEnvAliases();
  const key = opts.key === undefined ? process.env.FRED_API_KEY : opts.key;
  if (!key || !FRED_ID.test(id)) return null;
  const tail = opts.full ? "sort_order=asc" : "sort_order=desc&limit=500";
  try {
    const res = await (opts.fetcher ?? fetch)(`https://api.stlouisfed.org/fred/series/observations?series_id=${id}&api_key=${key}&file_type=json&${tail}`, { signal: AbortSignal.timeout(12000) });
    if (!res.ok) return null;
    const data = (await res.json()) as { observations?: Array<{ date: string; value: string }> };
    const points = clean((data.observations ?? []).map((row) => [row.date, row.value] as [string, string]));
    if (!opts.full) points.reverse();
    return points.length ? points : null;
  } catch {
    return null;
  }
}

/**
 * dataaudit9 F1: the repository copy (scripts/macro-snapshot.mjs, macro.yml) and the macro backtests used to download
 * fred.stlouisfed.org's CSV from the Actions runner, a host on the refused list ("everywhere"). They now ask the deployed
 * server (/api/jobs?macro=fred), which reads the official API with its key. A series the API did not answer is listed in
 * `missing`, never filled from the old copy here (the script keeps the copy's own points for it, dated as before).
 */
export async function fredForCopy(ids: string[], opts: { full?: boolean; key?: string | null; fetcher?: typeof fetch; now?: number } = {}): Promise<{ takenAt: string; series: Record<string, Point[]>; missing: string[]; refused: string[] }> {
  const wanted = [...new Set(ids)].slice(0, 40);
  const refused = wanted.filter((id) => !FRED_ID.test(id));
  const series: Record<string, Point[]> = {};
  const missing: string[] = [];
  for (const id of wanted.filter((x) => FRED_ID.test(x))) {
    const points = await fredApiPoints(id, opts);
    if (points) series[id] = points;
    else missing.push(id);
  }
  return { takenAt: new Date(opts.now ?? Date.now()).toISOString(), series, missing, refused };
}

export async function fredSeries(id: string): Promise<FredRead> {
  const points = await fredApiPoints(id);
  if (points) return { points, source: "api" };
  // snapdb (2026-12-14): the snapshot is the newer of the database copy (macro.yml stores it through /api/jobs, no
  // commit) and the file committed before (src/lib/macro-snapshot.ts, the fallback when the database does not answer).
  const { macroCopy } = await import("@/lib/saved-snapshots.server");
  const snapshot = await macroCopy();
  const snap = snapshot.series[id];
  if (!snap?.length) throw new Error(`FRED ${id} unavailable`);
  return { points: snap, source: "snapshot", takenAt: snapshot.takenAt };
}

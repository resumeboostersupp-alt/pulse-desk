// sig2 (2026-12-23): the live coverage of the stored dollar volumes sig1 moved the likely-laggard list and the
// insider-cluster grader to (register 2026-12-23-sig1-laggard-dollar-volume): for every stock with a closes_daily close
// on the newest SPY session, how many of the 20 sessions ending there carry a stored close x volume (Marketstack's
// rows, else the Screener's packs), and how many would be eligible (10 stored, $1M a day or more). Read-only: a count,
// never a list, and nothing is written. /api/jobs?mode=sig2-dv-coverage (cron secret).
import type { Sql } from "../db.ts";

export type DvCoverage = {
  ok: true; day: string | null; sessions: number; stocks: number;
  bySource: Record<"marketstack" | "pack" | "none", number>;
  /** Stocks by how many of the 20 sessions carry a stored dollar volume (the better source's count). */
  stored: Record<"0" | "1-4" | "5-9" | "10-19" | "20", number>;
  eligible: number; minNames: number; note: string;
};

export async function dvCoverage(sql: Sql): Promise<DvCoverage> {
  const spy = await sql<{ day: string }>`select day::text as day from closes_daily where symbol = 'SPY' order by day desc limit 20`;
  const days = spy.map((r) => String(r.day).slice(0, 10)).sort();
  const day = days[days.length - 1] ?? null;
  const empty: DvCoverage = { ok: true, day, sessions: days.length, stocks: 0, bySource: { marketstack: 0, pack: 0, none: 0 }, stored: { "0": 0, "1-4": 0, "5-9": 0, "10-19": 0, "20": 0 }, eligible: 0, minNames: 300, note: "" };
  if (!day) return { ...empty, note: "no SPY close stored" };
  const cand = (await sql<{ symbol: string }>`select symbol from closes_daily where day = ${day}::date and symbol <> 'SPY'`).map((r) => String(r.symbol));
  const { storedDollarVolumes } = await import("../sig1/dollar-volume.server.ts");
  const got = await storedDollarVolumes(sql, cand, days);
  const out = { ...empty, stocks: cand.length };
  for (const s of cand) {
    const g = got.get(s);
    out.bySource[g?.source ?? "none"]++;
    const n = g?.stored ?? 0;
    out.stored[n === 0 ? "0" : n < 5 ? "1-4" : n < 10 ? "5-9" : n < 20 ? "10-19" : "20"]++;
    if (g?.dv != null && g.dv >= 1e6) out.eligible++;
  }
  out.note = `${out.eligible} of ${cand.length} stocks with a close on ${day} have 10 or more of the 20 sessions stored and trade $1M a day or more (Marketstack ${out.bySource.marketstack}, packs ${out.bySource.pack}, neither ${out.bySource.none}); the likely-laggard list needs ${out.minNames}. The list's own universe also needs a long closes_daily series, so its count can be lower.`;
  return out;
}

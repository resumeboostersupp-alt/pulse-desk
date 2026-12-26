// audit26: the read-only tally behind /api/collect?only=audit26&step=records. Pure. For each stored squeeze-v1 record:
// how many rows it left out as "chart not for this session", how many Under $10 charts were still due when it was
// written (null before register 2026-12-26-audit26-squeeze-under10-chart-for-session), and how many scored prices
// match the session's stored close; for each stored Explosive forward day (H2, H5), the rows with no daily bar for the
// session. Descriptive; nothing is written.

export type V1Record = { slot: string; madeAt: string; detail: { day?: string; scored?: Array<[string, number, number, number]>; notScored?: Record<string, number>; under10Due?: number | null; writtenAt?: string } };
export type CloseRow = { symbol: string; day: string; close: number };

export type RecordLine = {
  day: string;
  madeAt: string;
  scored: number;
  chartNotForSession: number;
  /** chartNotForSession over (scored + every row left out). */
  leftOutShare: number | null;
  under10Due: number | null;
  /** Scored rows with a stored close that session (screen_days or universe_names), and those within 0.1% of it. */
  priced: { compared: number; same: number; differ: number; examples: Array<[string, number, number]> };
};

const r4 = (x: number) => Math.round(x * 1e4) / 1e4;

export function recordLines(recs: readonly V1Record[], closes: readonly CloseRow[]): RecordLine[] {
  const close = new Map(closes.map((c) => [`${c.symbol}|${c.day}`, Number(c.close)]));
  return recs.map((r) => {
    const d = r.detail ?? {};
    const scored = d.scored ?? [];
    const ns = d.notScored ?? {};
    const out = Object.values(ns).reduce((a, n) => a + (Number(n) || 0), 0);
    const chart = Number(ns["chart not for this session"] ?? 0);
    const priced: RecordLine["priced"] = { compared: 0, same: 0, differ: 0, examples: [] };
    for (const [s, , , price] of scored) {
      const c = close.get(`${s}|${r.slot}`);
      if (c == null || !(c > 0) || !(price > 0)) continue;
      priced.compared++;
      if (Math.abs(price / c - 1) <= 0.001) priced.same++;
      else {
        priced.differ++;
        if (priced.examples.length < 20) priced.examples.push([s, r4(price), r4(c)]);
      }
    }
    const all = scored.length + out;
    return { day: r.slot, madeAt: r.madeAt, scored: scored.length, chartNotForSession: chart, leftOutShare: all ? r4(chart / all) : null, under10Due: d.under10Due ?? null, priced };
  });
}

/** One stored Explosive forward day (explosive-forward.ts StockSession rows). */
export type ForwardDay = { day: string; rows?: Array<{ ex: boolean | null; gap: number | null; tier: unknown; cost: number | null; rvol5: number | null }>; skipped?: string | null };

/** Rows whose session had no daily bar in Yahoo's answer (every daily-bar figure empty): H2 and H5 leave them out. */
export function forwardLines(days: readonly ForwardDay[]): Array<{ day: string; rows: number; noDailyBar: number; skipped: string | null }> {
  return days.map((d) => {
    const rows = d.rows ?? [];
    return { day: d.day, rows: rows.length, noDailyBar: rows.filter((r) => r.ex == null && r.gap == null && r.tier == null && r.cost == null).length, skipped: d.skipped ?? null };
  });
}

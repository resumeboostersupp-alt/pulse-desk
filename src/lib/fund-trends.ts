// The Stocks page's 5- and 20-day columns for the rows the daily scan does not cover (funds, Toronto listings and a
// few newer names: 336 of 1,132 rows showed "–" on 2026-12-07). Pure parts: Yahoo's batched spark answer to dated
// daily closes, and the two changes from them. The reader lives in board-trends.functions.ts.
// Descriptions of what already happened; none of this is a forecast or a tested signal.

export type DatedCloses = { t: number[]; c: number[] };
export type FundTrend = { ret5: number | null; ret20: number | null; day: string | null };

const finite = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

/** Yahoo's v7 spark answer (interval 1d) to each symbol's dated closes, oldest first; gaps and bad values left out. */
export function sparkDaily(json: unknown): Map<string, DatedCloses> {
  const out = new Map<string, DatedCloses>();
  const result = (json as { spark?: { result?: unknown } } | null)?.spark?.result;
  if (!Array.isArray(result)) return out;
  for (const row of result as Array<{ symbol?: unknown; response?: Array<{ timestamp?: unknown; indicators?: { quote?: Array<{ close?: unknown }> } }> }>) {
    if (typeof row?.symbol !== "string") continue;
    const r = row.response?.[0];
    const ts = Array.isArray(r?.timestamp) ? (r!.timestamp as unknown[]) : [];
    const cs = Array.isArray(r?.indicators?.quote?.[0]?.close) ? (r!.indicators!.quote![0].close as unknown[]) : [];
    const t: number[] = [];
    const c: number[] = [];
    for (let i = 0; i < Math.min(ts.length, cs.length); i++) {
      const at = Number(ts[i]);
      const close = cs[i];
      if (Number.isFinite(at) && finite(close) && close > 0) {
        t.push(at * 1000);
        c.push(close);
      }
    }
    if (c.length >= 2) out.set(row.symbol, { t, c });
  }
  return out;
}

/**
 * The change over the last 5 and 20 sessions, close to close, the way the scan's ret5 and ret20 are measured: the
 * newest close against the close 5 (or 20) sessions before it. A window the history does not reach is null.
 */
export function fundTrend(d: DatedCloses | null | undefined, through: string | null = null): FundTrend {
  // `through` (YYYY-MM-DD, the newest closed session): bars dated after it are left out. Yahoo's daily answer carries
  // the running session as its last bar, so without the cut a fund's "5-day change" ran to the latest trade while the
  // scan's stocks beside it ran to the last close, and the page called that trade "the <today> close" (audit 2026-12-07).
  if (d && through && d.t.length === d.c.length) {
    let n = d.c.length;
    while (n > 0 && new Date(d.t[n - 1]).toISOString().slice(0, 10) > through) n--;
    if (n < d.c.length) d = { t: d.t.slice(0, n), c: d.c.slice(0, n) };
  }
  if (!d || d.c.length < 2) return { ret5: null, ret20: null, day: null };
  const n = d.c.length;
  const last = d.c[n - 1];
  const back = (k: number) => (n > k && d.c[n - 1 - k] > 0 ? last / d.c[n - 1 - k] - 1 : null);
  const day = d.t.length === n ? new Date(d.t[n - 1]).toISOString().slice(0, 10) : null;
  return { ret5: back(5), ret20: back(20), day };
}

/** The newest day among the trends, for the column's as-of line. */
export function newestDay(trends: Iterable<FundTrend>): string | null {
  let out: string | null = null;
  for (const t of trends) if (t.day && (!out || t.day > out)) out = t.day;
  return out;
}

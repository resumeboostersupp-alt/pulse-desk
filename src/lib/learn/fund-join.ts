// learn7 (2026-12-21; register 2026-12-21-learn7-quality-value-challenger): how a decision date reads a stock's filings
// inputs. Pure.
//
// learn1's A2 and learn6's challenger took the stock's most recent filing row of ANY kind (a 10-K, a 10-Q, a results
// release or an event-only row) at most 130 sessions old and read every input from that row alone. A filing's XBRL
// figures (F-score, gross profitability, accruals, ...) arrive only on 10-K and 10-Q rows, so a results release filed
// after the 10-Q hid the 10-Q's figures until the next 10-Q: on the deployed export's 112 covered stocks (read
// 2026-12-21), the share of stock-weeks with an F-score was 49% under that join and 62% when each input takes its own
// latest value. "latest-row" is kept, unchanged, for the scored entries that used it; "per-input" is the registered
// challenger's join.
export type FundRow = readonly [entry: number, f: Readonly<Record<string, unknown>>];
export type FundJoin = "latest-row" | "per-input";

/**
 * Writes into out[at + q] the value of names[q] as known at decision index m, from rows sorted by entry index (each
 * row's entry index is the first session it may be used). Only rows with entry <= m and m - entry <= maxAge count.
 * Returns how many inputs were filled.
 */
export function pickFund(rows: readonly FundRow[], m: number, names: readonly string[], maxAge: number, out: Float64Array, at: number, join: FundJoin = "latest-row"): number {
  let lo = 0;
  let hi = rows.length;
  while (lo < hi) {
    const md = (lo + hi) >> 1;
    if (rows[md][0] <= m) lo = md + 1;
    else hi = md;
  }
  let filled = 0;
  const take = (r: FundRow, q: number): boolean => {
    const raw = r[1][names[q]];
    const v = Number(raw);
    if (raw == null || !Number.isFinite(v)) return false;
    out[at + q] = v;
    filled++;
    return true;
  };
  if (join === "latest-row") {
    const r = rows[lo - 1];
    if (r && m - r[0] <= maxAge) names.forEach((_, q) => take(r, q));
    return filled;
  }
  const done = new Array<boolean>(names.length).fill(false);
  let left = names.length;
  for (let i = lo - 1; i >= 0 && left > 0; i--) {
    const r = rows[i];
    if (m - r[0] > maxAge) break;
    for (let q = 0; q < names.length; q++) if (!done[q] && take(r, q)) {
      done[q] = true;
      left--;
    }
  }
  return filled;
}

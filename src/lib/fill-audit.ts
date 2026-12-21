// pipeline6 item 4 (owner 2026-12-21: "Keep upgrading everything all tabs all data and all formulas"): the closes_daily
// rows the Marketstack fill wrote BEFORE pipeline5 put the price screen in front of it (fill-screen.ts). From
// 2026-12-12 to the pipeline5 deploy the fill checked a row's shape only (close above 0), so a placeholder close of
// $0.0001 or a step onto no volume could be written, and the fill never rewrites a row once written. This is the
// read-only look at them: each stored fill row against what the screen says of the same session today. Pure; the
// reads are fill-audit.server.ts.
import { screenFill, type FillBar } from "./fill-screen.ts";

/** pipeline5's own read-only question: a fill row at or under a tenth of a cent is a placeholder, not a price. */
export const PLACEHOLDER_MAX = 0.001;

export type FillRow = { day: string; close: number };
export type FillVerdict = { day: string; close: number; verdict: "left out" | "rescaled" | "placeholder"; why: string; screened: number | null };

/**
 * The fill rows of one listing the screen would not write as they stand: left out (with the screen's reason), rescaled
 * (a split applied twice: the close the screen would write), or a placeholder close under PLACEHOLDER_MAX that the
 * screen did not reach (a session outside the stored history). Rows the screen passes untouched are not listed.
 */
export function auditFillRows(bars: readonly FillBar[], rows: readonly FillRow[]): FillVerdict[] {
  const s = screenFill(bars, rows);
  const left = new Map(s.left.map((l) => [l.row.day, l.reason]));
  const kept = new Map(s.closes.map((c) => [c.day, c.close]));
  const out: FillVerdict[] = [];
  for (const r of rows) {
    const why = left.get(r.day);
    if (why) out.push({ day: r.day, close: r.close, verdict: "left out", why, screened: null });
    else if (kept.has(r.day) && Math.abs(kept.get(r.day)! / r.close - 1) > 1e-6) out.push({ day: r.day, close: r.close, verdict: "rescaled", why: "guard price-screen: split applied twice", screened: kept.get(r.day)! });
    else if (r.close <= PLACEHOLDER_MAX) out.push({ day: r.day, close: r.close, verdict: "placeholder", why: `close at or under $${PLACEHOLDER_MAX}`, screened: null });
  }
  return out;
}

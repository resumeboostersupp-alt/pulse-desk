// pipeline6 item 4 (owner 2026-12-21: "Keep upgrading everything all tabs all data and all formulas"): the closes_daily
// rows the Marketstack fill wrote BEFORE pipeline5 put the price screen in front of it (fill-screen.ts). From
// 2026-12-12 to the pipeline5 deploy the fill checked a row's shape only (close above 0), so a placeholder close of
// $0.0001 or a step onto no volume could be written, and the fill never rewrites a row once written. This is the
// read-only look at them: each stored fill row against what the screen says of the same session today. Pure; the
// reads are fill-audit.server.ts.
import { screenFill, type FillBar } from "./fill-screen.ts";
import { SCREEN } from "./learn/price-screen.ts";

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

// ------------------------------------------------------------------ pipeline6 item 5: the day's quotes (kv "day-quotes")

export type DayQuoteRow = [close: number, prev: number | null, vol: number | null];
export type DayQuoteHit = { symbol: string; close: number; prev: number | null; vol: number | null; why: "placeholder close" | "step onto no volume" | "step of 3 times or more" };

/**
 * The stored day's quotes (the nightly scans' Yahoo closes, previous closes and volumes) read with the registered
 * screen's constants (learn/price-screen.ts SCREEN): a close at or under SCREEN.tiny, or a day step of SCREEN.step
 * times or more (up or down), split by whether the session traded. Read only: pipeline5 found no bad row by comparing
 * stores (they all hold the same Yahoo close), so this looks at the rows themselves. Pure.
 */
export function auditDayQuotes(rows: Readonly<Record<string, DayQuoteRow>> | null | undefined): { rows: number; hits: DayQuoteHit[] } {
  const hits: DayQuoteHit[] = [];
  let n = 0;
  for (const [symbol, q] of Object.entries(rows ?? {})) {
    if (!Array.isArray(q)) continue;
    n++;
    const [close, prev, vol] = q;
    if (!(close > SCREEN.tiny)) { hits.push({ symbol, close, prev, vol, why: "placeholder close" }); continue; }
    if (prev != null && prev > 0) {
      const r = close / prev;
      if (r >= SCREEN.step || r <= 1 / SCREEN.step) hits.push({ symbol, close, prev, vol, why: vol == null || vol <= 0 ? "step onto no volume" : "step of 3 times or more" });
    }
  }
  return { rows: n, hits: hits.sort((a, b) => (a.why < b.why ? -1 : a.why > b.why ? 1 : a.symbol < b.symbol ? -1 : 1)) };
}

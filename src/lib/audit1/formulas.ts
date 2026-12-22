// audit1, the formulas family (owner 2026-12-21: "debug everything in our data and formulas"): each tab's headline
// figures recomputed here from the stored rows they are made of, by a separate implementation, and compared with what
// the stored page copy holds. Pure: audit1.server.ts hands in the rows (kv dividends-view, kv day-quotes,
// dividend_profiles, value_rows, estimates kind "best-bet"); SQL-only recomputes (the scan's returns and 63-session
// high and low) are checks in checks.ts. Every mismatch is listed with the two figures.
import { oncePerPayment } from "../pipeline9/dividend-lists.ts";
import { isSession } from "../nyse-calendar.ts";
import { undervaluedYield, type DivViewRow } from "../value/dividend-yield.ts";

export type FormulaResult = { id: string; text: string; checked: number; bad: number; examples: unknown[] };

const near = (a: number, b: number, rel = 1e-6, abs = 1e-9) => Math.abs(a - b) <= Math.max(abs, rel * Math.max(Math.abs(a), Math.abs(b)));
const fin = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

function result(id: string, text: string, rows: Array<{ ok: boolean; ex: unknown } | null>, keep = 12): FormulaResult {
  const seen = rows.filter((r): r is { ok: boolean; ex: unknown } => r != null);
  const bad = seen.filter((r) => !r.ok);
  return { id, text, checked: seen.length, bad: bad.length, examples: bad.slice(0, keep).map((r) => r.ex) };
}

export type ViewRow = DivViewRow & { yF?: number | null; fwd?: number | null; pr5?: number | null; pr10?: number | null; tr1?: number | null; through?: string | null; asOf?: string };
export type MonthBar = { m: string; close: number };
export type DivEvent = { day: string; amount: number };

/** The Dividends tab's yields: trailing = twelve months' payments over the close, forward = the forward rate over the close; the close is the day's stored close (kv day-quotes) of the same session. */
export function dividendYields(rows: readonly ViewRow[], quotes: { day: string; rows: Record<string, [number, number | null, number | null]> } | null): FormulaResult[] {
  const yt = rows.map((r) => (r.basisBreak || !fin(r.p) || !fin(r.ttm) || r.yT == null ? null : { ok: near(r.yT, r.ttm / r.p), ex: { s: r.s, yT: r.yT, ttm: r.ttm, p: r.p, recomputed: r.ttm / r.p } }));
  const yf = rows.map((r) => (r.basisBreak || !fin(r.p) || !fin(r.fwd) || r.yF == null ? null : { ok: near(r.yF, r.fwd / r.p), ex: { s: r.s, yF: r.yF, fwd: r.fwd, p: r.p, recomputed: r.fwd / r.p } }));
  const px = rows.map((r) => {
    const q = quotes?.rows?.[r.s];
    if (!q || !quotes || r.pDay !== quotes.day) return null;
    return { ok: near(r.p ?? NaN, q[0]), ex: { s: r.s, p: r.p, pDay: r.pDay, dayQuote: q[0] } };
  });
  const day = rows.map((r) => (r.pDay ? { ok: isSession(r.pDay), ex: { s: r.s, pDay: r.pDay } } : null));
  return [
    result("div-yield-trailing", "Dividends: trailing yield against twelve months' payments over the stored close", yt),
    result("div-yield-forward", "Dividends: forward yield against the forward rate over the stored close", yf),
    result("div-close-vs-day-quotes", "Dividends: the close a yield is worked on against the day's stored close of the same session", px),
    result("div-close-day-session", "Dividends: the close's day is a New York session", day),
  ];
}

/**
 * Returns per year, recomputed from the stored month bars and payments by a separate loop: the price return over k
 * years is the last whole month's close over the close k years before, annualised; the one-year total return adds each
 * month's payments to that month's close (the tab's convention). Months must all be on file, as the tab requires.
 */
export function returnsPerYear(row: ViewRow, months: readonly MonthBar[], events: readonly DivEvent[]): Array<{ id: string; ok: boolean; ex: unknown } | null> {
  const through = row.through;
  if (!through) return [];
  const idx = new Map(months.map((b, i) => [b.m, i]));
  const end = idx.get(through);
  if (end == null) return [];
  const out: Array<{ id: string; ok: boolean; ex: unknown } | null> = [];
  for (const [k, shown, id] of [[5, row.pr5, "pr5"], [10, row.pr10, "pr10"]] as const) {
    const start = end - 12 * k;
    if (shown == null || start < 0) { out.push(null); continue; }
    const v = (months[end].close / months[start].close) ** (1 / k) - 1;
    out.push({ id, ok: near(shown, v, 1e-6, 1e-9), ex: { s: row.s, id, shown, recomputed: v, from: months[start].m, to: through } });
  }
  if (row.tr1 != null && end >= 12) {
    const paid = new Map<string, number>();
    for (const e of oncePerPayment(events)) paid.set(e.day.slice(0, 7), (paid.get(e.day.slice(0, 7)) ?? 0) + e.amount);
    let t = 1;
    for (let i = end - 11; i <= end; i++) t *= (months[i].close + (paid.get(months[i].m) ?? 0)) / months[i - 1].close;
    out.push({ id: "tr1", ok: near(row.tr1, t - 1, 1e-6, 1e-9), ex: { s: row.s, id: "tr1", shown: row.tr1, recomputed: t - 1, to: through } });
  } else out.push(null);
  return out;
}

export type ValueRowLite = { symbol: string; day: string; close: number; div_yield: number | null; pe: number | null; fwd_pe: number | null; market_value: number; row_pe: number | null };

/** Undervalued: its dividend yield is the Dividends tab's own figure as judged (value/dividend-yield.ts); its P/E is never at or below zero (a loss shows no P/E); the stored column is the row's own figure; the close is the day's stored close. */
export function valueFigures(rows: readonly ValueRowLite[], view: ReadonlyMap<string, DivViewRow>, quotes: { day: string; rows: Record<string, [number, number | null, number | null]> } | null): FormulaResult[] {
  const dy = rows.map((r) => {
    const v = view.get(r.symbol);
    if (!v) return null;
    const want = undervaluedYield(v).yield;
    return { ok: want == null ? r.div_yield == null : r.div_yield != null && near(r.div_yield, want), ex: { s: r.symbol, shown: r.div_yield, dividendsTab: v.yT, judged: want, traps: v.traps ?? [] } };
  });
  const pe = rows.map((r) => (r.pe == null && r.fwd_pe == null ? null : { ok: (r.pe == null || r.pe > 0) && (r.fwd_pe == null || r.fwd_pe > 0) && (r.pe == null || r.row_pe == null || near(r.pe, r.row_pe)), ex: { s: r.symbol, pe: r.pe, fwd_pe: r.fwd_pe, row_pe: r.row_pe } }));
  const px = rows.map((r) => {
    const q = quotes?.rows?.[r.symbol];
    if (!q || !quotes || r.day !== quotes.day) return null;
    return { ok: near(r.close, q[0]), ex: { s: r.symbol, close: r.close, dayQuote: q[0], day: r.day } };
  });
  return [
    result("value-yield-judged", "Undervalued: the dividend yield shown against the Dividends tab's figure as judged (extreme left out, specials to the regular yield)", dy),
    result("value-pe-sign", "Undervalued: P/E and forward P/E above zero and the column equal to the row's own figure", pe),
    result("value-close-vs-day-quotes", "Undervalued: the close against the day's stored close of the same session", px),
  ];
}

export type BestLeg = { venue: string; id?: string; side?: string; price: number; fee: number; cost: number };
/** The stored row (estimates kind "best-bet", best-bets-record.ts BestPickDetail): its legs and its cost per share, fees included. */
export type BestDetail = { cost?: number; legs?: BestLeg[]; reason?: string; gradable?: boolean };
/** A Kalshi series' stored fee (kv kalshi-series-fees, bets.server.ts readSeriesFees): rate, fee type, multiplier, read time. */
export type SeriesFeeLite = { r: number | null; t?: string; m?: number | null; at?: string };

/** A Kalshi taker fee for one contract: rate × p × (1 − p) rounded up to the cent (0.07, or 0.035 on its index series). */
const kalshiFee = (p: number, rate: number) => Math.ceil(rate * p * (1 - p) * 100 - 1e-9) / 100;

/** Best bets: each leg's cost is its price plus its fee, the fee is the venue's own rule, and the row's cost is its legs' costs together. */
/**
 * polish1: a kept set's legs (no listing id, gradable false) carry fee 0 by design: the set's fees are inside its outlay
 * (best-bets.ts), so they are not judged against a per-contract fee. A Kalshi leg is judged at its series' stored rate
 * when one is kept (`series`, kv kalshi-series-fees; the rate bets.fee_rate and so the leg were costed at): between the
 * exact rate × p(1−p) and one contract at that rate rounded up, so 0 on a series Kalshi publishes fee-free is right and
 * 0 at 7% is not. With no stored rate the old bounds stay (3.5% to 7%). Each example names the series' stored fee.
 */
export function bestBetFigures(details: ReadonlyArray<{ subject: string; slot: string; detail: BestDetail }>, series: Readonly<Record<string, SeriesFeeLite>> = {}): FormulaResult[] {
  const legs: Array<{ ok: boolean; ex: unknown } | null> = [];
  const fees: Array<{ ok: boolean; ex: unknown } | null> = [];
  const pays: Array<{ ok: boolean; ex: unknown } | null> = [];
  for (const { subject, slot, detail: d } of details) {
    const keptSet = d.gradable === false;
    for (const l of d.legs ?? []) {
      if (!l || !fin(l.price) || !fin(l.fee) || !fin(l.cost)) continue;
      legs.push({ ok: near(l.cost, l.price + l.fee, 1e-6, 1e-6), ex: { subject, slot, ...l } });
      if (l.price <= 0 || l.price >= 1 || keptSet || l.id === "") continue;
      // Kalshi rounds the ORDER's fee up to the cent, so a leg's fee per contract lies between the exact rate × p(1−p) and one contract's fee at that rate rounded up.
      const pq = l.price * (1 - l.price);
      const code = l.venue === "kalshi" && l.id ? l.id.split("-")[0].trim().toUpperCase() : "";
      const kept = code ? series[code] : undefined;
      const rate = kept && typeof kept.r === "number" && Number.isFinite(kept.r) && kept.r >= 0 && kept.r <= 0.2 ? kept.r : null;
      const ok = l.venue === "kalshi"
        ? rate != null
          ? l.fee >= rate * pq - 1e-6 && l.fee <= kalshiFee(l.price, rate) + 1e-6
          : l.fee >= 0.035 * pq - 1e-6 && l.fee <= kalshiFee(l.price, 0.07) + 1e-6
        : l.fee >= -1e-9 && l.fee <= 0.05 * pq + 1e-5;
      const seriesEx = l.venue === "kalshi" ? { series: code || null, storedRate: rate, feeType: kept?.t ?? null, multiplier: kept?.m ?? null, feeReadAt: kept?.at ?? null } : {};
      fees.push({ ok, ex: { subject, slot, venue: l.venue, price: l.price, fee: l.fee, kalshi07: kalshiFee(l.price, 0.07), kalshi035: kalshiFee(l.price, 0.035), ...seriesEx } });
    }
    const priced = (d.legs ?? []).filter((l) => fin(l?.cost));
    if (fin(d.cost) && priced.length) pays.push({ ok: near(d.cost, priced.reduce((a, l) => a + l.cost, 0), 1e-6, 1e-6), ex: { subject, slot, cost: d.cost, legs: priced.map((l) => l.cost) } });
  }
  return [
    result("best-leg-cost", "Best bets: each leg's cost against its price plus its fee", legs),
    result("best-leg-fee", "Best bets: each leg's fee against the venue's rule (Kalshi at its series' stored rate, between rate × p(1−p) and one contract rounded up to the cent, else 3.5% to 7%; Polymarket 0 to 5% of p(1−p); a kept set's legs are inside its outlay and not judged)", fees),
    result("best-row-cost", "Best bets: the row's cost per share against its legs' costs together", pays),
  ];
}

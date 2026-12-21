// pipeline5 item 1 (owner 2026-12-21: "Keep upgrading everything all tabs all data and all formulas"): the nightly
// reconciliation widened to the figures pipeline4 left out: coins, currencies, futures and dividends. Each comparison
// takes copies already in the store (no outside request) and turns them into subjects for reconcileKind. Pure.
//   coins       the Crypto tab's daily close (Yahoo) against Coinbase's daily candle, from the daily data-quality report
//               (kv "data-quality", data-quality.server.ts reads both once a day)
//   currencies  the Currencies tab's daily bar (Yahoo) against the ECB's reference rate of the same day, from the same
//               report; the ECB fixes at 14:15 CET, so a rate inside Yahoo's day range agrees (the copy compared is
//               the nearest end of that range, and the spread is the distance outside it)
//   futures     the Commodities and Futures tabs' last daily close (Yahoo front month, kv "feed:commod-prices") against
//               Marketstack's stored price for the same New York session (marketstack_asof series "commodity")
//   dividends   the Dividends tab's last payment (its amount on its ex-day, kv "dividends-view") against Marketstack's
//               stored dividend on the same ex-day (marketstack_dividends)
import type { Subject } from "./reconcile.ts";
import { secondPairs, type SecondRow } from "../commodity-second.ts";
import type { PriceRow } from "../outside/commodities.ts";

/** The daily data-quality report's rows (data-quality.ts AgreeRow), as far as these comparisons read them. */
export type AgreeLite = { id: string; label?: string; kind: string; day: string; a: { source: string; value: number }; b: { source: string; value: number; low?: number; high?: number } };

const finitePos = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x) && x > 0;

/** Coins (kind "coin") or currencies (kind "fx") from the report's rows. */
export function qualitySubjects(rows: readonly AgreeLite[] | null | undefined, kind: "coin" | "fx"): Subject[] {
  const out: Subject[] = [];
  for (const r of rows ?? []) {
    if (r.kind !== kind || !finitePos(r.a?.value) || !finitePos(r.b?.value)) continue;
    const subject = r.label ?? r.id;
    if (kind === "fx" && finitePos(r.b.low) && finitePos(r.b.high)) {
      const lo = Math.min(r.b.low, r.b.high, r.b.value);
      const hi = Math.max(r.b.low, r.b.high, r.b.value);
      const near = Math.min(hi, Math.max(lo, r.a.value));
      out.push({ subject, day: r.day, copies: [{ where: r.a.source, value: r.a.value }, { where: `${r.b.source}, nearest end of the day's range`, value: near }] });
    } else out.push({ subject, day: r.day, copies: [{ where: r.a.source, value: r.a.value }, { where: r.b.source, value: r.b.value }] });
  }
  return out;
}

/**
 * Markets whose Marketstack price is not the same figure: Marketstack's aluminium is not the COMEX contract the tabs
 * show (2,744 against 2,814 on 2026-12-18, likely LME; commodities4). Left out of the nightly comparison, still named
 * on the Commodities overview's line.
 */
export const NOT_THE_SAME_FIGURE: ReadonlySet<string> = new Set(["ALI"]);

/** Futures: each market's last daily close against Marketstack's stored price for the same New York session. */
export function futuresSubjects(rows: PriceRow[] | null | undefined, ms: SecondRow[] | null | undefined): Subject[] {
  return secondPairs(rows, ms).filter((p) => !NOT_THE_SAME_FIGURE.has(p.id)).map((p) => ({ subject: p.name, day: p.day, copies: [{ where: "Commodities and Futures tabs (Yahoo front month)", value: p.ours }, { where: "Marketstack", value: p.theirs }] }));
}

export type DivLite = { s: string; lastDay: string | null; lastAmt: number | null };
export type MsDividend = { symbol: string; ex_day: string; amount: number };

/** Dividends: the tab's last payment against Marketstack's dividend on the same ex-day. `fold` folds listing forms. */
export function dividendSubjects(rows: readonly DivLite[] | null | undefined, ms: readonly MsDividend[] | null | undefined, fold: (s: string) => string): Subject[] {
  const theirs = new Map<string, number>();
  for (const m of ms ?? []) if (finitePos(Number(m.amount))) theirs.set(`${fold(m.symbol)}|${String(m.ex_day).slice(0, 10)}`, Number(m.amount));
  const out: Subject[] = [];
  for (const r of rows ?? []) {
    if (!r.lastDay || !finitePos(r.lastAmt)) continue;
    const t = theirs.get(`${fold(r.s)}|${r.lastDay.slice(0, 10)}`);
    if (t == null) continue;
    out.push({ subject: fold(r.s), day: r.lastDay.slice(0, 10), copies: [{ where: "Dividends tab", value: r.lastAmt }, { where: "Marketstack", value: t }] });
  }
  return out;
}

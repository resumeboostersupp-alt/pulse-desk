// buys1 item 1 (owner 2026-12-27: "make sure that the algo actually gives accurate buy ratings"): one table of every
// surface that shows a BUY, with what that BUY has done. Every figure is read from a stored results file or from the live
// report card (kv learn5-report-card); none is typed here. A surface with no past record says so. `beats`: whether the
// stored record shows the BUY ahead of its own comparison with t of 2 or more. That is a reading of the record, never a
// verdict: the verdict column is the register's.
import type { Board } from "../rating-words.ts";
import type { CardRow, ReportCard } from "../learn/report-card.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */
export type Past = {
  n: number; unit: string; dates: number | null; from: string; to: string; horizon: string;
  /** The share that beat SPY after costs (or won), and the same share for the comparison. */
  hit: number | null; baseHit: number | null;
  /** Mean result after costs, the comparison's, and the t of the difference (`gapT`) or of the mean itself (`meanT`). */
  net: number | null; baseNet: number | null; gap: number | null; gapT: number | null; meanT: number | null;
  against: string; registerId: string;
  /** Set when `net` is dollars a $1 contract, not a return. */
  dollars?: boolean;
  /** Its own study called the sample too small to tell. */
  tooFew?: boolean;
};
export type TruthRow = {
  id: string; surface: string; rule: string; board: Board | null;
  /** The live record that will judge it, and by when at the latest (null: none). */
  forward: string | null; judgedBy: string | null;
  verdict: string;
  past: Past | null; whyNoPast: string | null;
  /** What a later study found about the past record, from its own stored file. */
  note: string | null;
  /** Set when the past figures count from a price nobody could still get (research/buytest/round1.md). */
  priceNote: string | null;
  /** Its live record as the stored report card has it; `enough`: the card's own minimum is met. */
  live: { graded: number; days: number; hit: number | null; net: number | null; t: number | null; asOf: string; enough: boolean } | null;
  /** The live record once it has its minimum graded, else the past one. */
  beatsFrom: "live" | "past" | null;
  beats: "yes" | "no" | "too few" | "not measured";
};

const num = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) ? x : null);
const minus = (a: number | null, b: number | null) => (a == null || b == null ? null : a - b);
/** Ahead of its comparison with t of 2 or more; a mean with no comparison is judged on its own t. */
export function beatsOf(p: Past | null): TruthRow["beats"] {
  if (!p) return "not measured";
  if (p.tooFew) return "too few";
  const t = p.gapT ?? p.meanT, d = p.gap ?? p.net;
  if (t == null || d == null) return "not measured";
  return d > 0 && t >= 2 ? "yes" : "no";
}

type Src = { id: string; surface: string; rule: string; board: Board | null; card: string | null; forward: string | null; judgedBy: string | null; past?: () => Promise<Past | null>; whyNoPast?: string; note?: () => Promise<string | null>;
  /** The past study counts from the very close its reading was made on: checked in each study's own script. */
  fromOwnClose?: true; nextClose?: () => Promise<string | null> };
/** buytest1: one line, no figure of its own. It says what the count starts from, not which way that leans. */
export const OWN_CLOSE = "counts from the closing price that made the BUY, a price already gone when the BUY appeared";

const learn8 = async (rating: string): Promise<Past | null> => {
  const { learn8Bases } = await import("../learn/learn8-arms.ts");
  const x = (learn8Bases?.ratings as any[] | undefined)?.find((r) => r.rating === rating && r.h === 20);
  if (!x?.n) return null;
  return { n: x.n, unit: "calls", dates: x.dates, from: x.from, to: x.to, horizon: "20 sessions", hit: num(x.hit), baseHit: num(x.base), net: null, baseNet: null, gap: minus(num(x.hit), num(x.base)), gapT: num(x.gapT), meanT: null, against: "any stock on the same dates", registerId: "2026-12-21-learn8-rating-base-rates" };
};
/** The Signal card's own rule with returns beside hits: this round's later period, the longest one with both; learn8's hits until it is in. */
const signalCard = async (): Promise<Past | null> => {
  const { buys1Results } = await import("./results.ts");
  const c = buys1Results?.why?.cells?.find((x: any) => x.id === "all")?.confirmation;
  const old = await learn8("Signal card BUY");
  if (!c || !old) return old;
  const { B1 } = await import("./study.ts");
  return { ...old, from: B1.confirmFrom, to: buys1Results!.data.to, n: c.names, dates: c.dates, hit: num(c.hit), baseHit: num(c.baseHit), net: num(c.net), baseNet: minus(num(c.net), num(c.gap)), gap: num(c.gap), gapT: num(c.t), registerId: "2026-12-27-buys1-signal-buy-why" };
};
const swing = async (id: string): Promise<Past | null> => {
  const { swingHistory } = await import("../swing-results.ts");
  const h = swingHistory as any, f = h?.families?.find((x: any) => x.id === id);
  if (!f) return null;
  return { n: f.full.trades, unit: "trades", dates: f.full.weeks, from: h.data.from, to: h.data.cutoff, horizon: `up to ${f.hold} sessions`, hit: num(f.full.winRate), baseHit: null, net: num(f.full.meanExcess), baseNet: num(f.random?.mean), gap: null, gapT: null, meanT: num(f.full.nw?.t), against: "SPY over the same days; random entries beside it", registerId: h.registerId };
};
const cheap = async (id: "A" | "B"): Promise<Past | null> => {
  const { under10VolMatched, under10History } = await import("../tests2/under10-traded.ts");
  const m = under10VolMatched as any, a = m?.arms?.find((x: any) => x.id === id), c = under10History as any;
  if (!a) return null;
  return { n: a.whole.n, unit: "flags", dates: a.whole.months, from: c.from, to: c.to, horizon: "20 sessions", hit: null, baseHit: null, net: null, baseNet: null, gap: num(a.whole.mean.r1), gapT: num(a.whole.z.r1), meanT: null, against: "stocks as volatile on the same day", registerId: m.registerId };
};
const trend = async (id: "crypto" | "commodity" | "fx"): Promise<Past | null> => {
  const { learn3Assets } = await import("../learn/learn3-assets-results.ts");
  const c = (learn3Assets as any)?.classes?.find((x: any) => x.id === id);
  if (!c) return null;
  return { n: c.months, unit: "months", dates: c.months, from: c.heldFrom, to: c.heldTo, horizon: "1 month", hit: null, baseHit: null, net: num(c.meanNet), baseNet: num(c.buyAndHold?.mean), gap: null, gapT: null, meanT: num(c.t), against: "0; holding all of them beside it", registerId: "2026-12-20-learn3-asset-trend" };
};
const bets = async (cell: "K24" | "P24"): Promise<Past | null> => {
  const { bets14History } = await import("../bets14/results.ts");
  const h = bets14History as any, c = h?.cells?.find((x: any) => x.cell === cell);
  if (!c) return null;
  // The stored file gives the events and the day it was scored, not the first day read: `from` stays empty.
  return { n: c.units, unit: "contracts", dates: c.events, from: "", to: String(h.at).slice(0, 10), horizon: "24 hours, or until it settles if sooner", hit: null, baseHit: null, net: num(c.meanCents) == null ? null : c.meanCents / 100, baseNet: null, gap: null, gapT: null, meanT: num(c.t), against: "0, after the spread and both fees", registerId: h.registerId, dollars: true, tooFew: (c.reasons as string[] | undefined)?.some((r) => r.startsWith("fewer than")) ?? false };
};

const IND = "Close over its 50-day over its 200-day average, MACD above its signal, RSI 40 to 70, stronger than SPY over 3 months";
const SAME = "The older rule, still used here; only a 12-month trend rule has a past record";
/** audit29: the stricter rule every page now calls a stock BUY by (buys6), read against SPY, which its test asked it to beat. */
const strictPast = async (): Promise<Past | null> => {
  const { buys1Results } = await import("./results.ts");
  const c = buys1Results?.strict?.confirmation, p = buys1Results?.periods?.C;
  if (!c || !p) return null;
  return { n: c.names, unit: "calls", dates: c.dates, from: p.from, to: p.to, horizon: "20 sessions", hit: num(c.hit), baseHit: num(c.baseHit), net: num(c.spy.mean), baseNet: minus(num(c.spy.mean), num(c.any.mean)), gap: null, gapT: null, meanT: num(c.spy.t), against: "SPY; any stock as easy to trade beside it", registerId: "2026-12-27-buys1-strict-buy-history" };
};
const strictNote = async (): Promise<string | null> => {
  const { buys1Results } = await import("./results.ts");
  const { buys11Results } = await import("../buys11/results.ts");
  const { NOT_CLEAR } = await import("../sig24/reread.ts");
  const { STRICT_TRADED } = await import("../tests3/traded.ts");
  const s = buys1Results?.strict, every = buys11Results.bad;
  return s ? `over every session since December ${every.data.from.slice(0, 4)}: ${signed(every.all.mean)} over SPY. In its test, on later dates only (it ${s.verdict}): ${signed(s.confirmation.spy.mean)} over SPY (t ${s.confirmation.spy.t.toFixed(1)}), ${signed(s.confirmation.any.mean)} over any stock as easy to trade (t ${s.confirmation.any.t.toFixed(1)}). ${NOT_CLEAR}. ${STRICT_TRADED}` : null;
};
export const SOURCES: readonly Src[] = [
  { id: "strict", fromOwnClose: true, surface: "Stock BUYs on every page", rule: "The older rule by a margin, near the 52-week high, liquid, SPY above its 200-day average", board: "stocks-indicator", card: null, forward: "2026-12-27-buys1-strict-buy-forward", judgedBy: "2030-01-31", past: strictPast, note: strictNote },
  { id: "signal-card", fromOwnClose: true, surface: "Signal card, older rule", rule: IND, board: "stocks-indicator", card: "stocks-indicator-buy", forward: "2026-12-14-signals1-indicator-rule-forward", judgedBy: "2027-06-30", past: signalCard },
  { id: "signal-card-strong", fromOwnClose: true, surface: "Signal card STRONG BUY, older rule", rule: "The same five by a margin", board: "stocks-indicator", card: null, forward: "2026-12-14-signals1-indicator-rule-forward", judgedBy: "2027-06-30", past: () => learn8("Signal card STRONG BUY") },
  { id: "every-stock", fromOwnClose: true, surface: "Every stock, older rule", rule: "The same rule on any US listing", board: "stocks-wide", card: "stocks-wide-buy", forward: "2026-12-20-screener2-wide-indicator-forward", judgedBy: "2027-06-30", past: signalCard },
  { id: "best-buys", surface: "Best buys", rule: "The older rule's BUYs, ordered by how many readings agree", board: "stocks-best", card: "stocks-best", forward: "2026-12-21-screener4-best-buys-forward", judgedBy: "2027-06-30", whyNoPast: "its readings (value, insiders) have no dated history; its pool is the older rule's BUY" },
  { id: "formula", fromOwnClose: true, nextClose: async () => {
    const { learn8Ties } = await import("../learn/learn8-arms.ts");
    const x = (learn8Ties?.horizons as any[] | undefined)?.find((h) => h.h === 20)?.described?.nextClose;
    return num(x?.mean) == null ? null : `from the next day's close: ${signed(x.mean)} over SPY`;
  }, surface: "Best buys, the formula's top ten", rule: "Model chance rank plus the older STRONG BUY, likely laggards out", board: "stocks-best", card: "stocks-formula", forward: "2026-12-20-learn5-best-buy-formula", judgedBy: "2027-09-30", past: async () => {
    const { learn8Ties } = await import("../learn/learn8-arms.ts");
    const h = (learn8Ties?.horizons as any[] | undefined)?.find((x) => x.h === 20);
    if (!h) return null;
    return { n: h.dates * 10, unit: "places", dates: h.dates, from: learn8Ties!.report.from, to: learn8Ties!.report.to, horizon: "20 sessions", hit: null, baseHit: null, net: num(h.mean), baseNet: num(h.poolMean), gap: null, gapT: null, meanT: num(h.t), against: "SPY; every BUY in its pool beside it", registerId: "2026-12-21-learn8-formula-fair-ties" };
  }, note: async () => {
    const { buys1Attack: a } = await import("./words.ts");
    const o = a?.otherYears?.formula, { FORMULA_TRADED } = await import("../tests3/round3c.ts");
    return o ? `${FORMULA_TRADED} `.concat(`${a.verdict} (${a.registerId}): on ${o.n} earlier dates it never saw, ${signed(o.mean)} over SPY after costs, t ${o.t.toFixed(1)}`) : null;
  } },
  { id: "opportunities", surface: "Opportunities", rule: "The older rule's BUYs with two or more agreeing readings", board: "stocks-opps", card: "stocks-opps", forward: "2026-12-20-screener3-opportunities-forward", judgedBy: "2027-06-30", whyNoPast: "its readings (value, insiders) have no dated history" },
  { id: "undervalued", surface: "Undervalued", rule: "Top fifth of the value and quality score", board: "stocks-value", card: "stocks-value", forward: "2026-12-14-value1-value-score-forward", judgedBy: "2028-06-30", whyNoPast: "no dated company filings stored for enough stocks" },
  { id: "model", surface: "Model rating", rule: "Winners and losers model, chance over its BUY cut", board: "stocks-model", card: "stocks-model-buy", forward: "2026-12-14-learn1-wl-model-forward", judgedBy: "2027-06-30", whyNoPast: "it made no BUY on any held-out date, and its test did not pass" },
  ...([["P", "Pullback in an uptrend"], ["V", "Breakout from a tight range"], ["G", "Gap and hold"], ["M", "Rebound after an extreme fall"], ["RS", "Relative-strength leader"]] as const).map(([k, rule]): Src => ({ id: `swing-${k}`, surface: "Swing setups", rule, board: "stocks-swing", card: "stocks-swing", forward: "2026-12-08-swing-setups-forward", judgedBy: "2027-12-31", past: () => swing(k), note: async () => (await import("../tests3/traded.ts")).swingNote(k) })),
  { id: "under10-breakout", surface: "Under $10", rule: "Breakout on heavy volume", board: null, card: null, forward: "2026-12-13-under10-setup-forward", judgedBy: "2027-12-31", past: () => cheap("A") },
  { id: "under10-run", surface: "Under $10", rule: "Strongest 20-session run", board: null, card: null, forward: "2026-12-13-under10-setup-forward", judgedBy: "2027-12-31", past: () => cheap("B") },
  { id: "picks", fromOwnClose: true, surface: "Picks, monthly stocks", rule: "Highest scores of the monthly model", board: null, card: null, forward: "2026-12-08-picks-stocks-monthly-forward", judgedBy: "2029-12-31", past: async () => {
    const { picksEngineResults } = await import("../picks-engine-results.ts");
    const b = (picksEngineResults as any)?.buy, w = b?.whole;
    if (!w) return null;
    return { n: w.picks, unit: "picks", dates: w.months, from: w.from, to: w.to, horizon: "1 month", hit: num(w.hitRate), baseHit: null, net: null, baseNet: null, gap: num(w.gap.mean), gapT: num(w.gap.t), meanT: null, against: "the average stock, a month", registerId: (picksEngineResults as any).registerId };
  } },
  { id: "coins", fromOwnClose: true, surface: "Coins", rule: SAME, board: "crypto", card: "assets-crypto-buy", forward: "2026-12-14-signals1-indicator-rule-forward", judgedBy: null, past: () => trend("crypto") },
  { id: "futures", fromOwnClose: true, surface: "Futures", rule: SAME, board: "futures", card: "assets-futures-buy", forward: "2026-12-14-signals1-indicator-rule-forward", judgedBy: null, past: () => trend("commodity") },
  { id: "fx", fromOwnClose: true, surface: "FX", rule: SAME, board: "fx", card: "assets-fx-buy", forward: "2026-12-14-signals1-indicator-rule-forward", judgedBy: null, past: () => trend("fx") },
  { id: "kalshi", surface: "Kalshi, history at this price", rule: "Kept for the record, not shown as a BUY: stance on the first quote seen a day before close", board: "kalshi", card: "bets-kalshi-history", forward: "2026-12-14-bets5-verdict-forward", judgedBy: "2027-06-30", past: () => bets("K24") },
  { id: "polymarket", surface: "Polymarket, history at this price", rule: "Kept for the record, not shown as a BUY: stance on the first quote seen a day before close", board: "polymarket", card: "bets-polymarket-history", forward: "2026-12-14-bets5-verdict-forward", judgedBy: "2027-06-30", past: () => bets("P24") },
  { id: "props", surface: "Props", rule: "Our chance against the price", board: null, card: null, forward: "2026-12-02-props-model-gate", judgedBy: null, whyNoPast: "its exam is sealed until its weeks are played; until then no prop is a BUY" },
];

const liveOf = (r: CardRow | undefined): TruthRow["live"] => (r ? { graded: r.names, days: r.sessions, hit: r.names ? r.hitRate : null, net: r.names ? r.mean : null, t: r.names ? r.t : null, asOf: r.asOf, enough: r.names > 0 && !r.tooFew && r.mean != null } : null);
const readOf = (past: Past | null, live: TruthRow["live"]): Pick<TruthRow, "beats" | "beatsFrom"> => {
  if (live?.enough && live.net != null && live.t != null) return { beats: live.net > 0 && live.t >= 2 ? "yes" : "no", beatsFrom: "live" };
  return { beats: beatsOf(past), beatsFrom: past ? "past" : null };
};

/** The table. `card`: the live report card a page or a check has read (null: the live columns stay empty). */
export async function truthTable(card: Pick<ReportCard, "rows"> | null = null, verdictOf?: (id: string) => Promise<string>): Promise<TruthRow[]> {
  const ledger = verdictOf ?? (async (id: string) => (await (await import("../test-ledger.ts")).verdictFor(id, [])).verdict as string);
  const out: TruthRow[] = [];
  for (const s of SOURCES) {
    const past = s.past ? await s.past() : null;
    const live = liveOf(card?.rows.find((r) => r.id === s.card));
    out.push({ id: s.id, surface: s.surface, rule: s.rule, board: s.board, forward: s.forward, judgedBy: s.judgedBy, verdict: s.forward ? await ledger(s.forward) : "none", past, whyNoPast: past ? null : (s.whyNoPast ?? "its results file could not be read"), note: s.note ? await s.note() : null, priceNote: past && s.fromOwnClose ? [OWN_CLOSE, s.nextClose ? await s.nextClose() : null].filter(Boolean).join("; ") : null, live, ...readOf(past, live) });
  }
  return out;
}

const pc = (x: number | null, d = 1) => (x == null ? "" : `${(x * 100).toFixed(d)}%`);
const cents = (x: number | null) => (x == null ? "" : `${x >= 0 ? "+" : "-"}${Math.abs(x * 100).toFixed(1)}¢`);
const signed = (x: number | null) => (x == null ? "" : `${x >= 0 ? "+" : "-"}${Math.abs(x * 100).toFixed(2)}%`);
/** The table as markdown, for the audit. */
export function truthMarkdown(rows: readonly TruthRow[]): string {
  const head = "| BUY on | Rule | Past n (dates) | Span | Hit / base | Net / base | t | Live graded | Judged by | Ahead of its base? |\n|---|---|---|---|---|---|---|---|---|---|";
  return [head, ...rows.map((r) => {
    const p = r.past;
    const t = p ? (p.gapT ?? p.meanT) : null;
    const net = p ? (p.dollars ? cents(p.net) : p.net != null ? `${signed(p.net)}${p.baseNet != null ? ` / ${signed(p.baseNet)}` : ""}` : p.hit != null && p.baseHit != null ? "" : `${signed(p.gap)} v base`) : "";
    return `| ${r.surface} | ${r.rule}${r.note ? `. ${r.note}` : ""}${r.priceNote ? `. ${r.priceNote}` : ""} | ${p ? `${p.n.toLocaleString("en-US")} ${p.unit}${p.dates != null && p.unit !== "months" ? ` (${p.dates})` : ""}` : `none: ${r.whyNoPast}`} | ${p ? (p.from ? `${p.from} to ${p.to}` : `to ${p.to}`) : ""} | ${p?.hit != null ? `${pc(p.hit)}${p.baseHit != null ? ` / ${pc(p.baseHit)}` : ""}` : ""} | ${net} | ${t == null ? "" : t.toFixed(1)} | ${r.live ? `${r.live.graded.toLocaleString("en-US")}${r.live.net != null ? `, ${p?.dollars ? cents(r.live.net) : signed(r.live.net)}, t ${r.live.t == null ? "none" : r.live.t.toFixed(1)}` : ""}` : ""} | ${r.judgedBy ?? "never (described only)"} | ${r.beats}${r.beatsFrom === "live" ? " (live)" : ""} |`;
  })].join("\n");
}

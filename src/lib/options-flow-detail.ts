// The "Big and unusual calls today" table, made specific (owner 2026-12-07 late: "We need to upgrade this part and be
// more specific"). Pure: no network, no database. Every figure comes from the chain snapshot the options flow reader
// already took (options-flow.server.ts), the matching options round 2 print (options-unusual.ts) and the stored
// catalysts row; a figure that is not there shows "–".
//
// Per row:
//   reasons   why it was flagged, with the numbers ("4,210 contracts vs 1,180 open interest (3.6x)"), each with its
//             threshold in the hover text (FLOW_RULE).
//   side      where the last trade sat in the bid-ask spread ("at ask", "near ask (82% of spread)", "mid (51%)", "near
//             bid", "at bid") or "no quote at the time" and why. "Bought-side likely" only at or above the ask (the
//             options2 side hint's rule, sideHint in options-unusual.ts). Without a trade tape it is a guess.
//   needs     breakeven at expiry and the move from the price needed to reach it, against the move the option market
//             prices to that date (our IV x price x sqrt(days / 365)).
//   types     what kind of trade the fixed rules say it likely is (TYPE_RULES): stock substitute / financing (deep in
//             the money), spread leg, roll / closing, dividend play (options2's rules, read from the matching print),
//             closing (open interest fell the next morning), long-dated.
// Display only and untested: nothing here feeds a pick, a score or a registered test.
import { FLOW_RULE, type FlagKind } from "./options-flow.ts";
import { UNUSUAL_RULE, type Exclusion } from "./options-unusual.ts";
import { fmtSignedPct as signedPct } from "../components/ui/format.ts";

const ok = (x: number | null | undefined): x is number => typeof x === "number" && Number.isFinite(x);
const whole = (x: number) => Math.round(x).toLocaleString("en-US");
const moneyBody = (a: number) => (a >= 1e9 ? `$${(a / 1e9).toFixed(2)}B` : a >= 1e6 ? `$${(a / 1e6).toFixed(1)}M` : a >= 1e3 ? `$${Math.round(a / 1e3)}k` : `$${Math.round(a)}`);
/** Dollars, short; a negative sum is "−$350.0M" (the true minus before the dollar sign), never "$-350.0M". */
export const moneyText = (x: number | null | undefined) => (!ok(x) ? "–" : `${x < 0 && moneyBody(-x) !== "$0" ? "−" : ""}${moneyBody(Math.abs(x))}`);
const pctText = (x: number, d = 1) => `${(x * 100).toFixed(d)}%`;
// Signed percent: true minus, no sign on a figure that rounds to zero (it read "+0.0%" / "−0.0%").
const signed = (x: number, d = 1) => signedPct(x, d);
const shortDay = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** What the table knows about one flagged contract. */
export type DetailRow = {
  type: "C" | "P";
  strike: number;
  expiry: string;
  volume: number;
  openInterest: number | null;
  premium: number | null;
  priceFrom: "mid" | "last" | null;
  otm: number | null;
  daysLeft: number;
  iv: number | null;
  spot: number;
  flags: readonly FlagKind[];
  bid?: number | null;
  ask?: number | null;
  last?: number | null;
  /** Mean volume of the nearest strikes of the same expiry and side (the burst rule's comparison). */
  areaMean?: number | null;
  confirmation?: "opened (confirmed next day)" | "likely closed/rolled" | null;
};

/** The matching options round 2 print, when the same contract was ranked there today. */
export type PrintMatch = { ownMean: number | null; share: number | null; excluded: Exclusion | null; why: string | null; last: number | null; bid: number | null; ask: number | null };

// ------------------------------------------------------------------ 1. why flagged, with the numbers

export type Reason = { text: string; title: string };

/** The price a contract is estimated at: premium / volume / 100. */
export const unitPrice = (r: Pick<DetailRow, "premium" | "volume">) => (ok(r.premium) && r.volume > 0 ? r.premium / r.volume / 100 : null);

/**
 * One contract's share of its stock's option volume, 0 to 1, or null. `stockVolume` must be the same day's total: pass
 * null for a print flagged on an earlier day. A share above 1 cannot happen on one day (the total includes the
 * contract), so it means the two figures are from different days and none is given (dataaudit W4: "2851% of the
 * stock's option volume today").
 */
export function volumeShare(volume: number, matched: number | null, stockVolume: number | null): number | null {
  const share = matched ?? (stockVolume != null && stockVolume > 0 ? volume / stockVolume : null);
  return share != null && Number.isFinite(share) && share >= 0 && share <= 1 ? share : null;
}

export function flagReasons(r: DetailRow, m: PrintMatch | null, stockVolume: number | null): Reason[] {
  const out: Reason[] = [];
  if (r.flags.includes("vol-oi")) {
    const x = r.openInterest != null && r.openInterest > 0 ? ` (${(r.volume / r.openInterest).toFixed(1)}x)` : r.openInterest === 0 ? " (none open before today)" : "";
    out.push({ text: `${whole(r.volume)} contracts vs ${r.openInterest != null ? whole(r.openInterest) : "–"} open interest${x}`, title: `Flag: volume at least ${FLOW_RULE.volOi}x the previous day's open interest, with at least ${FLOW_RULE.volOiMinVolume} contracts.` });
  }
  if (r.flags.includes("premium") || r.flags.includes("whale")) {
    const p = unitPrice(r);
    const whale = r.flags.includes("whale");
    out.push({ text: `premium ${moneyText(r.premium)} (${whole(r.volume)} x $${p != null ? p.toFixed(2) : "–"}${r.priceFrom ? ` ${r.priceFrom}` : ""})${whale ? ", whale size" : ""}`, title: `Flag: estimated premium (volume x ${r.priceFrom ?? "price"} x 100) of ${moneyText(FLOW_RULE.premium)} or more; ${moneyText(FLOW_RULE.whale)} or more is "whale". An estimate, not traded value.` });
  }
  if (r.flags.includes("short-burst")) {
    const x = ok(r.areaMean) && r.areaMean > 0 ? `${(r.volume / r.areaMean).toFixed(1)}x the nearby strikes' average (${whole(r.areaMean)})` : "far above the nearby strikes";
    out.push({ text: `${x}, expires in ${r.daysLeft} day${r.daysLeft === 1 ? "" : "s"}`, title: `Flag: out of the money, ${FLOW_RULE.shortDays} days or fewer left, at least ${FLOW_RULE.burstMinVolume} contracts and ${FLOW_RULE.burstMultiple}x the mean volume of the ${FLOW_RULE.burstNeighbours} nearest strikes of the same expiry and side.` });
  }
  // Context reasons (not flags): only when the figures exist.
  if (m?.ownMean != null && m.ownMean > 0) out.push({ text: `${(r.volume / m.ownMean).toFixed(1)}x this contract's usual daily volume`, title: `Today's volume against the contract's own mean daily volume over its stored days (at least ${UNUSUAL_RULE.ownAvgMinDays}). Context, not a flag.` });
  const share = volumeShare(r.volume, m?.share ?? null, stockVolume);
  if (share != null) out.push({ text: `${pctText(share, 0)} of the stock's option volume today`, title: "This contract's volume over every option contract of the stock read today. Context, not a flag." });
  if (!r.flags.includes("short-burst") && r.daysLeft <= FLOW_RULE.shortDays) out.push({ text: `expires in ${r.daysLeft} day${r.daysLeft === 1 ? "" : "s"}`, title: "Calendar days to expiry. Context, not a flag." });
  return out;
}

// ------------------------------------------------------------------ 2. where the trade sat in the spread

export type SpreadSide = { label: string; pos: number | null; bought: boolean; title: string };

export const SIDE_HONESTY = "There is no trade tape on this site: this is where the last trade printed against the quote at the time the chain was read, a guess at who started it, not a record.";

export function spreadSide(q: { last?: number | null; bid?: number | null; ask?: number | null }): SpreadSide {
  const { last, bid, ask } = q;
  if (!ok(last) || !(last > 0)) return { label: "no quote at the time", pos: null, bought: false, title: `No last trade was listed when the chain was read, so there is nothing to place in the spread. ${SIDE_HONESTY}` };
  if (!ok(bid) || !ok(ask) || !(ask > 0) || ask < bid) return { label: "no quote at the time", pos: null, bought: false, title: `The last trade was $${last.toFixed(2)} but there was no two-sided bid and ask when the chain was read. ${SIDE_HONESTY}` };
  const quote = `Last $${last.toFixed(2)}, bid $${bid.toFixed(2)}, ask $${ask.toFixed(2)}.`;
  if (last >= ask) return { label: "at ask", pos: 1, bought: true, title: `${quote} At or above the ask: bought-side likely. ${SIDE_HONESTY}` };
  if (last <= bid) return { label: "at bid", pos: 0, bought: false, title: `${quote} At or below the bid: sold-side likely. ${SIDE_HONESTY}` };
  const pos = (last - bid) / (ask - bid);
  const p = `${Math.round(pos * 100)}% of spread`;
  const label = pos >= 0.75 ? `near ask (${p})` : pos <= 0.25 ? `near bid (${p})` : `mid (${Math.round(pos * 100)}%)`;
  return { label, pos, bought: false, title: `${quote} Between the bid and the ask (0% = bid, 100% = ask): no side can be read from it. ${SIDE_HONESTY}` };
}

// ------------------------------------------------------------------ 3. what it needs to pay off

export type Needs = { breakeven: number; need: number; by: string; implied: number | null; ivFrom: "contract" | "stock" | null; text: string; title: string };

/**
 * Breakeven at expiry for the buyer (call: strike + price; put: strike - price) and the move from `price` needed to get
 * there, against the move the market prices to expiry (IV x sqrt(days / 365), our IV). Null without a contract price
 * or a stock price.
 */
export function needsOf(r: DetailRow, priceNow: number | null, stockIv: number | null): Needs | null {
  const p = unitPrice(r);
  const s = ok(priceNow) && priceNow > 0 ? priceNow : r.spot > 0 ? r.spot : null;
  if (p == null || s == null) return null;
  const breakeven = r.type === "C" ? r.strike + p : r.strike - p;
  const need = breakeven / s - 1;
  const iv = ok(r.iv) && r.iv > 0 ? r.iv : ok(stockIv) && stockIv > 0 ? stockIv : null;
  const implied = iv != null ? iv * Math.sqrt(Math.max(r.daysLeft, 1) / 365) : null;
  const by = shortDay(r.expiry);
  const needWords = r.type === "C" ? (need <= 0 ? `already past breakeven (${signed(need)})` : `needs ${signed(need)} by ${by}`) : need >= 0 ? `already past breakeven (${signed(need)})` : `needs ${signed(need)} by ${by}`;
  return {
    breakeven,
    need,
    by,
    implied,
    ivFrom: iv == null ? null : ok(r.iv) && r.iv > 0 ? "contract" : "stock",
    text: `${needWords}; options price ±${implied != null ? pctText(implied) : "–"} by then`,
    title: `Breakeven at expiry for a buyer: ${r.type === "C" ? "strike + price" : "strike − price"} = $${r.strike} ${r.type === "C" ? "+" : "−"} $${p.toFixed(2)} = $${breakeven.toFixed(2)}, against the stock at $${s.toFixed(2)}${s === r.spot ? " (at read)" : " (now)"}. The priced move is one standard deviation from ${iv == null ? "an IV the site does not have" : ivFromWords(ok(r.iv) && r.iv > 0)} (${iv != null ? pctText(iv) : "–"}), our Black-Scholes estimate. A seller of this contract wins where the buyer loses.`,
  };
}
const ivFromWords = (own: boolean) => (own ? "this contract's own implied volatility" : "the stock's 30-day implied volatility (the contract has none)");

// ------------------------------------------------------------------ 4. likely type

/** The fixed rules, shown on hover. */
export const TYPE_RULES = {
  deepItmDelta: 0.85,
  deepItm: 0.2,
  leapsDays: 365,
} as const;

export type LikelyType = { label: string; title: string; directional: boolean };

export function likelyTypes(r: DetailRow, m: PrintMatch | null, delta: number | null): LikelyType[] {
  const out: LikelyType[] = [];
  const itm = r.otm != null && r.otm < 0 ? -r.otm : 0;
  if ((delta != null && Math.abs(delta) > TYPE_RULES.deepItmDelta) || itm > TYPE_RULES.deepItm)
    out.push({ label: "Stock substitute / financing, not a directional bet", title: `Rule: deep in the money (delta beyond ${TYPE_RULES.deepItmDelta} or more than ${pctText(TYPE_RULES.deepItm, 0)} in the money). Here: ${itm > 0 ? `${pctText(itm)} in the money` : "out of the money"}, delta ${delta != null ? delta.toFixed(2) : "–"}. Such contracts move almost one-for-one with the stock and are used to hold or finance stock.`, directional: false });
  if (m?.excluded === "spread") out.push({ label: "Likely spread leg", title: `Options round 2 rule (markSpreads): ${m.why ?? "two prints of one expiry of matching size in one window."}`, directional: false });
  if (m?.excluded === "closing") out.push({ label: "Likely closing or roll", title: `Options round 2 rule (markRolls): ${m.why ?? "the same size printed in another expiry of the same side."}`, directional: false });
  if (m?.excluded === "dividend") out.push({ label: "Dividend play", title: `Options round 2 rule: in-the-money call (at least ${pctText(UNUSUAL_RULE.dividendItm, 0)}) with the ex-dividend date within ${UNUSUAL_RULE.dividendDays} days and before expiry. ${m.why ?? ""}`.trim(), directional: false });
  if (r.confirmation === "likely closed/rolled") out.push({ label: "Closing", title: "Open interest did not rise by half the flagged volume the next morning: the volume was more likely positions being closed or rolled than opened.", directional: false });
  if (r.daysLeft > TYPE_RULES.leapsDays) out.push({ label: "Long-dated", title: `Rule: more than ${TYPE_RULES.leapsDays} days to expiry (${r.daysLeft} here). A long-dated contract is often a stock replacement or a hedge, and the move it needs spreads over more than a year.`, directional: false });
  if (!out.length) out.push({ label: "No rule matched", title: "None of the fixed rules (deep in the money, spread leg, roll, dividend play, closing, long-dated) matched. That leaves a directional bet possible, not shown.", directional: true });
  return out;
}

// ------------------------------------------------------------------ 5. one line for a phone

export function summaryLine(p: { symbol: string; r: DetailRow; side: SpreadSide; needs: Needs | null; types: LikelyType[] }): string {
  const { r } = p;
  const what = `${p.symbol} $${Number.isInteger(r.strike) ? r.strike : r.strike.toFixed(2)} ${r.type === "C" ? "call" : "put"} ${shortDay(r.expiry)}`;
  const size = `${whole(r.volume)} contracts, ${moneyText(r.premium)}`;
  const kind = p.types[0]?.directional ? "" : `; ${p.types.map((t) => t.label.toLowerCase()).join(", ")}`;
  return `${what}: ${size}, ${p.side.label}${p.needs ? `; ${p.needs.text}` : ""}${kind}.`;
}

/** Sorts offered by the table. */
export type FlowSort = "premium" | "ratio" | "days" | "need";
export function sortValue(sort: FlowSort, r: DetailRow, needs: Needs | null): number {
  if (sort === "premium") return -(r.premium ?? 0);
  if (sort === "ratio") return -(r.openInterest != null && r.openInterest > 0 ? r.volume / r.openInterest : r.openInterest === 0 ? 1e9 : 0);
  if (sort === "days") return r.daysLeft;
  return needs ? Math.abs(needs.need) : 1e9;
}

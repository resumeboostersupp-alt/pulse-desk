// weak2 (W2, 2026-12-23): bets14's bet-stance trade bought with a resting order instead of paying the spread (register
// 2026-12-23-weak2-stance-maker-entry-history and -forward). Post: at the first two-sided bet_ticks quote within 60
// minutes of T, a paper buy of the side at that tick's own side of the book (Yes at the bid b, No at 1 - ask a). Fill:
// the first bet_trades print within 24 hours that trades strictly through it with the taker on the other side (the
// convention of 2026-12-06-paper-market-making). Exit: as weak1's fast entry, timed from the fill, as a taker. Maker
// fee: Kalshi 0.0175 x P x (1 - P), Polymarket none. Units, the cells' statistics, halves, placebo and bar are bets14's
// own functions. Pure; no order of any kind exists here.
import { feeAt } from "../outside-ledger.ts";
import { firstQuote, scoreCell, type CellScore, type Leg, type Quote, type Side, type Trade, type Unit } from "../bets14/stance-edge.ts";

const H = 3_600_000;
export const MAKER_IDS = { history: "2026-12-23-weak2-stance-maker-entry-history", forward: "2026-12-23-weak2-stance-maker-entry-forward" } as const;
export const MAKER = {
  postWithinMs: 60 * 60_000,
  fillWithinMs: 24 * H,
  holdMs: 24 * H,
  exitWithinMs: 48 * H,
  /** bets14's own history cut (its registration time). */
  historyBefore: Date.parse("2026-12-23T00:10:00Z"),
  forwardFrom: Date.parse("2026-12-24T00:00:00Z"),
  forwardLastT: Date.parse("2027-06-27T00:00:00Z"),
  judgeOn: Date.parse("2027-06-30T00:00:00Z"),
} as const;

/** One print of the stored tape, in yes terms: the taker bought yes or no. */
export type Print = { at: number; yesPrice: number; size: number; taker: "yes" | "no" };
export type MakerDropped = "no tick within 60 min" | "not filled" | "fill not due" | "no exit" | "exit not due";
export type MakerCell = Omit<CellScore, "cell"> & { cell: "KM" | "PM"; posted: number; fillShare: number | null; fillWaitMinutesP50: number | null; fillWaitMinutesP90: number | null };
export type MakerScored = { cells: MakerCell[]; units: number; dropped: Record<MakerDropped, number>; stories: number };

/** The maker fee per contract on a fill at `price` (2026-12-06-paper-market-making's rule: the designated-series rate everywhere on Kalshi). */
export const makerFeeAt = (venue: string, price: number): number => (venue === "kalshi" ? 0.0175 * price * (1 - price) : 0);

/** The first print that fills a resting buy of `side` posted at `postAt`: Yes at b (a print strictly below b, taker selling yes), No at 1 - a (strictly above a, taker buying yes). */
export function fillOf(side: Side, b: number, a: number, postAt: number, prints: readonly Print[]): Print | null {
  for (const p of prints) {
    if (p.at <= postAt || p.at > postAt + MAKER.fillWithinMs) continue;
    if (side === "yes" ? p.yesPrice < b && p.taker === "no" : p.yesPrice > a && p.taker === "yes") return p;
  }
  return null;
}

type LegOut = { leg: Leg; fillAt: number; exitAt: number | null; settled: boolean } | { dropped: Exclude<MakerDropped, "no tick within 60 min"> };
const NOTHING: Leg = { paid: 0, feeIn: 0, value: 0, feeOut: 0, net: 0, gross: 0, size: null };

/** One side's resting order from its post to its exit, or why it has none. `quotes` and `prints` sorted by time. */
function legOf(u: Unit, side: Side, post: Quote, quotes: readonly Quote[], prints: readonly Print[], result: boolean | null, now: number): LegOut {
  const b = post.bid as number;
  const a = post.ask as number;
  const fill = fillOf(side, b, a, post.at, prints);
  if (!fill) return { dropped: post.at + MAKER.fillWithinMs > now ? "fill not due" : "not filled" };
  const paid = side === "yes" ? b : 1 - a;
  const exit = firstQuote(quotes.filter((q) => q.from !== "snap"), fill.at + MAKER.holdMs, fill.at + MAKER.exitWithinMs);
  let value: number;
  let feeOut = 0;
  let midOut: number;
  let settled = false;
  if (exit) {
    value = side === "yes" ? (exit.bid as number) : 1 - (exit.ask as number);
    feeOut = feeAt(u.venue, value);
    midOut = ((exit.bid as number) + (exit.ask as number)) / 2;
  } else if (result != null) {
    value = (side === "yes") === result ? 1 : 0;
    midOut = result ? 1 : 0;
    settled = true;
  } else {
    return { dropped: fill.at + MAKER.exitWithinMs > now ? "exit not due" : "no exit" };
  }
  const feeIn = makerFeeAt(u.venue, paid);
  const gross = side === "yes" ? midOut - b : a - midOut;
  return { leg: { paid, feeIn, value, feeOut, net: value - feeOut - paid - feeIn, gross, size: fill.size }, fillAt: fill.at, exitAt: exit ? exit.at : null, settled };
}

/** The maker trade of one unit (its stance side filled and exited), or why there is none. The other side's leg is its own resting order, 0 when it did not fill (the placebo's side). */
export function makerTradeOf(u: Unit, quotes: readonly Quote[], prints: readonly Print[], result: boolean | null, now: number): { trade: Trade; postAt: number } | { dropped: MakerDropped; posted: boolean } {
  const post = firstQuote(quotes.filter((q) => q.from === "tick"), u.known, u.known + MAKER.postWithinMs);
  if (!post) return { dropped: u.known + MAKER.postWithinMs > now ? "fill not due" : "no tick within 60 min", posted: false };
  const own = legOf(u, u.side, post, quotes, prints, result, now);
  if ("dropped" in own) return { dropped: own.dropped, posted: true };
  const otherSide: Side = u.side === "yes" ? "no" : "yes";
  const other = legOf(u, otherSide, post, quotes, prints, result, now);
  const otherLeg = "leg" in other ? other.leg : NOTHING;
  return {
    postAt: post.at,
    trade: { unit: u, entryAt: own.fillAt, entryFrom: "tick", exitAt: own.exitAt, settled: own.settled, yes: u.side === "yes" ? own.leg : otherLeg, no: u.side === "no" ? own.leg : otherLeg },
  };
}

const quant = (xs: number[], p: number): number | null => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return Math.round(s[Math.min(s.length - 1, Math.floor(p * (s.length - 1)))] * 10) / 10;
};

/** Every unit's maker trade, then both cells with bets14's statistics (renamed KM and PM). */
export function scoreMaker(units: readonly Unit[], quotesOf: (venue: string, outcome: string) => readonly Quote[], printsOf: (venue: string, outcome: string) => readonly Print[], resultOf: (venue: string, outcome: string) => boolean | null, now: number, stories: number, opts: { draws?: number; seed?: number } = {}): MakerScored {
  const dropped: Record<MakerDropped, number> = { "no tick within 60 min": 0, "not filled": 0, "fill not due": 0, "no exit": 0, "exit not due": 0 };
  const trades: Array<{ trade: Trade; postAt: number }> = [];
  const posted: Record<string, number> = {};
  for (const u of units) {
    const r = makerTradeOf(u, quotesOf(u.venue, u.outcome), printsOf(u.venue, u.outcome), resultOf(u.venue, u.outcome), now);
    if ("trade" in r) {
      trades.push(r);
      posted[u.venue] = (posted[u.venue] ?? 0) + 1;
    } else {
      dropped[r.dropped]++;
      if (r.posted) posted[u.venue] = (posted[u.venue] ?? 0) + 1;
    }
  }
  const cell = (name: "KM" | "PM", venue: string): MakerCell => {
    const ts = trades.filter((t) => t.trade.unit.venue === venue);
    const s = scoreCell(name === "KM" ? "K24" : "P24", ts.map((t) => t.trade), opts);
    const waits = ts.map((t) => (t.trade.entryAt - t.postAt) / 60_000);
    const p = posted[venue] ?? 0;
    return { ...s, cell: name, posted: p, fillShare: p ? Math.round((ts.length / p) * 10_000) / 10_000 : null, fillWaitMinutesP50: quant(waits, 0.5), fillWaitMinutesP90: quant(waits, 0.9) };
  };
  return { cells: [cell("KM", "kalshi"), cell("PM", "polymarket")], units: units.length, dropped, stories };
}

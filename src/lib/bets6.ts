// bets6 (owner 2026-12-19: "Continue upgrading our kalshi and polymarket tabs"; earlier "keep upgrading kalshi and
// polymarket to give us the best edges on bets"; "be thoughtful on each upgrade providing value"). What the boards show
// on top of the registered verdict (bet-verdict.ts, register 2026-12-14-bets5-verdict-forward), pure:
//
//   fill    the contracts resting at the price a BUY pays (the exchange's best ask for Yes, its best bid for No), their
//           dollars, and whether a $25 order fits there. A BUY that cannot fill $25 at the price is shown as NO BET
//           with that reason: past the best price the stored list holds no book, so the rest of the order's price is
//           unknown and the edge after fees is not what the row says.
//   as-of   when the quote the verdict read was taken and when the verdict was worked out. The page greys a BUY whose
//           quote is older than the list's half-hour re-read (the as-of line turns amber), so a page left open cannot
//           show a confident BUY on an old price.
//
// The forward record is NOT changed: the bets5 job writes every BUY of the registered rule as before (rawVerdicts in
// bets-board.server.ts), so the record keeps measuring the rule it registered. Never a stake, a size or an order: $25
// is the size the board checks a price can be acted on at, nothing more.
import { centsWord, restingContracts, type Verdict, type VerdictMarket } from "./bet-verdict.ts";

export const SHOW_RULE = {
  /** A BUY must fit an order of this many dollars at the price it pays, where the exchange lists the size. */
  fillDollars: 25,
  /** The stored list is re-read twice an hour: a quote older than this (minutes) is past its cadence. */
  cadenceMin: 30,
} as const;

export type Fill = {
  side: "yes" | "no";
  /** The price a BUY pays for the side (no fee). */
  price: number;
  /** Contracts and dollars resting at that price; null where the exchange lists no size. */
  contracts: number | null;
  dollars: number | null;
  /** Whether a fillDollars order fits at the price: null when the size is unknown. */
  fills: boolean | null;
  /** Contracts a fillDollars order buys at the price. */
  wants: number;
  words: string;
};

const dollarsWord = (x: number) => (x >= 1000 ? `$${(x / 1000).toFixed(x >= 10000 ? 0 : 1)}k` : `$${x >= 100 ? Math.round(x) : x.toFixed(x >= 10 ? 0 : 2)}`);

/** The depth behind a BUY: what rests at the price it pays and whether $25 fits there. */
export function fillFor(m: Pick<VerdictMarket, "bid" | "ask" | "bidSize" | "askSize">, side: "yes" | "no"): Fill | null {
  const price = side === "yes" ? m.ask : m.bid != null ? 1 - m.bid : null;
  if (price == null || !Number.isFinite(price) || price <= 0 || price >= 1) return null;
  const contracts = restingContracts(m, side);
  const wants = Math.ceil(SHOW_RULE.fillDollars / price);
  if (contracts == null) return { side, price, contracts: null, dollars: null, fills: null, wants, words: `size at ${centsWord(price)} not listed: a $${SHOW_RULE.fillDollars} order's fill is unknown` };
  const dollars = contracts * price;
  const fills = contracts >= wants;
  const at = `${Math.floor(contracts).toLocaleString("en-US")} contracts (${dollarsWord(dollars)}) at ${centsWord(price)}`;
  return {
    side,
    price,
    contracts,
    dollars,
    fills,
    wants,
    words: fills ? `${at}: $${SHOW_RULE.fillDollars} fills at the price, no slippage` : `only ${at}: $${SHOW_RULE.fillDollars} (${wants} contracts) would not fill at the price`,
  };
}

/** The verdict as the board shows it: the registered verdict, its fill, the quote's time, and NO BET when $25 cannot fill. */
export type ShownVerdict = Verdict & {
  /** bets6: the depth behind the BUY (absent for NO BET and from an older server). */
  fill?: Fill | null;
  /** bets6: when the quote the verdict read was taken, and when the verdict was worked out (ISO). */
  quoteAt?: string | null;
  at?: string;
  /** bets6: the registered verdict's call when the board shows NO BET because $25 cannot fill (else absent). */
  wasCall?: Verdict["call"];
};

export function shownVerdict(v: Verdict, m: Pick<VerdictMarket, "bid" | "ask" | "bidSize" | "askSize" | "seenAt">, now: number): ShownVerdict {
  const base: ShownVerdict = { ...v, quoteAt: m.seenAt ?? null, at: new Date(now).toISOString() };
  if (v.call === "NO BET" || !v.kind) return base;
  const top = v.edges.find((e) => e.kind === v.kind);
  if (!top) return base;
  // A cross gap is two orders: the leg here must fill too (the other leg's size is read by the gap's own contracts).
  const fill = fillFor(m, top.side);
  if (fill && fill.fills === false) {
    return { ...base, call: "NO BET", kind: null, edge: null, record: "", reason: `${fill.words}: not acted on`, fill, wasCall: v.call };
  }
  return { ...base, fill };
}

/** Minutes past the list's re-read cadence the quote is at `now` (0 within it); null when the time is unknown. */
export function minutesPastCadence(quoteAt: string | null | undefined, now: number): number | null {
  const t = Date.parse(String(quoteAt ?? ""));
  if (!Number.isFinite(t)) return null;
  return Math.max(0, (now - t) / 60000 - SHOW_RULE.cadenceMin);
}

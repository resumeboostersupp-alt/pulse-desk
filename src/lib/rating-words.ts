// learn5 item 2 (owner 2026-12-20: "continue upgrading our buy and sell ratings for maximum accuracy"): the words a
// rating may use, decided in ONE place from the register verdicts. A rating whose own record has PASSED reads plain
// BUY (or SELL, BUY YES, BUY NO). Every other rating, one whose test failed, whose forward record is still running or
// that has no record, never reads an unqualified BUY: it reads "Leans up, not a proven edge" (sells: "Leans down",
// bets: "Leans YES" / "Leans NO"). Accuracy here means the rating says what its record supports, and no more.
//
// Each board's verdict below is the register ledger's verdict for that board's record (src/lib/test-ledger.ts); the
// test (rating-words.test.ts) reads the ledger and fails when they differ, so a record that passes, or fails, changes
// the words only through the ledger. Pure and small: no ledger import here, so the pages do not carry the results files.
// tests1 (2026-12-29): a pass counts only for the rule and the market its own test judged. BOARD_RECORDS says which rule and
// market each board shows; JUDGED says which rule, markets and calls each register entry judges. A board whose record is
// missing, or judges another rule or market, never reads a plain BUY, whatever any other test says. Before this the
// stock boards (which show strict-v1 since buys6) and coins, futures and FX all read the older stock rule's record.
import type { Verdict } from "./test-ledger.ts";

export type Board =
  | "stocks-indicator" | "stocks-wide" | "stocks-model" | "stocks-laggard" | "stocks-swing" | "stocks-opps" | "stocks-best" | "stocks-value"
  | "funds" | "futures" | "fx" | "crypto" | "kalshi" | "polymarket";

/** The rule behind a word, by its version. */
export type RuleId = "strict-v1" | "indicator-v1" | "wl-1" | "laggard-v1" | "swing-setups-v1" | "value-v1" | "bets5-v1" | "bets6-ladder-v1";
export type MarketId = "US stocks" | "US funds and other listings" | "futures" | "FX" | "coins" | "Kalshi" | "Polymarket";
export type Call = "buy" | "sell" | "yes" | "no";

/** What one register entry judges: its rule, the markets it grades, the calls, and (bets) the kinds of edge as the boards still show them. */
export type Judged = { rule: RuleId; markets: readonly MarketId[]; calls: readonly Call[]; kinds?: readonly string[] };
export const JUDGED: Readonly<Record<string, Judged>> = {
  "2026-12-27-buys1-strict-buy-forward": { rule: "strict-v1", markets: ["US stocks"], calls: ["buy"] },
  // Coins and futures are "recorded and described, not judged" by this entry, and it does not grade FX or funds.
  "2026-12-14-signals1-indicator-rule-forward": { rule: "indicator-v1", markets: ["US stocks"], calls: ["buy", "sell"] },
  "2026-12-14-learn1-wl-model-forward": { rule: "wl-1", markets: ["US stocks"], calls: ["buy", "sell"] },
  "2026-12-20-learn2-laggard-forward": { rule: "laggard-v1", markets: ["US stocks"], calls: ["sell"] },
  "2026-12-08-swing-setups-forward": { rule: "swing-setups-v1", markets: ["US stocks"], calls: ["buy"] },
  "2026-12-14-value1-value-score-forward": { rule: "value-v1", markets: ["US stocks"], calls: ["buy"] },
  // Its history cell judges the first history rule; the boards show a history bet only by the later one (bets7), and a
  // ladder bet or our own chance has its own entry, so none of those takes this entry's pass.
  "2026-12-14-bets5-verdict-forward": { rule: "bets5-v1", markets: ["Kalshi", "Polymarket"], calls: ["yes", "no"], kinds: ["cross", "fair"] },
  "2026-12-19-bets6-ladder-forward": { rule: "bets6-ladder-v1", markets: ["Kalshi", "Polymarket"], calls: ["yes", "no"], kinds: ["ladder"] },
};

/**
 * The record that decides a board's words: the rule and market the board shows, its forward record (what it does live;
 * null when no test judges that rule on that market) and, where one exists, its history test. `sell`: the sell side's own
 * rule and record where it is not the board's. `kinds`: a kind of bet with a record of its own.
 */
export type BoardRecord = {
  name: string; rule: RuleId; market: MarketId; forward: string | null; forwardVerdict: Verdict | null; history: string | null; historyVerdict: Verdict | null;
  sell?: Side;
  kinds?: Readonly<Record<string, Side>>;
};
type Side = { rule: RuleId; forward: string | null; forwardVerdict: Verdict | null };

const STRICT = { rule: "strict-v1", market: "US stocks", forward: "2026-12-27-buys1-strict-buy-forward", forwardVerdict: "running", history: "2026-12-27-buys1-strict-buy-history", historyVerdict: "did not pass" } as const;
const OLDER_SELL = { rule: "indicator-v1", forward: "2026-12-14-signals1-indicator-rule-forward", forwardVerdict: "running" } as const;
/** The older rule on a sell no test judges (stocks outside the nightly scan). */
const NO_SELL = { rule: "indicator-v1", forward: null, forwardVerdict: null } as const;
const NO_TEST = { rule: "indicator-v1", forward: null, forwardVerdict: null, history: null, historyVerdict: null } as const;
const BETS5 = { rule: "bets5-v1", forward: "2026-12-14-bets5-verdict-forward", forwardVerdict: "running", history: null, historyVerdict: null, kinds: { ladder: { rule: "bets6-ladder-v1", forward: "2026-12-19-bets6-ladder-forward", forwardVerdict: "running" } } } as const;

export const BOARD_RECORDS: Record<Board, BoardRecord> = {
  "stocks-indicator": { name: "Stock BUY (the stricter rule)", ...STRICT, sell: OLDER_SELL },
  "stocks-wide": { name: "Every stock (the stricter rule on any US stock)", ...STRICT, sell: NO_SELL },
  "stocks-model": { name: "Model rating (winners and losers model)", rule: "wl-1", market: "US stocks", forward: "2026-12-14-learn1-wl-model-forward", forwardVerdict: "running", history: "2026-12-14-learn1-wl-model-history", historyVerdict: "did not pass" },
  "stocks-laggard": { name: "Likely laggard (sell-side list)", rule: "laggard-v1", market: "US stocks", forward: "2026-12-20-learn2-laggard-forward", forwardVerdict: "running", history: "2026-12-19-learn2-wl-trade-less-history", historyVerdict: "did not pass" },
  "stocks-swing": { name: "Swing setups", rule: "swing-setups-v1", market: "US stocks", forward: "2026-12-08-swing-setups-forward", forwardVerdict: "running", history: "2026-12-08-swing-setups-history", historyVerdict: "did not pass" },
  // These two lists put the stricter rule's BUYs in an order; the order has its own record, the word BUY is the rule's.
  "stocks-opps": { name: "Screener opportunities (the stricter rule's BUYs)", ...STRICT, sell: NO_SELL },
  "stocks-best": { name: "Best buys (the stricter rule's BUYs)", ...STRICT, sell: NO_SELL },
  "stocks-value": { name: "Undervalued", rule: "value-v1", market: "US stocks", forward: "2026-12-14-value1-value-score-forward", forwardVerdict: "running", history: null, historyVerdict: null },
  funds: { name: "Funds, preferreds and warrants (older rule)", market: "US funds and other listings", ...NO_TEST },
  // sig22 (2026-12-30): the rule was tested on past prices of 8 commodities, 23 currency pairs and 28 coins; no live record judges it.
  futures: { name: "Futures (older rule)", market: "futures", ...NO_TEST, history: "2026-12-30-sig22-pages-buy-commodities-history", historyVerdict: "did not pass" },
  fx: { name: "FX (older rule)", market: "FX", ...NO_TEST, history: "2026-12-30-sig22-pages-buy-currencies-history", historyVerdict: "did not pass" },
  crypto: { name: "Coins (older rule)", market: "coins", ...NO_TEST, history: "2026-12-30-sig22-pages-buy-coins-history", historyVerdict: "did not pass" },
  kalshi: { name: "Kalshi bets verdict", market: "Kalshi", ...BETS5 },
  polymarket: { name: "Polymarket bets verdict", market: "Polymarket", ...BETS5 },
};

/** The forward record that may decide this board's word for this call, or null when none judges this rule, market, call and kind. */
export function recordFor(board: Board, call: Call, kind?: string | null): { id: string; verdict: Verdict | null } | null {
  const b = BOARD_RECORDS[board];
  const side = call === "sell" && b.sell ? b.sell : (kind ? b.kinds?.[kind] : undefined) ?? b;
  const j = side.forward ? JUDGED[side.forward] : undefined;
  if (!side.forward || !j || j.rule !== side.rule || !j.markets.includes(b.market) || !j.calls.includes(call)) return null;
  if (j.kinds && !j.kinds.includes(kind ?? "")) return null;
  return { id: side.forward, verdict: side.forwardVerdict };
}

export const PROVEN_WORD: Record<Call, string> = { buy: "BUY", sell: "SELL", yes: "BUY YES", no: "BUY NO" };
/** The short badge word of a call whose record has not passed. */
export const LEAN_WORD: Record<Call, string> = { buy: "LEANS UP", sell: "LEANS DOWN", yes: "LEANS YES", no: "LEANS NO" };
export const NOT_PROVEN = "not a proven edge";

export type Words = {
  /** Whether the call's own record passed: only then is the plain word used. */
  proven: boolean;
  /** The badge word: "BUY" when proven, "LEANS UP" otherwise. */
  word: string;
  /** The qualifier beside it ("not a proven edge"), empty when proven. */
  note: string;
  /** The whole phrase: "BUY" or "Leans up, not a proven edge". */
  phrase: string;
  /** Why, in a few words, with the register id. */
  why: string;
};

const passed = (v: Verdict | null | undefined) => v === "passed";
/** The market as it reads in "no test of this rule on ... yet". */
export const MARKET_WORDS: Record<MarketId, string> = { "US stocks": "US stocks", "US funds and other listings": "funds, preferreds or warrants", futures: "futures", FX: "currencies", coins: "coins", Kalshi: "Kalshi", Polymarket: "Polymarket" };

/**
 * The words for a board's call. `passingRule`: the call comes from a rule whose own test passed in that market (a tested
 * board rule on a coin's or a future's Signal card, our own chance on a bet): that alone makes it proven, except where
 * the stricter stock rule is shown, whose word waits for its own test. `verdict` overrides the board's forward verdict (a
 * judged record a page has read) and counts only where the board has a record of its own. `kind`: a bet's kind of edge.
 */
export function ratingWords(board: Board, call: Call, opts: { passingRule?: boolean; verdict?: Verdict | null; kind?: string | null } = {}): Words {
  const b = BOARD_RECORDS[board];
  const rec = recordFor(board, call, opts.kind);
  const v = rec ? (opts.verdict ?? rec.verdict) : null;
  const byRule = opts.passingRule === true && b.rule !== "strict-v1";
  const proven = byRule || passed(v);
  if (proven) return { proven, word: PROVEN_WORD[call], note: "", phrase: PROVEN_WORD[call], why: byRule ? "from a rule whose own test passed" : `its live record passed (${rec!.id})` };
  const lean = LEAN_WORD[call];
  const phrase = `${lean.charAt(0)}${lean.slice(1).toLowerCase()}, ${NOT_PROVEN}`;
  const hist = b.history && b.historyVerdict && b.historyVerdict !== "passed" && call !== "sell" ? `; its history test ${b.historyVerdict}` : "";
  const why = !rec ? (b.market === "Kalshi" || b.market === "Polymarket" ? "no test of this kind of bet has passed" : `no test judges this rule${hist ? "'s live calls" : ""} on ${MARKET_WORDS[b.market]} yet${hist}`)
    : v === "running" ? `its live record is still running (${rec.id})${hist}` : `its live record ${v ?? "has no verdict"} (${rec.id})${hist}`;
  return { proven, word: lean, note: NOT_PROVEN, phrase, why };
}

/** The model rating's words: HOLD stays HOLD; any other band is qualified unless the model's live record passed. */
export function modelRatingWords(rating: string, verdict?: Verdict | null): { word: string; note: string } {
  if (rating === "HOLD") return { word: "HOLD — no reliable call", note: "" };
  const w = ratingWords("stocks-model", /SELL/.test(rating) ? "sell" : "buy", { verdict });
  return w.proven ? { word: rating, note: "" } : { word: rating, note: `leans ${/SELL/.test(rating) ? "down" : "up"}, ${NOT_PROVEN}` };
}

/** The Signal card's board for a market kind (moved here from signal-card.tsx so pure files can use it). */
export const boardOfKind = (kind: string): Board => (kind === "crypto" ? "crypto" : kind === "futures" ? "futures" : kind === "fx" ? "fx" : "stocks-indicator");
/** A listing's board: `board` for a common stock or ADR (or a kind not known), "funds" for a fund, preferred or warrant, which keep the older rule. */
export const boardOfListing = (board: Board, kind: string | null | undefined): Board => (!kind || kind === "stock" || kind === "adr" ? board : "funds");
/** The board of a stored coin, future or currency reading, from its symbol (GC=F, EURUSD=X; every other one is a coin). */
export const boardOfAsset = (symbol: string): Board => (/=F$/.test(symbol) ? "futures" : /=X$/.test(symbol) ? "fx" : "crypto");

/**
 * tabs20 item 1: the word a binary BUY / NOT A BUY verdict is drawn with where no badge is (list cells, exports, counts,
 * notifications, chart hovers): the board's buy word from ratingWords ("BUY" only when proven, else "LEANS UP"), or
 * "NOT A BUY". One rule for every surface, so a count or a notification never says more than the badge beside it.
 */
/** tests1: the word for a list or filter that holds stocks and funds together: both words, once they differ. */
export function mixedWord(opts: { stock?: Verdict | null } = {}): string {
  return [...new Set([ratingWords("stocks-wide", "buy", { verdict: opts.stock }).word, ratingWords("funds", "buy").word])].join(" or ");
}

export function verdictWord(board: Board, buy: boolean, opts: { passingRule?: boolean; verdict?: Verdict | null; kind?: string | null } = {}): string {
  return buy ? ratingWords(board, "buy", opts).word : "NOT A BUY";
}

/** The qualifier a sentence that names buy-side calls ends with: "" when proven, else " (not a proven edge)". */
export function verdictNote(board: Board, opts: { passingRule?: boolean; verdict?: Verdict | null; kind?: string | null } = {}): string {
  const w = ratingWords(board, "buy", opts);
  return w.proven ? "" : ` (${NOT_PROVEN})`;
}

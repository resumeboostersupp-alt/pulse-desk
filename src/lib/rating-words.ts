// learn5 item 2 (owner 2026-12-20: "continue upgrading our buy and sell ratings for maximum accuracy"): the words a
// rating may use, decided in ONE place from the register verdicts. A rating whose own record has PASSED reads plain
// BUY (or SELL, BUY YES, BUY NO). Every other rating, one whose test failed, whose forward record is still running or
// that has no record, never reads an unqualified BUY: it reads "Leans up, not a proven edge" (sells: "Leans down",
// bets: "Leans YES" / "Leans NO"). Accuracy here means the rating says what its record supports, and no more.
//
// Each board's verdict below is the register ledger's verdict for that board's record (src/lib/test-ledger.ts); the
// test (rating-words.test.ts) reads the ledger and fails when they differ, so a record that passes, or fails, changes
// the words only through the ledger. Pure and small: no ledger import here, so the pages do not carry the results files.
import type { Verdict } from "./test-ledger.ts";

export type Board =
  | "stocks-indicator" | "stocks-wide" | "stocks-model" | "stocks-laggard" | "stocks-swing" | "stocks-opps" | "stocks-best" | "stocks-value"
  | "futures" | "fx" | "crypto" | "kalshi" | "polymarket";

/** The record that decides a board's words: its forward record (what it does live) and, where one exists, its history test. */
export type BoardRecord = { name: string; forward: string; forwardVerdict: Verdict; history: string | null; historyVerdict: Verdict | null };

export const BOARD_RECORDS: Record<Board, BoardRecord> = {
  "stocks-indicator": { name: "Signal card (indicator rule)", forward: "2026-12-14-signals1-indicator-rule-forward", forwardVerdict: "running", history: null, historyVerdict: null },
  "stocks-wide": { name: "Every stock (indicator rule on any US listing)", forward: "2026-12-20-screener2-wide-indicator-forward", forwardVerdict: "running", history: null, historyVerdict: null },
  "stocks-model": { name: "Model rating (winners and losers model)", forward: "2026-12-14-learn1-wl-model-forward", forwardVerdict: "running", history: "2026-12-14-learn1-wl-model-history", historyVerdict: "did not pass" },
  "stocks-laggard": { name: "Likely laggard (sell-side list)", forward: "2026-12-20-learn2-laggard-forward", forwardVerdict: "running", history: "2026-12-19-learn2-wl-trade-less-history", historyVerdict: "did not pass" },
  "stocks-swing": { name: "Swing setups", forward: "2026-12-08-swing-setups-forward", forwardVerdict: "running", history: "2026-12-08-swing-setups-history", historyVerdict: "did not pass" },
  "stocks-opps": { name: "Screener opportunities", forward: "2026-12-20-screener3-opportunities-forward", forwardVerdict: "running", history: null, historyVerdict: null },
  "stocks-best": { name: "Best buys", forward: "2026-12-21-screener4-best-buys-forward", forwardVerdict: "running", history: null, historyVerdict: null },
  "stocks-value": { name: "Undervalued", forward: "2026-12-14-value1-value-score-forward", forwardVerdict: "running", history: null, historyVerdict: null },
  futures: { name: "Futures (indicator rule)", forward: "2026-12-14-signals1-indicator-rule-forward", forwardVerdict: "running", history: null, historyVerdict: null },
  fx: { name: "FX (indicator rule)", forward: "2026-12-14-signals1-indicator-rule-forward", forwardVerdict: "running", history: null, historyVerdict: null },
  crypto: { name: "Crypto (indicator rule)", forward: "2026-12-14-signals1-indicator-rule-forward", forwardVerdict: "running", history: null, historyVerdict: null },
  kalshi: { name: "Kalshi bets verdict", forward: "2026-12-14-bets5-verdict-forward", forwardVerdict: "running", history: null, historyVerdict: null },
  polymarket: { name: "Polymarket bets verdict", forward: "2026-12-14-bets5-verdict-forward", forwardVerdict: "running", history: null, historyVerdict: null },
};

export type Call = "buy" | "sell" | "yes" | "no";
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

/**
 * The words for a board's call. `passingRule`: the call comes from a rule whose own tested record passed (a tested
 * board rule on the Signal card, a tier A Best buy): that alone makes it proven. `verdict` overrides the board's forward
 * verdict (a judged record a page has read); a history test that passed is not enough on its own.
 */
export function ratingWords(board: Board, call: Call, opts: { passingRule?: boolean; verdict?: Verdict | null } = {}): Words {
  const rec = BOARD_RECORDS[board];
  const v = opts.verdict ?? rec.forwardVerdict;
  const proven = opts.passingRule === true || passed(v);
  if (proven) return { proven, word: PROVEN_WORD[call], note: "", phrase: PROVEN_WORD[call], why: opts.passingRule ? "from a rule whose own test passed" : `its live record passed (${rec.forward})` };
  const lean = LEAN_WORD[call];
  const phrase = `${lean.charAt(0)}${lean.slice(1).toLowerCase()}, ${NOT_PROVEN}`;
  const hist = rec.history && rec.historyVerdict && rec.historyVerdict !== "passed" ? `; its history test ${rec.historyVerdict}` : "";
  const why = v === "running" ? `its live record is still running (${rec.forward})${hist}` : `its live record ${v} (${rec.forward})${hist}`;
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

/**
 * tabs20 item 1: the word a binary BUY / NOT A BUY verdict is drawn with where no badge is (list cells, exports, counts,
 * notifications, chart hovers): the board's buy word from ratingWords ("BUY" only when proven, else "LEANS UP"), or
 * "NOT A BUY". One rule for every surface, so a count or a notification never says more than the badge beside it.
 */
export function verdictWord(board: Board, buy: boolean, opts: { passingRule?: boolean; verdict?: Verdict | null } = {}): string {
  return buy ? ratingWords(board, "buy", opts).word : "NOT A BUY";
}

/** The qualifier a sentence that names buy-side calls ends with: "" when proven, else " (not a proven edge)". */
export function verdictNote(board: Board, opts: { passingRule?: boolean; verdict?: Verdict | null } = {}): string {
  const w = ratingWords(board, "buy", opts);
  return w.proven ? "" : ` (${NOT_PROVEN})`;
}

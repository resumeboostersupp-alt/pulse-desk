// ux2 B3 (brief: "watchlist alerts in the browser (a notification when a starred stock flips to BUY, opt-in, no
// account)"). Pure parts: the market page's BUY / NOT A BUY verdict worked out from the same server answer the page
// reads (stored daily closes only, so no chart request), and which starred symbols turned BUY since the last look.
// The verdict is the Signal card's own (cardReading + verdictOf); nothing here is a new rule.
import { cardReading, indicatorRead, indicatorRule, verdictOf, type MarketKind } from "./signals/asset-signal.ts";
import type { AssetSignalAnswer } from "./signals/signal.functions.ts";
import { ratingWords, type Board } from "./rating-words.ts";
import { NOT_CHECKED } from "./buys6/shown.ts";
import { shownVerdict } from "./buys6/shown-views.ts";

export const FLIP_KEY = "pulse-desk-buy-flip";
/** How often the browser looks again: the verdict reads daily closes, so a few looks a day are plenty. */
export const FLIP_EVERY_MS = 60 * 60_000;
/** The most starred markets read on one look (one request each, one after another). */
export const FLIP_MAX = 20;

export type FlipState = { at: number; verdicts: Record<string, "BUY" | "NOT A BUY"> };

/**
 * The page header's verdict for one market from the server's stored closes: null when the store has none (a coin, a
 * future or a currency reads its page's chart instead, so it is not watched here) or the answer failed.
 */
export function verdictFromAnswer(answer: AssetSignalAnswer | null | undefined, kind: MarketKind, symbol = ""): "BUY" | "NOT A BUY" | null {
  if (!answer || answer.unavailable || !answer.bars || answer.bars.length < 2) return null;
  const r = indicatorRead(answer.bars, kind, answer.bench ?? []);
  if (!r) return null;
  const rule = indicatorRule(r.facts, r.bars);
  const card = cardReading(rule, answer.firing ?? [], answer.ruleRecord);
  const v = verdictOf(card, rule, r.facts);
  // buys6: a stock is a BUY only by the stricter rule the pages show; a close not checked yet keeps the last word.
  if (kind !== "equity") return v.word;
  const shown = shownVerdict(v, { symbol, day: r.asOf, kind: answer.strict?.kind, closes: answer.bars.map((b) => b.close), spy: (answer.bench ?? []).map((b) => b.close) }, answer.strict?.days);
  return shown.code === NOT_CHECKED || (shown.wordDay && r.asOf && shown.wordDay < r.asOf) ? null : shown.word;
}

/**
 * The symbols whose verdict is BUY now and was NOT A BUY at the last look. A symbol seen for the first time never
 * alerts (it may have been BUY for weeks); a symbol with no reading now keeps its last one.
 */
export function buyFlips(before: FlipState["verdicts"], now: Record<string, "BUY" | "NOT A BUY" | null>): { flipped: string[]; next: FlipState["verdicts"] } {
  const next: FlipState["verdicts"] = {};
  const flipped: string[] = [];
  for (const [sym, v] of Object.entries(now)) {
    const was = before[sym];
    if (v == null) {
      if (was) next[sym] = was;
      continue;
    }
    next[sym] = v;
    if (v === "BUY" && was === "NOT A BUY") flipped.push(sym);
  }
  return { flipped: flipped.sort(), next };
}

export function readFlipState(raw: string | null): FlipState {
  try {
    const v = raw ? (JSON.parse(raw) as Partial<FlipState>) : null;
    const verdicts: FlipState["verdicts"] = {};
    for (const [k, x] of Object.entries(v?.verdicts ?? {})) if (x === "BUY" || x === "NOT A BUY") verdicts[k] = x;
    return { at: typeof v?.at === "number" ? v.at : 0, verdicts };
  } catch {
    return { at: 0, verdicts: {} };
  }
}

/**
 * tabs20 item 1 (learn5 hand-over): the notification's words. The internal states stay BUY / NOT A BUY; what the
 * notification says comes from rating-words.ts, so until the shown rule's own live record passes it reads "turned LEANS
 * UP" and "leans up, not a proven edge", never a plain BUY the badge on the page would not show.
 */
export function flipNotice(sym: string, /** tests1: "funds" for a fund, which keeps the older rule. */ board: Board = "stocks-indicator"): { title: string; body: string } {
  const w = ratingWords(board, "buy");
  return { title: `Pulse Desk: ${sym} turned ${w.word}`, body: `Its page's verdict changed from NOT A BUY to ${w.word}${w.note ? ` (${w.note})` : ""} on the newest closes. A reading, not advice.` };
}

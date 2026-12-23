// sig1 (2026-12-23): the reasons shown beside a BUY or SELL (screener-every.ts topReasons: "Uptrend …", "MACD above its
// signal", "RSI 55") are the indicator rule's own conditions. Each of the trend, MACD and RSI parts was tested alone on
// the next five sessions' direction (register 2026-12-06-indicator-direction-baselines) and showed no edge, so a reason
// list must not read as three independent buy reasons. This tags each such reason with its own result, read from the
// results file (never typed). Pure.
import { indicatorDirection } from "../indicator-direction-results.ts";

const PART_MODEL: ReadonlyArray<[RegExp, string]> = [
  [/^(uptrend|downtrend)\b/i, "sma200"],
  [/^macd\b/i, "macd"],
  [/^rsi\b/i, "rsi"],
];

/** The direction test's verdict for a reason's indicator part, in words, or null when the reason is not such a part. */
export function partVerdict(reason: string): "no edge" | "passed" | "void" | null {
  const hit = PART_MODEL.find(([re]) => re.test(reason.trim()));
  if (!hit) return null;
  const r = indicatorDirection as { status?: string; models?: Array<{ id: string; verdict?: string | null }> };
  if (r.status !== "scored") return null;
  const m = r.models?.find((x) => x.id === hit[1]);
  if (!m?.verdict) return null;
  return m.verdict === "PASS" ? "passed" : m.verdict === "VOID" ? "void" : "no edge";
}

/** A reason with its part's tested result beside it: "MACD above its signal (no edge alone)". */
export function tagReason(reason: string): string {
  const v = partVerdict(reason);
  const note = v === "no edge" ? "no edge alone" : v === "void" ? "test void" : null;
  if (!note) return reason;
  // "Uptrend (price above its 50- and 200-day averages)" -> "Uptrend (price above its 50- and 200-day averages; no edge alone)"
  return /\)$/.test(reason) ? `${reason.slice(0, -1)}; ${note})` : `${reason} (${note})`;
}

// ratings4 part b: a stock's ratings for the Claude and ChatGPT tools (get_stock), from the same stored rows the pages
// read and worded by the same rule (rating-evidence.ts): the Screener's row (the Signal card's rule; the Every stock row
// for a listing outside the $1B+ scan), the Undervalued list's row and the model rating as the page shows it. Before
// ratings4 get_stock said "everything Pulse Desk shows for one stock" and carried none of them. Store reads only.
import type { Sql } from "./db.ts";
import { REASON_WORDS, isBuyCode } from "./signals/asset-signal.ts";
import { ratingEvidence } from "./rating-evidence.ts";

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const day = (x: unknown) => (x == null ? null : String(x).slice(0, 10));

export type ToolRating = { rating: string; word: string; reason: string | null; session: string | null; evidence: string | null; source: string };

export async function ratingsFor(sql: Sql, symbol: string): Promise<ToolRating[]> {
  const out: ToolRating[] = [];
  const [row] = await sql<{ verdict: number | null; why: string | null; day: string; in_scan: boolean }>`select verdict, why, day::text as day, in_scan from screener_rows where symbol = ${symbol} and kind in ('stock', 'adr') order by day desc limit 1`;
  if (row) {
    const code = row.verdict == null ? null : Number(row.verdict);
    const buy = isBuyCode(code);
    const board = row.in_scan ? "stocks-indicator" : "stocks-wide";
    const ev = buy ? ratingEvidence(board, "buy", { strong: code === 2 }) : null;
    out.push({
      rating: row.in_scan ? "Signal card (indicator rule)" : "Every stock (indicator rule on any US listing)",
      word: code == null ? "no reading" : buy ? `${ev!.word}${code === 2 ? " (strong)" : ""}` : "NOT A BUY",
      reason: code == null ? (row.why ?? null) : buy ? null : (REASON_WORDS[code] ?? null),
      session: day(row.day), evidence: ev?.line ?? null, source: "the Screener's stored row for the session (screener_rows)",
    });
  }
  const [v] = await sql<{ not_buy: number; rank: number; tier: string; day: string; row: unknown }>`select not_buy, rank, tier, day::text as day, row from value_rows where symbol = ${symbol}`.catch(() => []);
  if (v) {
    const buy = Number(v.not_buy) === 0;
    const verdict = asJson<{ verdict?: { line?: string } } | null>(v.row)?.verdict?.line ?? null;
    out.push({ rating: "Undervalued", word: buy ? ratingEvidence("stocks-value", "buy").word : "NOT A BUY", reason: buy ? `ranked ${v.rank}, quality ${v.tier}` : verdict, session: day(v.day), evidence: buy ? ratingEvidence("stocks-value", "buy").line : null, source: "the Undervalued list's stored row (value_rows)" });
  }
  const [m] = await sql<{ value: unknown }>`select value from kv where key = 'learn1-ratings'`.catch(() => []);
  const mv = m ? asJson<{ day?: string; rows?: Record<string, [number, number, number, number | null]> }>(m.value) : null;
  const x = mv?.rows?.[symbol];
  if (x) {
    const shown = x[1];
    const word = shown === 0 ? "HOLD" : shown > 0 ? ratingEvidence("stocks-model", "buy").word : ratingEvidence("stocks-model", "sell").word;
    out.push({ rating: "Model rating", word, reason: shown === 0 ? "no reliable call: its history test did not pass, so every call is shown as HOLD" : null, session: mv?.day ?? null, evidence: shown === 0 ? null : ratingEvidence("stocks-model", shown > 0 ? "buy" : "sell").line, source: "the model's stored daily ratings (kv learn1-ratings), as the page shows them" });
  }
  return out;
}

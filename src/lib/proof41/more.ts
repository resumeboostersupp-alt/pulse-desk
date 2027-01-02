// proof41: where the rows of the open tests stand that neither mode=looks nor the calendar counts. Pure: names of row kinds and
// tables only. Nothing here may name a column that says how a case ended (more.server.test.ts holds the list of words).
import type { Counted } from "../algo21/counted.ts";

const slot = (id: string, kinds: string | readonly string[], unit = "sessions", where?: string): Counted => ({ id, needs: 0, unit, rows: { kinds: typeof kinds === "string" ? [kinds] : kinds, per: "slot", ...(where ? { where } : {}) } });
const row = (id: string, kinds: string | readonly string[], unit = "rows", where?: string): Counted => ({ id, needs: 0, unit, rows: { kinds: typeof kinds === "string" ? [kinds] : kinds, per: "row", ...(where ? { where } : {}) } });
const reason = (r: string) => `detail->>'reason' = '${r}' and detail->>'first' = 'true'`;

/** Rows of the general record (estimates), counted by the same counter as the calendar's. */
export const MORE_COUNTED: readonly Counted[] = [
  row("2026-12-02-cheap-growth-forward", ["cheap-growth-g", "cheap-growth-e", "cheap-growth-n"], "flagged stocks, three arms together"),
  row("2026-12-07-cheap-accel-forward", ["cheap-accel-acc", "cheap-accel-accp"], "flagged stocks, two arms together"),
  row("2026-12-02-options-unusual-forward", ["opt-call", "opt-put"], "flagged stocks, calls and puts"),
  row("2026-12-07-options-unusual-strikes-forward", "options-card-day", "card rows"), slot("2026-12-07-options-gex-range-forward", "options-card-day"),
  row("2026-12-02-gas-weekly-3day", "exam", "gas chances written", "subject = '2026-12-02-gas-weekly-3day'"), row("2026-12-02-mortgage-treasury-conditional", "exam", "mortgage chances written", "subject = '2026-12-02-mortgage-treasury-conditional'"),
  slot("2026-12-02-weather-forward-nbm", "weather-fwd", "days"), slot("2026-12-05-breakout-rules-forward", "breakout-day"), slot("2026-12-07-crypto-orderflow-forward", "coin-flow-hour", "hours"),
  row("2026-12-08-picks-bets-forward", "pick", "first picks, bets", "subject like 'bets:%' and detail->>'first' = 'true'"), slot("2026-12-08-picks-coins-forward", "pick", "days", "subject like 'coins:%'"),
  slot("2026-12-08-picks-movers-forward", "pick", "sessions", "subject like 'movers:%'"), slot("2026-12-08-picks-stocks-monthly-forward", "picks-list", "months"),
  ...(["divergence", "lock-in", "model-flag", "outside-view", "price-saving"] as const).map((r, i) => row(`2026-12-12-bestbets-${["divergence", "lockin", "model", "outside", "saving"][i]}-forward`, "best-bet", "first rows", reason(r))),
  ...["2026-12-12-sentiment3-expert-blend-forward", "2026-12-12-sentiment3-media-score-forward", "2026-12-13-sentiment3-analyst-trend-forward", "2026-12-13-sentiment3-disagreement-forward"].map((id) => slot(id, "sentiment3-day")),
  slot("2026-12-22-sentiment7-live-record", "sentiment7-live"), slot("2026-12-24-sig4-si-change-forward", "sig4-si-change", "half-monthly lists"), slot("2026-12-22-ratings6-lag-short-forward", "learn2-laggard-list", "monthly lists"),
  slot("2026-12-14-value1-value-score-forward", "value1-month", "monthly lists"), row("2026-12-13-datafound-j5-halts-descriptive", "halt", "halts"),
  slot("2026-12-27-buys1-strict-buy-forward", "buys1-strict-day"), slot("2026-12-28-buys8-strict-buy-stopped-forward", "buys1-strict-day"), slot("2026-12-28-buys13-steady-buy-forward", "buys13-steady-day"),
  slot("2026-12-28-buys7-ten-fastest-forward-60", "buys7-accel-list", "lists"), slot("2026-12-28-buys7-ten-fastest-forward-120", "buys7-accel-list", "lists"),
];

/** Rows kept in tables of their own. `unit`: what is counted once; `done`: that its answer is in, never which. */
export type Kept = { id: string; part?: string; unit: string; table: string; one: string; at: string; where?: string; done?: string };
const ANSWER = (t: string, id: string) => `exists (select 1 from bet_results a where a.venue = ${t}.venue and a.id = ${t}.${id})`;
const verdicts = (id: string, kind: string): Kept => ({ id, part: kind, unit: "BUYs", table: "bet_verdicts", one: "t.venue || '|' || t.id || '|' || t.side", at: "t.at", where: `t.kind = '${kind}'`, done: "t.graded_at is not null" });
export const MORE_KEPT: readonly Kept[] = [
  ...["crypto", "econ", "fed", "sports", "weather"].map((f): Kept => ({ id: `2026-12-08-bm-flags-${f}-forward`, unit: "flags", table: "bet_ref_flags", one: "t.venue || '|' || t.id", at: "t.at", where: `t.test_id = '2026-12-08-bm-flags-${f}-forward'`, done: ANSWER("t", "id") })),
  { id: "2026-12-08-late-favourite-drift-forward", unit: "bets with an early and a late price", table: "bet_late", one: "t.venue || '|' || t.id", at: "t.entry_at", done: "t.exit_at is not null" },
  ...["history", "cross", "fair"].map((k) => verdicts("2026-12-14-bets5-verdict-forward", k)), verdicts("2026-12-19-bets6-ladder-forward", "ladder"), verdicts("2026-12-20-bets8-history-v2-forward", "history-v2"), verdicts("2026-12-20-bets8-time-decay-forward", "decay"),
  { id: "2026-12-02-outside-forward", unit: "questions", table: "outside_marks", one: "t.venue || '|' || t.event_id", at: "t.at", done: ANSWER("t", "id") },
  { id: "2026-12-12-bet-outside-view-forward", unit: "questions", table: "bet_view_marks", one: "t.venue || '|' || t.event_id", at: "t.at", done: ANSWER("t", "outcome_id") },
  ...["2026-12-22-outside1-ladder-forward", "2026-12-22-outside3-disagreement"].map((id): Kept => ({ id, unit: "questions", table: "bet_ladder_marks", one: "t.venue || '|' || t.event_id", at: "t.at", done: ANSWER("t", "outcome_id") })),
  { id: "2026-12-30-kpm156-outside-view-v2-forward", unit: "questions", table: "outside_view2_marks", one: "t.venue || '|' || t.event_id", at: "t.at", done: ANSWER("t", "outcome_id") },
  { id: "2027-01-01-kpm196-outside-view-v3-forward", unit: "questions with a lean", table: "outside_view3_marks", one: "t.venue || '|' || t.event_id", at: "t.at", where: "t.lean_three is not null", done: ANSWER("t", "outcome_id") },
  ...["2026-12-23-bets14-stance-first-seen-forward", "2026-12-23-weak1-stance-fast-entry-forward", "2026-12-23-weak2-stance-maker-entry-forward"].map((id): Kept => ({ id, unit: "questions with a story", table: "bet_stance_paper", one: "t.venue || '|' || t.event_id", at: "t.written_at", where: `t.written_at >= '${id.slice(0, 10)}'`, done: "t.state = 'graded'" })),
  ...["S", "F"].map((arm): Kept => ({ id: "2026-12-14-smalldeals-forward", part: arm === "S" ? "strategic deals" : "plain financings", unit: "deals entered", table: "small_deal_entries", one: "t.accession", at: "t.first_seen", where: `t.arm = '${arm}' and t.status = 'entered'` })),
  { id: "2026-12-08-kalshi-dear-maker-tapes-forward", unit: "resting orders (not all are filled)", table: "maker_orders", one: "t.ticker || '|' || t.ny_day::text", at: "t.placed_at", done: "exists (select 1 from maker_markets m where m.ticker = t.ticker and m.tape_state = 'done')" },
  { id: "2026-12-07-congress-trades-forward", unit: "disclosed trades in a listed stock", table: "congress_trades", one: "t.doc_id || '|' || t.n::text", at: "t.filing_date", where: "t.ticker is not null and t.filing_date >= '2026-12-07'" },
  { id: "2026-12-12-dividend-portfolios-forward", unit: "monthly lists", table: "dividend_marks", one: "t.month", at: "t.day" },
  { id: "2026-12-12-dividend-safety-cut-forward", unit: "payers marked", table: "dividend_marks", one: "t.symbol", at: "t.day" },
];

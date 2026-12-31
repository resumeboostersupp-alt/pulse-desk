// ratings4 part b (owner 2026-12-22: "We need accurate buy ratings"): the ONE wording rule for a stock rating. Every
// surface that shows a buy or sell word for a stock takes the word AND its evidence line from here, so a rating whose
// record has not beaten its base rate after costs is never shown as BUY without saying so beside it.
//
// The word is rating-words.ts's (plain BUY only when the record passed). The evidence line says, in this order:
//   1. what the live record holds: how many graded calls (n), their hit rate against the base rate, and the date of the
//      newest grade, when the surface has read the record's tally; otherwise that no call is graded yet and when the
//      first grade is due (its first session with names plus the record's own horizon, in NYSE sessions);
//   2. what the same rule did on past dates beside any stock (learn8's stored run, 2026-12-21-learn8-rating-base-rates),
//      where learn8 measured it.
// No figure is typed here: the history comes from the stored run, a live tally from the caller's stored read, and the
// first sessions below are the records' own first sessions with names (read 2026-12-22 15:00Z from
// /api/collect?only=audit1&family=screener, inputs.records; the Best buys record writes its first after the 12-22
// close; the laggard list's first is 2027-01-04, as its record says). Pure: the pages, the tools and the tests run it.
import { learn8Bases } from "./learn/learn8-arms.ts";
import { cardTraded } from "./tests3/round3c.ts";
import { nextSession } from "./nyse-calendar.ts";
import { ratingWords, recordFor, type Board, type Call } from "./rating-words.ts";
import type { Verdict } from "./test-ledger.ts";

export type StockBoard = Extract<Board, `stocks-${string}`>;

type Clock = { first: string | null; horizon: number | null; kind: string; history: string | null };
/** tests1: the stricter stock rule's own record: its first session is the first with a likely-laggard list in force. */
const STRICT_CLOCK: Clock = { first: "2027-01-04", horizon: 20, kind: "buys1-strict-day", history: null };
/** The older rule's sell side, which keeps its own record and learn8's past figures. */
const OLDER_SELL_CLOCK: Clock = { first: "2026-12-21", horizon: 20, kind: "signals1-day", history: "Signal card" };
const NO_CLOCK: Clock = { first: null, horizon: null, kind: "", history: null };
/** Each stock record's first session with names and the horizon it is judged at (sessions), from the register entry of the rule the board shows. */
export const RECORD_CLOCK: Record<StockBoard, Clock> = {
  "stocks-indicator": STRICT_CLOCK,
  "stocks-wide": STRICT_CLOCK,
  "stocks-opps": STRICT_CLOCK,
  "stocks-best": STRICT_CLOCK,
  "stocks-model": { first: "2026-12-18", horizon: 20, kind: "learn1-wl-day", history: null },
  "stocks-value": { first: "2026-12-18", horizon: 63, kind: "value1-month", history: null },
  "stocks-laggard": { first: "2027-01-04", horizon: 120, kind: "learn2-laggard-list", history: "likely laggard" },
  "stocks-swing": { first: null, horizon: null, kind: "swing-setups-day", history: null },
};

/** A record's tally as a surface read it from the store (graded calls, their hit rate, the base rate, the newest grade's day). */
export type LiveTally = { graded: number; hit?: number | null; base?: number | null; asOf?: string | null };

export type Evidence = {
  /** The badge word (rating-words.ts): "BUY" only when proven, else "LEANS UP" / "LEANS DOWN". */
  word: string;
  /** "BUY" or "Leans up, not a proven edge". */
  phrase: string;
  proven: boolean;
  /** Graded live calls, or 0 when the surface has no tally or none is graded. */
  n: number;
  /** The newest grade's day, or null. */
  asOf: string | null;
  /** When the first grade is due (no graded call yet), or null. */
  due: string | null;
  /** The one line shown beside the word. */
  line: string;
};

const pc = (x: number) => `${(x * 100).toFixed(1)}%`;

/** The session `k` NYSE sessions after `day`. */
export function sessionsAfter(day: string, k: number): string {
  let d = day;
  for (let i = 0; i < k; i++) d = nextSession(d);
  return d;
}

/** The clock of a board's call: the older rule's for the Signal card's sell side, none where no test judges the call, else the board's. */
export const clockOf = (board: StockBoard, call: Call): Clock => (board === "stocks-indicator" && call === "sell" ? OLDER_SELL_CLOCK : recordFor(board, call) ? RECORD_CLOCK[board] : NO_CLOCK);

/** learn8's past record of the rule behind a board, beside any stock on the same dates; null where it measured none. */
export function historyClause(board: StockBoard, call: Call, strong = false, bases: Record<string, unknown> | null = learn8Bases as Record<string, unknown> | null): string | null {
  const name = clockOf(board, call).history;
  if (!name) return null;
  const rating = name === "likely laggard" ? name : `${name} ${call === "sell" ? "SELL" : strong ? "STRONG BUY" : "BUY"}`;
  const h = name === "likely laggard" ? 120 : 20;
  const x = ((bases?.ratings ?? []) as Array<{ rating: string; h: number; n: number; hit: number | null; base: number | null; gapT: number | null; from: string | null; to: string | null }>).find((r) => r.rating === rating && r.h === h);
  if (!x || !(x.n > 0) || x.hit == null || x.base == null) return null;
  const way = call === "sell" ? "trailed SPY" : "beat SPY";
  const clear = x.gapT != null && Math.abs(x.gapT) >= 2 && (x.hit > x.base);
  const scan = board === "stocks-wide" ? " on $1B+ stocks" : "";
  return `on past dates${scan} (${String(x.from).slice(0, 7)} to ${String(x.to).slice(0, 7)}, today's listings only) its calls ${way} after costs over ${h} sessions ${pc(x.hit)} of the time, any stock ${pc(x.base)}${clear ? " (a gap on past dates, overlapping windows; not a verdict)" : ": no edge shown"} (${name === "likely laggard" ? "not comparable with a rerun on today's list, which holds many bond funds" : cardTraded(rating, h) ?? "not run again"})`;
}

/**
 * The word and the evidence line for one stock rating. `live`: the record's tally if the surface read it; `today`: the
 * day the line is drawn (for "was due"); `verdict`: a judged verdict the surface read (overrides the ledger's).
 */
export function ratingEvidence(board: StockBoard, call: Call, opts: { live?: LiveTally | null; strong?: boolean; passingRule?: boolean; verdict?: Verdict | null; today?: string } = {}): Evidence {
  const today = opts.today ?? new Date().toISOString().slice(0, 10);
  const w = ratingWords(board, call, { passingRule: opts.passingRule, verdict: opts.verdict });
  const clock = clockOf(board, call);
  const n = opts.live?.graded ?? 0;
  const asOf = n > 0 ? (opts.live?.asOf ?? null) : null;
  const due = n > 0 || !clock.first || !clock.horizon ? null : sessionsAfter(clock.first, clock.horizon);
  let live: string;
  if (w.proven) live = w.why;
  else if (n > 0) {
    const vs = opts.live?.hit != null && opts.live?.base != null ? `: ${pc(opts.live.hit)} went its way after costs, any stock ${pc(opts.live.base)}` : "";
    live = `live record n = ${n.toLocaleString("en-US")} graded${asOf ? ` to ${asOf}` : ""}${vs}; not judged yet`;
  } else if (due) {
    const past = today > due;
    live = `no live call graded yet (n = 0); the first grade ${past ? "was" : "is"} due ${due} (${clock.horizon} sessions after ${clock.first})`;
  } else live = "no live call graded yet (n = 0)";
  const hist = w.proven ? null : historyClause(board, call, opts.strong === true);
  const lead = w.proven ? w.phrase : `${w.phrase}`;
  return { word: w.word, phrase: w.phrase, proven: w.proven, n, asOf, due, line: `${lead}: ${live}${hist ? `; ${hist}` : ""}.` };
}

/**
 * ratings4 A2: the Undervalued list's BUY is the top fifth of its order, and the order puts every stock whose quality
 * passes before every other (register 2026-12-14-value1-value-score-forward, ORDER). While fewer stocks pass quality than
 * a fifth of the list, every passing stock not read Sell is a BUY whatever its value score, so the count follows how many
 * companies' filings have been read. The sentence the list shows beside its count then; empty otherwise.
 */
export function valueCoverageClause(passes: number, ranked: number): string {
  const top = Math.ceil(ranked / 5);
  if (!(ranked > 0) || passes >= top) return "";
  return `Only ${passes.toLocaleString("en-US")} stocks pass quality, fewer than the top fifth's ${top.toLocaleString("en-US")} places, so every one of them not read Sell is in it whatever its value score: the BUY count rises as more companies' filings are read, not because more stocks got cheaper.`;
}

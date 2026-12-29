// learn5 item 1 (owner 2026-12-20: "continue upgrading our buy and sell ratings for maximum accuracy"): the report card.
// One row per BUY or SELL rating the site shows, each from ITS OWN graded forward record only (never a history test,
// never a fit or a calibration period): how many were graded, how often the rating was right, the mean return after
// costs against the rating's own benchmark (SPY for stocks, the price paid for bets) with its t, and, for a rating that
// shows a chance, the chance shown against the share that came true, in bands. A rating under its registered minimum
// says "too few graded yet" with the count and no figure. Descriptive: no verdict is written here, and no register
// entry, pass bar or grader changes. The job (report-card.server.ts) reads the stores; this file is pure.
import { hitHidden, NO_HIT_WORDS } from "../algo14/no-hit.ts";
import { neweyWestT } from "../signals/forward.ts";
import { ratingWords } from "../rating-words.ts";

export const CARD_KEY = "learn5-report-card";
export const CARD_VERSION = 2;

export type Group = "Stocks" | "Futures, FX and crypto" | "Bets";
export type Side = "buy" | "sell";

/** A board's rating and the record that grades it. `min` is the registered minimum before any figure is shown. */
export type CardDef = {
  id: string;
  group: Group;
  name: string;
  side: Side;
  registerId: string;
  horizon: string;
  benchmark: string;
  /** What a "hit" means for this rating. */
  hitMeans: string;
  min: { sessions: number; names: number; unit: string };
  /** Newey-West lag across graded sessions (the overlap of the windows), or "clustered" (bets: by close day). */
  lag: number | "clustered";
  /** Whether the rating shows a chance (then the card carries calibration bands). */
  showsChance: boolean;
  /** Described only: the record has no benchmark or no costs, so the figures are a description, never a test. */
  describedOnly?: string;
};

const STOCK_MIN = { sessions: 40, names: 500, unit: "sessions" };

/**
 * bets9 item 3: every kind of BUY the Kalshi and Polymarket boards write to bet_verdicts, per exchange, each on its own
 * forward record: the bets5 kinds (history, cross, fair; 2026-12-14-bets5-verdict-forward), the bets6 ladder pairs
 * (2026-12-19-bets6-ladder-forward). Every bets record's own minimum is the bets5 bar: 100 graded and 20 close days.
 * No row for the bets8 v2 history record (2026-12-20-bets8-history-v2-forward): it writes only where the bets7 v2
 * backtest passed an hours band, and that backtest, judged once on 2026-12-21, passed none, so it never collects. No row
 * for the time-decay record either: its register entry shows it on no page (and its grid passed no cell).
 */
export const BET_KINDS = ["history", "ladder", "cross", "fair"] as const;
export type BetKind = (typeof BET_KINDS)[number];
/** Pairs (two legs bought together) are graded on the dollar they pay back; single sides on the side's price. */
export const BET_PAIR_KINDS: ReadonlySet<string> = new Set(["cross", "ladder"]);
const BET_RECORD: Record<BetKind, { registerId: string; what: string }> = {
  history: { registerId: "2026-12-14-bets5-verdict-forward", what: "history at this price" },
  ladder: { registerId: "2026-12-19-bets6-ladder-forward", what: "ladder pair (two rungs that contradict each other)" },
  cross: { registerId: "2026-12-14-bets5-verdict-forward", what: "cross-exchange gap" },
  fair: { registerId: "2026-12-14-bets5-verdict-forward", what: "outside fair value" },
};
function betCard(venue: "kalshi" | "polymarket", kind: BetKind): CardDef {
  const pair = BET_PAIR_KINDS.has(kind);
  return {
    id: `bets-${venue}-${kind}`, group: "Bets",
    // buys6 (owner 2026-12-28): history at this price is never shown as a BUY; its record keeps being written and graded.
    name: kind === "history" ? `${venue === "kalshi" ? "Kalshi" : "Polymarket"}, history at this price: kept for the record, not shown as a BUY` : `${venue === "kalshi" ? "Kalshi" : "Polymarket"} BUY YES / BUY NO: ${BET_RECORD[kind].what}`,
    side: "buy", registerId: BET_RECORD[kind].registerId, horizon: "until the market settles", benchmark: pair ? "the dollar a pair pays back" : "the price paid (its implied chance)",
    hitMeans: pair ? "the pair paid back more than it cost" : "the side bought won",
    min: { sessions: 20, names: 100, unit: "close days" }, lag: "clustered", showsChance: !pair,
  };
}
export const CARDS: readonly CardDef[] = [
  { id: "stocks-indicator-buy", group: "Stocks", name: "Signal card BUY (indicator rule, $1B+ stocks)", side: "buy", registerId: "2026-12-14-signals1-indicator-rule-forward", horizon: "20 sessions", benchmark: "SPY", hitMeans: "beat SPY after a 0.2% round trip (0.5% under $5)", min: STOCK_MIN, lag: 19, showsChance: false },
  { id: "stocks-indicator-sell", group: "Stocks", name: "Signal card SELL (indicator rule, $1B+ stocks)", side: "sell", registerId: "2026-12-14-signals1-indicator-rule-forward", horizon: "20 sessions", benchmark: "SPY", hitMeans: "trailed SPY after costs (the record's own sign)", min: STOCK_MIN, lag: 19, showsChance: false },
  { id: "stocks-wide-buy", group: "Stocks", name: "Every stock BUY (indicator rule, any US listing, $1M+ a day)", side: "buy", registerId: "2026-12-20-screener2-wide-indicator-forward", horizon: "20 sessions", benchmark: "SPY", hitMeans: "beat SPY after a 0.5% round trip (1% under $5)", min: STOCK_MIN, lag: 19, showsChance: false },
  { id: "stocks-model-buy", group: "Stocks", name: "Model rating BUY / STRONG BUY (winners and losers model)", side: "buy", registerId: "2026-12-14-learn1-wl-model-forward", horizon: "20 sessions", benchmark: "SPY", hitMeans: "beat SPY after a 0.5% round trip (1% under $5)", min: STOCK_MIN, lag: 19, showsChance: true },
  { id: "stocks-model-sell", group: "Stocks", name: "Model rating SELL / STRONG SELL (winners and losers model)", side: "sell", registerId: "2026-12-14-learn1-wl-model-forward", horizon: "20 sessions", benchmark: "SPY", hitMeans: "trailed SPY by more than costs", min: STOCK_MIN, lag: 19, showsChance: true },
  { id: "stocks-laggard-sell", group: "Stocks", name: "Likely laggard (SELL-side warning, monthly list)", side: "sell", registerId: "2026-12-20-learn2-laggard-forward", horizon: "120 sessions", benchmark: "SPY", hitMeans: "trailed SPY by more than its own cost", min: { sessions: 12, names: 0, unit: "monthly lists" }, lag: 5, showsChance: false },
  { id: "stocks-swing", group: "Stocks", name: "Swing setups (five families)", side: "buy", registerId: "2026-12-08-swing-setups-forward", horizon: "each setup's own window", benchmark: "SPY", hitMeans: "the trade beat SPY over its window", min: { sessions: 150, names: 150, unit: "graded trades" }, lag: 1, showsChance: false },
  { id: "stocks-opps", group: "Stocks", name: "Screener opportunities (BUY with 2+ agreeing readings)", side: "buy", registerId: "2026-12-20-screener3-opportunities-forward", horizon: "20 sessions", benchmark: "SPY", hitMeans: "beat SPY after costs", min: { sessions: 40, names: 300, unit: "sessions" }, lag: 19, showsChance: false },
  { id: "stocks-best", group: "Stocks", name: "Best buys (the Screener's daily top 10)", side: "buy", registerId: "2026-12-21-screener4-best-buys-forward", horizon: "20 sessions", benchmark: "SPY", hitMeans: "beat SPY after costs", min: { sessions: 40, names: 0, unit: "sessions" }, lag: 19, showsChance: false },
  { id: "stocks-formula", group: "Stocks", name: "Best-buy formula (top 10 of the Best buys pool by the combined score; tested forward, not yet proven)", side: "buy", registerId: "2026-12-20-learn5-best-buy-formula", horizon: "20 sessions", benchmark: "SPY", hitMeans: "beat SPY after costs", min: { sessions: 40, names: 0, unit: "sessions" }, lag: 19, showsChance: false },
  { id: "stocks-value", group: "Stocks", name: "Undervalued (the value score's top fifth)", side: "buy", registerId: "2026-12-14-value1-value-score-forward", horizon: "63 sessions", benchmark: "SPY", hitMeans: "the monthly cohort beat SPY after a 0.4% round trip", min: { sessions: 12, names: 300, unit: "monthly cohorts" }, lag: 2, showsChance: false },
  { id: "assets-futures-buy", group: "Futures, FX and crypto", name: "Futures BUY (indicator rule)", side: "buy", registerId: "2026-12-14-signals1-indicator-rule-forward", horizon: "20 archived bars", benchmark: "none registered", hitMeans: "the price rose", min: STOCK_MIN, lag: 19, showsChance: false, describedOnly: "Described only in its register entry: no benchmark and no costs, so these figures are never a test." },
  { id: "assets-fx-buy", group: "Futures, FX and crypto", name: "FX BUY (indicator rule)", side: "buy", registerId: "2026-12-14-signals1-indicator-rule-forward", horizon: "20 archived bars", benchmark: "none registered", hitMeans: "the price rose", min: STOCK_MIN, lag: 19, showsChance: false, describedOnly: "Described only in its register entry: no benchmark and no costs, so these figures are never a test." },
  { id: "assets-crypto-buy", group: "Futures, FX and crypto", name: "Crypto BUY (indicator rule)", side: "buy", registerId: "2026-12-14-signals1-indicator-rule-forward", horizon: "20 archived bars", benchmark: "none registered", hitMeans: "the price rose", min: STOCK_MIN, lag: 19, showsChance: false, describedOnly: "Described only in its register entry: no benchmark and no costs, so these figures are never a test." },
  ...(["kalshi", "polymarket"] as const).flatMap((venue) => BET_KINDS.map((kind): CardDef => betCard(venue, kind))),
];

/** One graded session (or list, cohort, close day): the value of each graded name IN THE RATING'S FAVOUR after costs. */
export type Graded = { day: string; xs: number[]; hits?: number; n?: number; mean?: number | null; /** The record keeps no per-name outcome, so no hit rate. */ noHit?: boolean };
/** A record that keeps its own figures (the Best buys card): taken as they are. */
export type Preset = { sessions: number; names: number; hitRate: number | null; mean: number | null; t: number | null };
/** A shown chance and whether it came true. */
export type ChancePair = [chance: number, cameTrue: 0 | 1];
export type Band = { from: number; to: number; n: number; shown: number; realised: number };

export type CardRow = {
  id: string; group: Group; name: string; side: Side; registerId: string; horizon: string; benchmark: string; hitMeans: string;
  /** Graded sessions (lists, cohorts, close days) and graded names. */
  sessions: number; names: number;
  firstDay: string | null; lastDay: string | null;
  tooFew: boolean;
  hitRate: number | null; mean: number | null; t: number | null;
  /** Bets: the average price paid, the chance it implied (before fees). */
  implied: number | null;
  calibration: Band[] | null;
  describedOnly: string | null;
  /** The record's own judgement once written (kv), else "running". */
  verdict: string;
  /** bets9 item 2 (bets rows): what is not graded yet, from bet_verdicts: written in all, still open, closed and waiting for a result (a pair: either leg's). */
  pending?: BetPending | null;
  /** learn6 item 4 (the best-buy formula's row): sessions written so far, and why today's was not written (null when it was). */
  written?: FormulaWritten | null;
  /** When the figures were read (the job's run). */
  asOf: string;
  line: string;
};

const mean = (xs: readonly number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** Calibration in bands of the shown chance (tenths; bands with no names left out). */
export function bandsOf(pairs: readonly ChancePair[], edges: readonly number[] = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0000001]): Band[] {
  const out: Band[] = [];
  for (let b = 0; b + 1 < edges.length; b++) {
    const inB = pairs.filter(([p]) => p >= edges[b] && p < edges[b + 1]);
    if (!inB.length) continue;
    out.push({ from: edges[b], to: Math.min(1, edges[b + 1]), n: inB.length, shown: mean(inB.map((x) => x[0]))!, realised: mean(inB.map((x) => x[1]))! });
  }
  return out;
}

/** A clustered t (clusters: the day each value belongs to), as bet-verdict.ts clustered. */
export function clusteredT(rows: ReadonlyArray<{ cluster: string; x: number }>): number | null {
  const n = rows.length;
  if (n < 2) return null;
  const m = rows.reduce((a, r) => a + r.x, 0) / n;
  const g = new Map<string, number>();
  for (const r of rows) g.set(r.cluster, (g.get(r.cluster) ?? 0) + (r.x - m));
  if (g.size < 2) return null;
  let s = 0;
  for (const v of g.values()) s += v * v;
  const se = Math.sqrt((g.size / (g.size - 1)) * s) / n;
  return se > 0 ? m / se : null;
}

const pct = (x: number, d = 1) => `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(d)}%`;
const cents = (x: number) => `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(1)}¢`;

/** The row in words. */
export type BetPending = { written: number; open: number; waiting: number };
/** The not-yet-graded part of a bets row in words: "412 written: 400 still open, 12 closed and waiting for a result." */
export function pendingWords(p: BetPending | null | undefined): string {
  if (!p) return "";
  if (!p.written) return " None written yet: no market has shown this kind of BUY.";
  const n = (x: number) => x.toLocaleString("en-US");
  return ` ${n(p.written)} written: ${n(p.open)} still open, ${n(p.waiting)} closed and waiting for a result.`;
}

/** learn6 item 4: what the formula's forward record has written, and why the latest session was not. */
export type FormulaWritten = { sessions: number; firstDay: string | null; why: string | null };
/** " 0 sessions written: no likely-laggard list stored yet (...)." / " 12 sessions written since 2027-01-04." */
export function writtenWords(w: FormulaWritten | null | undefined): string {
  if (!w) return "";
  const n = `${w.sessions.toLocaleString("en-US")} session${w.sessions === 1 ? "" : "s"} written`;
  if (w.why) return ` ${n}${w.firstDay ? ` since ${w.firstDay}` : ""}; the latest was not: ${w.why}.`;
  return ` ${n}${w.firstDay ? ` since ${w.firstDay}` : ""}.`;
}

/** tests1: a bets row whose test is open shows its counts alone, no hit rate and no average. */
export const betOpen = (r: { group: string; verdict: string | null | undefined }): boolean => r.group === "Bets" && (r.verdict == null || r.verdict === "running");
export const BET_OPEN_WORDS = "no result is shown until it is judged";

export function lineOf(r: Omit<CardRow, "line">): string {
  const unit = CARDS.find((c) => c.id === r.id)?.min.unit ?? "sessions";
  if (r.tooFew) return `Too few graded yet: ${r.sessions.toLocaleString("en-US")} ${unit}${r.names ? `, ${r.names.toLocaleString("en-US")} names` : ""} graded.${pendingWords(r.pending)}${writtenWords(r.written)}`;
  const bets = r.group === "Bets";
  const parts = [`${r.sessions.toLocaleString("en-US")} ${unit}, ${r.names.toLocaleString("en-US")} graded`];
  if (hitHidden(r.registerId, r.verdict)) parts.push(NO_HIT_WORDS);
  if (betOpen(r)) parts.push(BET_OPEN_WORDS);
  if (r.hitRate != null) parts.push(`right ${Math.round(r.hitRate * 100)}%${r.implied != null ? ` vs ${Math.round(r.implied * 100)}% its prices implied` : ""}`);
  if (r.mean != null) parts.push(bets ? `${cents(r.mean)} a share after fees` : `${pct(r.mean, 2)} vs ${r.benchmark} after costs`);
  if (r.t != null) parts.push(`t ${r.t.toFixed(1)}`);
  return `${parts.join(", ")}${r.describedOnly ? " (described only)" : ""}.`;
}

/**
 * One rating's row from its graded record. Sessions with no graded name are not counted. The mean is the mean over
 * sessions of each session's mean (the registered statistic of every stock record); bets: the mean over graded rows
 * with a t clustered by close day. Under the registered minimum (sessions OR names): too few, no figure.
 */
export function rowOf(def: CardDef, graded: readonly Graded[], asOf: string, extra: { chances?: readonly ChancePair[]; implied?: number | null; verdict?: string | null; preset?: Preset | null; pending?: BetPending | null; written?: FormulaWritten | null } = {}): CardRow {
  const live = graded.filter((g) => (g.n ?? g.xs.length) > 0);
  const p = extra.preset ?? null;
  const names = p ? p.names : live.reduce((s, g) => s + (g.n ?? g.xs.length), 0);
  const hits = p ? Math.round((p.hitRate ?? 0) * p.names) : live.reduce((s, g) => s + (g.hits ?? g.xs.filter((x) => x > 0).length), 0);
  const sessions = p ? p.sessions : live.length;
  const tooFew = sessions < def.min.sessions || names < def.min.names;
  const shut = tooFew || betOpen({ group: def.group, verdict: extra.verdict });
  let m: number | null = null;
  let t: number | null = null;
  if (p) {
    m = p.mean;
    t = p.t;
  } else if (def.lag === "clustered") {
    const rows = live.flatMap((g) => g.xs.map((x) => ({ cluster: g.day, x })));
    m = mean(rows.map((r) => r.x));
    t = clusteredT(rows);
  } else {
    const per = live.map((g) => g.mean ?? mean(g.xs)).filter((x): x is number => x != null && Number.isFinite(x));
    m = mean(per);
    t = neweyWestT(per, def.lag);
  }
  const days = live.map((g) => g.day).sort();
  const base = {
    id: def.id, group: def.group, name: def.name, side: def.side, registerId: def.registerId, horizon: def.horizon, benchmark: def.benchmark, hitMeans: def.hitMeans,
    sessions, names, firstDay: days[0] ?? null, lastDay: days.at(-1) ?? null, tooFew,
    hitRate: shut || !names || hitHidden(def.registerId, extra.verdict) || (p && p.hitRate == null) || (!p && live.some((g) => g.noHit)) ? null : hits / names, mean: shut ? null : m, t: shut ? null : t,
    implied: shut ? null : extra.implied ?? null,
    calibration: def.showsChance && !shut && extra.chances?.length ? bandsOf(extra.chances) : null,
    describedOnly: def.describedOnly ?? null, verdict: extra.verdict ?? "running", asOf,
    ...(extra.pending !== undefined ? { pending: extra.pending } : {}),
    ...(extra.written !== undefined ? { written: extra.written } : {}),
  };
  return { ...base, line: lineOf(base) };
}

export type ReportCard = { version: number; at: string; rows: CardRow[]; notes: string[] };

/** Which asset group a Signal-card archive id belongs to (coins -USD, FX =X, futures =F); null for anything else. */
export function assetGroupOf(id: string): "futures" | "fx" | "crypto" | null {
  const s = id.toUpperCase();
  if (s.endsWith("=F")) return "futures";
  if (s.endsWith("=X")) return "fx";
  if (/-USD[TC]?$/.test(s) || s.endsWith("-USD")) return "crypto";
  return null;
}

/**
 * bets9 item 3: what the Kalshi or Polymarket boards call a bets row's BUYs, from the same helper the boards' badges use
 * (rating-words.ts) and this row's own record: plain BUY YES / BUY NO only once that record passed, else "Leans YES /
 * Leans NO, not a proven edge". History BUYs on the bets5 rule are shown as NO BET since bets7 (only a v2 band can show
 * one), and a pair says so. Pure.
 */
export function betBoardWords(r: Pick<CardRow, "id" | "verdict">): string {
  const m = /^bets-(kalshi|polymarket)-(.+)$/.exec(r.id);
  if (!m) return "";
  const venue = m[1] as "kalshi" | "polymarket";
  const kind = m[2];
  const known = ["passed", "did not pass", "too few to tell", "void"] as const;
  const verdict = (known as readonly string[]).includes(r.verdict) ? (r.verdict as (typeof known)[number]) : "running";
  // tests1: the words the badge itself reads (the whole entry's verdict); this row's own verdict is said beside them.
  const yes = ratingWords(venue, "yes", { kind });
  const no = ratingWords(venue, "no", { kind });
  const said = yes.proven ? `${yes.word} / ${no.word}` : `${yes.word} / ${no.word} · ${yes.note}`;
  if (kind === "history") return "On the boards: NO BET since 2026-12-20. The record keeps grading what the rule would have called.";
  return `On the boards: ${said}${yes.proven ? "" : ` (${verdict === "running" ? "its record is still running" : `its record: ${verdict}`})`}.`;
}

// Today's board, the alert list and the forward-test scoreboard: the pure parts. Nothing here reads a network, a
// database or the clock; board.server.ts reads the stores and calls these.
//
// WHICH SIGNALS ARE ON THE BOARD. A signal is a fixed rule that names things today (stocks, futures, coins, exchange
// contracts). It is on the board only while BOTH hold:
//   1. the ledger (test-ledger.ts, reading the generated results files) says its registered test passed: the whole
//      test "passed", or "passed in part" with this signal's part among the parts that passed;
//   2. it has not been dropped: its forward record has not failed or been voided, the ledger's verdict on its forward
//      register entry is not a fail or void, and no later register entry names it in a fault it found.
// The verdicts are read every time from the ledger; nothing below says whether a test passed. The definitions only
// say which part of which registered test a signal is, and where its daily list is kept.
import { verdictState, type Outcome, type RegisterEntry, type Verdict } from "./test-ledger.ts";
import { signedFixed } from "./signed-text.ts";

export const BOARD_LINE = "Only signals that passed a test. A pass on history is not a promise.";
export const UNTESTED = "Untested — shown as context, not used in any score.";
export const MISSING = "–";

/** Where a signal's list of the day is read from (board.server.ts). */
export type SignalSource = "options-top-fifth" | "kalshi-dear" | "breakout" | "cheap-arm" | "rule-sweep" | "earnings-record";

export type SignalDef = {
  id: string;
  /** Plain words naming the signal. */
  name: string;
  /** What kind of thing its list names. */
  lists: string;
  registerId: string;
  /** The ledger's label for the part this signal is; null when the whole test must have passed. */
  part: string | null;
  source: SignalSource;
  /** Source argument: the breakout rule and class, or the cheap-stock arm. */
  arg?: { rule?: string; kind?: "equity" | "crypto" | "futures"; arm?: "A" | "B" };
  /** The register entry that grades it forward, when there is one. */
  forwardRegisterId: string | null;
  /**
   * Whether that forward record judges THIS signal, so its fail or void drops the signal. False when the record is
   * only the nearest one kept (it tests something wider or a different question).
   */
  forwardDecides: boolean;
  /** How the forward record relates to the signal, in a few words. */
  forwardNote: string;
};

/**
 * The signals that may appear. Every one is a part of a registered test that names things on a given day; tests that
 * pass but name nothing (a range method, a forecast correction, a way of removing a bookmaker's margin) are not
 * signals and stay where they are on the site.
 */
export const SIGNALS: readonly SignalDef[] = [
  {
    id: "options-calls-top-fifth",
    name: "Heaviest call buying (top fifth by call share)",
    lists: "US stocks",
    registerId: "2026-12-05-options-lean-history",
    part: "Leans calls most (top fifth), next 20 sessions",
    source: "options-top-fifth",
    forwardRegisterId: "2026-12-06-sentiment-agreement-forward",
    forwardDecides: false,
    forwardNote: "The sentiment test writes this top fifth down after each close from 2026-12-07 and grades it 20 sessions later against every listed stock the same day.",
  },
  {
    id: "kalshi-maker-dear",
    name: "Kalshi contracts priced 91-99¢ (the maker's side)",
    lists: "Kalshi contracts",
    registerId: "2026-12-06-h9-maker-taker-split",
    part: "Maker buying at 91-99¢",
    source: "kalshi-dear",
    forwardRegisterId: "2026-12-06-paper-market-making",
    forwardDecides: false,
    forwardNote: "The nearest forward record is the paper market maker, which rests at every price, not only 91-99¢; it is not the same rule.",
  },
  {
    id: "breakout-htf-stocks",
    name: "High tight flag (stocks)",
    lists: "Stocks and funds on the board",
    registerId: "2026-12-05-breakout-rules-history",
    part: "stocks: highTightFlag",
    source: "breakout",
    arg: { rule: "highTightFlag", kind: "equity" },
    forwardRegisterId: "2026-12-05-breakout-rules-forward",
    forwardDecides: true,
    forwardNote: "The breakout forward test grades every rule 60 sessions after each session from 2026-12-07.",
  },
  {
    id: "breakout-trend-futures",
    name: "Trend template (futures)",
    lists: "Futures on the board",
    registerId: "2026-12-05-breakout-rules-history",
    part: "futures: trendTemplate",
    source: "breakout",
    arg: { rule: "trendTemplate", kind: "futures" },
    forwardRegisterId: "2026-12-05-breakout-rules-forward",
    forwardDecides: true,
    forwardNote: "The breakout forward test grades every rule 60 bars after each session from 2026-12-07.",
  },
  {
    id: "cheap-arm-a",
    name: "Under $10: breakout on heavy volume",
    lists: "US stocks from $1 to under $10",
    registerId: "2026-12-02-cheap-stock-jump",
    part: "A on history",
    source: "cheap-arm",
    arg: { arm: "A" },
    forwardRegisterId: "2026-12-02-cheap-stock-jump",
    forwardDecides: true,
    forwardNote: "Its own forward record, which the register calls the final word: each flag is graded 20 sessions later against every cheap stock that day.",
  },
  {
    id: "cheap-arm-b",
    name: "Under $10: strongest 20-session run",
    lists: "US stocks from $1 to under $10",
    registerId: "2026-12-02-cheap-stock-jump",
    part: "B on history",
    source: "cheap-arm",
    arg: { arm: "B" },
    forwardRegisterId: "2026-12-02-cheap-stock-jump",
    forwardDecides: true,
    forwardNote: "Its own forward record, which the register calls the final word: each flag is graded 20 sessions later against every cheap stock that day.",
  },
  {
    id: "rule-sweep-buy",
    name: "Monthly buy rules that passed the rule sweep",
    lists: "US stocks worth $1 billion or more",
    registerId: "2026-12-02-rule-sweep",
    part: null,
    source: "rule-sweep",
    forwardRegisterId: null,
    forwardDecides: false,
    forwardNote: "No forward verdict is registered for these rules; the record below is each month's flags graded the next month against the average stock, kept for reading only.",
  },
  {
    id: "earnings-record",
    name: "Beat analysts' forecast in each of the last three reports",
    lists: "Companies reporting in the next 14 days whose page has been opened",
    registerId: "2026-12-02-earnings-beat",
    part: null,
    source: "earnings-record",
    forwardRegisterId: null,
    forwardDecides: false,
    forwardNote: "No forward verdict is registered; each chance is stored when a company's page is opened and graded when its result appears.",
  },
];

// ------------------------------------------------------------------ forward records


/** A forward record's state in the scoreboard's words. */
export type ForwardWord = "running" | "passed" | "failed" | "void" | "too few to tell" | "not started";

const FAIL_WORDS = /^(no edge|fail|fails|failed|did not pass|not better|nothing found|loses|not worth holding)$/i;
const PASS_WORDS = /^(pass|passes|passed|holds|holds forward|usable|better than the market|worth holding)$/i;
const VOID_WORDS = /^(void|withdrawn)$/i;
const TOO_FEW_WORDS = /^(too few|too few to tell)$/i;

/** A store's status word as the scoreboard's word. Anything not a decision (collecting, filling in, waiting) is running. */
export function forwardWord(raw: unknown): ForwardWord {
  const w = typeof raw === "string" ? raw.trim() : "";
  if (!w) return "running";
  if (FAIL_WORDS.test(w)) return "failed";
  if (PASS_WORDS.test(w)) return "passed";
  if (VOID_WORDS.test(w)) return "void";
  if (TOO_FEW_WORDS.test(w)) return "too few to tell";
  return "running";
}

/** The ledger's verdict on a forward register entry as the scoreboard's word. */
export function ledgerForwardWord(v: Verdict | null | undefined): ForwardWord {
  if (!v) return "running";
  if (v === "not yet run") return "not started";
  const s = verdictState(v);
  return s === "pass" || s === "part" ? "passed" : s === "fail" ? "failed" : s === "void" ? "void" : s === "too few" ? "too few to tell" : "running";
}

/** What a forward record has so far. Null counts mean the store keeps no such count (shown as "–"). */
export type ForwardRecord = {
  registerId: string | null;
  status: ForwardWord;
  /** Things written down so far, in `unit`. */
  firings: number | null;
  graded: number | null;
  unit: string | null;
  /** Share of graded firings that met the test's own measure of a hit. */
  hitRate: number | null;
  /** The same measure for the test's matched baseline, where the test defines one. */
  baseRate: number | null;
  /** What a hit and the baseline are, in a few words. */
  measure: string | null;
  note: string | null;
};

export const emptyForward = (registerId: string | null, status: ForwardWord = "running", note: string | null = null): ForwardRecord => ({ registerId, status, firings: null, graded: null, unit: null, hitRate: null, baseRate: null, measure: null, note });

// ------------------------------------------------------------------ qualify and drop

export type VerdictRead = Pick<Outcome, "registerId" | "verdict" | "said" | "parts">;

/** Whether the ledger's verdict says this signal's test (or its part) passed. */
export function passedOn(def: Pick<SignalDef, "part">, v: VerdictRead | null | undefined): boolean {
  if (!v) return false;
  if (v.verdict === "passed") return true;
  if (def.part == null) return false;
  return v.verdict === "passed in part" && (v.parts?.passed ?? []).includes(def.part);
}

/** Why a signal that passed comes off the board, or null when it stays. */
export function dropReason(def: Pick<SignalDef, "registerId" | "forwardRegisterId">, forward: ForwardRecord | null, forwardVerdict: VerdictRead | null, register: readonly RegisterEntry[]): string | null {
  if (forward?.status === "failed") return "Its forward record failed its registered test.";
  if (forward?.status === "void") return "Its forward record was voided by its own registered check.";
  const s = forwardVerdict ? verdictState(forwardVerdict.verdict) : null;
  if (s === "fail") return `The ledger's verdict on its forward test (${forwardVerdict!.registerId}) is: ${forwardVerdict!.verdict}.`;
  if (s === "void") return `The ledger's verdict on its forward test (${forwardVerdict!.registerId}) is: ${forwardVerdict!.verdict}.`;
  const ids = [def.registerId, def.forwardRegisterId].filter((x): x is string => typeof x === "string");
  const faulted = register.find((e) => typeof e.faultFound === "string" && ids.some((id) => (e.faultFound as string).includes(id)));
  if (faulted) return `A later register entry (${faulted.id}) found a fault in it.`;
  return null;
}

export type Qualified = { def: SignalDef; verdict: VerdictRead; forward: ForwardRecord };
export type Dropped = { def: SignalDef; verdict: VerdictRead; why: string };

/**
 * Sorts the signals into those on the board, those dropped after passing, and those whose test has not passed.
 * `verdicts` is keyed by register id; `forwards` by signal id.
 */
export function qualify(defs: readonly SignalDef[], verdicts: Readonly<Record<string, VerdictRead>>, forwards: Readonly<Record<string, ForwardRecord | null>>, register: readonly RegisterEntry[]): { on: Qualified[]; dropped: Dropped[]; notPassed: Array<{ def: SignalDef; verdict: VerdictRead | null }> } {
  const on: Qualified[] = [];
  const dropped: Dropped[] = [];
  const notPassed: Array<{ def: SignalDef; verdict: VerdictRead | null }> = [];
  for (const def of defs) {
    const v = verdicts[def.registerId] ?? null;
    if (!passedOn(def, v)) {
      notPassed.push({ def, verdict: v });
      continue;
    }
    const fwd = forwards[def.id] ?? null;
    const fv = def.forwardDecides && def.forwardRegisterId && def.forwardRegisterId !== def.registerId ? (verdicts[def.forwardRegisterId] ?? null) : null;
    const why = dropReason(def, def.forwardDecides ? fwd : null, fv, register);
    if (why) dropped.push({ def, verdict: v!, why });
    else on.push({ def, verdict: v!, forward: fwd ?? emptyForward(def.forwardRegisterId) });
  }
  return { on, dropped, notPassed };
}

// ------------------------------------------------------------------ the options top fifth

export type FifthRow = { symbol: string; calls: number; puts: number; share: number; pct: number };

/** OCC writes class shares without the dash (BRKB); the site's lists write BRK-B. */
export const occSymbol = (s: string) => s.replace(/-/g, "");

/**
 * The top fifth by call share, exactly as register 2026-12-05-options-lean-history ranks a session: listed stocks with
 * at least `minContracts` contracts, ranked by calls / (calls + puts), ties taking their average rank, percentile =
 * (rank - 0.5) / n, top fifth at or above `top`. Highest share first. Also returns how many were ranked.
 */
export function topFifth(v: Record<string, unknown> | null | undefined, listed: readonly string[], minContracts = 100, top = 0.8): { ranked: number; rows: FifthRow[] } {
  if (!v) return { ranked: 0, rows: [] };
  const rows: Array<{ symbol: string; calls: number; puts: number; share: number }> = [];
  for (const symbol of new Set(listed.map((s) => s.toUpperCase()))) {
    const cell = v[occSymbol(symbol)];
    if (!Array.isArray(cell) || cell.length !== 2) continue;
    const [calls, puts] = cell as unknown[];
    if (typeof calls !== "number" || typeof puts !== "number" || !Number.isFinite(calls) || !Number.isFinite(puts) || calls < 0 || puts < 0) continue;
    if (calls + puts < minContracts) continue;
    rows.push({ symbol, calls, puts, share: calls / (calls + puts) });
  }
  rows.sort((a, b) => a.share - b.share || a.symbol.localeCompare(b.symbol));
  const n = rows.length;
  const out: FifthRow[] = [];
  for (let i = 0; i < n; ) {
    let j = i;
    while (j + 1 < n && rows[j + 1].share === rows[i].share) j++;
    const pct = ((i + 1 + (j + 1)) / 2 - 0.5) / n;
    if (pct >= top) for (let k = i; k <= j; k++) out.push({ ...rows[k], pct });
    i = j + 1;
  }
  return { ranked: n, rows: out.sort((a, b) => b.share - a.share || a.symbol.localeCompare(b.symbol)) };
}

// ------------------------------------------------------------------ alerts

export type AlertKind = "board" | "move" | "sentiment" | "squeeze-watch" | "momentum-confirmed" | "after-hours-mover" | "shortage-level" | "buy-flip";

/** The kinds a browser notifies about unless switched off; the two squeeze kinds, the after-hours mover and the shortage level are off until switched on (owner 2026-12-06). */
export const ALERT_KINDS_ON_BY_DEFAULT: readonly AlertKind[] = ["board", "move", "sentiment"];
export const ALERT_KIND_WORDS: Record<AlertKind, string> = {
  board: "On today's board",
  move: "Big day move",
  sentiment: "Options and media flip",
  "squeeze-watch": "Squeeze watch (early warning)",
  "momentum-confirmed": "Momentum confirmed (squeeze watch)",
  "after-hours-mover": "After-hours mover (2.5x usual move or more)",
  "shortage-level": "Commodity supply crosses Tight (Potential shortages; untested)",
  "buy-flip": "A starred stock turns BUY (worked out in this browser)",
};

/** Whether a kind alerts, given the browser's switched-on extras and switched-off defaults. */
export function kindOn(kind: AlertKind, on: ReadonlySet<string>, off: ReadonlySet<string> = new Set()): boolean {
  return ALERT_KINDS_ON_BY_DEFAULT.includes(kind) ? !off.has(kind) : on.has(kind);
}

export type AlertEvent = {
  /** Stable for the day, so a browser shows each event once. */
  id: string;
  day: string;
  kind: AlertKind;
  symbol: string;
  title: string;
  body: string;
  signalId?: string;
};

export type BoardFiring = { signalId: string; signalName: string; items: Array<{ symbol: string; name?: string | null; watchable: boolean }> };
export type DayMove = { symbol: string; name?: string | null; ret1: number };
export type SentimentLists = { day: string; bullish: string[]; bearish: string[] };

/** A day move of at least this size, up or down, is an alert. */
export const BIG_MOVE = 0.1;

const pctText = (x: number) => `${signedFixed(x * 100, 1)}%`;

/** One event per symbol a board signal named today. Only things a watchlist can hold (stocks, futures, coins) alert. */
export function boardEvents(day: string, firings: readonly BoardFiring[]): AlertEvent[] {
  const out: AlertEvent[] = [];
  for (const f of firings) {
    for (const it of f.items) {
      if (!it.watchable) continue;
      const symbol = it.symbol.toUpperCase();
      out.push({ id: `${day}|board|${f.signalId}|${symbol}`, day, kind: "board", symbol, signalId: f.signalId, title: `${symbol} is on today's board`, body: `${f.signalName}. A signal that passed a test named it; a pass is not a promise.` });
    }
  }
  return out;
}

/** One event per symbol that moved at least BIG_MOVE in a day. */
export function moveEvents(day: string, moves: readonly DayMove[], threshold = BIG_MOVE): AlertEvent[] {
  const out: AlertEvent[] = [];
  for (const m of moves) {
    if (typeof m.ret1 !== "number" || !Number.isFinite(m.ret1) || Math.abs(m.ret1) < threshold) continue;
    const symbol = m.symbol.toUpperCase();
    out.push({ id: `${day}|move|${symbol}`, day, kind: "move", symbol, title: `${symbol} ${m.ret1 >= 0 ? "rose" : "fell"} ${pctText(m.ret1)} in a day`, body: `${m.name ? `${m.name}. ` : ""}A move of ${Math.round(threshold * 100)}% or more on the last stored session.` });
  }
  return out;
}

/**
 * Options-and-media flips: a stock in today's "factors agree bullish" list that was in the earlier stored day's
 * "factors agree bearish" list, or the other way round. The agreement label itself is untested context.
 */
export function sentimentEvents(today: SentimentLists | null, before: SentimentLists | null): AlertEvent[] {
  if (!today || !before || today.day === before.day) return [];
  const out: AlertEvent[] = [];
  const wasBear = new Set(before.bearish.map((s) => s.toUpperCase()));
  const wasBull = new Set(before.bullish.map((s) => s.toUpperCase()));
  for (const s of today.bullish.map((x) => x.toUpperCase())) if (wasBear.has(s)) out.push({ id: `${today.day}|sentiment|${s}`, day: today.day, kind: "sentiment", symbol: s, title: `${s}: options and media now agree bullish`, body: `On ${before.day} they agreed bearish. ${UNTESTED}` });
  for (const s of today.bearish.map((x) => x.toUpperCase())) if (wasBull.has(s)) out.push({ id: `${today.day}|sentiment|${s}`, day: today.day, kind: "sentiment", symbol: s, title: `${s}: options and media now agree bearish`, body: `On ${before.day} they agreed bullish. ${UNTESTED}` });
  return out;
}

/** Every event once, board events first, then moves, then flips; the list is capped. */
export function mergeEvents(groups: ReadonlyArray<readonly AlertEvent[]>, cap = 400): AlertEvent[] {
  const seen = new Set<string>();
  const out: AlertEvent[] = [];
  for (const g of groups) for (const e of g) if (!seen.has(e.id)) { seen.add(e.id); out.push(e); }
  return out.slice(0, cap);
}

/** The events with watched symbols first, keeping each group's order. */
export function watchedFirst(events: readonly AlertEvent[], watched: Iterable<string>): AlertEvent[] {
  const w = new Set([...watched].map((s) => s.toUpperCase()));
  return [...events.filter((e) => w.has(e.symbol)), ...events.filter((e) => !w.has(e.symbol))];
}

/** The events a browser should show now: watched symbols, not shown before. */
export function toNotify(events: readonly AlertEvent[], watched: Iterable<string>, shown: ReadonlySet<string>): AlertEvent[] {
  const w = new Set([...watched].map((s) => s.toUpperCase()));
  return events.filter((e) => w.has(e.symbol) && !shown.has(e.id));
}

// ------------------------------------------------------------------ the forward-test scoreboard

export type ScoreRow = {
  registerId: string;
  name: string;
  registered: string | null;
  firings: number | null;
  graded: number | null;
  unit: string | null;
  hitRate: number | null;
  baseRate: number | null;
  measure: string | null;
  /** The sample the register says it is judged at, quoted from its pass rule. */
  bar: string | null;
  /** The last date the register gives for judging it. */
  deadline: string | null;
  daysLeft: number | null;
  status: ForwardWord;
  note: string | null;
};

/** Whether a register entry is a forward test: the ledger calls it a running forward record, or its id says so. */
export const isForwardEntry = (id: string, verdict: Verdict | null | undefined): boolean => verdict === "running" || /-forward(?:-|$)/.test(id);

const ISO = /\b(20\d\d-\d\d-\d\d)\b/g;

/** The latest date in the entry's pass rule (or its test) after the day it was registered; null when there is none. */
export function deadlineOf(entry: RegisterEntry): string | null {
  const reg = typeof entry.registered === "string" ? entry.registered : "";
  const text = [entry.passRule, entry.test].filter((x) => typeof x === "string").join(" ");
  const dates = [...text.matchAll(ISO)].map((m) => m[1]).filter((d) => d > reg);
  return dates.length ? dates.sort().at(-1)! : null;
}

const BAR = /\b(?:at\s+least|there\s+are|until|reaches|reach|when|has|have|at)\s+(?:at\s+least\s+|the\s+first\s+)?(\d[\d,]*)\s+((?:[a-z][a-z-]*\s+){0,3}?[a-z][a-z-]*?)(?=\s+(?:over|in|or|with|have|has|are|is|and|from|per|dated|spread|of|whichever)\b|\s*[,.;:()]|$)/gi;
const NOT_A_NOUN = /^(have|has|are|is|were|was|of)\b|standard error|percent|times\b|cents?\b|days? (before|after)/i;

/** The first count the pass rule names as its sample bar ("300 settled fills"), or null. */
export function barOf(entry: RegisterEntry): string | null {
  const text = typeof entry.passRule === "string" ? entry.passRule : "";
  for (const m of text.matchAll(BAR)) if (!NOT_A_NOUN.test(m[2])) return `${m[1]} ${m[2]}`.replace(/\s+/g, " ").trim();
  return null;
}

/** Whole days from `today` to `deadline` (both YYYY-MM-DD); negative once it has passed. */
export function daysLeft(today: string, deadline: string | null): number | null {
  if (!deadline) return null;
  const a = Date.parse(`${today}T00:00:00Z`);
  const b = Date.parse(`${deadline}T00:00:00Z`);
  return Number.isFinite(a) && Number.isFinite(b) ? Math.round((b - a) / 86400_000) : null;
}

/**
 * One row per registered forward test, oldest registered first. `verdicts` comes from the ledger; `counts` from each
 * test's own store (any field it lacks shows "–"). `alsoForward` adds entries the board grades forward although
 * their ids do not say so (a history test whose register gives it a forward record).
 */
export function scoreRows(entries: readonly RegisterEntry[], verdicts: Readonly<Record<string, Pick<VerdictRead, "verdict"> & { name?: string | null }>>, counts: Readonly<Record<string, Partial<ForwardRecord>>>, today: string, alsoForward: readonly string[] = []): ScoreRow[] {
  const extra = new Set(alsoForward);
  const rows: ScoreRow[] = [];
  for (const e of entries) {
    const v = verdicts[e.id];
    if (!isForwardEntry(e.id, v?.verdict) && !extra.has(e.id)) continue;
    const c = counts[e.id] ?? {};
    const deadline = deadlineOf(e);
    const fromLedger = extra.has(e.id) && !isForwardEntry(e.id, v?.verdict) ? "running" : ledgerForwardWord(v?.verdict);
    // A decision in the store beats "running" from the ledger; a decided ledger verdict beats a store still collecting.
    const status: ForwardWord = c.status && c.status !== "running" ? c.status : fromLedger;
    const claim = typeof e.claim === "string" ? e.claim : "";
    rows.push({
      registerId: e.id,
      name: (v?.name && v.name.trim()) || firstWords(claim),
      registered: typeof e.registered === "string" ? e.registered : null,
      firings: num(c.firings),
      graded: num(c.graded),
      unit: c.unit ?? null,
      hitRate: num(c.hitRate),
      baseRate: num(c.baseRate),
      measure: c.measure ?? null,
      bar: barOf(e),
      deadline,
      daysLeft: daysLeft(today, deadline),
      status,
      note: c.note ?? null,
    });
  }
  return rows.sort((a, b) => (a.registered ?? "").localeCompare(b.registered ?? "") || a.registerId.localeCompare(b.registerId));
}

const num = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) ? x : null);

/** The claim's opening words, for a test the ledger gives no short name. */
export function firstWords(claim: string, max = 90): string {
  const s = claim.replace(/\s+/g, " ").trim();
  if (!s) return MISSING;
  const first = s.match(/^(.+?[.?!])(?:\s|$)/)?.[1] ?? s;
  return first.length > max ? `${first.slice(0, max - 1).replace(/\s+\S*$/, "")}…` : first;
}

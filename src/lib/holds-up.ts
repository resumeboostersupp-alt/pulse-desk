// "What holds up" (nextlevel bets 1 and 12, owner 2026-12-14: "Yes to anything that adds capabilities to the
// platform"): the Proof page's first view, a 3-line strip at the top of Today, and the retirement rule.
//
// Source of truth: research/models-6-9-summary.md, its five-point "What holds up" list. Each entry below is one claim of
// that list, in plain words that name a SIZE, a RANGE or a CALIBRATION, never a direction or a return (a test reads
// every claim for direction and return words). Nothing here types a figure or a verdict: the passed result is the test
// ledger's own words (test-ledger.ts verdictFor), the live record is the leaderboard row or the estimates kind the
// Track record already reads (call-scorecard.server.ts), and the correction word is the whole-register correction's
// (m6-register-fdr-results.ts), or "correction not yet computed" where that file has no readable p.
//
// THE RULE: a claim is listed as holding up only when (1) its registered test's ledger verdict is passed or passed in
// part and (2) a live forward record is kept for it. A claim that passed with no live record is listed apart ("passed
// on history, no live record yet"). A live record that fell below its baseline reads "live record below backtest". A
// claim whose test no longer reads passed (a later verdict, a withdrawal) drops out by itself.
//
// THE RETIREMENT RULE (bet 12): a site signal (signals/registry.ts) whose decisive verdict is "no edge" (its registered
// test failed, or its edge-ledger row found no edge after costs) is RETIRED: it is not shown as a lean (no firing list
// on the Signals strip), it moves to a "Retired" fold with its test link, and Proof lists it with the pages it was on.
// Untested readings are not retired: they keep their untested badge (owner decision "Rank all, label honestly").
//
// Pure: no server, no clock, no bundler imports, so node tests check it against the register and the ledger.
import { testedOn } from "./sig24/tested-on.ts";
import { SIGNALS_REGISTRY, signalVerdict, type SiteSignal } from "./signals/registry.ts";
import type { EdgeLedger } from "./edge-ledger.ts";
import type { VerdictState } from "./test-ledger.ts";

export type HoldsGroup = "size" | "price";
/** Where a claim's live record is kept: a leaderboard row (leaderboard.ts CATALOGUE id), an estimates kind, or (tests1) a
 *  register entry of its own whose rows sit inside another record, read only on its day. */
export type LiveSource = { board: string } | { kind: string; what: string } | { test: string; what: string; judged: string };

export type HoldsUpEntry = {
  id: string;
  group: HoldsGroup;
  /** Which point of the five-point list in research/models-6-9-summary.md. */
  point: 1 | 2 | 3 | 4;
  claim: string;
  registerId: string;
  live: LiveSource | null;
  /** A plain caveat with no figure (figures come only from stored results). */
  caveat: string | null;
};

export const HOLDS_UP: readonly HoldsUpEntry[] = [
  { id: "conformal-stock", group: "size", point: 1, claim: "How far a US stock is likely to move over the next 5 and 20 sessions: an 80-in-100 range either side", registerId: "2026-12-12-m5-conformal-stocks-history", live: { board: "conformal-stock" }, caveat: "Scored on today's listings only (companies that later failed are missing)." },
  { id: "conformal-asset", group: "size", point: 1, claim: "How far a fund, coin, currency or future is likely to move over the next 5 and 20 bars: an 80-in-100 range either side", registerId: "2026-12-12-m5-conformal-assets-history", live: { board: "conformal-asset" }, caveat: null },
  { id: "xasset-range", group: "size", point: 1, claim: "Weekly and monthly ranges for funds, coins and currencies", registerId: "2026-12-02-range-calibration", live: { board: "xasset-range" }, caveat: "Passed for some classes only; the parts are on its test." },
  { id: "stock-fund-range", group: "size", point: 1, claim: "The repaired weekly range for stock funds", registerId: "2026-12-02-stock-fund-range-repair", live: { board: "stock-fund-range" }, caveat: "Passed for foreign stock funds only; US stock funds did not." },
  { id: "price-12m", group: "size", point: 1, claim: "A 12-month price range for each stock (the range, not its middle as a target)", registerId: "2026-12-02-price-target-12m", live: { board: "price-12m" }, caveat: "Held far less often for ranges set just before the last financial crash (models6 audit)." },
  { id: "vol-panel", group: "size", point: 1, claim: "The expected size of a stock's next move, either way", registerId: "2026-12-13-m5-vol-panel-history", live: { board: "vol-panel" }, caveat: "Its gain comes mostly from daily high-low ranges and earnings dates." },
  { id: "regime", group: "size", point: 1, claim: "Ranges that widen by themselves when markets are stressed", registerId: "2026-12-13-m5-regime-history", live: { board: "regime" }, caveat: "Few stressed days in the years tested." },
  { id: "explosive4", group: "size", point: 2, claim: "The chance of a 25% move either way within 10 sessions: how big, not which way", registerId: "2026-12-08-explosive4-stocks-history", live: { board: "explosive4" }, caveat: `${testedOn("big-move").short} Much of its skill is plain volatility, and part rests on earnings dates whose known-since time history cannot check (models9).` },
  { id: "catalyst-size", group: "size", point: 3, claim: "How big a stock's move on an earnings report is likely to be", registerId: "2026-12-07-catalyst-size-history", live: { board: "catalyst-size" }, caveat: null },
  { id: "catalysts4-events", group: "size", point: 3, claim: "Earnings reports come before 25% two-session moves, either way, more often than ordinary days", registerId: "2026-12-13-catalysts4-event-study", live: { kind: "c4-explode", what: "the 'explode next' record of stocks with a report due" }, caveat: "Size, not direction." },
  { id: "earnings-week-ranges", group: "size", point: 3, claim: "Weekly stock ranges break more often in earnings weeks", registerId: "2026-12-07-catalyst-range-coverage", live: null, caveat: "The widening it tried did not repair the range." },
  { id: "bb-squeeze-size", group: "size", point: 1, claim: "After a Bollinger squeeze, moves are bigger than for stocks equally quiet today", registerId: "2026-12-14-bb-squeeze-expansion-history", live: null, caveat: "Against the stock's own calm; not larger in plain size." },
  { id: "weather-correction", group: "price", point: 4, claim: "The per-station correction of the weather forecast, against the uncorrected forecast", registerId: "2026-12-02-weather-bias-correction", live: { test: "2026-12-14-weather-correction-cli-forward", what: "the corrected against the uncorrected chance", judged: "2027-04-07" }, caveat: "That past test read an older source of station readings, which the site no longer uses; the live test reads the current one. Still worse than the exchange's own price, on history and live: the price is shown first." },
  { id: "devig", group: "price", point: 4, claim: "Taking a bookmaker's margin out of the odds by the power method", registerId: "2026-12-02-devig-method", live: null, caveat: "A very small gain, not in every league. On NFL games, which have two sides, it did not pass." },
];

/** Words that make a claim about direction or return; a "holds up" claim may use none of them (holds-up.test.ts). */
export const DIRECTION_WORDS = /\b(buy|sell|rises?|rising|falls?|goes up|go up|beats? the market|outperform\w*|returns?|profit\w*|gain(s|ed)? money|winners?|edge|upside|downside|bullish|bearish|higher|lower)\b/i;

// ------------------------------------------------------------------ inputs (handed in by holds-up.server.ts)

export type LedgerRead = { verdict: string; said: string | null; parts?: { passed: string[]; not: Array<{ verdict: string; items: string[] }> } | null };
/** `kept`: a step writes this row's forward record (leaderboard.ts: a forward id AND an estimates kind or a kept record). */
export type BoardLite = { id: string; forward: string | null; forwardN: number; skill: string | null; status: string; kinds?: string[]; kept: boolean };

/** Whether a leaderboard row's forward record is actually written by a step (not only registered). */
export const keptRecord = (c: { forward: string | null; kinds: readonly string[]; fwd?: object }): boolean => !!c.forward && (c.kinds.length > 0 || !!c.fwd);
export type KindLite = { kind: string; scored: number; closed: number; waiting: number; lastGraded: string | null; stateWords: string };
export type FdrLite = { m: number; judged: number; passes: number; expectedByChance: number; bhSurvivors: ReadonlyArray<{ registerId: string; label: string }>; perEntry: ReadonlyArray<{ registerId: string; word: string }> };
export type CalibLite = { kind: string; n: number; line: string };

export type HoldsUpInputs = {
  ledger: Record<string, LedgerRead>;
  /** null when the Track record's scorecard could not be read just now. */
  board: readonly BoardLite[] | null;
  kinds: readonly KindLite[] | null;
  fdr: FdrLite;
  /** The exchanges' own price record (Track record's "crowd" table), context only; null when unread. */
  crowd: CalibLite | null;
  retired: readonly RetiredSignal[];
  /** The Under $10 arms' same-volatility test (models7), for the direction line. */
  survivorCheck: { registerId: string; read: LedgerRead | null } | null;
};

// ------------------------------------------------------------------ the view

export const NO_CORRECTION = "correction not yet computed";
export const BELOW = "live record below backtest";

export type LiveLine = { state: "holding" | "too few" | "none yet" | "below" | "unread"; text: string; n: number | null; lastGraded: string | null };
export type HoldsUpLine = HoldsUpEntry & { verdict: string; result: string; correction: string; live: LiveSource | null; record: LiveLine };
export type HoldsUpView = {
  size: HoldsUpLine[];
  price: HoldsUpLine[];
  /** Passed on history, but no live record is kept for it yet: not listed as holding up. */
  noLive: HoldsUpLine[];
  /** Listed in HOLDS_UP but its test no longer reads passed: dropped, named so nothing vanishes silently. */
  dropped: Array<{ id: string; claim: string; registerId: string; verdict: string }>;
  direction: string;
  crowd: CalibLite | null;
  retired: readonly RetiredSignal[];
  notes: string[];
};

const passedWord = (v: string | undefined) => v === "passed" || v === "passed in part";

/** The whole-register correction's word for one register id; "no readable p" or absent reads "correction not yet computed". */
export function correctionWord(fdr: Pick<FdrLite, "perEntry">, registerId: string): string {
  const w = fdr.perEntry.find((e) => e.registerId === registerId)?.word;
  return !w || w === "no readable p" ? NO_CORRECTION : w;
}

/**
 * The passed result in the ledger's own words, without the correction sentence withRegisterCorrection appends (the
 * correction word is shown on its own) and cut at a sentence end near `max` characters.
 */
export function resultWords(said: string | null, max = 420): string {
  if (!said) return "Its results file says no more than the verdict.";
  let s = said.replace(/\s*Its results file gives no one-sided p,[\s\S]*$/, "").replace(/\s*Adjusted for (the whole register|every idea)[\s\S]*$/, "").trim();
  if (!s) return "Its results file says no more than the verdict.";
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  const end = cut.lastIndexOf(". ");
  return end > 80 ? cut.slice(0, end + 1) : `${cut.replace(/\s+\S*$/, "")}…`;
}

const fmtN = (n: number) => n.toLocaleString("en-US");

/** The live record of one claim, from the leaderboard row or the estimates kind. */
export function liveLine(src: LiveSource, board: readonly BoardLite[] | null, kinds: readonly KindLite[] | null, ledger: Record<string, LedgerRead> = {}): LiveLine {
  if ("board" in src) {
    if (!board) return { state: "unread", text: "The live record could not be read just now.", n: null, lastGraded: null };
    const row = board.find((b) => b.id === src.board);
    if (!row || !row.kept) return { state: "none yet", text: "No live record is kept for it yet.", n: null, lastGraded: null };
    const last = (row.kinds ?? []).map((k) => kinds?.find((x) => x.kind === k)?.lastGraded ?? null).filter((x): x is string => !!x).sort().pop() ?? null;
    const lastWords = last ? `, last graded ${last.slice(0, 10)}` : "";
    if (row.status === "below its baseline") return { state: "below", text: `Live: ${fmtN(row.forwardN)} graded${row.skill ? `, ${row.skill}` : ""}${lastWords}: ${BELOW}.`, n: row.forwardN, lastGraded: last };
    if (row.status === "holding") return { state: "holding", text: `Live: ${fmtN(row.forwardN)} graded${row.skill ? `, ${row.skill}` : ""}${lastWords}: holding so far.`, n: row.forwardN, lastGraded: last };
    if (row.forwardN > 0) return { state: "too few", text: `Live: ${fmtN(row.forwardN)} graded${lastWords}; too few to read against the backtest yet (record ${row.forward}).`, n: row.forwardN, lastGraded: last };
    return { state: "none yet", text: `Live record ${row.forward} is being written; nothing graded yet.`, n: 0, lastGraded: null };
  }
  if ("test" in src) {
    const v = ledger[src.test]?.verdict;
    if (!v) return { state: "unread", text: "The live record could not be read just now.", n: null, lastGraded: null };
    if (v === "running" || v === "not yet run") return { state: "none yet", text: `Live: its own test (${src.test}) is judged once on ${src.judged}; nothing is said before then.`, n: null, lastGraded: null };
    return { state: v === "passed" ? "holding" : v === "did not pass" ? "below" : "too few", text: `Live: its own test (${src.test}), ${src.what}: ${v}.`, n: null, lastGraded: null };
  }
  if (!kinds) return { state: "unread", text: "The live record could not be read just now.", n: null, lastGraded: null };
  const k = kinds.find((x) => x.kind === src.kind);
  if (!k) return { state: "none yet", text: `Live: ${src.what} has nothing written yet.`, n: 0, lastGraded: null };
  const graded = k.closed;
  return graded > 0
    ? { state: "too few", text: `Live: ${src.what}, ${fmtN(graded)} graded${k.lastGraded ? `, last graded ${k.lastGraded.slice(0, 10)}` : ""} (${k.stateWords}); not compared with the backtest on this page yet.`, n: graded, lastGraded: k.lastGraded }
    : { state: "none yet", text: `Live: ${src.what}, ${fmtN(k.waiting)} waiting, nothing graded yet.`, n: 0, lastGraded: null };
}

/** The one survivor of the correction so far: the Under $10 lists' extra 30% rises. */
const BIGGER_SWINGS = "2026-12-02-cheap-stock-jump";
/** The one line for direction and return: nothing holds up, in the correction file's own counts. */
export function directionLine(fdr: FdrLite, survivorCheck: HoldsUpInputs["survivorCheck"]): string {
  const surv = fdr.bhSurvivors, swings = surv.filter((s) => s.registerId === BIGGER_SWINGS), others = [...new Set(surv.filter((s) => s.registerId !== BIGGER_SWINGS).map((s) => s.registerId))];
  // kpm180: a survivor that is not the bigger-swings result may be a gain after costs, so nothing is said over its head.
  const head = `${others.length ? "" : "Nothing holds up for direction or return. "}Of ${fmtN(fdr.judged)} registered tests judged, ${fmtN(fdr.passes)} passed at least in part, where about ${Math.round(fdr.expectedByChance)} would by chance alone; ${surv.length} ${surv.length === 1 ? "survives" : "survive"} the whole-register correction across ${fmtN(fdr.m)} tested parts.`;
  const more = others.length ? ` ${others.join("; ")}: what ${others.length === 1 ? "it" : "each"} showed stands on its own test.` : "";
  if (!swings.length) return `${head}${more}`;
  const parts = survivorCheck?.read?.parts;
  const check = survivorCheck
    ? parts
      ? ` Against stocks of the same recent volatility (${survivorCheck.registerId}): ${parts.passed.length ? `passed: ${parts.passed.join("; ")}` : "nothing passed"}${parts.not.length ? `; ${parts.not.map((p) => `${p.verdict}: ${p.items.join("; ")}`).join("; ")}` : ""}.`
      : survivorCheck.read
        ? ` Against stocks of the same recent volatility (${survivorCheck.registerId}): ${survivorCheck.read.verdict}.`
        : ` Its same-volatility test (${survivorCheck.registerId}) could not be read just now.`
    : "";
  const which = swings.map((s) => `${s.registerId}, list ${s.label}`).join("; ");
  return `${head} ${others.length ? `One of them (${which})` : `The one that survives (${which})`} is a bigger-swings result, not a direction call: its flags also fell 30% more often.${check}${more} No direction or return claim ${others.length ? "about a stock" : "on this site"} is shown as holding up until a survivor-free, same-volatility, after-cost test passes.`;
}

export function holdsUpView(inp: HoldsUpInputs, entries: readonly HoldsUpEntry[] = HOLDS_UP): HoldsUpView {
  const notes: string[] = [];
  if (!inp.board || !inp.kinds) notes.push("The Track record's live records could not be read just now; the backtest results below are unaffected.");
  const out: HoldsUpView = { size: [], price: [], noLive: [], dropped: [], direction: directionLine(inp.fdr, inp.survivorCheck), crowd: inp.crowd, retired: inp.retired, notes };
  for (const e of entries) {
    const read = inp.ledger[e.registerId];
    if (!read || !passedWord(read.verdict)) {
      out.dropped.push({ id: e.id, claim: e.claim, registerId: e.registerId, verdict: read?.verdict ?? "could not be read" });
      continue;
    }
    const record = e.live ? liveLine(e.live, inp.board, inp.kinds, inp.ledger) : { state: "none yet" as const, text: "No live record is kept for it yet.", n: null, lastGraded: null };
    const line: HoldsUpLine = { ...e, verdict: read.verdict, result: resultWords(read.said), correction: correctionWord(inp.fdr, e.registerId), record };
    // A board row whose forward record is not kept (forward null) counts as no live record.
    const noRecord = !e.live || (record.state === "none yet" && "board" in e.live && /No live record/.test(record.text));
    if (noRecord) out.noLive.push(line);
    else out[e.group].push(line);
  }
  return out;
}

/** Today's strip: at most three lines, the plain answer first. */
export function stripLines(v: HoldsUpView): string[] {
  const shown = [...v.size, ...v.price];
  const below = shown.filter((l) => l.record.state === "below");
  const holding = shown.filter((l) => l.record.state === "holding");
  const first = `${shown.length} of the site's readings hold up when tested, all about how big moves are, how wide ranges are, or fair prices, never which way${below.length ? `; ${below.length} ${below.length === 1 ? "has a" : "have a"} ${BELOW}` : ""}.`;
  const second = holding.length
    ? `Holding live so far: ${holding.slice(0, 3).map((l) => l.claim.split(":")[0].toLowerCase()).join("; ")}${holding.length > 3 ? `; and ${holding.length - 3} more` : ""}.`
    : `None has enough live grades yet to read against its backtest; ${shown.filter((l) => (l.record.n ?? 0) > 0).length} ${shown.filter((l) => (l.record.n ?? 0) > 0).length === 1 ? "is" : "are"} grading.`;
  const third = `Direction: nothing holds up${v.retired.length ? `; ${v.retired.length} signal${v.retired.length === 1 ? "" : "s"} that failed ${v.retired.length === 1 ? "its test is" : "their tests are"} retired from leans` : ""}.`;
  return [first, second, third];
}

// ------------------------------------------------------------------ the retirement rule (bet 12)

export type RetiredSignal = { id: string; name: string; testId: string; why: string; tabs: readonly string[]; from: "edge ledger" | "registered test" };

/** Every registry signal whose decisive verdict is "no edge": retired from leans. */
export function retiredSignals(ledger: Pick<EdgeLedger, "rows">, testState: (registerId: string) => { state: VerdictState; word: string } | null, registry: readonly SiteSignal[] = SIGNALS_REGISTRY): RetiredSignal[] {
  const out: RetiredSignal[] = [];
  for (const s of registry) {
    const v = signalVerdict(s, ledger, testState);
    if (!isRetired(v.verdict)) continue;
    const row = v.from === "edge ledger" && s.edgeRowId ? ledger.rows.find((r) => r.id === s.edgeRowId) ?? null : null;
    out.push({ id: s.id, name: s.name, testId: row?.registerIds[0] ?? s.registerIds[0], why: v.line, tabs: s.tabs, from: v.from });
  }
  return out;
}

/** The one place the rule is decided: a reading whose verdict is "no edge" is retired from lean wording. */
export const isRetired = (verdict: string): boolean => verdict === "no edge";

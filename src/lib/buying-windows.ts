// Buying windows: the pure parts. Nothing here reads a network, a database or the clock; buying-windows.server.ts
// reads the stores and calls these, and the page calls the formatting helpers.
//
// WHAT A WINDOW IS. A signal that passed a registered test names an instrument on some session. From that session a
// window is open for as long as the signal's own test held positions (its horizon), and it closes early when:
//   - the price has run past the zone (it has already moved a long way from where the test would have bought),
//   - the price falls below the zone, for signals that are breakouts (the breakout has failed),
//   - the signal stops naming it for longer than its grace (for signals that are re-worked every session), or
//   - the signal's test no longer passes on the ledger (a later verdict, a failed or voided forward record).
// The ZONE is a description, not a tested level: the anchor close (the close on the session the window opened)
// plus or minus two typical daily moves (the mean absolute daily change over the 20 sessions before it).
//
// WHAT MAY RANK (tier rule v2, registered as 2026-12-07-buying-windows-tiers-forward before it was used). Only evidence
// whose registered test passed, as the ledger reads it (verdict "passed", or "passed in part" with this signal's part
// among the parts that passed), AND whose test's own after-cost check, where it has one, did not fail. `ranks` below is
// the one gate; a failed, untested, void or open verdict, or a failed after-cost check, never ranks, and such a signal
// is never turned into a window. Under v1 heavy call buying counted as tier 1 although its after-cost check failed;
// under v2 it is context only. No registered test covered two signals together, so several signals on one instrument
// are listed side by side with no combined score.
import { verdictState, type Verdict } from "./test-ledger.ts";
import { addDays, isSession, lastSessionOfMonth, nextSession, sessionsBetween } from "./nyse-calendar.ts";
import { fmtSignedPct } from "../components/ui/format.ts";

export const WINDOWS_LINE = "Not advice. These are windows in which a signal that passed a registered test is on. Past results do not promise future ones; nothing here is an order, a size or a reason to buy.";
export const UNTESTED = "Untested — shown as context, not used in any score.";
export const MISSING = "–";
/** Typical daily moves either side of the anchor that make the zone. */
export const ZONE_MOVES = 2;
/** Sessions of daily changes the typical move is the mean of. */
export const MOVE_SESSIONS = 20;
/**
 * Daily closes the step keeps per instrument (buying-windows.server.ts). The stock's own base rate (baseR, baseUp) is
 * worked out over these when a window opens, so it covers up to about 7 months before the window, not a year.
 */
export const BASE_CLOSES = 140;

export type WindowKind = "stock" | "fund" | "future" | "coin";

/**
 * Tier 1: the test showed a higher AVERAGE return than its comparison, after the test's own cost. Tier 2: the test
 * showed only a higher CHANCE of a sharp rise (its average return did not beat the comparison, and sharp falls were
 * more common too).
 */
export type Tier = 1 | 2;

/** The tier rule in force, written into every forward row so the v2 test reads only its own windows. */
export const TIER_RULE = "v2";
/** The registered test of tier rule v2 (per tier: rises above cost vs the base rate, and beats SPY after cost). */
export const TIERS_ID = "2026-12-07-buying-windows-tiers-forward";
/** The round-trip cost every record figure is net of. */
export const COST = 0.005;
/** What changed under v2 and why, shown on the page. */
export const TIER_CHANGES: readonly string[] = [
  "Heavy call buying (the top fifth of stocks by call share) no longer opens or ranks a window. Its test beat the average stock before costs, but after a 0.5% trading cost it did not (first half t 1.4, second half −0.1), so a buyer could not have kept the edge. Any window it had open closes as \"its test no longer passes\", and it is listed below as context with that result.",
  "The leans-up group (tier 1) is now only the four monthly rules of the rule sweep (B12, B14, B17, B20). Their test charged a cost on the part of the list that changed each month and still beat the average stock.",
  "The bigger-swings group (tier 2) is unchanged: the high tight flag (stocks), the trend template (futures) and the two Under $10 signals. Their tests found more sharp rises but no higher average return, and more sharp falls too.",
  "Nothing whose test failed, is untested or still running can open a window, rank one or move it up a group: earnings dates, House members' buys, unusual call clusters, news events and the Drivers counts are shown as context with their test status.",
];

export type WindowSignalDef = {
  /** The board signal id (board.ts SIGNALS), "rule-sweep-buy:<rule>" for one passed rule of the rule sweep, or "stage:<stage>". */
  id: string;
  /** The board signal it is read from; null for a lifecycle stage (read from the stage seam, not the board). */
  boardId: string | null;
  name: string;
  /** Sessions the test held each case for; null for a monthly rule (it holds to the end of the next month). */
  horizonSessions: number | null;
  horizonWords: string;
  tier: Tier;
  /** A fall below the zone closes the window (true for breakouts: the breakout has failed). */
  closesBelow: boolean;
  /** Sessions the signal may stop naming the instrument before the window closes; null: turning off does not close it. */
  offGrace: number | null;
  /** The test entered at month-ends and held one month. */
  monthly: boolean;
};

/** The signals a window may be opened from. Each is a board signal whose test measured a price rise. */
export const WINDOW_SIGNALS: readonly WindowSignalDef[] = [
  { id: "options-calls-top-fifth", boardId: "options-calls-top-fifth", name: "Heaviest call buying (top fifth by call share)", horizonSessions: 20, horizonWords: "the next 20 sessions (about 4 weeks)", tier: 1, closesBelow: false, offGrace: 2, monthly: false },
  { id: "rule-sweep-buy:B12", boardId: "rule-sweep-buy", name: "Among the wildest tenth of stocks (monthly rule B12)", horizonSessions: null, horizonWords: "the next month", tier: 1, closesBelow: false, offGrace: null, monthly: true },
  { id: "rule-sweep-buy:B14", boardId: "rule-sweep-buy", name: "Down 50% or more from its 12-month high (monthly rule B14)", horizonSessions: null, horizonWords: "the next month", tier: 1, closesBelow: false, offGrace: null, monthly: true },
  { id: "rule-sweep-buy:B17", boardId: "rule-sweep-buy", name: "Weakest tenth over the two years before last (monthly rule B17)", horizonSessions: null, horizonWords: "the next month", tier: 1, closesBelow: false, offGrace: null, monthly: true },
  { id: "rule-sweep-buy:B20", boardId: "rule-sweep-buy", name: "Strongest tenth over 12 months after a down month (monthly rule B20)", horizonSessions: null, horizonWords: "the next month", tier: 1, closesBelow: false, offGrace: null, monthly: true },
  { id: "breakout-htf-stocks", boardId: "breakout-htf-stocks", name: "High tight flag", horizonSessions: 60, horizonWords: "the next 60 sessions (about 3 months)", tier: 2, closesBelow: true, offGrace: 2, monthly: false },
  { id: "breakout-trend-futures", boardId: "breakout-trend-futures", name: "Trend template (futures)", horizonSessions: 60, horizonWords: "the next 60 sessions (about 3 months)", tier: 2, closesBelow: true, offGrace: 2, monthly: false },
  { id: "cheap-arm-a", boardId: "cheap-arm-a", name: "Under $10: breakout on heavy volume", horizonSessions: 20, horizonWords: "the next 20 sessions (about 4 weeks)", tier: 2, closesBelow: true, offGrace: null, monthly: false },
  { id: "cheap-arm-b", boardId: "cheap-arm-b", name: "Under $10: strongest 20-session run", horizonSessions: 20, horizonWords: "the next 20 sessions (about 4 weeks)", tier: 2, closesBelow: false, offGrace: null, monthly: false },
  // Lifecycle stages (the explosive program's six-stage lifecycle). Only these two may open a window, and only through
  // the stage seam below, with their own history verdict; the horizon each naming carries comes from that test.
  { id: "stage:Accumulation", boardId: null, name: "Lifecycle stage: Accumulation", horizonSessions: 20, horizonWords: "the stage test's horizon", tier: 1, closesBelow: false, offGrace: 2, monthly: false },
  { id: "stage:Pre-breakout", boardId: null, name: "Lifecycle stage: Pre-breakout", horizonSessions: 20, horizonWords: "the stage test's horizon", tier: 1, closesBelow: true, offGrace: 2, monthly: false },
];

export const signalDef = (id: string): WindowSignalDef | undefined => WINDOW_SIGNALS.find((d) => d.id === id);

/** One evidence line: what the signal's registered test found, read from its results file. */
export type Evidence = {
  signalId: string;
  name: string;
  registerId: string;
  /** The ledger's verdict on the register entry. */
  verdict: Verdict | string;
  /** For "passed in part": whether this signal's part is among the parts that passed (true for a whole pass). */
  partPassed: boolean;
  tier: Tier;
  /** How clearly it passed: the weaker half's t-statistic (or z) on the test's own measure. Sorting only. */
  strength: number | null;
  /** Plain words: "In 477 past sessions ... ; average +0.66%". */
  plain: string;
  /** What the comparison was (SPY, the same-day average stock, any cheap stock). */
  against: string;
  cases: number | null;
  period: string;
  horizonWords: string;
  /** Anything a reader must know beside the figures (survivors only, did not beat the average return, cost). */
  caveat: string | null;
  /** The test's own after-cost check: "failed" never ranks (tier rule v2). Absent: the test had no separate check. */
  afterCost?: "passed" | "failed" | "not checked";
  /** Plain words on cost, for the page. */
  costWords?: string | null;
  /** The base rate for this kind of instrument, from the same test (what any instrument of the kind did). */
  base?: string | null;
  /** The board part this signal is ("B on history"), for a test that passed in part. */
  part?: string | null;
  /**
   * models6 audit F1 (2026-12-14): set when the pass was measured only on today's surviving companies and has not been
   * confirmed on a history that includes failed ones, and does not survive the register-wide false-discovery check.
   * The plain answer then says "on today's survivors only"; the registered verdict is unchanged.
   */
  unconfirmed?: string | null;
  /** The jump test's own figures (Under $10 arms), as fractions: flags, jump and 30%-fall rates against any cheap stock, median return. */
  figures?: { n: number | null; jumpRate: number | null; baseJump: number | null; dropRate: number | null; baseDrop: number | null; median: number | null } | null;
};

/** THE GATE. Only evidence whose registered test passed (or whose own part passed) may open a window or rank. */
export function ranks(e: Pick<Evidence, "verdict" | "partPassed" | "afterCost"> | null | undefined): boolean {
  if (!e) return false;
  if (e.afterCost === "failed") return false;
  const s = verdictState(e.verdict);
  if (s === "pass") return e.partPassed !== false;
  if (s === "part") return e.partPassed === true;
  return false;
}

// ------------------------------------------------------------------ the stage seam (not built here)

export type LifecycleStage = "Dormant" | "Accumulation" | "Pre-breakout" | "Ignition" | "Expansion" | "Exhaustion";
/** The stages that may open a buying window, and only when their own registered history test passed. */
export const WINDOW_STAGES: readonly LifecycleStage[] = ["Accumulation", "Pre-breakout"];

/**
 * One instrument in a lifecycle stage, with that stage's history verdict, as the explosive program will hand it over.
 * Nothing on the site fills this yet: the step's `stages` input defaults to an empty list.
 */
export type StageEvidence = {
  symbol: string;
  name: string | null;
  kind: WindowKind;
  sector: string | null;
  stage: LifecycleStage;
  /** The session the instrument entered the stage. */
  since: string;
  /** The stage's registered history test and the ledger's verdict on it (and whether this stage's part passed). */
  registerId: string;
  verdict: Verdict | string;
  partPassed: boolean;
  /** The test's effect: average return over the horizon against `against` (a fraction), and the cases behind it. */
  effect: number | null;
  against: string;
  n: number | null;
  /** The weaker half's t on the test's own measure, for sorting only. */
  strength: number | null;
  horizonSessions: number;
  period: string;
  caveat?: string | null;
};

/** The stage seam: namings and evidence lines for the stages that may open a window. Other stages are ignored. */
export function stageInputs(rows: readonly StageEvidence[]): { named: Naming[]; evidence: Record<string, Evidence> } {
  const named: Naming[] = [];
  const evidence: Record<string, Evidence> = {};
  for (const r of rows) {
    if (!WINDOW_STAGES.includes(r.stage)) continue;
    const id = `stage:${r.stage}`;
    const def = signalDef(id);
    if (!def) continue;
    evidence[id] ??= {
      signalId: id,
      name: def.name,
      registerId: r.registerId,
      verdict: r.verdict,
      partPassed: r.partPassed,
      tier: 1,
      strength: r.strength,
      plain: `In ${r.n == null ? MISSING : r.n.toLocaleString("en-US")} past cases (${r.period}), stocks in this stage returned ${pctWords(r.effect, 1)} against ${r.against} over the next ${r.horizonSessions} sessions on average.`,
      against: r.against,
      cases: r.n,
      period: r.period,
      horizonWords: `the next ${r.horizonSessions} sessions`,
      caveat: r.caveat ?? null,
    };
    named.push({ signalId: id, symbol: r.symbol.toUpperCase(), name: r.name, kind: r.kind, sector: r.sector, asOf: r.since, horizonSessions: r.horizonSessions, conditionSince: r.since });
  }
  return { named, evidence };
}

// ------------------------------------------------------------------ zone maths

export type Zone = {
  anchor: number;
  /** Mean absolute daily change (a fraction) over the 20 sessions before the anchor. */
  move: number;
  /** Below this the price has left the zone downwards. */
  low: number;
  /** From here to `past` the price is near the top of the zone. */
  top: number;
  /** Above this it has run past the zone. */
  past: number;
};

/** The typical daily move: the mean absolute close-to-close change over the last `n` changes. Null when too short. */
export function typicalMove(closes: readonly number[], n = MOVE_SESSIONS): number | null {
  if (closes.length < n + 1) return null;
  const tail = closes.slice(-(n + 1));
  let sum = 0;
  for (let i = 1; i < tail.length; i++) {
    const a = tail[i - 1];
    const b = tail[i];
    if (!(a > 0) || !(b > 0)) return null;
    sum += Math.abs(b / a - 1);
  }
  const m = sum / n;
  return Number.isFinite(m) && m > 0 ? m : null;
}

/** The zone around an anchor close. */
export function zoneOf(anchor: number, move: number): Zone | null {
  if (!(anchor > 0) || !(move > 0) || !Number.isFinite(anchor) || !Number.isFinite(move)) return null;
  const lowFactor = Math.max(0.05, 1 - ZONE_MOVES * move);
  return { anchor, move, low: anchor * lowFactor, top: anchor * (1 + move), past: anchor * (1 + ZONE_MOVES * move) };
}

export type Position = "below" | "inside" | "near the top" | "past";

/** Where a price sits in the zone. */
export function positionIn(price: number | null | undefined, z: Zone | null | undefined): Position | null {
  if (price == null || !Number.isFinite(price) || !z) return null;
  if (price > z.past) return "past";
  if (price < z.low) return "below";
  if (price > z.top) return "near the top";
  return "inside";
}

/** The zone's bands in plain words, matching the bar's two colours: inside (green), getting stretched (the second colour), then run past. */
export function zoneWords(z: Zone, closesBelow: boolean): string {
  const m = (x: number) => `$${x.toFixed(x >= 10 ? 2 : x >= 1 ? 2 : 4)}`;
  return `${m(z.low)} to ${m(z.top)} is inside the window; ${m(z.top)} to ${m(z.past)} is getting stretched; above ${m(z.past)} it has run past and the window closes; below ${m(z.low)} ${closesBelow ? "the breakout has failed and the window closes" : "it is under the zone (the window stays open)"}.`;
}

/** What closes a window, in plain words (the step's rules in stepWindows). */
export function closeReasons(l: Pick<Leg, "signalId" | "endsOn" | "zone">): string[] {
  const def = signalDef(l.signalId);
  const m = (x: number) => `$${x.toFixed(x >= 1 ? 2 : 4)}`;
  const out = [`${shortDate(l.endsOn)}, when ${def?.monthly ? "the month the rule was tested over" : "the test's horizon"} ends`, `a close above ${m(l.zone.past)} (it has run past)`];
  if (def?.closesBelow) out.push(`a close below ${m(l.zone.low)} (the breakout has failed)`);
  if (def?.offGrace != null) out.push(`the signal stops naming it for more than ${def.offGrace} sessions`);
  out.push("its test stops passing on the ledger");
  return out;
}

/** 0 at the zone's low, 1 at `past`, clamped; for the coloured bar. */
export function barFraction(price: number | null | undefined, z: Zone | null | undefined): number | null {
  if (price == null || !Number.isFinite(price) || !z || !(z.past > z.low)) return null;
  return Math.max(0, Math.min(1, (price - z.low) / (z.past - z.low)));
}

// ------------------------------------------------------------------ calendar

/** The session `n` sessions after `day` (n >= 0). */
export function sessionsAfter(day: string, n: number): string {
  let d = day;
  for (let i = 0; i < n; i++) d = nextSession(d);
  return d;
}

/** The last session of the month after the one holding `asOf` ("2026-11", "2026-11-30"). */
export function monthAfterEnd(asOf: string): string {
  const [y, m] = asOf.slice(0, 7).split("-").map(Number);
  const first = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
  return lastSessionOfMonth(first);
}

/** When a window opened on `opened` ends, from its signal's horizon. `asOf` is the list's own date (a month for monthly rules). */
export function endOf(def: WindowSignalDef, opened: string, asOf: string | null): string {
  if (def.monthly) return monthAfterEnd(asOf && /^\d{4}-\d{2}/.test(asOf) ? asOf : opened);
  return sessionsAfter(opened, def.horizonSessions ?? 20);
}

/** Plain words for the time left: "about 2–3 weeks left", "3 sessions left", "ends today". */
export function timeLeftWords(today: string, endsOn: string): string {
  const n = sessionsBetween(today, endsOn);
  if (n <= 0) return "ends today";
  if (n === 1) return "1 session left";
  if (n < 5) return `${n} sessions left`;
  if (n >= 40) {
    const lo = Math.floor(n / 21);
    const hi = Math.ceil(n / 21);
    return lo === hi ? `about ${lo} months left` : `about ${Math.max(1, lo)}–${hi} months left`;
  }
  const lo = Math.floor(n / 5);
  const hi = Math.ceil(n / 5);
  return lo === hi ? `about ${lo} week${lo === 1 ? "" : "s"} left` : `about ${lo}–${hi} weeks left`;
}

export type HorizonBand = "days" | "weeks" | "months";
/** The filter band of a signal's horizon: up to 10 sessions days, up to 30 weeks, longer months. Monthly rules are weeks. */
export const horizonBand = (def: WindowSignalDef): HorizonBand => (def.monthly ? "weeks" : (def.horizonSessions ?? 20) <= 10 ? "days" : (def.horizonSessions ?? 20) <= 30 ? "weeks" : "months");

// ------------------------------------------------------------------ the window record

export type CloseWhy = "time" | "ran past" | "fell below" | "signal off" | "no longer passes";

export const CLOSE_WORDS: Record<CloseWhy, string> = {
  time: "its horizon ended",
  "ran past": "the price ran past the zone",
  "fell below": "the price fell below the zone",
  "signal off": "the signal stopped naming it",
  "no longer passes": "the signal's test no longer passes on the ledger",
};

export type Leg = {
  /** `${symbol}|${signalId}|${opened}` */
  key: string;
  symbol: string;
  name: string | null;
  kind: WindowKind;
  sector: string | null;
  signalId: string;
  opened: string;
  endsOn: string;
  zone: Zone;
  /** The last session the signal named it. */
  lastSeen: string;
  /** The newest close the step saw, and its session. */
  last: number;
  lastDay: string;
  /** Up to 60 daily closes ending at lastDay, for the mini chart. */
  spark: number[];
  closedOn: string | null;
  closedWhy: CloseWhy | null;
  /** When the condition first held, where the signal says (a lifecycle stage's start). */
  conditionSince?: string | null;
  /** The instrument's own average return over every horizon-long stretch before the anchor (written when it opened). */
  baseR?: number | null;
  /** The share of those stretches that rose by more than COST (written when it opened). */
  baseUp?: number | null;
};

export type Series = { days: readonly string[]; closes: readonly number[] };

/** The newest close on or before `day`, with its index. */
export function closeOnOrBefore(s: Series | null | undefined, day: string): { i: number; day: string; close: number } | null {
  if (!s) return null;
  for (let i = s.days.length - 1; i >= 0; i--) if (s.days[i] <= day && s.closes[i] > 0) return { i, day: s.days[i], close: s.closes[i] };
  return null;
}

/**
 * A window's return from the grading series itself (dataaudit10 F4). The stored anchor (`quoted`) was read when the
 * window opened; the end close comes from a series fetched later, which Yahoo re-bases after a split. So the anchor is
 * the same series' close on (or before) the opening day when it has one, and the stored anchor only when it has none.
 */
export function windowReturn(s: Series | null | undefined, opened: string, endsOn: string, quoted: number | null): { r: number; anchor: number; endDay: string; endClose: number } | null {
  const end = closeOnOrBefore(s, endsOn);
  if (!end || end.day < opened) return null;
  const start = closeOnOrBefore(s, opened);
  const anchor = start && start.i < end.i ? start.close : quoted != null && quoted > 0 ? quoted : null;
  if (anchor == null) return null;
  return { r: end.close / anchor - 1, anchor, endDay: end.day, endClose: end.close };
}

export type Naming = {
  signalId: string;
  symbol: string;
  name: string | null;
  kind: WindowKind;
  sector: string | null;
  asOf: string | null;
  /** The horizon from the signal's own test when it is not fixed in WINDOW_SIGNALS (lifecycle stages). */
  horizonSessions?: number;
  /** When the condition first held, if earlier than the window's opening (shown on the card; the window still opens on the newest close). */
  conditionSince?: string | null;
};

export type StepInput = {
  /** The newest closed session. */
  day: string;
  /** Every (signal, symbol) the board names now, for signals on the board. */
  named: readonly Naming[];
  /** Evidence per signal id; only evidence that `ranks` may open or keep a window. */
  evidence: Readonly<Record<string, Evidence>>;
  /** Daily closes per symbol (ascending days). */
  series: ReadonlyMap<string, Series>;
};

export type StepResult = { legs: Leg[]; opened: Leg[]; closed: Leg[]; skipped: Array<{ symbol: string; signalId: string; why: string }> };

/** How long a closed window stays in the store (so "just closed" can be read), in sessions. */
export const KEEP_CLOSED_SESSIONS = 5;

/**
 * One pass: carry open windows forward (closing those whose rule says so) and open new ones for what is named now.
 * A (symbol, signal) pair opens again only after its previous window's horizon has ended.
 */
export function stepWindows(prev: readonly Leg[], input: StepInput): StepResult {
  const { day } = input;
  const namedNow = new Map(input.named.map((n) => [`${n.symbol}|${n.signalId}`, n]));
  const legs: Leg[] = [];
  const closed: Leg[] = [];
  const opened: Leg[] = [];
  const skipped: StepResult["skipped"] = [];
  const blocked = new Set<string>();

  for (const p of prev) {
    const pair = `${p.symbol}|${p.signalId}`;
    if (p.closedOn) {
      if (day < p.endsOn) blocked.add(pair);
      if (sessionsBetween(p.closedOn, day) <= KEEP_CLOSED_SESSIONS) legs.push(p);
      continue;
    }
    const def = signalDef(p.signalId);
    const leg: Leg = { ...p };
    const now = closeOnOrBefore(input.series.get(p.symbol), day);
    if (now && now.day >= leg.lastDay) {
      leg.last = now.close;
      leg.lastDay = now.day;
      const s = input.series.get(p.symbol)!;
      leg.spark = s.closes.slice(Math.max(0, now.i - 59), now.i + 1).map((c) => +c.toPrecision(6));
    }
    if (namedNow.has(pair)) leg.lastSeen = day;
    let why: CloseWhy | null = null;
    if (!def || !ranks(input.evidence[p.signalId])) why = "no longer passes";
    else if (leg.last > leg.zone.past) why = "ran past";
    else if (def.closesBelow && leg.last < leg.zone.low) why = "fell below";
    else if (day >= leg.endsOn) why = "time";
    else if (def.offGrace != null && sessionsBetween(leg.lastSeen, day) > def.offGrace) why = "signal off";
    if (why) {
      leg.closedOn = day;
      leg.closedWhy = why;
      closed.push(leg);
      if (day < leg.endsOn) blocked.add(pair);
    } else blocked.add(pair);
    legs.push(leg);
  }

  for (const n of input.named) {
    const pair = `${n.symbol}|${n.signalId}`;
    if (blocked.has(pair)) continue;
    const def = signalDef(n.signalId);
    if (!def) continue;
    if (!ranks(input.evidence[n.signalId])) {
      skipped.push({ symbol: n.symbol, signalId: n.signalId, why: "its test does not pass on the ledger" });
      continue;
    }
    const s = input.series.get(n.symbol);
    const at = closeOnOrBefore(s, day);
    if (!s || !at) {
      skipped.push({ symbol: n.symbol, signalId: n.signalId, why: "no daily closes" });
      continue;
    }
    const move = typicalMove(s.closes.slice(0, at.i + 1));
    const zone = move == null ? null : zoneOf(at.close, move);
    if (!zone) {
      skipped.push({ symbol: n.symbol, signalId: n.signalId, why: "fewer than 21 daily closes" });
      continue;
    }
    const openedOn = at.day;
    const h = n.horizonSessions ?? def.horizonSessions ?? 21;
    const before = s.closes.slice(0, at.i + 1);
    const endsOn = endOf(n.horizonSessions ? { ...def, horizonSessions: n.horizonSessions } : def, openedOn, n.asOf);
    if (!(endsOn > openedOn)) {
      skipped.push({ symbol: n.symbol, signalId: n.signalId, why: "its horizon had already ended" });
      continue;
    }
    const leg: Leg = {
      key: `${pair}|${openedOn}`,
      symbol: n.symbol,
      name: n.name,
      kind: n.kind,
      sector: n.sector,
      signalId: n.signalId,
      opened: openedOn,
      endsOn,
      zone,
      lastSeen: day,
      last: at.close,
      lastDay: at.day,
      spark: s.closes.slice(Math.max(0, at.i - 59), at.i + 1).map((c) => +c.toPrecision(6)),
      closedOn: null,
      closedWhy: null,
      conditionSince: n.conditionSince ?? null,
      baseR: baseRate(before, h),
      baseUp: baseUpRate(before, h),
    };
    blocked.add(pair);
    legs.push(leg);
    opened.push(leg);
  }
  return { legs, opened, closed, skipped };
}

// ------------------------------------------------------------------ cards: one per instrument

export type Card = {
  symbol: string;
  name: string | null;
  kind: WindowKind;
  sector: string | null;
  /** Open windows on this instrument whose evidence ranks, strongest first. The first is the card's zone and dates. */
  legs: Leg[];
  tier: Tier;
  /** The strongest single line's strength. Not a combined score: several lines are listed side by side. */
  strength: number;
};

/**
 * The page's cards: open windows only, gated by `ranks`, grouped by instrument, sorted by tier (average-return
 * evidence first), then by the strongest single evidence line, then the newest window first.
 */
export function cardsOf(legs: readonly Leg[], evidence: Readonly<Record<string, Evidence>>): Card[] {
  const by = new Map<string, Leg[]>();
  for (const l of legs) {
    if (l.closedOn) continue;
    if (!ranks(evidence[l.signalId])) continue;
    by.set(l.symbol, [...(by.get(l.symbol) ?? []), l]);
  }
  const score = (l: Leg) => evidence[l.signalId]?.strength ?? 0;
  const tierOf = (l: Leg) => evidence[l.signalId]?.tier ?? 2;
  const cards: Card[] = [];
  for (const [symbol, ls] of by) {
    ls.sort((a, b) => tierOf(a) - tierOf(b) || score(b) - score(a) || b.opened.localeCompare(a.opened));
    const head = ls[0];
    cards.push({ symbol, name: head.name, kind: head.kind, sector: head.sector, legs: ls, tier: tierOf(head), strength: score(head) });
  }
  cards.sort((a, b) => a.tier - b.tier || b.strength - a.strength || b.legs[0].opened.localeCompare(a.legs[0].opened) || a.symbol.localeCompare(b.symbol));
  return cards;
}

// ------------------------------------------------------------------ filters and the calendar strip

/** "fx" is offered so a reader sees there is none: no tested currency signal opens a window. */
export type KindFilter = WindowKind | "fx" | "all";
export type Filters = { kind: KindFilter; under10: boolean; horizon: HorizonBand | "all"; sector: string | "all"; justOpened: boolean; closingSoon: boolean };
export const NO_FILTERS: Filters = { kind: "all", under10: false, horizon: "all", sector: "all", justOpened: false, closingSoon: false };

/** Opened within the last 3 sessions. */
export const JUST_OPENED_SESSIONS = 3;
/** Ends within the next 5 sessions. */
export const CLOSING_SOON_SESSIONS = 5;

export function passesFilters(c: Card, f: Filters, today: string, livePrice?: number | null): boolean {
  const head = c.legs[0];
  if (f.kind !== "all" && c.kind !== f.kind) return false;
  if (f.under10) {
    const p = livePrice ?? head.last;
    if (!(p > 0 && p < 10)) return false;
  }
  if (f.horizon !== "all" && !c.legs.some((l) => { const d = signalDef(l.signalId); return d ? horizonBand(d) === f.horizon : false; })) return false;
  if (f.sector !== "all" && (c.sector ?? "Other") !== f.sector) return false;
  if (f.justOpened && !c.legs.some((l) => sessionsBetween(l.opened, today) <= JUST_OPENED_SESSIONS)) return false;
  if (f.closingSoon && !c.legs.some((l) => sessionsBetween(today, l.endsOn) <= CLOSING_SOON_SESSIONS)) return false;
  return true;
}

/** Monday of the week holding `day`. */
export function weekOf(day: string): string {
  const dow = new Date(`${day}T00:00:00Z`).getUTCDay();
  return addDays(day, -((dow + 6) % 7));
}

export type WeekCell = { week: string; opened: number; open: number; ending: number };

/** The calendar strip: for each week from the earliest open window to the last end, how many open, are open, end. */
export function weekStrip(cards: readonly Card[], today: string, maxWeeks = 14): WeekCell[] {
  const legs = cards.flatMap((c) => c.legs);
  if (!legs.length) return [];
  const first = weekOf(legs.reduce((m, l) => (l.opened < m ? l.opened : m), today));
  const out: WeekCell[] = [];
  for (let w = first, i = 0; i < maxWeeks; w = addDays(w, 7), i++) {
    const end = addDays(w, 6);
    const cell: WeekCell = { week: w, opened: 0, open: 0, ending: 0 };
    for (const l of legs) {
      if (l.opened >= w && l.opened <= end) cell.opened++;
      if (l.opened <= end && l.endsOn >= w) cell.open++;
      if (l.endsOn >= w && l.endsOn <= end) cell.ending++;
    }
    out.push(cell);
    if (legs.every((l) => l.endsOn <= end)) break;
  }
  return out;
}

// ------------------------------------------------------------------ the forward record's tally

/** Register entry of the forward record of every window the page opens. */
export const FORWARD_ID = "2026-12-07-buying-windows-forward";
/** The record's registered first session ("FORWARD from the first collector run after this entry (sessions from 2026-12-07)"). */
export const FORWARD_FROM = "2026-12-07";
export const FORWARD_KIND = "buying-window";
/** Graded windows and distinct opening sessions the record needs before it judges anything. */
export const FORWARD_MIN_GRADED = 200;
export const FORWARD_MIN_SESSIONS = 40;
/** Both entries' last day, and the graded windows the first entry then needs (algo12: neither was in the code). */
export const FORWARD_BY = "2027-12-31";
export const FORWARD_LEAST = 100;

export type GradedWindow = { opened: string; r: number; spyR: number | null; baseR: number | null };

export type Tally = {
  written: number;
  graded: number;
  sessions: number;
  /** Share of graded windows whose return beat SPY over the same dates. */
  beatSpy: number | null;
  /** Mean of (return - SPY's return), averaged within each opening session and then across sessions. */
  meanVsSpy: number | null;
  tVsSpy: number | null;
  meanVsBase: number | null;
  status: "too few to tell" | "passed" | "did not pass" | "filling in";
  /** True once the status is the entry's verdict (algo12). */
  judged?: boolean;
};

/** The running tally. Judged only once FORWARD_MIN_GRADED windows over FORWARD_MIN_SESSIONS sessions are graded. */
export function tallyOf(written: number, graded: readonly GradedWindow[], today = ""): Tally {
  const withSpy = graded.filter((g) => g.spyR != null && Number.isFinite(g.spyR));
  const byDay = new Map<string, number[]>();
  for (const g of withSpy) byDay.set(g.opened, [...(byDay.get(g.opened) ?? []), g.r - (g.spyR as number)]);
  const dayMeans = [...byDay.values()].map((xs) => xs.reduce((a, b) => a + b, 0) / xs.length);
  const n = dayMeans.length;
  const mean = n ? dayMeans.reduce((a, b) => a + b, 0) / n : null;
  const sd = n > 1 && mean != null ? Math.sqrt(dayMeans.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1)) : null;
  const t = mean != null && sd != null && sd > 0 ? mean / (sd / Math.sqrt(n)) : null;
  const withBase = graded.filter((g) => g.baseR != null && Number.isFinite(g.baseR));
  const meanVsBase = withBase.length ? withBase.reduce((a, g) => a + (g.r - (g.baseR as number)), 0) / withBase.length : null;
  const sessions = new Set(graded.map((g) => g.opened)).size;
  const full = graded.length >= FORWARD_MIN_GRADED && sessions >= FORWARD_MIN_SESSIONS;
  const judged = full || today >= FORWARD_BY;
  const ready = full || (judged && graded.length >= FORWARD_LEAST);
  const status: Tally["status"] = !graded.length && !judged ? "filling in" : !ready ? "too few to tell" : mean != null && t != null && mean > 0 && t >= 2 ? "passed" : "did not pass";
  return {
    written,
    graded: graded.length,
    sessions,
    beatSpy: withSpy.length ? withSpy.filter((g) => g.r > (g.spyR as number)).length / withSpy.length : null,
    meanVsSpy: mean,
    tVsSpy: t,
    meanVsBase,
    status,
    judged,
  };
}

/** The share of every `h`-session stretch in the closes given whose return was above `over` (default COST). */
export function baseUpRate(closes: readonly number[], h: number, over = COST): number | null {
  if (h < 1 || closes.length < h + 20) return null;
  let up = 0;
  let n = 0;
  for (let i = h; i < closes.length; i++) {
    if (closes[i - h] > 0 && closes[i] > 0) {
      if (closes[i] / closes[i - h] - 1 > over) up++;
      n++;
    }
  }
  return n ? up / n : null;
}

/** The stock's own base rate for a horizon: the mean return over every `h`-session stretch in the closes given. */
export function baseRate(closes: readonly number[], h: number): number | null {
  if (h < 1 || closes.length < h + 20) return null;
  let sum = 0;
  let n = 0;
  for (let i = h; i < closes.length; i++) {
    if (closes[i - h] > 0 && closes[i] > 0) {
      sum += closes[i] / closes[i - h] - 1;
      n++;
    }
  }
  return n ? sum / n : null;
}

// ------------------------------------------------------------------ words

export const pctWords = (x: number | null | undefined, d = 1): string => fmtSignedPct(x, d, MISSING);
export const shareWords = (x: number | null | undefined): string => (typeof x === "number" && Number.isFinite(x) ? `${Math.round(x * 100)}%` : MISSING);

/** "Dec 3" from "2026-12-03". */
export function shortDate(day: string | null | undefined): string {
  if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return MISSING;
  return new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

/** Whether a day is a NYSE session (re-exported for the page). */
export const sessionDay = isSession;

// ------------------------------------------------------------------ v2: the plain answer, the list, the record, the timeline

/** How far to trust an input, in three everyday words: its registered test passed, was tested and showed no edge, or untested. */
export type Trust = "passed" | "no edge" | "untested";
export const TRUST_WORDS: Record<Trust, string> = {
  passed: "Passed a registered test",
  "no edge": "Tested: no edge",
  untested: "Untested",
};
export const TRUST_HOVER: Record<Trust, string> = {
  passed: "A test written down before its data was looked at found this, on past data. Past results do not promise future ones; the forward record is the final word.",
  "no edge": "A registered test looked, and afterwards prices did about as well as any comparable instrument, or the edge vanished after costs. It cannot tell you which way the price goes.",
  untested: "No registered test has decided this yet (still being recorded, or never tested). It is shown as context only and says nothing about which way the price goes.",
};

/** The trust word for a ledger verdict (and an after-cost check). Descriptive records, void and too-few are untested. */
export function trustOf(verdict: unknown, afterCost?: Evidence["afterCost"], partPassed = true): Trust {
  const s = verdictState(verdict);
  if (s === "fail" || afterCost === "failed") return "no edge";
  if ((s === "pass" && partPassed !== false) || (s === "part" && partPassed === true)) return "passed";
  if (s === "part") return "no edge";
  return "untested";
}

/** The plain answer to "will the price go up or down?" that an evidence line supports, and how far to trust it. */
export type Answer = { lean: "up" | "swings" | "none"; head: string; detail: string; trust: Trust };

export function answerOf(e: Evidence | null | undefined): Answer {
  if (!e) return { lean: "none", head: "Cannot say", detail: "No test result could be read for this signal.", trust: "untested" };
  const trust = trustOf(e.verdict, e.afterCost, e.partPassed);
  if (trust !== "passed") return { lean: "none", head: "Cannot say", detail: trust === "no edge" ? "Its test found no edge that survives costs, so it says nothing about up or down." : "Its test has not decided anything yet.", trust };
  if (e.tier === 1 && e.unconfirmed) return { lean: "up", head: "Leans up, on today's survivors only", detail: `In the past, what this signal picked beat ${e.against} on average over ${e.horizonWords}, after the test's cost, but only on a history of companies that still trade today. ${e.unconfirmed} Any single pick often did not.`, trust };
  if (e.tier === 1) return { lean: "up", head: "Leans up", detail: `In the past, what this signal picked beat ${e.against} on average over ${e.horizonWords}, after the test's cost. Any single pick often did not.`, trust };
  return { lean: "swings", head: "No clear up or down: bigger swings", detail: "In the past, sharp rises came more often than usual, but sharp falls did too, and the average return did not beat the average. It does not say which way.", trust };
}

/** Plain names of the two groups (tiers) for the page. */
export const TIER_NAME: Record<Tier, string> = { 1: "Leans up", 2: "Bigger swings, no clear direction" };
export const TIER_HOVER: Record<Tier, string> = {
  1: "Group 1: the signal's registered test found a higher average return than its comparison after the test's own cost.",
  2: "Group 2: the signal's registered test found more sharp rises than usual, but not a higher average return, and more sharp falls too.",
};

export type SortBy = "tier" | "days" | "kind";

/** The list's order: by group then test strength (the cards' order), by days left (soonest first), or by kind. */
export function sortCards(cards: readonly Card[], by: SortBy, today: string): Card[] {
  const out = [...cards];
  const left = (c: Card) => sessionsBetween(today, c.legs[0].endsOn);
  const order: Record<WindowKind, number> = { stock: 0, fund: 1, future: 2, coin: 3 };
  if (by === "days") out.sort((a, b) => left(a) - left(b) || a.tier - b.tier || a.symbol.localeCompare(b.symbol));
  else if (by === "kind") out.sort((a, b) => order[a.kind] - order[b.kind] || a.tier - b.tier || b.strength - a.strength || a.symbol.localeCompare(b.symbol));
  return out;
}

/** Counts per kind filter, so an empty kind is shown as empty (never hidden into "nothing matched"). */
export function kindCounts(cards: readonly Card[], prices: ReadonlyMap<string, number> = new Map()): Record<Exclude<KindFilter, "all"> | "under10", number> {
  const out = { stock: 0, fund: 0, future: 0, coin: 0, fx: 0, under10: 0 };
  for (const c of cards) {
    out[c.kind]++;
    const p = prices.get(c.symbol) ?? c.legs[0].last;
    if (p > 0 && p < 10) out.under10++;
  }
  return out;
}

/** One forward row as the record reads it (estimates kind "buying-window"). */
export type RecordRow = {
  symbol: string;
  signalId: string;
  opened: string;
  endsOn: string;
  /** The tier when it opened (v2 rows), or the v1 tier of its signal. */
  tier: Tier;
  /** "v2" for rows written under tier rule v2; null for rows of the first version. */
  rule: string | null;
  kind: WindowKind;
  anchor: number | null;
  /** Graded outcome; null until graded. missing: no close at the end. */
  r: number | null;
  spyR: number | null;
  baseR: number | null;
  baseUp: number | null;
  graded: boolean;
  missing: boolean;
  endClose: number | null;
};

export type RecordCell = {
  label: string;
  opened: number;
  graded: number;
  sessions: number;
  /** Share of graded windows that rose by more than COST. */
  hit: number | null;
  /** Mean of the windows' own base rate of rising by more than COST (v2 rows carry it). */
  base: number | null;
  /** Share of graded windows whose return after COST beat SPY's over the same sessions. */
  beatSpy: number | null;
  /** Mean of (return − COST − SPY's return), per opening session then across sessions, and its t. */
  excess: number | null;
  tExcess: number | null;
  status: "filling in" | "too few to tell" | "passed" | "no edge";
};

const meanOf = (xs: readonly number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** Session-clustered mean and t of a per-row measure. */
function clustered(rows: ReadonlyArray<{ opened: string; x: number }>): { mean: number | null; t: number | null; sessions: number } {
  const by = new Map<string, number[]>();
  for (const r of rows) by.set(r.opened, [...(by.get(r.opened) ?? []), r.x]);
  const means = [...by.values()].map((xs) => meanOf(xs) as number);
  const n = means.length;
  const m = meanOf(means);
  const sd = n > 1 && m != null ? Math.sqrt(means.reduce((a, b) => a + (b - m) ** 2, 0) / (n - 1)) : null;
  return { mean: m, t: m != null && sd != null && sd > 0 ? m / (sd / Math.sqrt(n)) : null, sessions: n };
}

/** One cell of the record (a tier or a kind), by the registered rule of TIERS_ID. Only `judged` cells get a verdict. */
export function recordCell(label: string, rows: readonly RecordRow[], judged: boolean): RecordCell {
  const graded = rows.filter((r) => r.graded && !r.missing && r.r != null);
  const withSpy = graded.filter((r) => r.spyR != null);
  const withBase = graded.filter((r) => r.baseUp != null);
  const ex = clustered(withSpy.map((r) => ({ opened: r.opened, x: (r.r as number) - COST - (r.spyR as number) })));
  const hb = clustered(withBase.map((r) => ({ opened: r.opened, x: ((r.r as number) > COST ? 1 : 0) - (r.baseUp as number) })));
  const sessions = new Set(graded.map((r) => r.opened)).size;
  const ready = graded.length >= FORWARD_MIN_GRADED && sessions >= FORWARD_MIN_SESSIONS;
  const passed = ready && ex.mean != null && ex.t != null && ex.mean > 0 && ex.t >= 2 && hb.mean != null && hb.t != null && hb.mean > 0 && hb.t >= 2;
  return {
    label,
    opened: rows.length,
    graded: graded.length,
    sessions,
    hit: graded.length ? graded.filter((r) => (r.r as number) > COST).length / graded.length : null,
    base: meanOf(withBase.map((r) => r.baseUp as number)),
    beatSpy: withSpy.length ? withSpy.filter((r) => (r.r as number) - COST > (r.spyR as number)).length / withSpy.length : null,
    excess: ex.mean,
    tExcess: ex.t,
    status: !graded.length ? "filling in" : !ready || !judged ? "too few to tell" : passed ? "passed" : "no edge",
  };
}

export type Record2 = {
  tiers: RecordCell[];
  kinds: RecordCell[];
  earlier: RecordCell | null;
  /** Each signal's own windows so far (both versions), reported only: the card's "this signal's record". */
  signals: Record<string, RecordCell>;
};

/** The record panel: per tier (judged by the registered rule) and per kind (reported only), v2 rows; v1 rows apart. */
export function recordOf(rows: readonly RecordRow[]): Record2 {
  const v2 = rows.filter((r) => r.rule === TIER_RULE);
  const v1 = rows.filter((r) => r.rule !== TIER_RULE);
  const kinds: Array<[string, (r: RecordRow) => boolean]> = [
    ["Stocks", (r) => r.kind === "stock"],
    ["Funds (ETFs)", (r) => r.kind === "fund"],
    ["Futures", (r) => r.kind === "future"],
    ["Coins", (r) => r.kind === "coin"],
    ["Under $10 when it opened", (r) => r.anchor != null && r.anchor > 0 && r.anchor < 10],
  ];
  return {
    tiers: ([1, 2] as const).map((t) => recordCell(TIER_NAME[t], v2.filter((r) => r.tier === t), true)),
    kinds: kinds.map(([label, f]) => recordCell(label, v2.filter(f), false)).filter((c) => c.opened > 0),
    earlier: v1.length ? recordCell("Opened under the first version (before 2026-12-07's change)", v1, false) : null,
    // sig6 (2026-12-24-sig6-windows-from-registration): a signal's own line counts windows opened from the record's
    // registered start only; the 54 opened 2026-12-04 were written on 2026-12-07 at 17:29 UTC, during that session.
    signals: Object.fromEntries([...new Set(rows.map((r) => r.signalId))].map((id) => [id, recordCell(id, rows.filter((r) => r.signalId === id && r.opened >= FORWARD_FROM), false)])),
  };
}

/** One closed window and what happened after, raw. */
export type HistoryRow = { symbol: string; signalId: string; opened: string; endsOn: string; closedOn: string | null; closedWhy: CloseWhy | null; r: number | null; spyR: number | null; graded: boolean };

/** Closed windows, newest first: the forward rows plus legs that closed early and are not yet graded. */
export function historyOf(rows: readonly RecordRow[], legs: readonly Leg[], max = 200): HistoryRow[] {
  const early = new Map(legs.filter((l) => l.closedOn).map((l) => [`${l.symbol}|${l.signalId}|${l.opened}`, l]));
  const out: HistoryRow[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    const k = `${r.symbol}|${r.signalId}|${r.opened}`;
    const l = early.get(k);
    if (!r.graded && !l) continue;
    seen.add(k);
    out.push({ symbol: r.symbol, signalId: r.signalId, opened: r.opened, endsOn: r.endsOn, closedOn: l?.closedOn ?? (r.graded ? r.endsOn : null), closedWhy: l?.closedWhy ?? (r.graded ? "time" : null), r: r.missing ? null : r.r, spyR: r.spyR, graded: r.graded });
  }
  for (const [k, l] of early) if (!seen.has(k)) out.push({ symbol: l.symbol, signalId: l.signalId, opened: l.opened, endsOn: l.endsOn, closedOn: l.closedOn, closedWhy: l.closedWhy, r: null, spyR: null, graded: false });
  out.sort((a, b) => (b.closedOn ?? b.endsOn).localeCompare(a.closedOn ?? a.endsOn) || a.symbol.localeCompare(b.symbol));
  return out.slice(0, max);
}

/** A dated item on the timeline: a window opening or ending, or a scheduled event (untested context). */
export type TimelineItem = { date: string; kind: "opens" | "ends" | "earnings" | "fed" | "cpi" | "jobs" | "ppi"; label: string; symbol: string | null };

/** The timeline: window ends (and recent openings) for the cards, plus earnings of those stocks and the big macro dates. */
export function timelineOf(cards: readonly Card[], today: string, events: ReadonlyArray<{ date: string; kind: TimelineItem["kind"]; label: string; symbol: string | null }>, days = 45): TimelineItem[] {
  const to = addDays(today, days);
  const from = addDays(today, -7);
  const out: TimelineItem[] = [];
  for (const c of cards) {
    for (const l of c.legs) {
      if (l.opened >= from && l.opened <= to) out.push({ date: l.opened, kind: "opens", label: `${c.symbol} window opened`, symbol: c.symbol });
      if (l.endsOn >= today && l.endsOn <= to) out.push({ date: l.endsOn, kind: "ends", label: `${c.symbol} window ends`, symbol: c.symbol });
    }
  }
  for (const e of events) if (e.date >= today && e.date <= to) out.push({ ...e });
  const rank: Record<TimelineItem["kind"], number> = { fed: 0, cpi: 1, jobs: 2, ppi: 3, earnings: 4, opens: 5, ends: 6 };
  out.sort((a, b) => a.date.localeCompare(b.date) || rank[a.kind] - rank[b.kind] || (a.symbol ?? "").localeCompare(b.symbol ?? ""));
  return out;
}

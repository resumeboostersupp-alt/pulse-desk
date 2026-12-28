// Small-company deals: the registered forward test (smalldeals-4; register 2026-12-14-smalldeals-forward). Pure.
//
// Strategic deals (a firm reading) against financing deals in $0.01-$5 stocks: excess return over the stock's benchmark
// fund at 20, 60 and 120 sessions after the first close after the filing became public, after a round-trip cost by
// dollar volume. Every rule below is the register's; nothing here is fitted. The server parts (entries written by the
// "small deal prices" step, the judging job) are in forward.server.ts.
import { reactionSession } from "../history/digest.ts";
import { addDays, isSession, nextSession, newYorkNow, previousSession } from "../nyse-calendar.ts";
import { bhAdjust } from "../multiple-testing.ts";
import { SAME_SPLIT_DAYS } from "../split-after.ts";
import { BAND, inBand } from "./band.ts";
import type { DealClass } from "./classify.ts";

export const FORWARD_ID = "2026-12-14-smalldeals-forward";
/** Deals accepted at or after this moment enter (the register entry was written 2026-12-14 09:55Z). */
export const FORWARD_FROM = "2026-12-15T00:00:00Z";
export const HORIZONS = [20, 60, 120] as const;
export type Horizon = (typeof HORIZONS)[number];
export const N_FLOOR = 60;
export const T_BAR = 2;
export const BH_Q = 0.1;
export const JUDGE_BY = "2027-12-31";
/** A stored close may stand in for the horizon's own session when it is at most this many sessions older. */
export const STALE_SESSIONS = 5;
/** No stored close in this many sessions up to h, and none after: graded at the last stored close. */
export const GONE_SESSIONS = 10;
export const VERDICT_KEY = "smalldeals-forward-verdict";

export type Arm = "S" | "F" | "S-possible";
export const ARM_WORDS: Record<Arm, string> = { S: "Strategic (firm reading)", F: "Financing", "S-possible": "Strategic (possible reading, reported only)" };

/** The round trip charged, by the entry session's dollar volume (unknown counts as thin). */
export function costFor(dollarVolume: number | null | undefined): number {
  if (typeof dollarVolume !== "number" || !Number.isFinite(dollarVolume) || dollarVolume < 250_000) return 0.02;
  if (dollarVolume <= 1_000_000) return 0.01;
  return 0.005;
}

/** The moment a deal became public: its acceptance time, else 23:59 New York on the filed day. */
export function publicMs(acceptedAt: string | null | undefined, filed: string): number {
  const a = acceptedAt ? Date.parse(acceptedAt) : NaN;
  if (Number.isFinite(a)) return a;
  // 23:59 New York: 04:59 UTC the next day in winter, 03:59 in summer; take the later (never early).
  return Date.parse(`${addDays(filed, 1)}T04:59:00Z`);
}

/** The entry session: the first session whose close comes strictly after the deal was public. */
export const entrySession = (ms: number): string => reactionSession(ms);

/** The session `n` sessions after `day` (a session itself). */
export function sessionsAfter(day: string, n: number): string {
  let d = day;
  for (let i = 0; i < n; i++) d = nextSession(d);
  return d;
}

/** The arm a stored deal enters, or why it does not. `firmOk` is labels.ts's earned gate at entry time. */
export function armOf(cls: DealClass, confidence: string, firmOk: (cls: DealClass) => boolean): Arm | null {
  if (cls === "financing") return "F";
  if (cls !== "strategic") return null;
  return confidence === "firm" && firmOk("strategic") ? "S" : "S-possible";
}

export type DealForEntry = { accession: string; symbol: string; filed: string; acceptedAt: string | null; cls: DealClass; confidence: string; priorClose: number | null; benchmark: string; rules: string };
export type EntryStatus = "entered" | "before-start" | "out-of-band" | "not-a-test-class" | "both-arms-same-session" | "repeat" | "no-close";
export type PlannedEntry = { accession: string; symbol: string; entryDay: string; arm: Arm | null; status: EntryStatus; benchmark: string; rules: string; cls: DealClass; confidence: string; acceptedAt: string | null };

/**
 * Plan the entries of a batch of deals (all stored deals of a symbol and session must be in one batch). The close itself
 * is looked up by the server; here: eligibility, arm, one entry per symbol and session, and the both-arms rule.
 */
export function planEntries(deals: readonly DealForEntry[], firmOk: (cls: DealClass) => boolean, from = FORWARD_FROM): PlannedEntry[] {
  const fromMs = Date.parse(from);
  const base = deals.map((d) => {
    const ms = publicMs(d.acceptedAt, d.filed);
    const entryDay = entrySession(ms);
    const arm = armOf(d.cls, d.confidence, firmOk);
    const status: EntryStatus = ms < fromMs ? "before-start" : arm == null ? "not-a-test-class" : !inBand(d.priorClose, BAND) ? "out-of-band" : "entered";
    return { accession: d.accession, symbol: d.symbol, entryDay, arm, status, benchmark: d.benchmark, rules: d.rules, cls: d.cls, confidence: d.confidence, acceptedAt: d.acceptedAt };
  });
  const groups = new Map<string, PlannedEntry[]>();
  for (const p of base) if (p.status === "entered") groups.set(`${p.symbol}|${p.entryDay}`, [...(groups.get(`${p.symbol}|${p.entryDay}`) ?? []), p]);
  for (const g of groups.values()) {
    const judged = new Set(g.map((p) => (p.arm === "F" ? "F" : "S")));
    if (judged.size > 1) {
      for (const p of g) p.status = "both-arms-same-session";
      continue;
    }
    // One entry per symbol and session: the first by accession; a firm reading outranks a possible one.
    const sorted = [...g].sort((a, b) => (a.arm === "S" ? 0 : 1) - (b.arm === "S" ? 0 : 1) || a.accession.localeCompare(b.accession));
    for (const p of sorted.slice(1)) p.status = "repeat";
  }
  return base;
}

/** The dollar-volume bucket words for the page. */
export const COST_WORDS = "Costs charged per round trip: 2% when the stock traded under $250 thousand that day (or the figure is missing), 1% up to $1 million, 0.5% above.";

// ---------------------------------------------------------------- grading one entry

export type Close = { day: string; close: number };
export type Split = { day: string; factor: number };
export type Entry = { accession: string; symbol: string; arm: Arm; entryDay: string; entryClose: number; benchmark: string; benchClose: number | null; dollarVolume: number | null };
export type HorizonResult =
  | { h: Horizon; state: "pending" }
  | { h: Horizon; state: "graded"; stock: number; bench: number; cost: number; excess: number; exitDay: string; gone: boolean }
  | { h: Horizon; state: "excluded"; why: "split-like move with no stored split" | "no benchmark close" | "no stock close" };

/** Is `day` (a session) at least `n` sessions after `from`? */
const sessionsUpTo = (from: string, to: string): string[] => {
  const out: string[] = [];
  for (let d = nextSession(from); d <= to; d = nextSession(d)) out.push(d);
  return out;
};

/**
 * The stock's closes on the entry session's share basis. A split with factor f on day d (marketstack: new shares per
 * old share, so a 1-for-10 reverse split is 0.1) multiplies every close from d on by f. Returns null at the first
 * split-like move (+300% or more, -80% or less, day over day) with no stored split that day.
 */
export function adjustedCloses(closes: readonly Close[], splits: readonly Split[], entryDay: string): { closes: Close[]; badDay: string | null } {
  const sorted = [...closes].filter((c) => c.day >= entryDay && c.close > 0).sort((a, b) => (a.day < b.day ? -1 : 1));
  // The same split dated by two stores a few days apart is one split (split-after.ts SAME_SPLIT_DAYS): the earliest stands.
  const kept: Split[] = [];
  for (const s of [...splits].filter((x) => x.day > entryDay && Number.isFinite(x.factor) && x.factor > 0 && x.factor !== 1).sort((a, b) => (a.day < b.day ? -1 : 1))) {
    if (kept.some((k) => Math.abs(k.factor - s.factor) < 1e-9 && Math.abs(Date.parse(k.day) - Date.parse(s.day)) <= SAME_SPLIT_DAYS * 86_400_000)) continue;
    kept.push(s);
  }
  const splitDays = new Map(kept.map((s) => [s.day, s.factor]));
  const out: Close[] = [];
  let mult = 1;
  let prev: Close | null = null;
  for (const c of sorted) {
    let f = 1;
    for (const [d, factor] of splitDays) if (d > (prev?.day ?? entryDay) && d <= c.day) f *= factor;
    mult *= f;
    if (prev) {
      const raw = c.close / prev.close;
      // The raw move with any split that day taken out: a stored split explains its own jump.
      const move = raw * f - 1;
      if (f === 1 && (move >= 3 || move <= -0.8)) return { closes: out, badDay: c.day };
    }
    out.push({ day: c.day, close: c.close * mult });
    prev = c;
  }
  return { closes: out, badDay: null };
}

/** The close standing for session `day`: that session's, else the newest in the STALE_SESSIONS before it. */
function closeAt(closes: readonly Close[], day: string): Close | null {
  let floor = day;
  for (let i = 0; i < STALE_SESSIONS; i++) floor = previousSession(floor);
  let best: Close | null = null;
  for (const c of closes) if (c.day <= day && c.day >= floor && (!best || c.day > best.day)) best = c;
  return best;
}

/**
 * Grade one entry at one horizon, as of `today` (the newest session whose closes are final). Pending until the horizon
 * session has passed and (for a stock with no close there) until GONE_SESSIONS more have passed with nothing stored.
 */
export function gradeAt(e: Entry, h: Horizon, stockCloses: readonly Close[], benchCloses: readonly Close[], splits: readonly Split[], today: string): HorizonResult {
  const day = sessionsAfter(e.entryDay, h);
  if (day > today) return { h, state: "pending" };
  const adj = adjustedCloses([{ day: e.entryDay, close: e.entryClose }, ...stockCloses.filter((c) => c.day !== e.entryDay)], splits, e.entryDay);
  if (adj.badDay && adj.badDay <= day) return { h, state: "excluded", why: "split-like move with no stored split" };
  const b0 = e.benchClose ?? benchCloses.find((c) => c.day === e.entryDay)?.close ?? null;
  const bh = closeAt(benchCloses, day);
  if (b0 == null || !(b0 > 0) || !bh) return { h, state: "excluded", why: "no benchmark close" };
  let exit = closeAt(adj.closes, day);
  let gone = false;
  if (!exit) {
    const after = adj.closes.some((c) => c.day > day);
    const waited = sessionsUpTo(day, today).length >= GONE_SESSIONS;
    if (after) return { h, state: "excluded", why: "no stock close" };
    if (!waited) return { h, state: "pending" };
    const last = adj.closes.filter((c) => c.day <= day).at(-1) ?? null;
    if (!last) return { h, state: "excluded", why: "no stock close" };
    // Gone only when nothing is stored in the GONE_SESSIONS up to h (register); a close 6 to 10 sessions old is neither.
    let gFloor = day;
    for (let i = 0; i < GONE_SESSIONS; i++) gFloor = previousSession(gFloor);
    if (last.day > gFloor) return { h, state: "excluded", why: "no stock close" };
    exit = last;
    gone = true;
  }
  const stock = exit.close / e.entryClose - 1;
  const bench = bh.close / b0 - 1;
  const cost = costFor(e.dollarVolume);
  return { h, state: "graded", stock, bench, cost, excess: stock - bench - cost, exitDay: exit.day, gone };
}

// ---------------------------------------------------------------- the statistic and the verdict

export type ArmStats = { n: number; mean: number | null; median: number | null; sd: number | null };
export type HorizonStats = { h: Horizon; S: ArmStats; F: ArmStats; Spossible: ArmStats; diff: number | null; t: number | null; p: number | null; pBH: number | null; enough: boolean; pass: boolean };

function stats(xs: readonly number[]): ArmStats {
  const n = xs.length;
  if (!n) return { n, mean: null, median: null, sd: null };
  const mean = xs.reduce((a, b) => a + b, 0) / n;
  const s = [...xs].sort((a, b) => a - b);
  const median = n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
  const sd = n > 1 ? Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1)) : null;
  return { n, mean, median, sd };
}

/** Standard normal upper tail (Abramowitz-Stegun 26.2.17, error under 7.5e-8). */
export function normalUpper(z: number): number {
  if (z < 0) return 1 - normalUpper(-z);
  const t = 1 / (1 + 0.2316419 * z);
  const d = 0.3989422804014327 * Math.exp((-z * z) / 2);
  return d * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
}

/** Welch's t of mean(a) - mean(b) and its one-sided p (normal approximation, as registered). */
export function welch(a: ArmStats, b: ArmStats): { diff: number | null; t: number | null; p: number | null } {
  if (a.mean == null || b.mean == null || a.sd == null || b.sd == null) return { diff: a.mean != null && b.mean != null ? a.mean - b.mean : null, t: null, p: null };
  const diff = a.mean - b.mean;
  const se = Math.sqrt(a.sd ** 2 / a.n + b.sd ** 2 / b.n);
  if (!(se > 0)) return { diff, t: null, p: null };
  const t = diff / se;
  return { diff, t, p: normalUpper(t) };
}

export type GradedRow = { arm: Arm; results: readonly HorizonResult[] };

export function summarise(rows: readonly GradedRow[]): HorizonStats[] {
  const per = HORIZONS.map((h) => {
    const pick = (arm: Arm) => rows.filter((r) => r.arm === arm).flatMap((r) => r.results.filter((x): x is Extract<HorizonResult, { state: "graded" }> => x.h === h && x.state === "graded").map((x) => x.excess));
    const S = stats(pick("S"));
    const F = stats(pick("F"));
    const Spossible = stats(pick("S-possible"));
    const w = welch(S, F);
    return { h, S, F, Spossible, ...w, pBH: null as number | null, enough: S.n >= N_FLOOR && F.n >= N_FLOOR, pass: false };
  });
  const adj = bhAdjust(per.map((x) => (x.enough ? x.p : null)));
  per.forEach((x, i) => {
    x.pBH = x.enough && x.p != null ? adj[i] : null;
    x.pass = x.enough && x.diff != null && x.diff > 0 && x.t != null && x.t > T_BAR && x.pBH != null && x.pBH <= BH_Q;
  });
  return per;
}

export type ForwardVerdict = { id: string; verdict: "passed" | "passed in part" | "did not pass" | "too few to tell"; judgedOn: string; why: "120-session N reached" | "deadline"; horizons: HorizonStats[]; passed: Horizon[]; note: string; also?: AlsoReported };

/**
 * What two later entries say MUST stand beside the verdict (algo14): 2026-12-14-smalldeals-firm-machine-labels (the
 * entries written before the machine labels, and the gate's precision by label source) and
 * 2026-12-14-smalldeals-keyword-discovery (the entries the reader's own walk found, and the count by how each was
 * found). The verdict itself is over all entries, as first registered.
 */
export type SubsetReading = { what: string; entries: number; verdict: ForwardVerdict["verdict"]; horizons: HorizonStats[]; note: string };
export type AlsoReported = { machineLabelsAt: string | null; beforeMachineLabels: SubsetReading; ownWalk: SubsetReading; byFoundBy: Record<string, number>; precision: Array<{ cls: string; source: "hand" | "machine"; labelled: number; right: number; precision: number | null }> };

/** The same scoring over part of the judged entries; a part under the N floor says "too few to tell". */
export function subsetReading(what: string, rows: readonly GradedRow[], today: string, why: ForwardVerdict["why"]): SubsetReading {
  const v = verdictOf(summarise(rows), today, why);
  return { what, entries: rows.length, verdict: v.verdict, horizons: v.horizons, note: v.note };
}

/** Ready to judge: the 120-session horizon has N_FLOOR graded in both arms, or the deadline has come. */
export function readyToJudge(per: readonly HorizonStats[], today: string): "120-session N reached" | "deadline" | null {
  const last = per.find((x) => x.h === 120);
  if (last && last.S.n >= N_FLOOR && last.F.n >= N_FLOOR) return "120-session N reached";
  if (today >= JUDGE_BY) return "deadline";
  return null;
}

export function verdictOf(per: HorizonStats[], today: string, why: ForwardVerdict["why"]): ForwardVerdict {
  const passed = per.filter((x) => x.pass).map((x) => x.h);
  const enough = per.filter((x) => x.enough);
  const verdict: ForwardVerdict["verdict"] = !enough.length ? "too few to tell" : passed.length === HORIZONS.length ? "passed" : passed.length ? "passed in part" : "did not pass";
  const note = per.map((x) => `${x.h} sessions: ${x.enough ? `S ${x.S.n}, F ${x.F.n}, difference ${x.diff == null ? "n/a" : (x.diff * 100).toFixed(2) + "%"}, t ${x.t == null ? "n/a" : x.t.toFixed(2)}, BH p ${x.pBH == null ? "n/a" : x.pBH.toFixed(3)}${x.pass ? " (pass)" : ""}` : `too few (S ${x.S.n}, F ${x.F.n})`}`).join("; ");
  return { id: FORWARD_ID, verdict, judgedOn: today, why, horizons: per, passed, note };
}

/** The newest session whose closes are final at this moment (closes are written after 16:00 New York). */
export function finalSession(ms: number): string {
  const { day, minute } = newYorkNow(ms);
  if (isSession(day) && minute >= 16 * 60 + 30) return day;
  return previousSession(day);
}

// ---------------------------------------------------------------- what the tab shows before judging (counts only)

export type Progress = { entered: Record<Arm, number>; graded: Array<{ h: Horizon; S: number; F: number; Spossible: number; excluded: number }>; notEntered: Partial<Record<EntryStatus, number>>; firstEntry: string | null };

export function progressOf(statuses: ReadonlyArray<{ status: EntryStatus; arm: Arm | null; entryDay: string }>, rows: readonly GradedRow[]): Progress {
  const entered: Record<Arm, number> = { S: 0, F: 0, "S-possible": 0 };
  const notEntered: Partial<Record<EntryStatus, number>> = {};
  let firstEntry: string | null = null;
  for (const s of statuses) {
    if (s.status === "entered" && s.arm) {
      entered[s.arm]++;
      if (!firstEntry || s.entryDay < firstEntry) firstEntry = s.entryDay;
    } else if (s.status !== "before-start") notEntered[s.status] = (notEntered[s.status] ?? 0) + 1;
  }
  const graded = HORIZONS.map((h) => {
    const at = (arm: Arm) => rows.filter((r) => r.arm === arm && r.results.some((x) => x.h === h && x.state === "graded")).length;
    const excluded = rows.filter((r) => r.results.some((x) => x.h === h && x.state === "excluded")).length;
    return { h, S: at("S"), F: at("F"), Spossible: at("S-possible"), excluded };
  });
  return { entered, graded, notEntered, firstEntry };
}

export const STATUS_WORDS: Record<EntryStatus, string> = {
  entered: "entered",
  "before-start": "filed before the test began",
  "out-of-band": "the close before the deal was outside $0.01 to $5",
  "not-a-test-class": "not a strategic or financing deal",
  "both-arms-same-session": "a strategic and a financing deal on the same day",
  repeat: "a second filing about the same day's deal",
  "no-close": "no stored close for its first session",
};

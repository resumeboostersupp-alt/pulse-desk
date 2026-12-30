// The forward record of a family's references and flags, graded from settled bets. Description until the registered
// judge date; the verdict words come only from the register's own bar (types.ts SPECS). Statistics are the shared
// harness's (Wilson interval) and bet-value's clustered mean. Pure.
import type { StartState } from "../game-start.ts";
import { feePerShare, fmtCents, groupedMean } from "../bet-value.ts";
import { wilson } from "../harness.ts";
import { flagResult, MARGIN } from "./mismatch.ts";
import { CLOSES_BY, RECORD_FROM, SPECS, type Family, type FamilyRecord } from "./types.ts";

/** One bet's first reference, with the quote beside it and how the bet settled (null: not settled or voided). */
export type RefRow = { family: Family; day: string; p: number; bid: number | null; ask: number | null; closesAt: string | null; yes: boolean | null; /** algo26, games only: where the row stood against the start. */ start?: StartState };
/** One flag as written, and how the bet settled. */
export type FlagRow = { family: Family; at: string; side: "yes" | "no"; cost: number; closesAt: string | null; yes: boolean | null; venue?: string; price?: number; low?: number; high?: number; gradedAt?: string | null; /** algo26, games only: where the flag stood against the start. */ start?: StartState };

/** algo26 (register 2026-12-30-algo26-rows-after-the-start): a row on a game is one of its entry's only when stored times show it was written more than an hour before the start. */
export const inWindow = (r: { family: Family; start?: StartState }): boolean => r.family !== "sports" || r.start === "ahead";

/**
 * algo12: a flag as its entry judges it, or null when it is not one of the entry's: the bet closed by 06-15 (a flag with
 * no close is not counted) and was graded by the judge date, and Kalshi is charged 0.07 x c x (1 - c), the only rate the
 * entries name. A Kalshi flag written on a series' lower rate that does not clear the 2 cents at 0.07 is no flag.
 */
export function asEntered(f: FlagRow, judgeOn: string): FlagRow | null {
  if (!f.closesAt || f.closesAt > CLOSES_BY || (f.gradedAt != null && f.gradedAt.slice(0, 10) > judgeOn)) return null;
  if (f.venue !== "kalshi" || f.price == null || f.low == null || f.high == null) return f;
  const cost = f.price + feePerShare("kalshi", f.price, null);
  return (f.side === "yes" ? f.low : 1 - f.high) - cost < MARGIN - 1e-9 ? null : { ...f, cost };
}

const clip = (p: number) => Math.max(0.001, Math.min(0.999, p));
const logLoss = (p: number, y: boolean) => -Math.log(y ? clip(p) : 1 - clip(p));
const brier = (p: number, y: boolean) => (p - (y ? 1 : 0)) ** 2;
const dateOf = (iso: string | null) => (iso ?? "").slice(0, 10);

/** Splits rows at the median key; the median key goes wholly to the earlier half. */
export function halves<T>(rows: T[], key: (r: T) => string): [T[], T[]] {
  const sorted = [...rows].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
  if (!sorted.length) return [[], []];
  const m = key(sorted[Math.ceil(sorted.length / 2) - 1]);
  return [sorted.filter((r) => key(r) <= m), sorted.filter((r) => key(r) > m)];
}

const some = (n: number, words: string) => (n ? [`${n} ${words}`] : []);
/** What was left out of a game record and what it would read with those rows in. */
export function asideWords(a: NonNullable<FamilyRecord["aside"]>): string {
  const n = a.inside + a.started + a.unknown;
  const parts = [...some(a.started, "written after the start"), ...some(a.inside, "within the hour before it"), ...some(a.unknown, "with no start on record")];
  return `Left out: ${n} ${n === 1 ? "flag" : "flags"} not shown to be written over an hour before the game (${parts.join(", ")}).${a.withThem == null ? "" : ` With them in, which decides nothing: ${fmtCents(a.withThem)} a share on ${a.withThemGraded} settled.`}`;
}

export function familyRecord(family: Family, refs: RefRow[], flags: FlagRow[], now: number): FamilyRecord {
  const spec = SPECS[family];
  const myRefs = refs.filter((r) => r.family === family && r.day >= RECORD_FROM && inWindow(r));
  const scored = myRefs.filter((r) => r.yes != null && r.bid != null && r.ask != null);
  const avg = (f: (r: RefRow) => number) => (scored.length ? scored.reduce((s, r) => s + f(r), 0) / scored.length : null);
  const mid = (r: RefRow) => ((r.bid as number) + (r.ask as number)) / 2;
  const stored = flags.filter((f) => f.family === family && f.at.slice(0, 10) >= RECORD_FROM);
  const mine = stored.filter(inWindow);
  const out = stored.filter((f) => !inWindow(f));
  const every = out.length ? stored.filter((f) => f.yes != null) : [];
  const aside = family !== "sports" ? undefined : {
    inside: out.filter((f) => f.start === "inside").length,
    started: out.filter((f) => f.start === "started").length,
    unknown: out.filter((f) => f.start !== "inside" && f.start !== "started").length,
    withThem: every.length ? groupedMean(every.map((f) => ({ v: flagResult(f, f.yes as boolean), q: dateOf(f.closesAt) || f.at.slice(0, 10) }))).mean : null,
    withThemGraded: every.length,
  };
  const graded = mine.filter((f) => f.yes != null);
  const xs = graded.map((f) => ({ v: flagResult(f, f.yes as boolean), q: dateOf(f.closesAt) || f.at.slice(0, 10), cost: f.cost, won: (f.side === "yes") === f.yes }));
  const g = groupedMean(xs.map((x) => ({ v: x.v, q: x.q })));
  const won = xs.filter((x) => x.won).length;
  const w = wilson(won, xs.length);
  const paid = xs.length ? xs.reduce((s, x) => s + x.cost, 0) / xs.length : null;
  // The verdict, only on or after the judge date and only on flags that closed in time.
  let state: FamilyRecord["state"] = "collecting";
  let judgedT: number | null = null;
  if (now >= Date.parse(`${spec.judgeOn}T00:00:00Z`)) {
    const inTime = graded.map((f) => asEntered(f, spec.judgeOn)).filter((f): f is FlagRow => f != null);
    const rows = inTime.map((f) => ({ v: flagResult(f, f.yes as boolean), q: dateOf(f.closesAt) }));
    const [a, b] = halves(rows, (r) => r.q);
    const all = groupedMean(rows);
    const ga = groupedMean(a);
    const gb = groupedMean(b);
    const clears = (x: { mean: number; se: number }) => x.se > 0 && x.mean / x.se >= 2;
    judgedT = all.se > 0 ? all.mean / all.se : null;
    if (ga.groups < spec.minDates || gb.groups < spec.minDates || rows.length < spec.minFlags) state = "too few to tell";
    // The family's Benjamini-Hochberg step across the five primaries is applied by the caller that sees all five.
    else state = clears(all) && clears(ga) && clears(gb) ? "passed" : "no edge";
  }
  const cents = fmtCents;
  const said =
    state === "collecting"
      ? !mine.length
        ? `No mismatch flagged yet. Judged on ${spec.judgeOn}.`
        : !xs.length
          ? `${mine.length} flagged, none settled yet. Judged on ${spec.judgeOn}.`
          : `${mine.length} flagged, ${xs.length} settled: the flagged side won ${won} of ${xs.length} against an average cost of ${((paid ?? 0) * 100).toFixed(0)}¢; ${cents(g.mean)} a share after fees so far. Too early to judge (${spec.judgeOn}).`
      : state === "passed"
        ? `Passed its own bar on ${xs.length} settled flags: ${cents(g.mean)} a share after fees.`
        : state === "no edge"
          ? `Did not pass: ${cents(g.mean)} a share after fees on ${xs.length} settled flags.`
          : `Too few settled flags to tell (${xs.length}).`;
  const line = aside && out.length ? `${said} ${asideWords(aside)}` : said;
  return {
    family,
    testId: spec.testId,
    state,
    judgedT,
    judgeOn: spec.judgeOn,
    refs: myRefs.length,
    refsGraded: scored.length,
    logLossRef: avg((r) => logLoss(r.p, r.yes as boolean)),
    logLossMid: avg((r) => logLoss(mid(r), r.yes as boolean)),
    brierRef: avg((r) => brier(r.p, r.yes as boolean)),
    brierMid: avg((r) => brier(mid(r), r.yes as boolean)),
    flags: mine.length,
    graded: xs.length,
    won,
    winRate: w.p,
    winLo: w.lo,
    winHi: w.hi,
    paid,
    result: xs.length ? g.mean : null,
    resultSe: xs.length && g.groups >= 2 ? g.se : null,
    perDollar: xs.length ? xs.reduce((s, x) => s + x.v / x.cost, 0) / xs.length : null,
    dates: g.groups,
    from: mine.map((f) => f.at).sort()[0] ?? null,
    ...(aside ? { aside } : {}),
    line,
  };
}

/**
 * The family step of the register: a family is "passed" only if its own bar is met AND its one-sided p survives
 * Benjamini-Hochberg at q = 0.10 across the five primaries (a family not at "passed" counts as p = 1).
 */
export function applyFamilyRule(records: FamilyRecord[], q = 0.1): FamilyRecord[] {
  const pOf = (r: FamilyRecord) => {
    if (r.state !== "passed" || r.judgedT == null) return 1;
    const t = r.judgedT;
    // One-sided normal tail.
    const k = 1 / (1 + 0.2316419 * Math.abs(t));
    const tail = 0.3989422804014327 * Math.exp((-t * t) / 2) * k * (0.31938153 + k * (-0.356563782 + k * (1.781477937 + k * (-1.821255978 + k * 1.330274429))));
    return t >= 0 ? tail : 1 - tail;
  };
  const order = records.map((r, i) => ({ p: pOf(r), i })).sort((a, b) => a.p - b.p);
  let keep = 0;
  order.forEach((x, rnk) => {
    if (x.p <= ((rnk + 1) / records.length) * q) keep = rnk + 1;
  });
  const ok = new Set(order.slice(0, keep).map((x) => x.i));
  return records.map((r, i) => (r.state === "passed" && !ok.has(i) ? { ...r, state: "no edge" as const, line: `${r.line} It did not survive the check across the five families, so it does not count as passed.` } : r));
}

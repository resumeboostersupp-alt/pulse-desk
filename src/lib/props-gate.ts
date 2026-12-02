// Register entry 2026-12-02-props-model-gate (plan item 8). Pure parts only:
//   - the stacked chance: logit(p) = logit(crowd) + b x (logit(model) - logit(crowd));
//   - fitting b on the LEARN weeks (2026 weeks 9-12), held between 0 and the registered cap of 0.5 (with b = 0 the
//     stack is the crowd, the registered floor), then frozen;
//   - the fixed yardstick's near-even rung at T-6h from hourly candles (the old script's T: the contract's close
//     time), found by a bisection over the ladder so a player needs a handful of candle reads, not all of them;
//   - which units are LEARN and which are EXAM, and when the entry is decided.
// The collector that freezes the candles is props-gate.server.ts; the scoring is scripts/backtest-props-gate.mjs.
import { afterWeek, passRule, simulatedNull, type RuleResult, type ScoreUnit, type Stat } from "./props-score.ts";

export const REGISTER_ID = "2026-12-02-props-model-gate";
export const B_CAP = 0.5;
export const MAX_WIDTH = 0.1;
export const LEARN_WEEKS = [9, 10, 11, 12];
export const EXAM_FIRST_WEEK = 13;
export const NEEDED = 2850;
export const VOID_UNDER = 2000;
/** Super Bowl LXI, Sunday 14 February 2027 (check against the published schedule before deciding). Decided the Tuesday after. */
export const SUPER_BOWL = "2027-02-14";
export const DECIDE_AT_SUPER_BOWL = Date.parse(`${SUPER_BOWL}T00:00:00Z`) + 2 * 86400000 + 10 * 3600_000;
/** The extension: model and b frozen, through 2027 regular-season week 8. */
export const DECIDE_EXTENDED = afterWeek(2027, 8);

const clampP = (p: number) => Math.min(1 - 1e-6, Math.max(1e-6, p));
const logit = (p: number) => Math.log(clampP(p) / (1 - clampP(p)));
const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));

export function stacked(crowd: number, model: number, b: number): number {
  return sigmoid(logit(crowd) + b * (logit(model) - logit(crowd)));
}

/**
 * The b with the lowest mean log loss of the stacked chance on the given units, searched on [0, 0.5]. The loss is
 * convex in b (a logistic loss in one coefficient with a fixed offset), so a golden-section search finds it.
 */
export function fitB(units: Array<{ crowd: number; model: number; yes: boolean }>): number {
  if (!units.length) return 0;
  const loss = (b: number) => units.reduce((s, u) => s - Math.log(clampP(u.yes ? stacked(u.crowd, u.model, b) : 1 - stacked(u.crowd, u.model, b))), 0);
  let lo = 0;
  let hi = B_CAP;
  const g = (Math.sqrt(5) - 1) / 2;
  let x1 = hi - g * (hi - lo);
  let x2 = lo + g * (hi - lo);
  let f1 = loss(x1);
  let f2 = loss(x2);
  for (let i = 0; i < 80; i++) {
    if (f1 <= f2) {
      hi = x2;
      x2 = x1;
      f2 = f1;
      x1 = hi - g * (hi - lo);
      f1 = loss(x1);
    } else {
      lo = x1;
      x1 = x2;
      f1 = f2;
      x2 = lo + g * (hi - lo);
      f2 = loss(x2);
    }
  }
  const b = (lo + hi) / 2;
  // The ends are checked too, so a best fit on the cap or at zero is returned exactly.
  const best = [[0, loss(0)], [b, loss(b)], [B_CAP, loss(B_CAP)]].sort((a, c) => a[1] - c[1])[0][0];
  return Math.min(B_CAP, Math.max(0, best));
}

// ---- The near-even rung at T-6h ----

export type Quote = { bid: number; ask: number } | null;
const midOf = (q: Quote) => (q && Number.isFinite(q.bid) && Number.isFinite(q.ask) ? (q.bid + q.ask) / 2 : null);
export const usableQuote = (q: Quote) => !!q && Number.isFinite(q.bid) && Number.isFinite(q.ask) && q.ask >= q.bid && q.ask > 0 && q.ask - q.bid <= MAX_WIDTH;

/**
 * The next rung to read for one player's ladder (thresholds ascending, so the chance falls along it), or null when
 * enough has been read. `probed[i]` is undefined (not read), null (no candle) or the quote. Bisection finds where the
 * middle price crosses one half; then up to two more rungs on each side are read until each side has a usable quote
 * (width at most 0.10). With prices falling along the ladder, the usable rung nearest one half is then among those read.
 */
export function nextProbe(n: number, probed: Array<Quote | undefined>, maxReads = 10): number | null {
  const read = probed.filter((q) => q !== undefined).length;
  if (n <= 0 || read >= maxReads) return null;
  let above = -1; // highest index known with mid >= 0.5
  let below = n; // lowest index known with mid < 0.5
  for (let i = 0; i < n; i++) {
    const m = midOf(probed[i] ?? null);
    if (m == null) continue;
    if (m >= 0.5) above = Math.max(above, i);
    else below = Math.min(below, i);
  }
  const open = [] as number[];
  for (let i = above + 1; i < below; i++) if (probed[i] === undefined) open.push(i);
  if (open.length) return open[Math.floor(open.length / 2)];
  // The crossing is found (or the ladder is all one side). Make sure each side has a usable quote nearby.
  const sideNeeds = (start: number, step: number) => {
    let reads = 0;
    for (let i = start; i >= 0 && i < n && reads < 3; i += step, reads++) {
      if (probed[i] === undefined) return i;
      if (usableQuote(probed[i] ?? null)) return null;
    }
    return null;
  };
  return sideNeeds(above, -1) ?? sideNeeds(below, 1);
}

/** Among the rungs read, the usable quote whose middle is nearest one half (the lower rung on a tie). */
export function chooseNearEven(thresholds: number[], probed: Array<Quote | undefined>): { index: number; threshold: number; mid: number } | null {
  let best: { index: number; threshold: number; mid: number } | null = null;
  for (let i = 0; i < thresholds.length; i++) {
    const q = probed[i] ?? null;
    if (!usableQuote(q)) continue;
    const mid = midOf(q)!;
    if (!best || Math.abs(mid - 0.5) < Math.abs(best.mid - 0.5)) best = { index: i, threshold: thresholds[i], mid };
  }
  return best;
}

/** The hourly candle that closed at or before T-6h, as a quote. Candles ending after T-6h are never used. */
export function quoteAt(candles: Array<{ end_period_ts?: number; yes_bid?: { close_dollars?: string }; yes_ask?: { close_dollars?: string } }>, whenSec: number): Quote {
  const c = candles.filter((x) => Number(x.end_period_ts) <= whenSec).sort((a, b) => Number(a.end_period_ts) - Number(b.end_period_ts)).at(-1);
  if (!c) return null;
  const bid = Number(c.yes_bid?.close_dollars);
  const ask = Number(c.yes_ask?.close_dollars);
  return Number.isFinite(bid) && Number.isFinite(ask) ? { bid, ask } : null;
}

// ---- Phases and the decision ----

export function phaseOf(season: number, week: number): "learn" | "exam" | "extension" | "outside" {
  if (season === 2026 && LEARN_WEEKS.includes(week)) return "learn";
  if (season === 2026 && week >= EXAM_FIRST_WEEK) return "exam";
  if (season === 2027 && week >= 1 && week <= 8) return "extension";
  return "outside";
}

/** One frozen unit: the near-even rung at T-6h, with the exchange's settlement. Wide-quote units carry wide = true. */
export type GateUnit = { key: string; game: string; stat: Stat; player: string; team: string | null; pos: string | null; season: number; week: number; phase: string; crowd: number | null; wide: boolean; result: string | null; played: boolean | null };

export type GateDecision = {
  registerId: string;
  verdict: "running" | "void" | "passed" | "did not pass";
  decided: boolean;
  reason: string;
  examUnits: number;
  rule: RuleResult | null;
  placeboNull: ReturnType<typeof simulatedNull> | null;
  placeboShuffle: ReturnType<typeof inputShufflePlacebo>;
  placeboLag: { rule: RuleResult; passed: boolean; worseThanReal: boolean } | null;
};

/**
 * The registered decision. Nothing is decided without a frozen model and b. Decided after the Super Bowl if there
 * are at least 2,850 exam units; otherwise extended (model and b frozen) through 2027 week 8, and VOID if still
 * fewer than 2,000. Placebos (1) and (2) may each pass in at most 5% of 200 runs; (3), every input lagged one more
 * week, may not pass and must score worse than the real model, or the gain is called stale and the entry fails.
 */
/** Runs of placebo (2) the entry names. */
export const SHUFFLES = 200;

/**
 * Placebo (2): "inputs shuffled among same-position players within team-week". The stacked chance is rebuilt by the
 * frozen model from another same-position, same-team-week player's inputs (this unit's own crowd price and rung kept),
 * once per run. `runs[u]` holds those SHUFFLES chances for unit u, or null when the unit has no such partner (left
 * out, as in props-score shuffledPlacebo). Shuffling the finished stacked chance instead would move the other
 * player's crowd price too, which is not what the entry names.
 */
export function inputShufflePlacebo(units: ScoreUnit[], runs: Array<number[] | null>): { shuffles: number; passed: number; share: number; ok: boolean; kept: number } | null {
  const idx = units.flatMap((_, i) => (runs[i] ? [i] : []));
  if (!idx.length || idx.some((i) => runs[i]!.length !== SHUFFLES || runs[i]!.some((p) => !Number.isFinite(p)))) return null;
  let passed = 0;
  for (let s = 0; s < SHUFFLES; s++) if (passRule(idx.map((i) => ({ ...units[i], challenger: runs[i]![s] }))).pass) passed += 1;
  const share = passed / SHUFFLES;
  return { shuffles: SHUFFLES, passed, share, ok: share <= 0.05, kept: idx.length };
}

export function decideGate(args: {
  /** shuffledChances: placebo (2)'s rebuilt stacked chances for this unit, SHUFFLES of them, or null (see inputShufflePlacebo). */
  units: Array<GateUnit & { stackedChance: number | null; shuffledChances: number[] | null; laggedChance: number | null }>;
  frozen: boolean;
  now: number;
}): GateDecision {
  const base = { registerId: REGISTER_ID, rule: null, placeboNull: null, placeboShuffle: null, placeboLag: null };
  const exam = args.units.filter((u) => (u.phase === "exam" || u.phase === "extension") && !u.wide && u.crowd != null && (u.result === "yes" || u.result === "no"));
  const inSeason = exam.filter((u) => u.phase === "exam");
  if (!args.frozen) return { ...base, verdict: "running", decided: false, examUnits: exam.length, reason: "The model and b are not built and frozen yet, so no exam unit is scored." };
  let taken: typeof exam;
  if (args.now < DECIDE_AT_SUPER_BOWL) return { ...base, verdict: "running", decided: false, examUnits: exam.length, reason: `${inSeason.length} exam units so far; decided after the Super Bowl.` };
  if (inSeason.length >= NEEDED) taken = inSeason;
  else if (args.now < DECIDE_EXTENDED) return { ...base, verdict: "running", decided: false, examUnits: exam.length, reason: `${inSeason.length} exam units at the Super Bowl (fewer than ${NEEDED}); extended through 2027 week 8 with model and b frozen.` };
  else taken = exam;
  if (taken.length < VOID_UNDER) return { ...base, verdict: "void", decided: true, examUnits: taken.length, reason: `Only ${taken.length} exam units after the extension (fewer than ${VOID_UNDER}).` };
  const scored = taken.filter((u) => u.stackedChance != null);
  const units: ScoreUnit[] = scored.map((u) => ({ game: u.game, stat: u.stat, yes: u.result === "yes", crowd: u.crowd!, challenger: u.stackedChance! }));
  const rule = passRule(units);
  const placeboNull = simulatedNull(units, 200);
  const placeboShuffle = inputShufflePlacebo(units, scored.map((u) => u.shuffledChances));
  if (!placeboShuffle) return { ...base, verdict: "running", decided: false, examUnits: taken.length, rule, placeboNull, reason: `Placebo (2) cannot run: the frozen model has not supplied ${SHUFFLES} input-shuffled chances for the exam units, so nothing is decided.` };
  // Placebo (3) is judged on the units that have a lagged chance, and the real model is scored on those same units.
  const lagIdx = scored.flatMap((u, i) => (u.laggedChance != null ? [i] : []));
  if (!lagIdx.length) return { ...base, verdict: "running", decided: false, examUnits: taken.length, rule, placeboNull, placeboShuffle, reason: "Placebo (3) cannot run: the frozen model has not supplied chances from inputs lagged one extra week, so nothing is decided." };
  const lagRule = passRule(lagIdx.map((i) => ({ ...units[i], challenger: scored[i].laggedChance! })));
  const realOnLag = passRule(lagIdx.map((i) => units[i]));
  const placeboLag = { rule: lagRule, passed: lagRule.pass, worseThanReal: lagIdx.length > 0 && (lagRule.challengerBrier ?? Infinity) > (realOnLag.challengerBrier ?? -Infinity) };
  const full = { ...base, examUnits: taken.length, rule, placeboNull, placeboShuffle, placeboLag, decided: true };
  if (!placeboNull.ok || !placeboShuffle.ok || placeboLag.passed) return { ...full, verdict: "void", reason: "A placebo passed, so the method itself can make a model look better than it is." };
  if (rule.pass && !placeboLag.worseThanReal) return { ...full, verdict: "did not pass", reason: "The rule held, but the one-week-lagged inputs scored as well: the gain is stale, not news." };
  return { ...full, verdict: rule.pass ? "passed" : "did not pass", reason: rule.pass ? "Every part of the pass rule held." : "The pass rule did not hold." };
}

// The forward record of explosive-v2 (register 2026-12-07-explosive-v2-forward). Pure arithmetic: the weekly
// readings from bars, the week record, and the tally. No network, no database, no clock.
//
// It rides the exploder forward test's weekly read (src/lib/exploder-forward.server.ts): the same bars give each
// eligible stock's bar-only v2 readings, kept beside that test's own readings, and the same grader's EXPLODE60
// outcomes grade it. No extra request reaches any host.
import { cutBars, type Bars, type Scored } from "./exploder-forward.ts";
import { explode1d } from "./explosive-rules.ts";
import { stage6At } from "./explosive-lifecycle.ts";
import { BAR_ONLY, LINES, bbWidths, brier, coilBreakAt, coiledAt, maxRise3, nwT, peerJumps, quietBuyingAt, quietHighAt, stageAt, v2Chance, type IngredientId, type Stage, type V2Model } from "./explosive-v2.ts";

/** One stock's bar-only readings on D: N1..N4 (1, 0 or -1 for unknown), its largest one-session rise of the last 3, how far above its 10-session low, whether a move is under way, and its six-stage lifecycle stage (explosive-lifecycle.ts). */
export type V2Bar = [n1: number, n2: number, n3: number, n4: number, rise3: number | null, ranBy: number | null, ignition: number, stage6?: number];

const tri = (x: boolean | null) => (x == null ? -1 : x ? 1 : 0);
const r4 = (x: number | null) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e4) / 1e4);

export function v2BarReading(bars: Bars, day: string): V2Bar | null {
  const b = cutBars(bars, day);
  const i = b.days.length - 1;
  if (i < LINES.minBars - 1 || b.days[i] !== day) return null;
  const c = b.closes;
  const v = b.volumes;
  const w = bbWidths(c);
  const ex = explode1d(c);
  const st = stageAt(c, v, i, ex[i] === true, false);
  const s6 = stage6At(c, v, i, ex[i] === true, w).stage;
  return [tri(coiledAt(w, i)), tri(coilBreakAt(c, w, i)), tri(quietBuyingAt(c, v, i)), tri(quietHighAt(c, v, i)), r4(maxRise3(c, i)), r4(st.ranBy), st.stage === "ignition" ? 1 : 0, s6];
}

export const STAGE_CHAR: Record<Stage, string> = { fuel: "f", ignition: "i", ran: "r", quiet: "q" };
export const CHAR_STAGE: Record<string, Stage> = { f: "fuel", i: "ignition", r: "ran", q: "quiet" };

/** The week as stored (estimates kind 'explosive-v2-week'), aligned to the exploder week's member order. */
export type V2Week = {
  day: string;
  registerId: string;
  /** True when v2 has no bar-only ingredient for EXPLODE60: v2 equals v1 and nothing is judged. */
  same: boolean;
  uses: IngredientId[];
  symbols: string[];
  closes: number[];
  v1: number[];
  v1Chance: number[];
  v2: number[];
  /** N1..N5 per stock: '1', '0' or '-' (unknown), five characters. */
  flags: string[];
  stage: string;
  /** Six-stage lifecycle per stock, '1'..'6', '0' unknown (register 2026-12-07-explosive-lifecycle-history). */
  stage6: string;
  ranBy: Array<number | null>;
  /** Stocks with readings / stocks in the exploder week. */
  covered: number;
};

const flagChar = (x: number | boolean | null | undefined) => (x === 1 || x === true ? "1" : x === 0 || x === false ? "0" : "-");

/**
 * Builds the week from the exploder week's ranked v1 scores (every eligible stock), its member order, the v2 bar
 * readings and each stock's industry. `model` and `v1Model` are the frozen EXPLODE60 fits from the history file.
 */
export function buildV2Week(day: string, registerId: string, members: ReadonlyArray<{ symbol: string; close: number }>, ranked: readonly Scored[], readings: ReadonlyMap<string, V2Bar>, industry: (s: string) => string | null, model: V2Model, v1Model: V2Model): V2Week {
  const score = new Map(ranked.map((r, k) => [r.symbol, { s: r.score, k }]));
  const topN = Math.floor(ranked.length * 0.1);
  const peers = peerJumps(members.map((m) => {
    const r = readings.get(m.symbol);
    return { ind: industry(m.symbol), rise3: r && r[4] != null ? r[4] : NaN };
  }));
  const out: V2Week = { day, registerId, same: !model.uses.some((id) => BAR_ONLY.includes(id)), uses: model.uses, symbols: [], closes: [], v1: [], v1Chance: [], v2: [], flags: [], stage: "", stage6: "", ranBy: [], covered: 0 };
  members.forEach((m, k) => {
    const sc = score.get(m.symbol);
    const r = readings.get(m.symbol) ?? null;
    if (r) out.covered++;
    const v1 = sc ? sc.s : NaN;
    const flags: Partial<Record<IngredientId, boolean | null>> = r ? { N1: r[0] === 1, N2: r[1] === 1, N3: r[2] === 1, N4: r[3] === 1, N5: peers[k] } : {};
    const top = sc != null && sc.k < topN;
    const stage: Stage = r ? (r[5] != null && r[5] >= LINES.ranRise ? "ran" : r[6] === 1 ? "ignition" : top ? "fuel" : "quiet") : top ? "fuel" : "quiet";
    out.symbols.push(m.symbol);
    out.closes.push(m.close);
    out.v1.push(Math.round(v1 * 1e4) / 1e4);
    out.v1Chance.push(Math.round(v2Chance(v1Model, v1, {}) * 1e4) / 1e4);
    out.v2.push(Math.round(v2Chance(model, v1, flags) * 1e4) / 1e4);
    out.flags.push(r ? `${flagChar(r[0])}${flagChar(r[1])}${flagChar(r[2])}${flagChar(r[3])}${flagChar(peers[k])}` : "-----");
    out.stage += STAGE_CHAR[stage];
    out.stage6 += r && r[7] != null ? String(r[7]) : "0";
    out.ranBy.push(r ? r[5] : null);
  });
  return out;
}

/** The exploder week's outcome as its grader stores it: per member, status (o/s/n) and EXPLODE60 (1/0). */
export type ExploderOutcome = { g: string; s: string; e: string; c: string };

export type V2WeekScore = { day: string; n: number; v2: number; v1: number; base: number; top20: { v2: number | null; v1: number | null; base: number | null } };

/** Mean Brier of v2, v1 recalibrated and the base on one graded week; members not graded ('s' still running) are left out. */
export function scoreWeek(w: V2Week, o: ExploderOutcome, base: number): V2WeekScore | null {
  if (w.same) return null;
  const idx: number[] = [];
  for (let k = 0; k < w.symbols.length; k++) if (o.s[k] === "o" || o.s[k] === "n") idx.push(k);
  if (!idx.length) return null;
  let a = 0;
  let b = 0;
  let c = 0;
  for (const k of idx) {
    const y = o.e[k] === "1" ? 1 : 0;
    a += brier(w.v2[k], y);
    b += brier(w.v1Chance[k], y);
    c += brier(base, y);
  }
  const rate = (sel: number[]) => (sel.length ? sel.filter((k) => o.e[k] === "1").length / sel.length : null);
  const top = (vals: number[]) => [...idx].sort((p, q) => vals[q] - vals[p] || (w.symbols[p] < w.symbols[q] ? -1 : 1)).slice(0, LINES.top);
  return { day: w.day, n: idx.length, v2: a / idx.length, v1: b / idx.length, base: c / idx.length, top20: { v2: rate(top(w.v2)), v1: rate(top(w.v1)), base: rate(idx) } };
}

export type V2ForwardStatus = "collecting" | "HOLDS FORWARD" | "NO EDGE" | "TOO FEW TO TELL" | "V2 EQUALS V1";
export type V2ForwardTally = {
  weeksWritten: number;
  weeksGraded: number;
  gainV1: { mean: number | null; t: number | null };
  gainBase: number | null;
  halves: [number | null, number | null];
  top20: { v2: number | null; v1: number | null; base: number | null };
  status: V2ForwardStatus;
  why: string;
};

export const JUDGE_WEEKS = 26;
export const JUDGE_DEADLINE = "2028-01-31";

export function v2ForwardTally(weeks: readonly V2Week[], scores: readonly V2WeekScore[], today: string): V2ForwardTally {
  const all = [...scores].sort((a, b) => (a.day < b.day ? -1 : 1));
  // tabs7-b (dataaudit9 O5): "Judged at 26 graded weeks": the figures and the verdict use the first 26 graded weeks;
  // later weeks are counted (weeksGraded) but do not move them.
  const sorted = all.slice(0, JUDGE_WEEKS);
  const g = sorted.map((s) => s.v1 - s.v2);
  const gb = sorted.map((s) => s.base - s.v2);
  const nw = nwT(g, 4);
  const h = Math.floor(g.length / 2);
  const m = (xs: number[]) => (xs.length ? xs.reduce((x, y) => x + y, 0) / xs.length : null);
  const mt = (f: (s: V2WeekScore) => number | null) => m(sorted.map(f).filter((x): x is number => x != null));
  const same = weeks.length > 0 && weeks.every((w) => w.same);
  const base = { weeksWritten: weeks.length, weeksGraded: all.length, gainV1: { mean: nw.mean, t: nw.t }, gainBase: m(gb), halves: [m(g.slice(0, h)), m(g.slice(h))] as [number | null, number | null], top20: { v2: mt((s) => s.top20.v2), v1: mt((s) => s.top20.v1), base: mt((s) => s.top20.base) } };
  if (same) return { ...base, status: "V2 EQUALS V1", why: "The history study confirmed no bar-only ingredient for EXPLODE60, so v2 equals v1 and nothing is tested forward." };
  const judged = sorted.length >= JUDGE_WEEKS || today >= JUDGE_DEADLINE;
  if (!judged) return { ...base, status: "collecting", why: `${sorted.length} of ${JUDGE_WEEKS} graded weeks; each week is graded 60 sessions after it is written.` };
  if (sorted.length < JUDGE_WEEKS) return { ...base, status: "TOO FEW TO TELL", why: `Only ${sorted.length} graded weeks by ${JUDGE_DEADLINE}.` };
  const pass = (nw.mean ?? 0) > 0 && (nw.t ?? 0) >= 2 && (base.gainBase ?? 0) > 0 && (base.halves[0] ?? 0) > 0 && (base.halves[1] ?? 0) > 0;
  return { ...base, status: pass ? "HOLDS FORWARD" : "NO EDGE", why: pass ? "Brier gain over v1 above 0 with t at least 2, over base above 0, both halves above 0." : "Not all of: gain over v1 above 0 with t at least 2, gain over base above 0, both halves above 0." };
}

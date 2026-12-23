// Each breakout rule's test status for the page, read from the registered results (breakout-results.ts) and the
// forward tally, never typed in. Pure. "Only a PASSED rule may enter any score": breakoutCount below counts passed
// rules only, as the dated rule version "breakout-count 2026-12-05", shown beside the frozen exploder score and never
// blended into it.
import { breakoutResults } from "./breakout-results.ts";
import { correctionSentence, passWord } from "./sig1/correction.ts";
import type { BreakoutResults, ResultKind, RuleResult } from "./breakout-results-types.ts";
import { RULE_BY_ID, UNTESTED, type RuleId } from "./breakout-rules.ts";
import { UNTESTED_FLAGS, UNTESTED_WORDS, type FlagId, type ForwardTally, type RadarRow, type UntestedFlag } from "./breakout-forward.ts";

export const RULE_VERSION = "breakout-count 2026-12-05";

export type RuleStatus = {
  id: FlagId;
  kind: ResultKind;
  label: string;
  words: string;
  /** "pass" (history PASS), "no-edge", "too-few", "void", "untested", "not-read" (the rule does not apply here). */
  state: "pass" | "no-edge" | "too-few" | "void" | "untested" | "not-read";
  /** sig1: the pill word for a tested rule: "passed" only when the pass survives the whole-register correction. */
  pill?: string;
  statusText: string;
  tone: "accent" | "muted" | "down";
  /** Pooled over both halves of history: how often a sharp rise followed, how often it did not, the base. */
  hitRate: number | null;
  falseAlarm: number | null;
  baseRate: number | null;
  collapseRate: number | null;
  baseCollapseRate: number | null;
  flagged: number;
  fakeoutShare: number | null;
  beatAverage: boolean;
  overlaps: string | null;
  forward: { verdict: string; n: number; rate: number | null; baseRate: number | null } | null;
};

/** A flagged rate pooled over both halves, weighted by the flagged count. */
const pooled = (r: RuleResult, key: "rate" | "collapseRate"): number | null => {
  let num = 0;
  let den = 0;
  for (const h of r.halves) {
    const v = h[key];
    if (v == null || !Number.isFinite(v) || !h.n) continue;
    num += v * h.n;
    den += h.n;
  }
  return den ? num / den : null;
};

/** The class's base rate over both halves (every sample row). */
const basePooled = (results: BreakoutResults, kind: ResultKind, key: "upRate" | "collapseRate"): number | null => {
  let num = 0;
  let den = 0;
  for (const b of results.classes[kind]?.base ?? []) {
    const v = b[key];
    if (v == null || !Number.isFinite(v) || !b.n) continue;
    num += v * b.n;
    den += b.n;
  }
  return den ? num / den : null;
};

export function sharpWords(kind: ResultKind): string {
  return kind === "equity" ? "a close 50% higher within 60 sessions" : "a rise of two of its own typical 60-bar moves";
}

export function ruleStatus(id: FlagId, kind: ResultKind, tally: ForwardTally | null = null, results: BreakoutResults = breakoutResults): RuleStatus {
  const untested = (UNTESTED_FLAGS as readonly string[]).includes(id);
  const fwd = tally?.rules.find((r) => r.id === id && r.kind === kind) ?? null;
  const forward = fwd ? { verdict: fwd.verdict, n: fwd.compare.n, rate: fwd.compare.rate, baseRate: fwd.compare.baseRate } : null;
  const blank = { hitRate: null, falseAlarm: null, baseRate: null, collapseRate: null, baseCollapseRate: null, flagged: 0, fakeoutShare: null, beatAverage: false };
  if (untested) {
    return { id, kind, label: UNTESTED_WORDS[id as UntestedFlag], words: UNTESTED_WORDS[id as UntestedFlag], state: "untested", statusText: UNTESTED, tone: "muted", overlaps: null, forward, ...blank };
  }
  const def = RULE_BY_ID[id as RuleId];
  const r = results.classes[kind]?.rules.find((x) => x.id === id) ?? null;
  if (!r) return { id, kind, label: def.label, words: def.words, state: "not-read", statusText: "Not read for this kind of asset.", tone: "muted", overlaps: def.overlaps, forward, ...blank };
  const hit = pooled(r, "rate");
  const state: RuleStatus["state"] = r.verdict === "PASS" ? "pass" : r.verdict === "TOO FEW" ? "too-few" : r.verdict === "VOID" ? "void" : "no-edge";
  const statusText =
    state === "pass"
      ? `Passed on history (${results.registerId}): came before sharp rises more often than stocks that swing as hard${r.beatAverage ? ", and beat the average" : ", but did not beat the average return"}.${correctionSentence(results.registerId)} Being tested forward.`
      : state === "too-few"
        ? "Too few cases on history to judge."
        : state === "void"
          ? "History test void."
          : "Tested on history: no edge.";
  return {
    id,
    kind,
    label: def.label,
    words: def.words,
    state,
    statusText,
    pill: state === "pass" ? passWord(results.registerId) : state === "too-few" ? "too few" : state === "void" ? "void" : "no edge",
    tone: state === "pass" ? "accent" : "muted",
    hitRate: hit,
    falseAlarm: hit == null ? null : 1 - hit,
    baseRate: basePooled(results, kind, "upRate"),
    collapseRate: pooled(r, "collapseRate"),
    baseCollapseRate: basePooled(results, kind, "collapseRate"),
    flagged: r.halves.reduce((a, h) => a + (h.n ?? 0), 0),
    fakeoutShare: r.fake?.share ?? null,
    beatAverage: r.beatAverage,
    overlaps: def.overlaps,
    forward,
  };
}

/** The passed rules for a class (history PASS and not judged NO EDGE forward). */
export function passedRules(kind: ResultKind, tally: ForwardTally | null = null, results: BreakoutResults = breakoutResults): RuleId[] {
  return results.passed
    .filter((p) => p.kind === kind)
    .map((p) => p.id)
    .filter((id) => {
      const f = tally?.rules.find((r) => r.id === id && r.kind === kind);
      return !f || (f.verdict !== "NO EDGE" && f.verdict !== "VOID");
    });
}

/** breakout-count 2026-12-05: how many passed rules the row trips now. Null when none could be read. */
export function breakoutCount(row: Pick<RadarRow, "kind" | "flags">, tally: ForwardTally | null = null, results: BreakoutResults = breakoutResults): { count: number | null; of: number } {
  const ids = passedRules(row.kind, tally, results);
  if (!ids.length) return { count: null, of: 0 };
  let read = 0;
  let n = 0;
  for (const id of ids) {
    const v = row.flags[id];
    if (v == null) continue;
    read++;
    if (v) n++;
  }
  return { count: read ? n : null, of: ids.length };
}

/** The flags a row trips now, tested rules first (passed before others), then the untested context. */
export function tripped(row: Pick<RadarRow, "kind" | "flags">, tally: ForwardTally | null = null): RuleStatus[] {
  const order = { pass: 0, "no-edge": 1, "too-few": 2, void: 3, untested: 4, "not-read": 5 } as const;
  return (Object.keys(row.flags) as FlagId[])
    .filter((id) => row.flags[id] === true)
    .map((id) => ruleStatus(id, row.kind, tally))
    .sort((a, b) => order[a.state] - order[b.state]);
}

export const KIND_WORDS: Record<ResultKind, string> = { equity: "Stocks and funds", crypto: "Coins", futures: "Futures" };

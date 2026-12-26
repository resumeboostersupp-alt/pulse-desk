// sig15 (buy signals round 15 of 40; register 2026-12-26-sig15-blank-check-corpus): a corpus test of whether a blank-check
// company named otherwise can be told apart near $10, before any rule wider than sig13's is proposed. Every rule, label
// source, split and bar below is fixed by that entry, before the corpus is read. Pure and client-safe: no import beyond
// sig12/hand.ts, which imports nothing.
//
// Labels come from stored SEC data only, never from the name, the price or the listed directory (those are the rules
// under test): (1) the SIC code of the company's SEC filing list kept by the Form 4 reader (6770 "blank checks" marks a
// blank-check company, any other code marks it not one); (2) else the company's SEC figures kept by the fundamentals
// reader: any revenue above zero in its trailing twelve months or a stored fiscal year marks it not one (a blank-check
// company has no business before its merger); (3) else the row is unlabelled, counted and not scored.
import { blankCheckName, inTrustBand } from "../sig12/hand.ts";

export const BLANK_CHECK_SIC = "6770";
/** The bar (fixed by the entry): held-out precision, labelled rows in the corpus, marked labelled held-out rows. */
export const PASS_PRECISION = 0.95;
export const MIN_LABELLED = 300;
export const MIN_MARKED_HELD = 10;
/** The 20-session move a flat trust share stays within (sig12's flat20). */
export const FLAT20 = 0.02;

export type CorpusRow = {
  symbol: string;
  name: string;
  kind: string;
  close: number | null;
  ret20: number | null;
  verdict: number | null;
  /** The listed directory's kind codes under the identical issuer name other than the row's own (e.g. "uw"); null when the directory does not hold the row. */
  siblings: string | null;
  /** The SIC code on the company's SEC filing list as the Form 4 reader kept it (an ok read), else null. */
  sic: string | null;
  /** The largest revenue the company's kept SEC figures state (trailing twelve months or a fiscal year), null when none is kept. */
  revenue: number | null;
};

export type Label = "blank" | "operating";
export type LabelSource = "sic" | "revenue";

export function labelOf(r: Pick<CorpusRow, "sic" | "revenue">): { label: Label; source: LabelSource } | null {
  const sic = String(r.sic ?? "").trim();
  if (/^\d{3,4}$/.test(sic)) return { label: sic === BLANK_CHECK_SIC ? "blank" : "operating", source: "sic" };
  if (typeof r.revenue === "number" && Number.isFinite(r.revenue) && r.revenue > 0) return { label: "operating", source: "revenue" };
  return null;
}

const flat = (r: CorpusRow) => typeof r.ret20 === "number" && Number.isFinite(r.ret20) && Math.abs(r.ret20) <= FLAT20;
/** The listed directory holds a unit or a right under the issuer's identical name (a blank check lists as units, often with rights). */
export const unitOrRight = (r: CorpusRow): boolean => /[ur]/.test(r.siblings ?? "");
const named = (r: CorpusRow) => blankCheckName(r.name);

/** The rules, fixed by the entry. name is sig13's incumbent; the three "widen-" rules are the candidates (each holds every row name marks). */
export const RULES = {
  name: named,
  unit: unitOrRight,
  flat,
  "unit-flat": (r: CorpusRow) => unitOrRight(r) && flat(r),
  "widen-unit": (r: CorpusRow) => named(r) || unitOrRight(r),
  "widen-unit-flat": (r: CorpusRow) => named(r) || (unitOrRight(r) && flat(r)),
  "widen-flat": (r: CorpusRow) => named(r) || flat(r),
} as const satisfies Record<string, (r: CorpusRow) => boolean>;
export type RuleId = keyof typeof RULES;
export const CANDIDATES: readonly RuleId[] = ["widen-unit", "widen-unit-flat", "widen-flat"];

/** The split, fixed by the entry: FNV-1a (32-bit) of the symbol; even is the learn half, odd the held-out half. */
export function halfOf(symbol: string): "learn" | "held" {
  let h = 0x811c9dc5;
  for (const ch of String(symbol)) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h % 2 === 0 ? "learn" : "held";
}

export type Score = { marked: number; tp: number; fp: number; fn: number; precision: number | null; recall: number | null; wilsonLow: number | null };

/** Wilson's 95% lower bound for k of n (null for n = 0). */
export function wilsonLow(k: number, n: number): number | null {
  if (!(n > 0)) return null;
  const z = 1.959964;
  const p = k / n;
  const d = 1 + (z * z) / n;
  const c = p + (z * z) / (2 * n);
  const m = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return Math.max(0, (c - m) / d);
}

export function score(rows: readonly (CorpusRow & { label: Label })[], rule: (r: CorpusRow) => boolean): Score {
  let tp = 0, fp = 0, fn = 0;
  for (const r of rows) {
    const m = rule(r);
    if (m && r.label === "blank") tp++;
    else if (m) fp++;
    else if (r.label === "blank") fn++;
  }
  const marked = tp + fp;
  return { marked, tp, fp, fn, precision: marked ? tp / marked : null, recall: tp + fn ? tp / (tp + fn) : null, wilsonLow: wilsonLow(tp, marked) };
}

export type Judged = {
  corpus: number;
  labelled: { all: number; bySource: Record<LabelSource, number>; blank: number; operating: number; learn: number; held: number };
  unlabelled: { rows: number; markedBy: Record<RuleId, number> };
  learn: Record<RuleId, Score>;
  held: Record<RuleId, Score>;
  chosen: RuleId | null;
  cleared: boolean;
  verdict: string;
  /** Labelled rows a rule marks that are not blank checks, and blank checks the incumbent misses, by symbol (both halves). */
  falsePositives: Partial<Record<RuleId, string[]>>;
  nameMisses: string[];
};

/** The test on a corpus (rows outside the trust band or of another kind are left out here as well). */
export function judge(input: readonly CorpusRow[]): Judged {
  const rows = input.filter((r) => (r.kind === "stock" || r.kind === "adr") && inTrustBand(r.close));
  const lab = rows.flatMap((r) => {
    const l = labelOf(r);
    return l ? [{ ...r, label: l.label, source: l.source, half: halfOf(r.symbol) }] : [];
  });
  const unl = rows.filter((r) => !labelOf(r));
  const ids = Object.keys(RULES) as RuleId[];
  const per = (half: "learn" | "held") => Object.fromEntries(ids.map((id) => [id, score(lab.filter((r) => r.half === half), RULES[id])])) as Record<RuleId, Score>;
  const learn = per("learn");
  const held = per("held");
  // The choice is made on the learn half only: the candidate with the highest recall among those at or above the bar.
  const ok = CANDIDATES.filter((id) => (learn[id].precision ?? 0) >= PASS_PRECISION);
  const chosen = ok.length ? ok.reduce((a, b) => ((learn[b].recall ?? 0) > (learn[a].recall ?? 0) ? b : a)) : null;
  const enough = lab.length >= MIN_LABELLED;
  let cleared = false;
  let verdict: string;
  if (!enough) verdict = `not judged: ${lab.length} labelled rows, under the ${MIN_LABELLED} the entry needs`;
  else if (!chosen) verdict = `not cleared: no candidate reaches ${PASS_PRECISION} precision on the learn half`;
  else {
    const h = held[chosen];
    const adds = h.tp > held.name.tp;
    cleared = h.marked >= MIN_MARKED_HELD && (h.precision ?? 0) >= PASS_PRECISION && adds;
    verdict = cleared
      ? `cleared: ${chosen} holds ${h.tp} of ${h.marked} marked held-out rows (precision ${(h.precision ?? 0).toFixed(3)}), ${h.tp - held.name.tp} more blank checks than the name rule`
      : `not cleared: ${chosen} on the held-out half marks ${h.marked} (precision ${h.precision == null ? "none" : h.precision.toFixed(3)}, ${h.tp - held.name.tp} more blank checks than the name rule)`;
  }
  const falsePositives: Judged["falsePositives"] = {};
  for (const id of ids) {
    const fps = lab.filter((r) => RULES[id](r) && r.label !== "blank").map((r) => r.symbol).sort();
    if (fps.length) falsePositives[id] = fps.slice(0, 60);
  }
  return {
    corpus: rows.length,
    labelled: {
      all: lab.length,
      bySource: { sic: lab.filter((r) => r.source === "sic").length, revenue: lab.filter((r) => r.source === "revenue").length },
      blank: lab.filter((r) => r.label === "blank").length,
      operating: lab.filter((r) => r.label === "operating").length,
      learn: lab.filter((r) => r.half === "learn").length,
      held: lab.filter((r) => r.half === "held").length,
    },
    unlabelled: { rows: unl.length, markedBy: Object.fromEntries(ids.map((id) => [id, unl.filter((r) => RULES[id](r)).length])) as Record<RuleId, number> },
    learn,
    held,
    chosen,
    cleared,
    verdict,
    falsePositives,
    nameMisses: lab.filter((r) => r.label === "blank" && !named(r)).map((r) => r.symbol).sort().slice(0, 60),
  };
}

/** The listed directory's sibling kinds by row: symbol (page form) -> the other kind codes under its identical name. */
export function siblingIndex(rows: ReadonlyArray<readonly [string, string, string, string, 0 | 1]>, pageSymbol: (s: string) => string): Map<string, string> {
  const byName = new Map<string, Array<[string, string]>>();
  for (const [s, n, , k] of rows) {
    const list = byName.get(n) ?? [];
    list.push([pageSymbol(s), k]);
    byName.set(n, list);
  }
  const out = new Map<string, string>();
  for (const list of byName.values()) for (const [s] of list) out.set(s, [...new Set(list.filter(([o]) => o !== s).map(([, k]) => k))].sort().join(""));
  return out;
}

// "Most likely to explode next" and "Just happened" (catalysts4 stage C). Pure: the score of register entry
// 2026-12-13-catalysts4-explode-next-forward (EXPLODE_VERSION 1), the words each row shows, and the grading of a stored
// row. Every number here is the register's: change one and it is a new version and a new entry.
//
// SIZE ONLY. The score ranks the chance of a very large move either way around a dated report. It is not a direction
// call, an order or a size to trade, and it is untested until its forward record is judged.
import { cellFor, recordWords, afterWords } from "./catalyst-study.ts";
import { catalystStudy } from "./catalyst-study-results.ts";

export const EXPLODE_VERSION = 1;
export const EXPLODE_ID = "2026-12-13-catalysts4-explode-next-forward";
export const EXPLODE_KIND = "c4-explode";
export const RULE = Object.freeze({
  horizonSessions: 20,
  ownMin: 4,
  ownClip: [0.5, 3] as const,
  squeezeDays: 5,
  squeeze: 1.25,
  contractionRatio: 0.6,
  contraction: 1.15,
  shortVol: 20,
  longVol: 120,
  big: 0.25,
  mid: 0.1,
  dilutionDays: 365,
});

export type ExplodeInput = {
  symbol: string;
  name?: string | null;
  reportDate: string;
  /** "b" before the open, "a" after the close, "-" not said. */
  timing: "b" | "a" | "-";
  sessionsAway: number;
  /** The close the bucket is read from (the newest stored close). */
  close: number | null;
  /** Median |ln move| over the stock's last up to 8 reports, and how many reports it has. */
  typical: number | null;
  pastReports: number;
  daysToCover: number | null;
  /** Daily closes, oldest first, ending the newest stored session (for the volatility contraction). */
  closes: readonly number[];
  /** Newest offering paper in the last 365 days (Under $10 names only), or null; undefined when not read. */
  dilution?: { form: string; date: string } | null;
  /** Options-implied move (log), shown only. */
  implied?: number | null;
};

export type Factor = { key: "base" | "own" | "squeeze" | "contraction"; label: string; value: number; lit: boolean; words: string };
export type ExplodeRow = ExplodeInput & { bucket: "under $10" | "$10+" | null; base: number | null; score: number | null; factors: Factor[]; vol20: number | null; vol120: number | null; rank?: number; listSize?: number; topFifth?: boolean };

const sd = (xs: number[]) => {
  if (xs.length < 2) return null;
  const m = xs.reduce((a, b) => a + b, 0) / xs.length;
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1));
};
/** sd of the last n daily log returns of `closes` (needs n+1 closes). */
export function volOf(closes: readonly number[], n: number): number | null {
  if (closes.length < n + 1) return null;
  const tail = closes.slice(-(n + 1));
  const r: number[] = [];
  for (let i = 1; i < tail.length; i++) {
    if (!(tail[i] > 0) || !(tail[i - 1] > 0)) return null;
    r.push(Math.log(tail[i] / tail[i - 1]));
  }
  return sd(r);
}

const pct = (x: number, d = 0) => `${(x * 100).toFixed(d)}%`;
const clip = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/** The registered score with every factor, lit or not. */
export function scoreExplode(i: ExplodeInput): ExplodeRow {
  const bucket = i.close != null && i.close > 0 ? (i.close < 10 ? "under $10" : "$10+") : null;
  const cell = bucket ? cellFor("any", { kind: "price", label: bucket }) : null;
  const base = cell?.figures.share25 ?? null;
  const median = cell?.figures.medianAbs ?? null;
  const factors: Factor[] = [];
  factors.push({ key: "base", label: "Base rate", value: base ?? 0, lit: base != null, words: base != null ? `earnings reports of stocks ${bucket} moved 25%+ over two sessions ${pct(base, 1)} of the time (${cell!.figures.n.toLocaleString("en-US")} reports)` : "no price, so no base rate" });
  const ownRaw = i.typical != null && i.pastReports >= RULE.ownMin && median ? i.typical / median : null;
  const own = ownRaw != null ? clip(ownRaw, RULE.ownClip[0], RULE.ownClip[1]) : 1;
  factors.push({ key: "own", label: "Own past reports", value: own, lit: ownRaw != null && own > 1, words: ownRaw != null ? `its median report move ${pct(Math.exp(i.typical!) - 1, 1)} over ${i.pastReports} reports is ${own.toFixed(2)}x the usual for its bucket` : `fewer than ${RULE.ownMin} past reports stored: counted as usual` });
  const sq = i.daysToCover != null && i.daysToCover >= RULE.squeezeDays;
  factors.push({ key: "squeeze", label: "Squeeze fuel", value: sq ? RULE.squeeze : 1, lit: sq, words: i.daysToCover != null ? `short interest is ${i.daysToCover.toFixed(1)} days of volume to cover${sq ? "" : ` (under ${RULE.squeezeDays}: not counted)`}` : "no stored short interest" });
  const v20 = volOf(i.closes, RULE.shortVol), v120 = volOf(i.closes, RULE.longVol);
  const tight = v20 != null && v120 != null && v120 > 0 && v20 < RULE.contractionRatio * v120;
  factors.push({ key: "contraction", label: "Coiled", value: tight ? RULE.contraction : 1, lit: tight, words: v20 != null && v120 != null ? `the last 20 sessions swung ${(v20 / v120).toFixed(2)}x as much as the last 120${tight ? ": quiet before the date" : ""}` : `fewer than ${RULE.longVol + 1} stored closes: not counted` });
  const score = base != null ? base * own * (sq ? RULE.squeeze : 1) * (tight ? RULE.contraction : 1) : null;
  return { ...i, bucket, base, score, factors, vol20: v20, vol120: v120 };
}

/** Ranks a day's list by score (ties by symbol); marks the top fifth. Rows with no score go last, unranked. */
export function rankExplode(rows: ExplodeRow[]): ExplodeRow[] {
  const scored = rows.filter((r) => r.score != null).sort((a, b) => b.score! - a.score! || a.symbol.localeCompare(b.symbol));
  const fifth = Math.ceil(scored.length / 5);
  scored.forEach((r, i) => { r.rank = i + 1; r.listSize = scored.length; r.topFifth = i < fifth; });
  return [...scored, ...rows.filter((r) => r.score == null).sort((a, b) => a.symbol.localeCompare(b.symbol))];
}

/** One sentence of why, built only from the lit factors. */
export function whyWords(r: ExplodeRow): string {
  const when = r.sessionsAway <= 0 ? "today" : r.sessionsAway === 1 ? "next session" : `in ${r.sessionsAway} sessions`;
  const lit = r.factors.filter((f) => f.key !== "base" && f.lit).map((f) => f.words);
  const base = r.factors.find((f) => f.key === "base")!;
  return `Earnings report ${when} (${r.reportDate}${r.timing === "b" ? ", before the open" : r.timing === "a" ? ", after the close" : ""}): ${base.words}${lit.length ? `; ${lit.join("; ")}` : "; nothing else lit"}.`;
}

/** What would make the row wrong. Always at least one line. */
export function wrongWords(r: ExplodeRow): string[] {
  const out: string[] = [];
  if (r.dilution) out.push(`Dilution overhang: a ${r.dilution.form} filed ${r.dilution.date}, so the company can sell shares into a jump.`);
  if (r.timing === "-") out.push("The report's time of day is not stated, and dates can move.");
  if (r.pastReports < RULE.ownMin) out.push("Few past reports stored for this company.");
  if (r.implied != null && r.typical != null && r.implied < r.typical) out.push(`Options price a smaller move (${pct(Math.exp(r.implied) - 1, 1)}) than its usual report move.`);
  out.push("Most reports do not move 25%: even the top of this list is more likely to move less.");
  return out;
}

/** The record line for a just-identified catalyst: its type's size record and, for an earnings move, continue vs fade. */
export function justHappenedWords(type: Parameters<typeof recordWords>[0], subtype: string, price: number | null, reaction: number | null): { record: string; after: string | null } {
  return { record: recordWords(type, subtype, { price }).long, after: type === "earnings" ? afterWords(reaction) : null };
}

/** Grade a stored row: the two-session move around the report from the closes on both sides. */
export function gradeMove(before: number | null, after: number | null): { move: number; big: boolean; mid: boolean } | null {
  if (!(before != null && before > 0) || !(after != null && after > 0)) return null;
  const move = Math.abs(Math.log(after / before));
  return { move, big: move >= RULE.big, mid: move >= RULE.mid };
}

export const STUDY_SPAN = `${catalystStudy.all.first?.slice(0, 4)}-${catalystStudy.all.last?.slice(0, 4)}`;

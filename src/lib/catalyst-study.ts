// The event study's record, read for the page (catalysts4 stage B). Pure: reads the generated results file only
// (src/lib/catalyst-study-results.ts, scripts/catalyst-study.mjs, register 2026-12-13-catalysts4-event-study and
// -after-the-news). A size record, not a direction call: no part of the after-the-news test passed.
import { catalystAfterNews, catalystStudy } from "./catalyst-study-results.ts";
import { TYPE_WORD, type CatalystType } from "./catalyst-id/types.ts";
import { sharePriceTraded } from "./tests3/round3f.ts";

export const STUDY_ID = catalystStudy.registerId;
export const AFTER_ID = catalystAfterNews.registerId;

/** Cells under this many events say "too few" rather than a share. */
export const MIN_SHOWN = 30;

export type StudyKind = "any" | "beat" | "miss";
export type Bucket = { kind: "dollar volume" | "price"; label: string };

/** Which study row an identified catalyst belongs to; null when no dated history of its type is stored. */
export function studyKindOf(type: CatalystType, subtype: string): StudyKind | null {
  if (type !== "earnings") return null;
  return subtype === "beat" ? "beat" : subtype === "miss" ? "miss" : "any";
}

/** The size bucket of a stock: dollar volume when known (the study's main measure), else price. */
export function bucketOf(ctx: { dollarVolume?: number | null; price?: number | null }): Bucket | null {
  const dv = ctx.dollarVolume;
  if (dv != null && dv > 0) return { kind: "dollar volume", label: dv < 1e6 ? "under $1M a day" : dv < 1e7 ? "$1M-$10M" : dv < 1e8 ? "$10M-$100M" : "$100M+" };
  const p = ctx.price;
  if (p != null && p > 0) return { kind: "price", label: p < 10 ? "under $10" : "$10+" };
  return null;
}

type Cell = (typeof catalystStudy.cells)[number];
export function cellFor(kind: StudyKind, bucket: Bucket | null): Cell | null {
  if (!bucket) return null;
  return catalystStudy.cells.find((c) => c.type === kind && c.bucketKind === bucket.kind && c.bucket === bucket.label) ?? null;
}

const pc = (x: number | null | undefined, d = 0) => (x == null ? "–" : `${(x * 100).toFixed(d)}%`);
const pc1 = (x: number | null | undefined) => (x == null ? "–" : x < 0.1 ? `${(x * 100).toFixed(1)}%` : `${Math.round(x * 100)}%`);

/** The record behind an identified catalyst, in one or two sentences. Always says when there is no record. */
export function recordWords(type: CatalystType, subtype: string, ctx: { dollarVolume?: number | null; price?: number | null } = {}): { short: string | null; long: string } {
  const kind = studyKindOf(type, subtype);
  if (!kind) return { short: null, long: `No dated history of "${TYPE_WORD[type].toLowerCase()}" events is stored yet, so there is no record of how far such events move stocks. Only earnings reports have one.` };
  const bucket = bucketOf(ctx);
  const cell = cellFor(kind, bucket);
  const fig = cell?.figures ?? (kind === "any" ? catalystStudy.all : null);
  const label = kind === "beat" ? "earnings beats" : kind === "miss" ? "earnings misses" : "earnings reports";
  if (!fig || !fig.n) return { short: null, long: `No stored ${label}${bucket ? ` for stocks trading ${bucket.label}` : ""}.` };
  const where = cell ? `stocks trading ${bucket!.label}` : "all stocks";
  if (fig.n < MIN_SHOWN) return { short: `${fig.n} like this: too few`, long: `Only ${fig.n} stored ${label} for ${where}: too few to say how far they move.` };
  const base = cell?.h1.base;
  const verdict = cell ? cell.h1.verdict : null;
  const held = fig.held5 != null && fig.held5N >= MIN_SHOWN ? ` Of the moves of 10% or more, ${pc(fig.held5)} held at least half after 5 sessions.` : "";
  const before = fig.runupShare != null ? ` A median ${pc(fig.runupShare)} of the move came in the 5 sessions before.` : "";
  const test = verdict === "passed" ? ` Moving 25%+ more often than an ordinary day passed its registered test (${STUDY_ID}).` : verdict ? ` Registered test for this group: ${verdict} (${STUDY_ID}).` : "";
  const long = `Events like this (${label}, ${where}, ${yearSpan(fig.first, fig.last)}): ${fig.n.toLocaleString("en-US")}. Moved 25% or more over two sessions in ${pc1(fig.share25)}${base != null ? ` (an ordinary two sessions for stocks this size: ${pc1(base)})` : ""}; 10% or more in ${pc(fig.share10)}; median move ${pc1(fig.medianAbs)}.${cell ? sharePriceTraded(kind, cell.bucketKind, cell.bucket) : ""}${before}${held}${test} A size record, not a direction call. Survivors only.`;
  return { short: `25%+ in ${pc1(fig.share25)} of ${fig.n.toLocaleString("en-US")}`, long };
}

/** "Just happened": what stocks did after a reaction like this one, from the after-the-news test. */
export function afterWords(reaction: number | null): string | null {
  if (reaction == null || Math.abs(reaction) < 0.1) return null;
  const part = catalystAfterNews.parts.find((p) => p.id === (reaction > 0 ? "C" : "D"));
  const r = part?.r20 as { mean: number | null; eventMean?: number | null; events: number } | undefined;
  if (!part || !r || r.mean == null) return null;
  const net = r.eventMean ?? r.mean;
  const move = reaction > 0 ? "a jump of 10% or more" : "a drop of 10% or more";
  const kept = net > 0;
  return `After ${move} on an earnings report (${r.events.toLocaleString("en-US")} cases), ${reaction > 0 ? "buying" : "betting against the stock"} at the next close earned a mean ${(net * 100).toFixed(1)}% against SPY over 20 sessions after costs: on average the move ${kept ? "kept going a little" : "did not keep going"}. Registered test: ${part.verdict} (${AFTER_ID}).`;
}

/** The "What moves stocks most" table: every cell ranked by its chance of a 25% move, plus the types with no history. */
export type StudyRow = { key: string; event: string; bucket: string; n: number; share25: number | null; base: number | null; ratio: number | null; median: number | null; share10: number | null; up25: number | null; runup: number | null; held5: number | null; held20: number | null; volRatio: number | null; verdict: string; tooFew: boolean; years: string };
/** tabs7: a span of years as words: "2026" when it starts and ends in the same year ("2026-2026" read as a typo). */
export function yearSpan(first: string | null | undefined, last: string | null | undefined): string {
  if (!first || !last) return "";
  const a = first.slice(0, 4), b = last.slice(0, 4);
  return a === b ? a : `${a}-${b}`;
}

export function studyRows(): StudyRow[] {
  return catalystStudy.cells
    .map((c) => ({
      key: `${c.type}:${c.bucketKind}:${c.bucket}`, event: c.label, bucket: `${c.bucketKind === "price" ? "price" : "traded a day"} ${String(c.bucket).replace(/ a day$/, "")}`, n: c.figures.n, share25: c.figures.share25, base: c.h1.base, ratio: c.h1.share25 != null && c.h1.base ? c.h1.share25 / c.h1.base : null,
      median: c.figures.medianAbs, share10: c.figures.share10, up25: c.figures.big25Up, runup: c.figures.runupShare, held5: c.figures.held5, held20: c.figures.held20, volRatio: c.figures.volRatio, verdict: c.h1.verdict, tooFew: c.figures.n < MIN_SHOWN,
      years: yearSpan(c.figures.first, c.figures.last),
    }))
    .sort((a, b) => Number(a.tooFew) - Number(b.tooFew) || (b.share25 ?? -1) - (a.share25 ?? -1));
}

export const NO_HISTORY: readonly string[] = catalystStudy.noHistory.map((t) => TYPE_WORD[t as CatalystType] ?? t);
export const STUDY_NOTES: readonly string[] = catalystStudy.notes;
export const STUDY_HEADLINE = catalystStudy.headline;
export const AFTER_HEADLINE = catalystAfterNews.headline;

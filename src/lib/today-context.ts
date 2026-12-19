// Two context columns on both Today's 10 lists (u10explode2 stage b): the small-company deals tab's stored filings for
// the name in the last 30 days, and its place on the tightest-Bollinger list. Descriptive facts only: neither is used
// to rank and neither is a tested signal for these lists. Pure.
import { CLASS_WORDS, type DealList } from "./smalldeals/deals-view.ts";
import type { DealClass } from "./smalldeals/classify.ts";
import { BB, type BbView } from "./bb-squeeze.ts";

export const DEAL_DAYS = 30;

export type DealFact = { filed: string; cls: DealClass; list: DealList; confidence: "firm" | "possible"; form: string };
export type BbFact = {
  /** Place on the tightest list; null for a name kept only for its break (catboll). */
  rank: number | null; pct: number; days: number; inSqueeze: boolean;
  /** catboll: the break in the last 20 sessions, and BUY or NOT A BUY with its reason. */
  brk?: { dir: "up" | "down"; day: string; volX: number | null } | null; buy?: boolean; why?: string;
} | null;
export type Context = { deals: DealFact[]; bb: BbFact };
export type ContextView = { day: string | null; bbDay: string | null; bbKept: number; rows: Record<string, Context> };

/** The tightest-list place of each symbol from the stored view (rows are sorted tightest first). */
export function bbPlaces(view: Pick<BbView, "rows" | "extra"> | null): Map<string, NonNullable<BbFact>> {
  const out = new Map<string, NonNullable<BbFact>>();
  const more = (r: BbView["rows"][number]) => ({
    ...(r.brk !== undefined ? { brk: r.brk ? { dir: r.brk.dir, day: r.brk.day, volX: r.brk.volX } : null } : {}),
    ...(r.v != null ? { buy: r.v === 1 || r.v === 2, why: r.why ?? "" } : {}),
  });
  (view?.rows ?? []).forEach((r, i) => out.set(r.s, { rank: i + 1, pct: r.pct, days: r.days, inSqueeze: r.pct <= BB.squeezeAt, ...more(r) }));
  for (const r of view?.extra ?? []) if (!out.has(r.s)) out.set(r.s, { rank: null, pct: r.pct, days: r.days, inSqueeze: r.pct <= BB.squeezeAt, ...more(r) });
  return out;
}

/** "Strategic investment, 8-K filed 2026-12-08 (label possible)"; the newest first, at most two, then "and N more". */
export function dealsWords(ds: readonly DealFact[]): string | null {
  if (!ds.length) return null;
  const one = (d: DealFact) => `${CLASS_WORDS[d.cls] ?? d.cls}, ${d.form} filed ${d.filed}${d.confidence === "possible" ? " (label possible)" : ""}`;
  const head = ds.slice(0, 2).map(one).join("; ");
  return `${head}${ds.length > 2 ? `; and ${ds.length - 2} more` : ""}`;
}

/** The Bollinger cell: on the list with its place, or why not (under the $5 floor, or not among the tightest kept). */
export function bbWords(b: BbFact, price: number | null | undefined, kept: number): string {
  const brk = b?.brk ? `; bands broke ${b.brk.dir} on ${b.brk.day}${b.brk.volX != null ? ` on ${b.brk.volX.toFixed(1)}x volume` : ""}` : "";
  const verdict = b?.buy === undefined ? "" : b.buy ? "; Bollinger rule: BUY" : `; Bollinger rule: NOT A BUY${b.why ? ` (${b.why})` : ""}`;
  if (b && b.rank != null) return `#${b.rank} on the tightest-Bollinger list (width in the narrowest ${Math.max(1, Math.round(b.pct * 100))}% of its own past year${b.inSqueeze ? ", in the squeeze" : ""})${brk}${verdict}`;
  if (b) return `not among the ${kept.toLocaleString("en-US")} tightest Bollinger widths${brk}${verdict}`;
  if (typeof price === "number" && price < BB.minPrice) return `not on the tightest-Bollinger list (it starts at $${BB.minPrice})`;
  return `not among the ${kept.toLocaleString("en-US")} tightest Bollinger widths`;
}

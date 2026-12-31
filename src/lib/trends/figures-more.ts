// earn8: five more figures of each quarter out of the SEC file the site already downloads for its stock page, so that the trends of
// numbers.ts reach every company and not only those of the older store. No request of its own; its own switch and its own table
// (company_figures_more, migration 0413). Pure.
import { WANT, compactFacts, levelsAt, ttmByTag, type Pt } from "../filings/xbrl.ts";
import { FIGURES_FROM } from "./figures.ts";
import { daysBetween } from "./rule.ts";

export const MORE_VERSION = 1;
export const MORE_KEYS = ["cfo", "rev", "gm", "om", "shares", "equity"] as const;
/** [filed day, period end, MORE_KEYS values]: 12-month cash from the business and sales, gross and operating margin, share count, book value. */
export type MoreRow = [filed: string, end: string, values: Array<number | null>];
const sig = (x: number | null | undefined, d: number): number | null => (x == null || !Number.isFinite(x) ? null : Number(x.toPrecision(d)));

export function moreRows(raw: unknown, from = FIGURES_FROM): MoreRow[] {
  const c = compactFacts(raw), days = new Map<string, string>();
  /** Twelve months under the first of its headings that has them. */
  const sum = (name: "gross" | "cost" | "opinc", day: string, end: string): number | null => { const by = ttmByTag(c[name] ?? {}, day, end), tag = WANT[name][2].find((k) => by[k] != null); return tag ? by[tag] : null; };
  for (const pts of Object.values(c.assets ?? {})) for (const p of pts as Pt[]) if (!p[0] && p[1] >= from && (!days.has(p[1]) || p[4] < days.get(p[1])!)) days.set(p[1], p[4]);
  const out: MoreRow[] = [], ends = [...days.keys()].sort();
  for (const end of ends) {
    const day = days.get(end)!;
    if (ends.some((e) => e > end && days.get(e)! <= day)) continue; // first filed beside a newer quarter: a comparison column, not this quarter's own paper
    const l = levelsAt(c, day, end), rev = l.ttm_rev, cost = sum("cost", day, end), op = sum("opinc", day, end);
    const gross = sum("gross", day, end) ?? (rev != null && cost != null ? rev - cost : null), part = (x: number | null) => (x == null || rev == null || rev <= 0 || Math.abs(x / rev) > 1 ? null : x / rev);
    let shares: Pt | null = null;
    for (const p of Object.values(c.shares ?? {}).flat() as Pt[]) if (!p[0] && p[4] <= day && p[1] >= end && daysBetween(end, p[1]) <= 100 && (!shares || p[1] >= shares[1])) shares = p;
    out.push([day, end, [sig(l.ttm_cfo, 6), sig(rev, 6), sig(part(gross), 5), sig(part(op), 5), sig(shares?.[2], 7), sig(l.equity, 6)]]);
  }
  return out.filter((r) => r[2].some((v) => v != null));
}

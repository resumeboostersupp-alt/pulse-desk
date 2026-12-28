// sig20 (register 2026-12-28-sig20-quality-value-doubtful-rows-addendum, written before this file; every number is fixed
// there): which rows of the figures back to 2009 (filing_history) hold twelve-month sales of an impossible or suspect
// shape. Worked out from the stored rows when the quality and value test reads them; the store and how its values are
// worked out do not change. It feeds one reading printed beside the registered verdict, never the verdict. Pure.
export const DOUBT_ID = "2026-12-28-sig20-quality-value-doubtful-rows-addendum";
export const DOUBT = { from: 60, to: 200, under: 0.5, jump: 1.1, fall: 0.8 } as const;
export type Doubt = "zero or below" | "under half of both neighbours" | "jump then fall";
/** One stored row: its period's last day and its twelve-month sales. In the order filed. */
export type SalesRow = { end: string | null | undefined; sales: number | null | undefined };

const fin = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
/** Each row's doubt, or null. A neighbour is the nearest period 60 to 200 days away with sales, at its last filed value, so it can be a later filing. */
export function doubtsOf(rows: readonly SalesRow[]): Array<Doubt | null> {
  const last = new Map<string, number>();
  for (const r of rows) if (r.end && fin(r.sales)) last.set(r.end, r.sales);
  const ends = [...last.keys()].sort();
  const near = (end: string, way: 1 | -1): number | null => {
    const at = (way > 0 ? ends : [...ends].reverse()).find((e) => { const d = (way * (Date.parse(e) - Date.parse(end))) / 86_400_000; return d >= DOUBT.from && d <= DOUBT.to; });
    return at == null ? null : last.get(at)!;
  };
  return rows.map(({ end, sales }) => {
    if (!end || !fin(sales)) return null;
    if (sales <= 0) return "zero or below";
    const before = near(end, -1), after = near(end, 1);
    if (before == null || after == null) return null;
    if (sales < DOUBT.under * Math.min(before, after)) return "under half of both neighbours";
    return before > 0 && sales > DOUBT.jump * before && after < DOUBT.fall * sales && after < before ? "jump then fall" : null;
  });
}

type Named = { arm: string; h: number; verdict: string };
/** What the page must say beside the registered verdict, and the cells that count as support for a change (passed in both). */
export function besideVerdict(registered: readonly Named[], without: readonly Named[]): { agree: boolean; support: Array<{ arm: string; h: number }>; mustSay: string } {
  const other = (c: Named) => without.find((x) => x.arm === c.arm && x.h === c.h)?.verdict;
  const agree = registered.length === without.length && registered.every((c) => other(c) === c.verdict);
  const support = registered.filter((c) => c.verdict === "passed" && other(c) === "passed").map(({ arm, h }) => ({ arm, h }));
  return {
    agree, support,
    mustSay: agree ? "The answer is the same with the doubtful rows of company figures left out."
      : "The result depends on doubtful rows of company figures: with them left out the answer differs. It may not be used to change any BUY.",
  };
}

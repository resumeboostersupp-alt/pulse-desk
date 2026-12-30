// rise8 (2026-12-30-rise8-papers-beside-rises): the seven kinds of stored paper no earlier study set beside a rise. Pure.
export const PAPERS = [
  { id: "foreign-news", what: "A foreign company's 6-K" },
  { id: "takeover-paper", what: "A takeover or merger paper" },
  { id: "debt", what: "New debt, or debt called early (8-K 2.03, 2.04)" },
  { id: "write-down", what: "Costs of closing, a write-down or a cyber incident (8-K 1.05, 2.05, 2.06)" },
  { id: "other-8-K", what: "Another 8-K subject" },
  { id: "foreign-year", what: "A foreign company's yearly report" },
  { id: "listing-paper", what: "A listing or delisting paper" },
] as const;
export type Paper = (typeof PAPERS)[number]["id"];
/** The kind a served form or 8-K subject belongs to; null for amended papers and for reports and notices round 7 looked at. */
export function paperOf(kind: string): Paper | null {
  if (kind === "6-K") return "foreign-news";
  if (kind === "20-F" || kind === "40-F") return "foreign-year";
  if (/^(425|S-4|F-4|(DEFM|PREM)14[AC]|SC TO-[ITC]|SC 14D9|SC 13E3)$/.test(kind)) return "takeover-paper";
  if (/^(8-A12B|10-12B|15-12[BG]|25(-NSE)?)$/.test(kind)) return "listing-paper";
  const item = /^8-K (\d\.\d\d)$/.exec(kind)?.[1];
  return !item ? null : item === "2.03" || item === "2.04" ? "debt" : item === "1.05" || item === "2.05" || item === "2.06" ? "write-down" : "other-8-K";
}
/** The kinds on the day of a rise (session t) or the session before, from a stock's sorted [session, kind] rows. */
export function papersOn(rows: ReadonlyArray<readonly [number, Paper]> | undefined, t: number): Paper[] {
  const out = new Set<Paper>();
  for (const [s, k] of rows ?? []) if (s === t || s === t - 1) out.add(k);
  return PAPERS.map((p) => p.id).filter((k) => out.has(k));
}

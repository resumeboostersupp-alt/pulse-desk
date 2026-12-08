// The Atlanta Fed's Market Probability Tracker (sources round 3, 2026-12-08): what options on SOFR futures imply for
// the three-month average SOFR over the next quarters, and the chance of a lower or higher target range.
//
// Read from the tracker's own page (www.atlantafed.org, ~3 MB, once a day after the tracker's daily update; robots.txt
// allows it), which carries the estimates its charts draw as plain script data: the expected path (median) and its
// 25th-75th percentile band for each quarter, the probabilities of a 25 bp cut or hike by the nearest contract, and
// the probability of each target range per contract. The 7.4 MB historical workbook (mpt_histdata.xlsx) holds the same
// estimates for every day since 2023 and is not needed for today's figures, so it is not downloaded.
// Its licence sheet is blank: used as public data from a Federal Reserve Bank, credited to the Atlanta Fed, with the
// tracker's own CME notice. Context only, in no score.

export const MPT_PAGE = "https://www.atlantafed.org/research-and-data/data/market-probability-tracker";
export const MPT_CREDIT = "Federal Reserve Bank of Atlanta, Market Probability Tracker. The tracker uses CME Group market data with CME's permission; CME does not sponsor or endorse it. Its data licence sheet is blank, so it is used as public data with credit.";

/** The value of `var name = …;` in a page's script as JSON, or null. Brackets are matched, strings skipped. Pure. */
export function scriptVar(page: string, name: string): unknown {
  const m = new RegExp(`(?:var|let|const)\\s+${name}\\s*=\\s*`).exec(page);
  if (!m) return null;
  let i = m.index + m[0].length;
  const open = page[i];
  if (open !== "[" && open !== "{") return null;
  let depth = 0;
  let inStr: string | null = null;
  const start = i;
  for (; i < page.length; i++) {
    const c = page[i];
    if (inStr) {
      if (c === "\\") i++;
      else if (c === inStr) inStr = null;
      continue;
    }
    if (c === '"' || c === "'") inStr = c;
    else if (c === "[" || c === "{") depth++;
    else if (c === "]" || c === "}") {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(page.slice(start, i + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

export type MptQuarter = { start: string; median: number | null; p25: number | null; p75: number | null };
export type MptContract = { start: string; cut: number | null; hike: number | null; cutBefore: number | null; hikeBefore: number | null; ranges: Array<{ bucket: string; pct: number }> };
export type MptRead = { asOf: string; before: string | null; targetRange: string | null; path: MptQuarter[]; contracts: MptContract[] };

const fin = (x: unknown): number | null => {
  const v = typeof x === "string" ? Number(x) : x;
  return typeof v === "number" && Number.isFinite(v) ? v : null;
};
const dated = (x: unknown): Array<[string, number]> => (Array.isArray(x) ? (x as unknown[]).filter((r): r is [string, number] => Array.isArray(r) && typeof r[0] === "string" && fin(r[1]) != null).map((r) => [r[0], Number(r[1])]) : []);
const at = (rows: Array<[string, number]>, day: string | null) => (day ? rows.find((r) => r[0] === day)?.[1] ?? null : null);

/** The tracker's newest estimates from its page. Null when the page has no dates or no path. Pure. */
export function parseMpt(page: string): MptRead | null {
  const dates = scriptVar(page, "dates");
  if (!Array.isArray(dates) || !dates.length) return null;
  const days = (dates as unknown[]).filter((d): d is string => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d)).sort().reverse();
  const asOf = days[0] ?? null;
  if (!asOf) return null;
  const before = days[1] ?? null;
  const bp = scriptVar(page, "RateMovesBasisPoints");
  const targetRange = Array.isArray(bp) && typeof bp[0] === "string" ? bp[0] : null;
  // Quarters: RateMovesHeadings lists "<start>_high/_low/_mid" newest quarter first; the page reverses it and takes
  // every third name, so midpoint/range series i (from 1) is the i-th quarter in date order.
  const heads = scriptVar(page, "RateMovesHeadings");
  const starts = Array.isArray(heads) ? [...new Set((heads as unknown[]).filter((h): h is string => typeof h === "string").map((h) => h.split("_")[0]))].sort() : [];
  const path: MptQuarter[] = [];
  starts.forEach((start, k) => {
    const mid = at(dated(scriptVar(page, `RateMovesMidpoint${k + 1}`)), asOf);
    const range = scriptVar(page, `RateMovesRange${k + 1}`);
    const r = Array.isArray(range) ? (range as Array<Record<string, unknown>>).find((x) => x?.x === asOf) : undefined;
    const p25 = fin(r?.low);
    const p75 = fin(r?.high);
    if (mid == null && p25 == null) return;
    path.push({ start, median: mid, p25, p75 });
  });
  if (!path.length) return null;
  const pc = scriptVar(page, "ProbContract");
  const pb = scriptVar(page, "ProbBucket");
  const pd = scriptVar(page, "ProbDate");
  const p = scriptVar(page, "Prob");
  const contracts: MptContract[] = [];
  for (let c = 1; c <= 8; c++) {
    const s = scriptVar(page, `contract${c}_startDate`);
    const start = Array.isArray(s) && typeof s[0] === "string" ? s[0] : null;
    if (!start) break;
    const cut = dated(scriptVar(page, `contract${c}_ProbsCut`));
    const hike = dated(scriptVar(page, `contract${c}_ProbsHike`));
    const ranges: Array<{ bucket: string; pct: number }> = [];
    if (Array.isArray(pc) && Array.isArray(pb) && Array.isArray(pd) && Array.isArray(p) && pc.length === p.length && pb.length === p.length && pd.length === p.length) {
      for (let i = 0; i < p.length; i++) if (pc[i] === start && pd[i] === asOf && typeof pb[i] === "string" && fin(p[i]) != null) ranges.push({ bucket: pb[i] as string, pct: Number(p[i]) });
    }
    contracts.push({ start, cut: at(cut, asOf), hike: at(hike, asOf), cutBefore: at(cut, before), hikeBefore: at(hike, before), ranges });
  }
  return { asOf, before, targetRange, path, contracts };
}

/** The likeliest few target ranges of a contract, most likely first. Pure. */
export const topRanges = (c: MptContract, n = 3) => [...c.ranges].sort((a, b) => b.pct - a.pct).slice(0, n);

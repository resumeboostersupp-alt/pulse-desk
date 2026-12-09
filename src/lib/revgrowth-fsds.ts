// Point-in-time revenue history from the SEC's Financial Statement Data Sets (sub.txt, num.txt; one zip a quarter),
// for the revenue-continuation tests (register family revgrowth-2026-12-08). Pure: lines in, decision rows out. The
// files are read only on the GitHub Actions runner or the deployed server (scripts/backtest-revgrowth.mjs); sec.gov
// refuses the machine this was written on, so the shapes below are from the SEC's published description of the data
// sets (columns are found by header name, never by position) and are tested on hand-made lines in that shape.
//
// Point in time, by the store's rules (src/lib/store/pit.ts): every fact is a vintage (period, value, the acceptance
// time of the filing that stated it); a changed value is a new revision; asOf(t) sees only what was accepted by t.
// A restatement therefore never changes what an earlier decision saw, and a company that stopped filing simply has no
// later rows (it stays in the history: no survivorship).
import { REVENUE_TAGS } from "./feed-math.ts";
import { asOf } from "./store/pit.ts";
import { L, bandOf, chain, classify, features, outcomeOf, paceOf, type Q } from "./revgrowth.ts";
import type { Row } from "./revgrowth-score.ts";

export const DECISION_FORMS: ReadonlySet<string> = new Set(["10-Q", "10-K"]);
export const KEPT_FORMS: ReadonlySet<string> = new Set(["10-Q", "10-K", "10-Q/A", "10-K/A", "10-KT", "10-QT"]);
export const SMALL_AFS: ReadonlySet<string> = new Set(["4-NON", "5-SML", "3-SRA"]);
/** A label needs the outcome quarter's filing accepted within this many days of the quarter's end. */
export const LABEL_WITHIN_DAYS = 200;
/** No filing this long after a decision's quarter, with the files running past it, is attrition. */
export const ATTRITION_DAYS = 300;
export const SMALL_REVENUE = 100_000_000;

/** Balance-sheet and other tags kept beside revenue for the extras test and the evidence fold (first name wins). */
export const EXTRA_TAGS: Record<string, readonly string[]> = {
  deferred: ["ContractWithCustomerLiabilityCurrent", "ContractWithCustomerLiability", "DeferredRevenueCurrent", "DeferredRevenue"],
  rpo: ["RevenueRemainingPerformanceObligation"],
  receivables: ["AccountsReceivableNetCurrent"],
  inventory: ["InventoryNet"],
  grossProfit: ["GrossProfit"],
  costOfRevenue: ["CostOfRevenue", "CostOfGoodsAndServicesSold"],
  cash: ["CashAndCashEquivalentsAtCarryingValue"],
  shortTerm: ["ShortTermInvestments"],
  ocf: ["NetCashProvidedByUsedInOperatingActivities"],
  shares: ["EntityCommonStockSharesOutstanding"],
};
const TAG_SERIES = new Map<string, { series: string; rank: number }>();
REVENUE_TAGS.forEach((t, rank) => TAG_SERIES.set(t, { series: "revenue", rank }));
for (const [series, tags] of Object.entries(EXTRA_TAGS)) tags.forEach((t, rank) => TAG_SERIES.set(t, { series, rank }));
export const WANTED_TAGS: ReadonlySet<string> = new Set(TAG_SERIES.keys());

export type Filing = { adsh: string; cik: string; name: string; sic: string; afs: string; form: string; period: string; accepted: string };

const ymd = (s: string): string | null => (/^\d{8}$/.test(s) ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` : /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null);
/** "2012-01-03 16:35:00.0" -> "2012-01-03T16:35:00Z" (the SEC's clock, kept as given: only the order matters). */
export const acceptedIso = (s: string): string | null => {
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})/.exec(s.trim());
  if (m) return `${m[1]}T${m[2]}Z`;
  const d = ymd(s.trim());
  return d ? `${d}T23:59:59Z` : null;
};

export type Header = Map<string, number>;
export const headerOf = (line: string): Header => new Map(line.replace(/\r$/, "").split("\t").map((h, i) => [h.trim().toLowerCase(), i]));

/** One sub.txt line -> a filing of a kept form, or null. */
export function parseSub(h: Header, line: string): Filing | null {
  const c = line.replace(/\r$/, "").split("\t");
  const at = (k: string) => { const i = h.get(k); return i == null ? "" : (c[i] ?? "").trim(); };
  const form = at("form");
  if (!KEPT_FORMS.has(form)) return null;
  const period = ymd(at("period"));
  const accepted = acceptedIso(at("accepted")) ?? acceptedIso(at("filed"));
  const adsh = at("adsh");
  const cik = at("cik");
  if (!adsh || !cik || !period || !accepted) return null;
  return { adsh, cik, name: at("name").slice(0, 120), sic: at("sic"), afs: at("afs").toUpperCase(), form, period, accepted };
}

export type NumFact = { adsh: string; tag: string; end: string; qtrs: number; value: number };

/** One num.txt line -> a wanted fact (standard tag, whole company, no segment, USD or shares), or null. */
export function parseNum(h: Header, line: string, wantAdsh: (adsh: string) => boolean): NumFact | null {
  const tab = line.indexOf("\t");
  if (tab <= 0 || !wantAdsh(line.slice(0, tab))) return null;
  const c = line.replace(/\r$/, "").split("\t");
  const at = (k: string) => { const i = h.get(k); return i == null ? "" : (c[i] ?? "").trim(); };
  const tag = at("tag");
  if (!WANTED_TAGS.has(tag)) return null;
  const version = at("version");
  if (!(version.startsWith("us-gaap") || version.startsWith("dei"))) return null; // a company's own tag of the same name is not the standard one
  if (at("coreg") || at("segments")) return null;
  const uom = at("uom").toUpperCase();
  if (uom !== "USD" && uom !== "SHARES") return null;
  const end = ymd(at("ddate"));
  const qtrs = Number(at("qtrs"));
  const raw = at("value");
  const value = raw === "" ? NaN : Number(raw);
  if (!end || !Number.isInteger(qtrs) || qtrs < 0 || qtrs > 4 || !Number.isFinite(value)) return null;
  return { adsh: c[h.get("adsh") ?? 0], tag, end, qtrs, value };
}

type Vintage = { periodStart: string; revision: number; knownAt: string; value: number };

export type Company = {
  cik: string;
  name: string;
  filings: Map<string, Filing>;
  /** Facts of filings not yet folded in: adsh -> series -> "end|qtrs" -> { value, rank } (the first tag in a series' list wins within one filing). */
  staged: Map<string, Map<string, Map<string, { value: number; rank: number }>>>;
  /** Each series' vintages so far, and the newest kept revision per period. */
  vint: Map<string, Vintage[]>;
  newest: Map<string, { revision: number; value: number }>;
};

export const newCompany = (cik: string, name: string): Company => ({ cik, name, filings: new Map(), staged: new Map(), vint: new Map(), newest: new Map() });

export function addFiling(c: Company, f: Filing): void {
  if (!c.filings.has(f.adsh)) c.filings.set(f.adsh, f);
}
export function addFact(c: Company, f: NumFact): void {
  const t = TAG_SERIES.get(f.tag);
  if (!t) return;
  const byFiling = c.staged.get(f.adsh) ?? c.staged.set(f.adsh, new Map()).get(f.adsh)!;
  const bySeries = byFiling.get(t.series) ?? byFiling.set(t.series, new Map()).get(t.series)!;
  const key = `${f.end}|${f.qtrs}`;
  const have = bySeries.get(key);
  if (!have || t.rank < have.rank) bySeries.set(key, { value: f.value, rank: t.rank });
}

/**
 * Folds the staged filings into the vintages, in acceptance order, and forgets the staged facts. A value equal to the
 * newest kept one writes nothing; a changed one is the next revision. Call once per data-set file, files oldest first:
 * a file holds the filings of one calendar quarter, so nothing accepted earlier can arrive later.
 */
export function commit(c: Company): void {
  if (!c.staged.size) return;
  const filings = [...c.staged.keys()].map((adsh) => c.filings.get(adsh)).filter((f): f is Filing => !!f).sort((a, b) => (a.accepted < b.accepted ? -1 : a.accepted > b.accepted ? 1 : 0));
  for (const f of filings) {
    for (const [series, facts] of c.staged.get(f.adsh)!) {
      const list = c.vint.get(series) ?? c.vint.set(series, []).get(series)!;
      for (const [key, v] of facts) {
        const id = `${series}|${key}`;
        const cur = c.newest.get(id);
        if (cur && cur.value === v.value) continue;
        const revision = cur ? cur.revision + 1 : 0;
        list.push({ periodStart: key, revision, knownAt: f.accepted, value: v.value });
        c.newest.set(id, { revision, value: v.value });
      }
    }
  }
  c.staged.clear();
}

/** Each series' vintages (anything still staged is folded in first). */
export function vintagesOf(c: Company): Map<string, Vintage[]> {
  commit(c);
  return c.vint;
}

/** The month end `months` before a month-end day (the data sets round every period to a month end). */
export function monthEndBack(end: string, months: number): string {
  const y = Number(end.slice(0, 4));
  const m = Number(end.slice(5, 7)) - 1 - months;
  return new Date(Date.UTC(y, m + 1, 0)).toISOString().slice(0, 10);
}

/**
 * Three-month figures of a flow series as known at t: the direct three-month fact, else a difference of year-to-date
 * facts known at t (n quarters to the end, less n-1 quarters to the quarter before; the fourth quarter is the year
 * less nine months).
 */
export function quartersAsOf(vintages: readonly Vintage[], t: string): Q[] {
  const known = new Map<string, number>();
  for (const v of asOf(vintages, t)) known.set(v.periodStart, v.value);
  const ends = new Set<string>();
  for (const key of known.keys()) {
    const [end, q] = key.split("|");
    if (q !== "0") ends.add(end);
  }
  const out: Q[] = [];
  for (const end of ends) {
    const direct = known.get(`${end}|1`);
    if (direct != null) {
      out.push({ end, val: direct });
      continue;
    }
    for (let n = 2; n <= 4; n++) {
      const ytd = known.get(`${end}|${n}`);
      const prev = known.get(`${monthEndBack(end, 3)}|${n - 1}`);
      if (ytd != null && prev != null) {
        out.push({ end, val: ytd - prev });
        break;
      }
    }
  }
  return out.sort((a, b) => (a.end < b.end ? -1 : 1));
}

/** A balance (qtrs 0) on a day as known at t; null when not on file. */
export function instantAsOf(vintages: readonly Vintage[] | undefined, t: string, end: string): number | null {
  if (!vintages) return null;
  let best: Vintage | null = null;
  for (const v of asOf(vintages, t)) if (v.periodStart === `${end}|0`) best = v;
  return best ? best.value : null;
}

const daysApart = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

/**
 * A company's decision rows: one per first 10-Q/10-K of a period, with the features as known at its acceptance and the
 * outcomes as known at the acceptance of the filings that later reported them. `panelEnd` is the newest acceptance
 * time in the files read (attrition is only declared when the files run well past the missing report).
 */
export function decisionsOf(c: Company, panelEnd: string, from = "2012-01-01"): Row[] {
  const rev = vintagesOf(c).get("revenue");
  if (!rev?.length) return [];
  const firsts = new Map<string, Filing>();
  for (const f of [...c.filings.values()].sort((a, b) => (a.accepted < b.accepted ? -1 : 1))) {
    if (DECISION_FORMS.has(f.form) && !firsts.has(f.period)) firsts.set(f.period, f);
  }
  const memo = new Map<string, Q[]>();
  const at = (t: string) => memo.get(t) ?? memo.set(t, quartersAsOf(rev, t)).get(t)!;
  const reported = (period: string): Filing | null => {
    const g = firsts.get(period);
    return g && daysApart(period, g.accepted.slice(0, 10)) <= LABEL_WITHIN_DAYS ? g : null;
  };
  const rows: Row[] = [];
  for (const f of firsts.values()) {
    if (f.accepted.slice(0, 10) < from) continue;
    const qs = at(f.accepted).filter((q) => q.end <= f.period);
    if (!qs.length || qs[qs.length - 1].end !== f.period) continue; // the filing states no revenue for its own period
    const R = chain(qs);
    const cls = classify(R);
    const grow = R.length >= 5 && R[0] > 0 && R[4] > 0 ? R[0] / R[4] - 1 : null;
    const ttm = R.length >= 4 ? R[0] + R[1] + R[2] + R[3] : null;
    const row: Row = {
      cik: c.cik, t: f.accepted, cls,
      small: SMALL_AFS.has(f.afs) || (!f.afs && ttm != null && ttm < SMALL_REVENUE),
      x: features(R), grow, band: grow == null ? null : bandOf(grow), pace: paceOf(R),
      grew: null, z: null, nextGrowth: null, keptPace: null, knownAt: null, attrition: false, yd: null, zd: null, knownAtD: null,
    };
    const nextEnd = monthEndBack(f.period, -3);
    const g = reported(nextEnd);
    if (g) {
      const later = at(g.accepted);
      const nextRev = later.find((q) => q.end === nextEnd)?.val;
      const yearAgo = later.find((q) => q.end === monthEndBack(nextEnd, 12))?.val;
      const o = nextRev != null && yearAgo != null ? outcomeOf(R, Math.max(0, nextRev), Math.max(0, yearAgo)) : null;
      if (o) {
        row.grew = o.grew;
        row.z = o.z;
        row.nextGrowth = o.nextGrowth;
        row.keptPace = o.keptPace;
        row.knownAt = g.accepted;
      }
    } else if (daysApart(f.period, panelEnd.slice(0, 10)) > ATTRITION_DAYS + 92) row.attrition = true;
    const yearEnd = monthEndBack(f.period, -12);
    const h = reported(yearEnd);
    if (h) {
      const eight = chain(at(h.accepted).filter((q) => q.end <= yearEnd));
      const latest = at(h.accepted).filter((q) => q.end <= yearEnd).pop();
      if (latest?.end === yearEnd && eight.length >= 8) {
        const now = eight[0] + eight[1] + eight[2] + eight[3];
        const before = eight[4] + eight[5] + eight[6] + eight[7];
        const zd = L(now, before);
        if (before > 0) {
          row.yd = now > before ? 1 : 0;
          row.zd = zd ?? -Math.log(10);
          row.knownAtD = h.accepted;
        }
      }
    }
    rows.push(row);
  }
  return rows;
}

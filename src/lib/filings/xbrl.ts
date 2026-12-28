// The registered XBRL measures (2026-12-14-filings-c1-fundamental-sorts) and the panel's numbers, point in time. Pure.
// Input: a company's companyfacts file (data.sec.gov/api/xbrl/companyfacts), compacted on the deployed server by
// compactFacts() to the tags below: each value as FIRST stated (start, end, value, accession, filed day). A measure at a
// filing uses only facts filed on or before that filing's day, and for each period the latest value filed by then (a
// restatement is seen from the day it was filed, never earlier).
//
// Shapes from the SEC's documentation (facts -> taxonomy -> tag -> units -> unit -> [{ start?, end, val, accn, form,
// filed }]); no live answer was seen on the machine this was written on.
import { REVENUE_TAGS } from "../feed-math.ts";

export const XBRL_VERSION = "fl1";

/** name -> [taxonomy, unit, tags in order of preference (the first tag with a value for the period wins)]. */
export const WANT: Record<string, [string, string, readonly string[]]> = {
  revenue: ["us-gaap", "USD", REVENUE_TAGS],
  cost: ["us-gaap", "USD", ["CostOfRevenue", "CostOfGoodsAndServicesSold", "CostOfGoodsSold", "CostOfServices"]],
  gross: ["us-gaap", "USD", ["GrossProfit"]],
  opinc: ["us-gaap", "USD", ["OperatingIncomeLoss"]],
  ni: ["us-gaap", "USD", ["NetIncomeLoss", "ProfitLoss", "NetIncomeLossAvailableToCommonStockholdersBasic"]],
  cfo: ["us-gaap", "USD", ["NetCashProvidedByUsedInOperatingActivities", "NetCashProvidedByUsedInOperatingActivitiesContinuingOperations"]],
  interest: ["us-gaap", "USD", ["InterestExpense", "InterestExpenseNonoperating", "InterestExpenseDebt"]],
  assets: ["us-gaap", "USD", ["Assets"]],
  curAssets: ["us-gaap", "USD", ["AssetsCurrent"]],
  curLiab: ["us-gaap", "USD", ["LiabilitiesCurrent"]],
  ltd: ["us-gaap", "USD", ["LongTermDebtNoncurrent", "LongTermDebt"]],
  cash: ["us-gaap", "USD", ["CashAndCashEquivalentsAtCarryingValue", "CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents", "Cash"]],
  sti: ["us-gaap", "USD", ["ShortTermInvestments", "MarketableSecuritiesCurrent", "AvailableForSaleSecuritiesDebtSecuritiesCurrent"]],
  eps: ["us-gaap", "USD/shares", ["EarningsPerShareDiluted", "EarningsPerShareBasicAndDiluted"]],
  dilShares: ["us-gaap", "shares", ["WeightedAverageNumberOfDilutedSharesOutstanding"]],
  shares: ["dei", "shares", ["EntityCommonStockSharesOutstanding"]],
  // buys2 (2026-12-27): read by levelsAt only; no registered measure uses it.
  equity: ["us-gaap", "USD", ["StockholdersEquity", "StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest"]],
};
const FORMS = /^(10-K|10-K405|10-KT|10-Q|10-QT)(\/A)?$/;

/** [start ("" for a moment), end, value, accession, filed]. */
export type Pt = [string, string, number, string, string];
export type Compact = Record<string, Record<string, Pt[]>>;

/** One tag's values from a facts file: each distinct (start, end, value) once with its first filing, oldest first. */
function pointsOf(rows: unknown): Pt[] {
  if (!Array.isArray(rows)) return [];
  const first = new Map<string, Pt>();
  for (const r of rows as Array<Record<string, unknown>>) {
    const end = String(r.end ?? "");
    const filed = String(r.filed ?? "");
    const val = Number(r.val);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(end) || !/^\d{4}-\d{2}-\d{2}$/.test(filed) || !Number.isFinite(val) || !FORMS.test(String(r.form ?? ""))) continue;
    const start = /^\d{4}-\d{2}-\d{2}$/.test(String(r.start ?? "")) ? String(r.start) : "";
    const key = `${start}|${end}|${val}`;
    const had = first.get(key);
    if (!had || filed < had[4]) first.set(key, [start, end, val, String(r.accn ?? ""), filed]);
  }
  return [...first.values()].sort((a, b) => (a[4] < b[4] ? -1 : a[4] > b[4] ? 1 : 0));
}

/** The facts file -> only the wanted tags, each distinct (start, end, value) once with its first filing. */
export function compactFacts(json: unknown): Compact {
  const facts = (json as { facts?: Record<string, Record<string, { units?: Record<string, unknown[]> }>> } | null)?.facts ?? {};
  const out: Compact = {};
  for (const [name, [tax, unit, tags]] of Object.entries(WANT)) {
    for (const tag of tags) {
      const pts = pointsOf(facts[tax]?.[tag]?.units?.[unit]);
      if (pts.length) (out[name] ??= {})[tag] = pts;
    }
  }
  return out;
}

/** The other headings a company files its sales under (dollars), apart from compactFacts so that nothing reading those figures changes. Tags compactFacts already keeps are left out, and so is each value's filing number, which nothing reads. */
export function compactTags(json: unknown, tags: readonly string[]): Record<string, Pt[]> {
  const gaap = (json as { facts?: Record<string, Record<string, { units?: Record<string, unknown[]> }>> } | null)?.facts?.["us-gaap"] ?? {};
  const out: Record<string, Pt[]> = {};
  for (const tag of tags) {
    if (REVENUE_TAGS.includes(tag)) continue;
    const pts = pointsOf(gaap[tag]?.units?.USD);
    if (pts.length) out[tag] = pts.map(([s, e, v, , filed]) => [s, e, v, "", filed]);
  }
  return out;
}

const DAY = 86_400_000;
const days = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / DAY;

/** What was known on `day`: per tag, per (start, end), the latest value filed by then. */
class View {
  private m = new Map<string, Map<string, Map<string, number>>>();
  constructor(c: Compact, day: string) {
    for (const [name, byTag] of Object.entries(c)) {
      const t = new Map<string, Map<string, number>>();
      for (const [tag, pts] of Object.entries(byTag)) {
        const periods = new Map<string, number>();
        for (const p of pts) if (p[4] <= day) periods.set(`${p[0]}|${p[1]}`, p[2]);
        if (periods.size) t.set(tag, periods);
      }
      this.m.set(name, t);
    }
  }
  /** The value for (start, end) from the first tag in preference order that has it. */
  get(name: string, start: string, end: string): number | null {
    const tags = WANT[name]?.[2] ?? [name]; // a name not in WANT is one tag read on its own (ttmByTag)
    const t = this.m.get(name);
    if (!t) return null;
    for (const tag of tags) {
      const v = t.get(tag)?.get(`${start}|${end}`);
      if (v != null) return v;
    }
    return null;
  }
  /** Every (start, end) on file for a name, from any of its tags. */
  periods(name: string): Array<[string, string]> {
    const seen = new Set<string>();
    for (const p of this.m.get(name)?.values() ?? []) for (const k of p.keys()) seen.add(k);
    return [...seen].map((k) => k.split("|") as [string, string]);
  }
  /** A moment value (balance sheet) at `end`, or within 5 days of it. */
  at(name: string, end: string): number | null {
    const exact = this.get(name, "", end);
    if (exact != null) return exact;
    let best: number | null = null;
    let gap = 6;
    for (const [s, e] of this.periods(name)) {
      if (s !== "") continue;
      const g = Math.abs(days(e, end));
      if (g < gap) {
        gap = g;
        best = this.get(name, "", e);
      }
    }
    return best;
  }
  /**
   * Three months ending `end`: filed directly, or a year-to-date figure less the year-to-date a quarter earlier, or (a
   * fourth quarter whose company files only three-month quarters and the year) the year less its three other quarters.
   */
  quarter(name: string, end: string): number | null {
    const q = this.quarterDirect(name, end);
    if (q != null) return q;
    for (const [s, e] of this.periods(name)) {
      if (!s || Math.abs(days(e, end)) > 5) continue;
      const len = days(s, e);
      if (len < 350 || len > 380) continue;
      const year = this.get(name, s, e);
      if (year == null) continue;
      let rest = 0;
      for (let k = 1; k <= 3; k++) {
        const x = this.quarterNearDirect(name, shiftMonths(end, -3 * k));
        if (x == null) return null;
        rest += x;
      }
      return year - rest;
    }
    return null;
  }
  private quarterNearDirect(name: string, end: string): number | null {
    for (const [, e] of this.periods(name)) {
      if (Math.abs(days(e, end)) <= 10) {
        const q = this.quarterDirect(name, e);
        if (q != null) return q;
      }
    }
    return null;
  }
  private quarterDirect(name: string, end: string): number | null {
    let ytd: Array<[string, number]> = [];
    for (const [s, e] of this.periods(name)) {
      if (!s || Math.abs(days(e, end)) > 5) continue;
      const len = days(s, e);
      const v = this.get(name, s, e);
      if (v == null) continue;
      if (len >= 80 && len <= 100) return v;
      ytd.push([s, v]);
    }
    ytd = ytd.filter(([s]) => days(s, end) > 100);
    for (const [s, v] of ytd) {
      // the year to date one quarter shorter, same start
      for (const [s2, e2] of this.periods(name)) {
        if (s2 !== s) continue;
        const short = days(e2, end);
        if (short >= 80 && short <= 100) {
          const w = this.get(name, s2, e2);
          if (w != null) return v - w;
        }
      }
    }
    return null;
  }
  /** Twelve months ending `end`: an annual figure, or four quarters. */
  ttm(name: string, end: string): number | null {
    for (const [s, e] of this.periods(name)) {
      if (!s || Math.abs(days(e, end)) > 5) continue;
      const len = days(s, e);
      if (len >= 350 && len <= 380) {
        const v = this.get(name, s, e);
        if (v != null) return v;
      }
    }
    let sum = 0;
    for (let k = 0; k < 4; k++) {
      const e = shiftMonths(end, -3 * k);
      const q = this.quarterNear(name, e);
      if (q == null) return null;
      sum += q;
    }
    return sum;
  }
  private quarterNear(name: string, end: string): number | null {
    for (const [s, e] of this.periods(name)) {
      if (Math.abs(days(e, end)) <= 10) {
        void s;
        const q = this.quarter(name, e);
        if (q != null) return q;
      }
    }
    return null;
  }
  /** The newest period end on file for a name. */
  newestEnd(name: string): string | null {
    let n: string | null = null;
    for (const [, e] of this.periods(name)) if (!n || e > n) n = e;
    return n;
  }
}

export function shiftMonths(day: string, months: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months + 1, 0));
  return target.toISOString().slice(0, 10);
}

const ratio = (a: number | null, b: number | null): number | null => (a == null || b == null || b === 0 || !Number.isFinite(a / b) ? null : a / b);

export type Measures = {
  end: string | null;
  share_chg_12m: number | null;
  accruals: number | null;
  gross_prof: number | null;
  asset_growth: number | null;
  sue_xbrl: number | null;
  fscore: number | null;
  /** Panel numbers (not registered measures). */
  runway_months: number | null;
  interest_cover: number | null;
  debt_assets: number | null;
  /** The newest filed share count by `day` and its date (for the tests' size cells, register size addendum). */
  shares_out: number | null;
  shares_at: string | null;
};

/** The measures at a filing whose period ends `end` (its report date; else the newest end on file), filed on `day`. */
export function measuresAt(c: Compact, day: string, end?: string | null): Measures {
  const v = new View(c, day);
  const e = end ?? v.newestEnd("assets") ?? v.newestEnd("revenue");
  const empty: Measures = { end: e, share_chg_12m: null, accruals: null, gross_prof: null, asset_growth: null, sue_xbrl: null, fscore: null, runway_months: null, interest_cover: null, debt_assets: null, shares_out: null, shares_at: null };
  if (!e) return empty;
  const e1 = shiftMonths(e, -12);
  const assets = v.at("assets", e);
  const assets1 = v.at("assets", e1);
  const assets2 = v.at("assets", shiftMonths(e, -24));
  const ni = v.ttm("ni", e);
  const ni1 = v.ttm("ni", e1);
  const cfo = v.ttm("cfo", e);
  const gross = v.ttm("gross", e) ?? (() => {
    const r = v.ttm("revenue", e);
    const k = v.ttm("cost", e);
    return r != null && k != null ? r - k : null;
  })();
  const gross1 = v.ttm("gross", e1) ?? (() => {
    const r = v.ttm("revenue", e1);
    const k = v.ttm("cost", e1);
    return r != null && k != null ? r - k : null;
  })();
  const rev = v.ttm("revenue", e);
  const rev1 = v.ttm("revenue", e1);

  // shares: the cover-page count with the newest date filed by `day`, against the one about a year before it.
  const sharesNow = newestMoment(v, "shares", day);
  let share_chg_12m: number | null = null;
  if (sharesNow) {
    const before = nearestMoment(v, "shares", shiftMonths(sharesNow[0], -12), 35);
    if (before != null && before > 0 && sharesNow[1] > 0) share_chg_12m = Math.log(sharesNow[1] / before);
  }
  if (share_chg_12m == null) {
    const a = v.quarter("dilShares", e);
    const b = v.quarter("dilShares", e1);
    if (a != null && b != null && a > 0 && b > 0) share_chg_12m = Math.log(a / b);
  }

  const meanAssets = assets != null && assets1 != null ? (assets + assets1) / 2 : null;
  const accruals = ni != null && cfo != null ? ratio(ni - cfo, meanAssets) : null;
  const gross_prof = ratio(gross, assets);
  const asset_growth = assets != null && assets1 != null && assets1 > 0 ? assets / assets1 - 1 : null;

  // seasonal surprise from filed diluted EPS
  const diff = (end0: string): number | null => {
    const a = v.quarter("eps", end0);
    const b = v.quarter("eps", shiftMonths(end0, -12));
    return a != null && b != null ? a - b : null;
  };
  let sue_xbrl: number | null = null;
  const now = diff(e);
  if (now != null) {
    const hist: number[] = [];
    for (let k = 1; k <= 8; k++) {
      const d = diff(shiftMonths(e, -3 * k));
      if (d != null) hist.push(d);
    }
    if (hist.length >= 6) {
      const m = hist.reduce((s, x) => s + x, 0) / hist.length;
      const sd = Math.sqrt(hist.reduce((s, x) => s + (x - m) ** 2, 0) / (hist.length - 1));
      if (sd > 0) sue_xbrl = now / sd;
    }
  }

  // Piotroski: all nine signals or none. A company that never files a long-term debt tag is read as having none.
  let fscore: number | null = null;
  {
    const roa = ratio(ni, assets1);
    const roa1 = ratio(ni1, assets2);
    const lev = ratio(v.at("ltd", e) ?? 0, meanAssets);
    const lev1 = ratio(v.at("ltd", e1) ?? 0, assets1 != null && assets2 != null ? (assets1 + assets2) / 2 : null);
    const cr = ratio(v.at("curAssets", e), v.at("curLiab", e));
    const cr1 = ratio(v.at("curAssets", e1), v.at("curLiab", e1));
    const gm = ratio(gross, rev);
    const gm1 = ratio(gross1, rev1);
    const at = ratio(rev, assets1);
    const at1 = ratio(rev1, assets2);
    const parts = [roa, cfo, roa1, lev, lev1, cr, cr1, gm, gm1, at, at1, share_chg_12m, ni];
    if (parts.every((x) => x != null)) {
      fscore = [roa! > 0, cfo! > 0, roa! > roa1!, cfo! > ni!, lev! < lev1!, cr! > cr1!, share_chg_12m! <= 0, gm! > gm1!, at! > at1!].filter(Boolean).length;
    }
  }

  const cash = (v.at("cash", e) ?? 0) + (v.at("sti", e) ?? 0);
  const runway_months = cfo != null && cfo < 0 && v.at("cash", e) != null ? (12 * cash) / -cfo : null;
  const interest = v.ttm("interest", e);
  const interest_cover = interest != null && interest > 0 ? ratio(v.ttm("opinc", e), interest) : null;
  const debt_assets = ratio(v.at("ltd", e), assets);
  const dil = sharesNow ? null : v.quarter("dilShares", e);
  return { end: e, share_chg_12m, accruals, gross_prof, asset_growth, sue_xbrl, fscore, runway_months, interest_cover, debt_assets, shares_out: sharesNow ? sharesNow[1] : dil, shares_at: sharesNow ? sharesNow[0] : dil != null ? e : null };
}

/** Dollar levels known on `day` for the period ending `end` (buys2, 2026-12-27): twelve-month sums and book equity. */
export function levelsAt(c: Compact, day: string, end: string): { ttm_ni: number | null; ttm_cfo: number | null; ttm_rev: number | null; equity: number | null } {
  const v = new View(c, day);
  return { ttm_ni: v.ttm("ni", end), ttm_cfo: v.ttm("cfo", end), ttm_rev: v.ttm("revenue", end), equity: v.at("equity", end) };
}

/** Each tag's own twelve-month sum known on `day` for the period ending `end`; a tag without one is left out. */
export function ttmByTag(byTag: Readonly<Record<string, readonly Pt[]>>, day: string, end: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [tag, pts] of Object.entries(byTag)) {
    const x = new View({ [tag]: { [tag]: pts as Pt[] } }, day).ttm(tag, end);
    if (x != null && Number.isFinite(x)) out[tag] = x;
  }
  return out;
}

function newestMoment(v: View, name: string, notAfter: string): [string, number] | null {
  let best: [string, number] | null = null;
  for (const [s, e] of v.periods(name)) {
    if (s || e > notAfter) continue;
    const x = v.get(name, "", e);
    if (x != null && (!best || e > best[0])) best = [e, x];
  }
  return best;
}
function nearestMoment(v: View, name: string, target: string, within: number): number | null {
  let best: number | null = null;
  let gap = within + 1;
  for (const [s, e] of v.periods(name)) {
    if (s) continue;
    const g = Math.abs(days(e, target));
    if (g < gap) {
      gap = g;
      best = v.get(name, "", e);
    }
  }
  return best;
}

/** A figure first stated by one filing and changed by a later one by more than 1% (revenue, net income, assets). */
export function restatedFigures(c: Compact): Array<{ name: string; end: string; first: number; later: number; accn: string; filed: string }> {
  const out: Array<{ name: string; end: string; first: number; later: number; accn: string; filed: string }> = [];
  for (const name of ["revenue", "ni", "assets"]) {
    for (const pts of Object.values(c[name] ?? {})) {
      const byPeriod = new Map<string, Pt[]>();
      for (const p of pts) {
        const k = `${p[0]}|${p[1]}`;
        const arr = byPeriod.get(k) ?? [];
        arr.push(p);
        byPeriod.set(k, arr);
      }
      for (const arr of byPeriod.values()) {
        if (arr.length < 2) continue;
        const first = arr[0];
        for (const later of arr.slice(1)) {
          if (Math.abs(later[2] - first[2]) > 0.01 * Math.max(1, Math.abs(first[2]))) {
            out.push({ name, end: first[1], first: first[2], later: later[2], accn: later[3], filed: later[4] });
            break;
          }
        }
      }
    }
  }
  return out;
}

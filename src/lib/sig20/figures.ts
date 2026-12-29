// sig20 (register 2026-12-28-sig20-worked-out-figures-not-known-when-wrong, written before this file; every number here
// is fixed there): the company figures the site works out and a filing does not state (a fourth quarter, twelve months,
// free cash flow, debt, profit and dividend a share), checked against what the company did file. One that fails is set
// aside and reads as not known, with the reason; it is mended only where filed figures settle it. Pure. Sales are
// sig19's and audit30's (sig19/revenue.ts); this runs after them and touches sales only for a restated subtraction.
import type { FundPeriod, Fundamentals } from "../outside/sec-facts.ts";
import type { ValueFacts } from "../value/facts.ts";
import { sameTwelveYear } from "../e2e4/ttm-year.ts";

export const LIMIT = {
  /** A year's four quarters may miss the year as filed by this share of the larger of the year and the quarters' sizes. */
  yearOff: 0.05, yearFrom: 300, yearAfter: 7,
  /** A quarter filed with the whole year's figure: this close to it, while the other three are more than `rest` of the year and it is over `alike` times their middle one. */
  same: 0.005, rest: 0.05, alike: 3,
  /** Profit a share: four quarters against profit over the diluted average; how far the direct quarters' own counts may spread; the filed quarters the mend must reproduce. */
  epsOff: 0.15, spread: 1.8, epsAgain: 0.05, cent: 0.015, epsLeast: 0.03, epsTiny: 0.04, basis: 1.5,
  /** Debt: under this share of an earlier balance within `debtDays`, a fall of this share of assets, that assets and equity explain less than half of. */
  debtLeft: 0.5, debtOfAssets: 0.1, debtDays: 400, explained: 0.5, debtUnits: 5,
  /** audit31 (register 2026-12-29-audit31-debt-share-count-two-versions rule 4): running costs under this share of the smallest of at least `costsOf` filed quarters'; copies the reader of this version made hold the filing days, and rule 6 judges them. */
  costs: 1 / 3, costsOf: 4, filingDays: 3,
  equityOver: 1.02, countUnits: 20, payout: 6, salesUnits: 100,
} as const;

export type Figure = "revenue" | "grossProfit" | "operatingIncome" | "netIncome" | "operatingCashFlow" | "capex" | "freeCashFlow" | "eps" | "debt" | "equity" | "dilutedShares" | "dividends";
export type Reason = "year" | "restated" | "a share" | "part" | "more than owned" | "units" | "paid" | "versions" | "below zero";
export const FIGURE_WORDS: Readonly<Record<Figure, string>> = {
  revenue: "Revenue", grossProfit: "Gross profit", operatingIncome: "Operating income", netIncome: "Net income", operatingCashFlow: "Cash from operations", capex: "Capital spending",
  freeCashFlow: "Free cash flow", eps: "Profit a share", debt: "Debt", equity: "Stockholders' equity", dilutedShares: "The average share count", dividends: "The dividend a share",
};
export const REASON_WORDS: Readonly<Record<Reason, string>> = {
  year: "the four quarters read from its filings do not add up to the figure it filed for the same year",
  restated: "the company has since restated part of the year, so a quarter cannot be worked out from the year it filed",
  "a share": "the four quarters do not fit its profit and its share count, which happens after a share split or a listing",
  part: "the newest balance sheet on file gives only a part of it: it fell by more than half with nothing else on the balance sheet to show for it",
  "more than owned": "the figure filed is larger than everything the company owns",
  units: "the figure filed does not fit its other figures, so it was probably filed in thousands or millions",
  versions: "the quarter worked out from the year does not fit the quarters it filed, as when the two come from different versions of the year; the site's next reading of its filings settles it, within a week",
  "below zero": "one quarter, worked out from the year it filed, comes out below zero, so that year and its quarters do not belong together",
  paid: "the dividend a share and the cash paid out do not fit the share count",
};
type Value = number | null | string[] | undefined;
/** Where a cell sits: a quarter or year by its last day, the twelve months, the newest balance, the payouts, or the Undervalued tab's own copy. */
type Place = `q:${string}` | `y:${string}` | `v:${string}` | "ttm" | "latest" | "paid" | "quality";
export type Wrong = { why: Partial<Record<Figure, Reason>>; mended: Figure[]; cells: Array<[Place, string, Value]> };
type Copy = { data: Fundamentals; value?: ValueFacts | null };
type Split = { day: string; ratio: number };

const fin = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const daysFrom = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 86_400_000;
const over = (a: number | null, b: number | null): number | null => (fin(a) && fin(b) && b > 0 ? a / b : null);
const size = (xs: readonly number[]) => xs.reduce((a, x) => a + Math.abs(x), 0);
const sum = (xs: readonly number[]) => xs.reduce((a, x) => a + x, 0);
const middle = (xs: readonly number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const margins = (p: FundPeriod): void => { p.grossMargin = over(p.grossProfit, p.revenue); p.operatingMargin = over(p.operatingIncome, p.revenue); p.netMargin = over(p.netIncome, p.revenue); };

const row = (c: Copy, at: Place): Record<string, Value> | null => {
  const d = c.data, by = (ps: ReadonlyArray<{ end: string }> | undefined) => (ps?.find((p) => p.end === at.slice(2)) ?? null) as Record<string, Value> | null;
  return at.startsWith("q:") ? by(d.quarters) : at.startsWith("y:") ? by(d.years) : at.startsWith("v:") ? by(c.value?.years)
    : ((at === "ttm" ? d.ttm : at === "latest" ? d.latest : at === "paid" ? d.payouts?.ttm : c.value?.quality) ?? null) as Record<string, Value> | null;
};

/** The copy as it was before anything was set aside here (the same object when nothing was). */
export function putBackFigures<C extends Copy>(c: C): C {
  const w = c.data.wrong;
  if (!w) return c;
  const out = structuredClone(c);
  delete out.data.wrong;
  for (const [at, key, was] of [...w.cells].reverse()) {
    const r = row(out, at);
    if (!r) continue;
    if (was === undefined || (key === "fromYear" && was === null)) delete r[key];
    else r[key] = was;
  }
  for (const p of [...out.data.quarters, ...out.data.years]) if (w.cells.some(([at]) => at.slice(2) === p.end)) margins(p);
  return out;
}

const FLOWS = ["grossProfit", "operatingIncome", "netIncome", "operatingCashFlow", "capex", "freeCashFlow"] as const;
const TWELVE = { revenue: "revenue", netIncome: "netIncome", operatingCashFlow: "operatingCashFlow", freeCashFlow: "freeCashFlow" } as const;
/** The F-score, accruals and interest cover are worked out from these twelve-month figures (filings/xbrl.ts measuresAt). */
const MEASURED: readonly Figure[] = ["revenue", "grossProfit", "netIncome", "operatingCashFlow"];

/** A copy with every worked-out figure that its own filings speak against set aside. The same object when there is none. */
export function figuresSettled<C extends Copy>(copy: C, splits: readonly Split[] = []): C {
  const filed = putBackFigures(copy);
  const c = structuredClone(filed), d = c.data;
  if (!Array.isArray(d.quarters) || !Array.isArray(d.years) || !d.ttm) return filed;
  const cells: Wrong["cells"] = [], why: Wrong["why"] = {}, mended = new Set<Figure>();
  const set = (at: Place, key: string, v: Value): boolean => {
    const r = row(c, at);
    if (!r || r[key] === v || (r[key] == null && v == null)) return false;
    cells.push([at, key, r[key] === undefined ? null : r[key]]);
    r[key] = v;
    return true;
  };
  const twelve = new Set(d.quarters.slice(-4).map((q) => q.end));
  const year = sameTwelveYear(d.quarters, d.years);
  const hit = new Set<string>(), older = new Set<Figure>();
  const blank = (p: { end: string }, k: (typeof FLOWS)[number] | "revenue", r: Reason) => {
    if (!set(`q:${p.end}`, k, null)) return;
    why[k] ??= r;
    if (twelve.has(p.end)) hit.add(k); else older.add(k);
  };

  // ---- a quarter worked out from two versions of the same year (kept by the parser beside the figures)
  for (const k of ["revenue", ...FLOWS] as const) for (const q of d.quarters) if (d.mixed?.[k]?.includes(q.end)) blank(q, k, "restated");

  // ---- audit31 rule 4: the same fault on a copy that does not hold the filing days yet; its next read ends this check.
  if ((c.value?.v ?? 0) < LIMIT.filingDays) {
    const costs = d.quarters.flatMap((q) => (fin(q.grossProfit) && fin(q.operatingIncome) ? [{ q, by: !!q.derived?.includes("operatingIncome"), cost: q.grossProfit - q.operatingIncome }] : []));
    const usual = costs.filter((x) => !x.by).map((x) => x.cost), least = Math.min(...usual);
    if (usual.length >= LIMIT.costsOf && least > 0) for (const x of costs) if (x.by && x.cost < LIMIT.costs * least) blank(x.q, "operatingIncome", "versions");
  }

  // ---- audit31 (register 2026-12-29-audit31-sales-below-zero): sales worked out below zero, when every quarter filed on its own is above.
  const direct = d.quarters.filter((q) => fin(q.revenue) && !q.derived?.includes("revenue"));
  if (direct.length >= 3 && direct.every((q) => (q.revenue as number) > 0)) for (const q of d.quarters) {
    if (!q.derived?.includes("revenue") || !fin(q.revenue) || q.revenue >= 0) continue;
    blank(q, "revenue", "below zero");
    // The year filed with one of its quarters' figure is no year.
    const y = d.years.find((x) => Math.abs(daysFrom(q.end, x.end)) <= LIMIT.yearAfter);
    if (y && fin(y.revenue) && direct.some((p) => { const x = daysFrom(p.end, y.end); return x > 0 && x <= LIMIT.yearFrom && Math.abs((p.revenue as number) - (y.revenue as number)) <= LIMIT.same * (y.revenue as number); })) { set(`v:${y.end}`, "revenue", null); set(`y:${y.end}`, "revenue", null); }
  }

  // ---- sales filed in thousands one time and in dollars the next
  const own = d.quarters.filter((q) => !q.derived?.includes("revenue") && fin(q.revenue) && q.revenue > 0).map((q) => q.revenue as number), yearly = d.years.map((y) => y.revenue).filter((x): x is number => fin(x) && x > 0);
  if (own.length >= 3 && yearly.length >= 2 && (Math.min(...yearly) > LIMIT.salesUnits * Math.max(...own) || Math.min(...own) > LIMIT.salesUnits * Math.max(...yearly))) {
    for (const p of d.quarters) set(`q:${p.end}`, "revenue", null);
    for (const p of d.years) { set(`y:${p.end}`, "revenue", null); set(`v:${p.end}`, "revenue", null); }
    set("ttm", "revenue", null);
    why.revenue = "units";
  }

  // ---- the four quarters against the year as filed
  const alike = (of: FundPeriod[], qs: number[], k: string, Y: number) => of.every((q) => !q.derived?.includes(k)) && Math.min(...qs) > 0 && Math.max(...qs) <= LIMIT.spread * Math.min(...qs) && Y > 0 && Y <= LIMIT.spread * Math.min(...qs);
  const freeAgain = (p: FundPeriod) => {
    if (fin(p.operatingCashFlow) && fin(p.capex) && set(`q:${p.end}`, "freeCashFlow", p.operatingCashFlow - p.capex) && twelve.has(p.end)) hit.add("freeCashFlow");
  };
  for (const k of FLOWS) {
    for (const y of d.years) {
      const Y = y[k], of = d.quarters.filter((q) => { const x = daysFrom(q.end, y.end); return fin(q[k]) && x >= -LIMIT.yearAfter && x <= LIMIT.yearFrom; });
      if (!fin(Y) || of.length !== 4) continue;
      const qs = of.map((q) => q[k] as number);
      if (Math.abs(sum(qs) - Y) <= LIMIT.yearOff * Math.max(Math.abs(Y), size(qs)) + 1e-9) continue;
      const i = qs.findIndex((v, j) => !of[j].derived?.includes(k) && Math.abs(v - Y) <= LIMIT.same * Math.abs(Y) && Math.abs(sum(qs) - v) > LIMIT.rest * Math.abs(Y));
      const rest = qs.filter((_, j) => j !== i), usual = Math.abs(middle(rest.map(Math.abs)));
      if (i >= 0 && k !== "freeCashFlow" && Math.abs(qs[i]) > LIMIT.alike * usual && Math.abs(Y - sum(rest)) <= LIMIT.alike * usual) {
        // The quarter was filed with the whole year's figure: the year less the three others is what it was.
        set(`q:${of[i].end}`, k, Y - sum(rest));
        mended.add(k);
        if (twelve.has(of[i].end)) hit.add(k);
        if (k === "operatingCashFlow" || k === "capex") freeAgain(of[i]);
      } else if (k !== "freeCashFlow" && ((i >= 0 && Math.abs(qs[i]) <= LIMIT.alike * usual) || alike(of, qs, k, Y))) {
        // The year was filed with about one quarter's figure: the quarters stand.
        set(`y:${y.end}`, k, null);
        set(`v:${y.end}`, k, null);
        why[k] ??= "units";
      } else for (const q of of) blank(q, k, "year");
    }
  }
  for (const k of ["revenue", "netIncome", "operatingCashFlow", "freeCashFlow"] as const) {
    if (!hit.has(k) || d.ttm.basis !== "four quarters") continue;
    const four = d.quarters.slice(-4).map((q) => q[k]);
    const from = !four.every(fin) && year && fin(year[k]) ? (year[k] as number) : null;
    set("ttm", TWELVE[k], four.every(fin) ? sum(four as number[]) : from);
    if (from != null) { set("ttm", "fromYear", [...new Set([...(d.ttm.fromYear ?? []), k])]); mended.add(k); }
  }

  // ---- profit a share
  if (d.ttm.basis === "four quarters") share(d, splits, year, set, why, mended);
  // A quarter's profit a share worked out from two versions of one year, where the filed profit did not settle it.
  for (const q of d.quarters) if (d.mixed?.epsDiluted?.includes(q.end) && !cells.some(([at, k]) => at === `q:${q.end}` && k === "epsDiluted") && set(`q:${q.end}`, "epsDiluted", null)) {
    why.eps ??= "restated";
    if (twelve.has(q.end) && !mended.has("eps")) { set("ttm", "eps", null); why.eps = "restated"; }
  }

  // ---- the average share count, against the same period's profit over its profit a share
  for (const [kind, ps] of [["q", d.quarters], ["y", d.years]] as const) for (const p of ps) {
    if (!fin(p.dilutedShares) || p.dilutedShares <= 0 || !fin(p.netIncome) || !fin(p.epsDiluted) || Math.abs(p.epsDiluted) < LIMIT.epsLeast || p.netIncome * p.epsDiluted <= 0) continue;
    const r = p.dilutedShares / (p.netIncome / p.epsDiluted);
    if (r > LIMIT.countUnits || r < 1 / LIMIT.countUnits) { set(`${kind}:${p.end}`, "dilutedShares", null); why.dilutedShares ??= "units"; }
  }

  // ---- the balance sheet
  const last = d.latest?.end ?? null;
  const sheets = [...new Map([...d.years.map((p) => [p.end, p] as const), ...d.quarters.map((p) => [p.end, p] as const)]).values()].sort((a, b) => (a.end < b.end ? -1 : 1));
  const debtGone = (end: string, r: Reason) => {
    for (const at of [`q:${end}`, `y:${end}`, `v:${end}`, ...(end === last ? ["latest"] : [])] as Place[]) { set(at, "totalDebt", null); set(at, "netDebt", null); }
    if (end === last || why.debt == null) why.debt = r;
  };
  const read: FundPeriod[] = [];
  for (const b of sheets) {
    if (!fin(b.totalDebt) || !fin(b.totalAssets) || b.totalAssets <= 0) continue;
    if (b.totalDebt > LIMIT.debtUnits * b.totalAssets) { debtGone(b.end, "units"); continue; }
    const debt = b.totalDebt;
    // audit31 rule 1: against the newest balance that still stands, only a fall in assets or a rise in equity explains it.
    const a = read.at(-1), fell = a ? (a.totalDebt as number) - debt : 0;
    const bare = !!a && fin(a.equity) && fin(b.equity) && daysFrom(a.end, b.end) <= LIMIT.debtDays && debt < LIMIT.debtLeft * (a.totalDebt as number) && fell >= LIMIT.debtOfAssets * Math.max(a.totalAssets as number, b.totalAssets)
      && (a.totalAssets as number) - b.totalAssets + (b.equity - a.equity) < LIMIT.explained * fell;
    const part = bare || read.some((a) => {
      const fall = (a.totalDebt as number) - debt;
      return daysFrom(a.end, b.end) <= LIMIT.debtDays && debt < LIMIT.debtLeft * (a.totalDebt as number) && fall >= LIMIT.debtOfAssets * Math.max(a.totalAssets as number, b.totalAssets as number)
        && Math.abs((b.totalAssets as number) - (a.totalAssets as number)) + Math.abs((b.equity ?? 0) - (a.equity ?? 0)) < LIMIT.explained * fall;
    });
    if (part || d.partDebt?.includes(b.end)) debtGone(b.end, "part"); else read.push({ ...b });
  }
  for (const p of sheets) if (fin(p.equity) && fin(p.totalAssets) && p.totalAssets > 0 && p.equity > LIMIT.equityOver * p.totalAssets) {
    for (const at of [`q:${p.end}`, `y:${p.end}`, `v:${p.end}`, ...(p.end === last ? ["latest"] : [])] as Place[]) set(at, "equity", null);
    why.equity = "more than owned";
  }

  // ---- the dividend a share against the cash paid out
  const paid = d.payouts?.ttm;
  if (paid && fin(paid.dividendsPerShare) && paid.dividendsPerShare > 0 && fin(paid.dividendsPaid) && paid.dividendsPaid > 0) {
    const counts = [...d.quarters.slice(-5), ...d.years.slice(-1)].map((p) => p.dilutedShares).concat(d.shares?.value ?? null).filter((x): x is number => fin(x) && x > 0);
    const n = paid.dividendsPaid / paid.dividendsPerShare;
    if (counts.length && (n < Math.min(...counts) / LIMIT.payout || n > Math.max(...counts) * LIMIT.payout)) { set("paid", "dividendsPerShare", null); set("paid", "dividendsPaid", null); why.dividends = "paid"; }
  }

  // ---- the measures worked out from the same twelve months
  if (c.value?.quality && MEASURED.some((k) => why[k])) for (const k of ["fscore", "accruals"]) set("quality", k, null);
  if (c.value?.quality && why.operatingIncome) set("quality", "interestCover", null);

  if (!cells.length) return filed;
  for (const p of [...d.quarters, ...d.years]) margins(p);
  d.wrong = { why, mended: [...mended], cells };
  return c;
}

/** Whether the newest balance's or the twelve months' figure was set aside here, and why, in a sentence's words. Null when it was not. */
export function notKnown(d: Pick<Fundamentals, "wrong"> | null | undefined, k: Figure): string | null {
  const w = d?.wrong, r = w?.why[k];
  if (!w || !r) return null;
  const at: Partial<Record<Figure, [Place, string]>> = { revenue: ["ttm", "revenue"], netIncome: ["ttm", "netIncome"], operatingCashFlow: ["ttm", "operatingCashFlow"], freeCashFlow: ["ttm", "freeCashFlow"], eps: ["ttm", "eps"], debt: ["latest", "totalDebt"], equity: ["latest", "equity"], dividends: ["paid", "dividendsPerShare"] };
  const x = at[k], hit = x ? w.cells.some((c) => c[0] === x[0] && c[1] === x[1]) : w.cells.some((c) => c[0].startsWith("q:") && c[1] === k);
  return hit && !w.mended.includes(k) ? REASON_WORDS[r] : null;
}

/** Four quarters' profit a share: kept when it fits the profit and the share count, mended when that sum gives back the filed quarters, else not known. */
function share(d: Fundamentals, splits: readonly Split[], year: FundPeriod | null, set: (at: Place, k: string, v: Value) => boolean, why: Wrong["why"], mended: Set<Figure>): void {
  const four = d.quarters.slice(-4), e = d.ttm.eps;
  if (!fin(e) || four.length !== 4 || !four.every((q) => fin(q.epsDiluted))) return;
  const eps = four.map((q) => q.epsDiluted as number), all = size(eps);
  if (all < LIMIT.epsTiny) return;
  if (year && fin(year.epsDiluted)) {
    // These four quarters are a year the company filed: its own figure is the twelve months'.
    if (Math.abs(year.epsDiluted - sum(eps)) > Math.max(LIMIT.yearOff * all, 0.02)) { set("ttm", "eps", year.epsDiluted); set("ttm", "fromYear", [...new Set([...(d.ttm.fromYear ?? []), "eps"])]); mended.add("eps"); }
    return;
  }
  const derived = (q: FundPeriod) => !!q.derived?.includes("epsDiluted");
  const gone = () => { set("ttm", "eps", null); for (const q of four) if (derived(q)) set(`q:${q.end}`, "epsDiluted", null); why.eps = "a share"; };
  if (!four.every((q) => fin(q.netIncome))) return;
  const ni = four.map((q) => q.netIncome as number), n = four.map((q) => (fin(q.dilutedShares) && q.dilutedShares > 0 ? q.dilutedShares : null));
  const near = (x: number, lo: number, hi: number, by: number) => x >= Math.min(lo, hi) - by && x <= Math.max(lo, hi) + by;
  const counts = n.filter(fin);
  if (counts.length && near(e, sum(ni) / Math.min(...counts), sum(ni) / Math.max(...counts), LIMIT.epsOff * Math.abs(sum(ni)) / Math.min(...counts))) return;
  const own = four.flatMap((q, i) => (!derived(q) && Math.abs(eps[i]) >= LIMIT.epsLeast && ni[i] * eps[i] > 0 ? [ni[i] / eps[i]] : []));
  if (own.length && Math.max(...own) / Math.min(...own) < LIMIT.spread && four.every((q, i) => !derived(q) || near(eps[i], ni[i] / Math.max(...own), ni[i] / Math.min(...own), LIMIT.epsOff * all))) return;
  // Each filed quarter's profit less what it paid each share: nothing, or what preferred holders take. When that is the
  // same money in every filed quarter, the quarter worked out by subtraction follows from its own filed profit, on the
  // newest quarter's share basis.
  const direct = four.flatMap((q, i) => (derived(q) ? [] : [i]));
  const newest = n[3] ?? n[2];
  if (direct.length < 2 || direct.some((i) => n[i] == null) || !newest) return gone();
  const taken = direct.map((i) => ni[i] - eps[i] * (n[i] as number)), usual = middle(taken);
  if (direct.some((i, j) => Math.abs(taken[j] - usual) > Math.max(LIMIT.cent, LIMIT.epsAgain * Math.abs(eps[i])) * (n[i] as number))) return gone();
  const ratios = [1, ...splits.filter((s) => daysFrom(four[0].end, s.day) > -100 && s.ratio > 0).map((s) => s.ratio)];
  const on = n.map((x) => (x == null ? null : ratios.map((r) => x * r).find((v) => v / newest < LIMIT.basis && v / newest > 1 / LIMIT.basis) ?? NaN));
  if (on.some((x) => Number.isNaN(x as number))) return gone();
  const known = on.filter(fin), fill = sum(known) / known.length;
  const less = Math.abs(usual) > LIMIT.cent * fill ? usual : 0;
  const made = ni.map((x, i) => (derived(four[i]) ? (x - less) / fill : (eps[i] * (n[i] as number)) / (on[i] as number)));
  if (Math.abs(sum(made) - e) <= Math.max(LIMIT.cent, LIMIT.epsAgain * all)) return;
  set("ttm", "eps", sum(made));
  four.forEach((q, i) => { if (derived(q)) set(`q:${q.end}`, "epsDiluted", made[i]); });
  mended.add("eps");
}

// ------------------------------------------------------------------ audit30's two leftovers, for sig19's check of sales

type SalesQuarter = Pick<FundPeriod, "end" | "revenue" | "operatingCashFlow"> & { netIncome?: number | null };
export const MOST = { quarters: 6, share: 0.75, profit: 0.5 } as const;
/** Sales read are below the profit, or below the cash taken in with a profit of over half of them, in three quarters of four: a lender's fees read as its sales. */
export function mostQuarters(quarters: readonly SalesQuarter[]): boolean {
  const q = quarters.filter((x) => fin(x.revenue) && fin(x.netIncome));
  const n = q.filter((x) => (x.netIncome as number) > (x.revenue as number) || (fin(x.operatingCashFlow) && x.operatingCashFlow > (x.revenue as number) && (x.netIncome as number) > MOST.profit * (x.revenue as number))).length;
  return q.length >= MOST.quarters && n >= MOST.share * q.length;
}

type Other = { end: string; revenue: { lo: number; hi: number } | null };
export const ODD = { offBy: 0.2, sameDays: 10, shared: 3, moved: 0.5 } as const;
/** The second source is the odd one: only its newest quarter disagrees, most of the earlier ones agree, and its own figure jumped more than twice as far as the filed one. */
export function secondSourceOdd(quarters: readonly SalesQuarter[], other: readonly Other[] | null | undefined): boolean {
  const both = [...quarters].sort((a, b) => (a.end < b.end ? 1 : -1)).flatMap((q) => {
    const o = (other ?? []).find((x) => x.revenue && x.revenue.hi > 0 && Math.abs(daysFrom(x.end, q.end)) <= ODD.sameDays)?.revenue;
    return fin(q.revenue) && q.revenue > 0 && o ? [{ own: q.revenue, other: (o.lo + o.hi) / 2, off: q.revenue < o.lo * (1 - ODD.offBy) || q.revenue > o.hi * (1 + ODD.offBy) }] : [];
  });
  if (both.length < 1 + ODD.shared || !both[0].off || both[1].off || both.slice(1).filter((x) => x.off).length * 2 >= both.length - 1) return false;
  const jump = (k: "own" | "other") => Math.abs(Math.log(both[0][k] / both[1][k]));
  return jump("own") < ODD.moved * jump("other");
}

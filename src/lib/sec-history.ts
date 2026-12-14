// The history test of four Drivers readings from the companies' own SEC filings (register
// 2026-12-07-sec-fundamentals-history, written down before this file). Pure: compaction of a companyfacts file to the
// few point-in-time series the readings need, the readings on a date using only what was filed by then, the sample
// dates, and the registered scoring. The reading and storing happen on the server (sec-history.server.ts); sec.gov
// refuses the machine this was written on, so this file was built from the SEC's documented shapes and is tested on
// hand-made files in that shape.
import { REVENUE_TAGS, daysBetween, type Fact } from "./feed-math.ts";
import { LINES } from "./drivers-live.ts";
import { lastSessionOfMonth, nextSession } from "./nyse-calendar.ts";
import { evaluator } from "./model-sources-eval.ts";

export const SEC_HISTORY_ID = "2026-12-07-sec-fundamentals-history";
export const COST = 0.005;
export const HS = [5, 20] as const;
export const MIN_FLAGGED = 5;
export const MIN_DATES = 24;
export const FIRST_MONTH = "2022-01";
/** A latest quarter older than this on the sample date is not used. */
export const MAX_AGE_DAYS = 200;

/** One figure as first filed: period end, the day it reached the SEC, the value. */
export type Pt = [end: string, filed: string, val: number];
export type SecCompact = { revenue: Pt[]; cash: Pt[]; sti: Pt[]; ocf: Pt[]; shares: Pt[] };

const CASH_TAGS = ["CashAndCashEquivalentsAtCarryingValue", "CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents", "Cash"];
const STI_TAGS = ["ShortTermInvestments", "AvailableForSaleSecuritiesDebtSecuritiesCurrent", "MarketableSecuritiesCurrent"];
const OCF_TAGS = ["NetCashProvidedByUsedInOperatingActivities", "NetCashProvidedByUsedInOperatingActivitiesContinuingOperations"];

type Units = Record<string, { units?: Record<string, Fact[]> }>;
const FORMS = new Set(["10-Q", "10-K", "10-Q/A", "10-K/A", "20-F", "40-F"]);
const okFact = (f: Fact): f is Required<Pick<Fact, "end" | "filed" | "val">> & Fact =>
  typeof f?.end === "string" && typeof f.filed === "string" && typeof f.val === "number" && Number.isFinite(f.val) && (!f.form || FORMS.has(f.form));

/** Keeps the FIRST filing of each key (what was known first), sorted by end. */
function firstFiled(rows: Array<{ key: string; end: string; filed: string; val: number }>): Pt[] {
  const m = new Map<string, { end: string; filed: string; val: number }>();
  for (const r of rows) {
    const s = m.get(r.key);
    if (!s || r.filed < s.filed) m.set(r.key, r);
  }
  const byEnd = new Map<string, Pt>();
  for (const r of m.values()) {
    const s = byEnd.get(r.end);
    if (!s || r.filed < s[1]) byEnd.set(r.end, [r.end, r.filed, r.val]);
  }
  return [...byEnd.values()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
}

/** The tag (of a list) whose newest figure is newest. */
function bestTag(gaap: Units, tags: readonly string[], unit = "USD"): Fact[] {
  let best: Fact[] = [];
  let bestEnd = "";
  for (const t of tags) {
    const facts = (gaap[t]?.units?.[unit] ?? []).filter(okFact);
    const end = facts.reduce((a, f) => (f.end! > a ? f.end! : a), "");
    if (end > bestEnd) {
      best = facts;
      bestEnd = end;
    }
  }
  return best;
}

/**
 * Three-month figures of a flow (revenue, operating cash flow) with the filing date that first made each known.
 * Direct three-month facts first; otherwise year-to-date differences within one fiscal year (same start), filed when
 * the later of the two was filed. The fourth quarter is the year minus the nine months.
 */
export function quarterlyFlow(facts: Fact[]): Pt[] {
  const rows = facts.filter((f) => okFact(f) && typeof f.start === "string");
  const out: Array<{ key: string; end: string; filed: string; val: number }> = [];
  const span = (f: Fact) => daysBetween(f.start!, f.end!);
  for (const f of rows) if (span(f) >= 80 && span(f) <= 100) out.push({ key: f.end!, end: f.end!, filed: f.filed!, val: f.val! });
  const have = new Set(out.map((r) => r.end));
  // Year-to-date pairs with the same start: (n months) - (n-3 months).
  const byStart = new Map<string, Fact[]>();
  for (const f of rows) (byStart.get(f.start!) ?? byStart.set(f.start!, []).get(f.start!)!).push(f);
  for (const group of byStart.values()) {
    for (const later of group) {
      const sl = span(later);
      if (sl < 170 || sl > 380 || have.has(later.end!)) continue;
      const earlier = group
        .filter((e) => span(e) >= sl - 100 && span(e) <= sl - 80)
        .sort((a, b) => (a.filed! < b.filed! ? -1 : 1))[0];
      if (!earlier) continue;
      const filed = later.filed! > earlier.filed! ? later.filed! : earlier.filed!;
      out.push({ key: later.end!, end: later.end!, filed, val: later.val! - earlier.val! });
    }
  }
  return firstFiled(out);
}

/** Instants (balances, share counts): each end date with the value first filed for it. */
export function instants(facts: Fact[]): Pt[] {
  return firstFiled(facts.filter(okFact).map((f) => ({ key: f.end!, end: f.end!, filed: f.filed!, val: f.val! })));
}

/** data.sec.gov companyfacts JSON -> the compact series the four readings need. Empty series on any other shape. */
export function compactFacts(json: unknown): SecCompact {
  const facts = (json as { facts?: { "us-gaap"?: Units; dei?: Units } } | null)?.facts ?? {};
  const gaap = facts["us-gaap"] ?? {};
  const dei = facts.dei ?? {};
  let revenue: Pt[] = [];
  for (const t of REVENUE_TAGS) {
    const q = quarterlyFlow(gaap[t]?.units?.USD ?? []);
    if (q.length && (!revenue.length || q[q.length - 1][0] > revenue[revenue.length - 1][0])) revenue = q;
  }
  return {
    revenue,
    cash: instants(bestTag(gaap, CASH_TAGS)),
    sti: instants(bestTag(gaap, STI_TAGS)),
    ocf: quarterlyFlow(bestTag(gaap, OCF_TAGS)),
    shares: instants(bestTag(dei, ["EntityCommonStockSharesOutstanding"], "shares")),
  };
}

// ------------------------------------------------------------------ readings on a date (point-in-time)

export type RuleKey = "revenueGrowth" | "revenueFall" | "noBurn" | "shortRunway" | "shareGrowth";
export const RULES: ReadonlyArray<{ key: RuleKey; reading: string; lean: 1 | -1; label: string }> = [
  { key: "revenueGrowth", reading: "yoy", lean: 1, label: "Revenue up on a year before, rising most quarters" },
  { key: "revenueFall", reading: "yoy", lean: -1, label: "Revenue down 10% or more on a year before" },
  { key: "noBurn", reading: "burn", lean: 1, label: "No cash burn last quarter" },
  { key: "shortRunway", reading: "runway", lean: -1, label: "Cash lasts under 4 quarters" },
  { key: "shareGrowth", reading: "shares", lean: -1, label: "Shares up 20% or more in a year" },
];

/**
 * "on": figures filed on or before `day`. "before": filed strictly before `day`, the history test's rule: EDGAR's filing
 * date has no time, a 10-Q accepted at 16:30 ET carries that day's date, and the test measures returns from `day`'s
 * close, so a figure filed on `day` may not have been known at that close (dataaudit10 B2).
 */
export type KnownBy = "on" | "before";
const filedBy = (filed: string, day: string, by: KnownBy) => (by === "before" ? filed < day : filed <= day);
const known = (xs: readonly Pt[], day: string, by: KnownBy = "on") => xs.filter((p) => filedBy(p[1], day, by) && p[0] <= day);
const fresh = (p: Pt | undefined, day: string) => !!p && daysBetween(p[0], day) <= MAX_AGE_DAYS;

/** The rules that fire for one company on `day`, from figures filed on or before `day` only (strictly before with by = "before"). */
export function readingsOn(c: SecCompact, day: string, by: KnownBy = "on"): RuleKey[] {
  const out: RuleKey[] = [];
  const rev = known(c.revenue, day, by);
  const last = rev[rev.length - 1];
  if (fresh(last, day)) {
    const ago = rev.find((p) => Math.abs(daysBetween(p[0], last[0]) - 365) <= 20);
    const yoy = ago && ago[2] > 0 ? last[2] / ago[2] - 1 : null;
    const tail = rev.slice(-5);
    let rises = 0;
    for (let k = 1; k < tail.length; k++) if (tail[k][2] > tail[k - 1][2]) rises++;
    const steps = Math.max(0, tail.length - 1);
    if (yoy != null && yoy > LINES.revenueGrowth && rises * 2 >= steps) out.push("revenueGrowth");
    if (yoy != null && yoy <= LINES.revenueFall) out.push("revenueFall");
  }
  const ocf = known(c.ocf, day, by);
  const q = ocf[ocf.length - 1];
  if (fresh(q, day)) {
    if (q[2] >= 0) out.push("noBurn");
    else {
      const cashPts = known(c.cash, day, by);
      const cash = cashPts[cashPts.length - 1];
      if (fresh(cash, day)) {
        const sti = known(c.sti, day, by).find((p) => p[0] === cash[0]);
        const runway = (cash[2] + (sti ? sti[2] : 0)) / -q[2];
        if (runway < LINES.shortRunway) out.push("shortRunway");
      }
    }
  }
  const sh = c.shares.filter((p) => filedBy(p[1], day, by));
  const now = sh.reduce<Pt | undefined>((a, p) => (!a || p[1] > a[1] || (p[1] === a[1] && p[0] > a[0]) ? p : a), undefined);
  if (now && daysBetween(now[1], day) <= MAX_AGE_DAYS && now[2] > 0) {
    let before: Pt | undefined;
    for (const p of sh) {
      const gap = daysBetween(p[1], now[1]);
      if (gap < 300 || gap > 430 || !(p[2] > 0)) continue;
      if (!before || Math.abs(gap - 365) < Math.abs(daysBetween(before[1], now[1]) - 365)) before = p;
    }
    if (before && now[2] / before[2] - 1 >= LINES.dilutionGrowth) out.push("shareGrowth");
  }
  return out;
}

// ------------------------------------------------------------------ sample dates and closes

/** The last session of each month from FIRST_MONTH through the month holding `through` (inclusive). */
export function monthEnds(through: string): string[] {
  const out: string[] = [];
  let [y, m] = FIRST_MONTH.split("-").map(Number);
  for (;;) {
    const ym = `${y}-${String(m).padStart(2, "0")}`;
    if (ym > through.slice(0, 7)) break;
    const d = lastSessionOfMonth(`${ym}-15`);
    if (d <= through) out.push(d);
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
  }
  return out;
}

/** The session `h` sessions after `day`. */
export function sessionsAfter(day: string, h: number): string {
  let d = day;
  for (let k = 0; k < h; k++) d = nextSession(d);
  return d;
}

/** Closes kept per sample date: [close on D, close at D+5, close at D+20] (null where missing). */
export type DateCloses = Record<string, [number | null, number | null, number | null]>;
export function closesAtSamples(days: readonly string[], closes: readonly number[], samples: readonly string[]): DateCloses {
  const at = new Map(days.map((d, i) => [d, closes[i]]));
  const out: DateCloses = {};
  for (const d of samples) {
    const c0 = at.get(d) ?? null;
    if (c0 == null) continue;
    out[d] = [c0, at.get(sessionsAfter(d, 5)) ?? null, at.get(sessionsAfter(d, 20)) ?? null];
  }
  return out;
}

// ------------------------------------------------------------------ the registered score

export type SecCompany = { s: string; facts: SecCompact; closes: DateCloses };
export type RuleVerdict = "passed" | "passed in part" | "no edge" | "points the other way" | "too few to tell";
export type HorizonCell = { h: number; dates: number; flagged: number; gross: number | null; tGross: number | null; net: number | null; tNet: number | null; halves: Array<{ from: string | null; net: number | null; gross: number | null }> };
export type SecHistoryResults = {
  registerId: string;
  judgedAt: string;
  coverage: { companies: number; from: string | null; to: string | null };
  cost: number;
  rules: Array<{ key: RuleKey; reading: string; lean: 1 | -1; label: string; verdict: RuleVerdict; horizons: HorizonCell[] }>;
};

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, x) => a + x, 0) / xs.length : null);

/** Scores every rule as registered. Pure; `judgedAt` is passed in. */
export function scoreSecHistory(companies: readonly SecCompany[], judgedAt: string): SecHistoryResults {
  // Sample dates with 20 later sessions in the closes (some company has its D+20 close).
  const dates = [...new Set(companies.flatMap((c) => Object.entries(c.closes).filter(([, v]) => v[2] != null).map(([d]) => d)))].sort();
  const flaggedCount = new Map<string, number>();
  // per date: each company's returns and fired rules
  const perRuleH = new Map<string, Array<{ period: string; d: number }>>();
  for (const D of dates) {
    const rows: Array<{ r: Array<number | null>; fired: RuleKey[] }> = [];
    for (const c of companies) {
      const cl = c.closes[D];
      if (!cl || cl[0] == null || cl[0] < 1) continue;
      const r = HS.map((_, k) => (cl[k + 1] != null ? (cl[k + 1] as number) / (cl[0] as number) - 1 : null));
      rows.push({ r, fired: readingsOn(c.facts, D, "before") });
    }
    HS.forEach((h, k) => {
      const all = rows.map((x) => x.r[k]).filter((x): x is number => x != null);
      const m = avg(all);
      if (m == null) return;
      for (const rule of RULES) {
        const xs = rows.filter((x) => x.fired.includes(rule.key) && x.r[k] != null).map((x) => rule.lean * ((x.r[k] as number) - m));
        if (xs.length < MIN_FLAGGED) continue;
        const key = `${rule.key}|${h}`;
        (perRuleH.get(key) ?? perRuleH.set(key, []).get(key)!).push({ period: D, d: avg(xs)! });
        flaggedCount.set(key, (flaggedCount.get(key) ?? 0) + xs.length);
      }
    });
  }
  const rules = RULES.map((rule) => {
    const horizons: HorizonCell[] = HS.map((h) => {
      const key = `${rule.key}|${h}`;
      const pts = perRuleH.get(key) ?? [];
      const gross = evaluator.periodStats(pts.map((p) => ({ period: p.period, value: p.d })));
      const net = evaluator.periodStats(pts.map((p) => ({ period: p.period, value: p.d - COST })));
      return {
        h,
        dates: pts.length,
        flagged: flaggedCount.get(key) ?? 0,
        gross: gross.mean,
        tGross: gross.t,
        net: net.mean,
        tNet: net.t,
        halves: net.halves.map((x, i) => ({ from: x.from, net: x.mean, gross: gross.halves[i].mean })),
      };
    });
    return { ...rule, verdict: ruleVerdict(horizons), horizons };
  });
  return { registerId: SEC_HISTORY_ID, judgedAt, coverage: { companies: companies.length, from: dates[0] ?? null, to: dates[dates.length - 1] ?? null }, cost: COST, rules };
}
/** The registered verdict words (same bar as 2026-12-07-drivers-readings-history, with 24 dates minimum). */
export function ruleVerdict(hz: readonly HorizonCell[]): RuleVerdict {
  if (!hz.some((x) => x.dates >= MIN_DATES)) return "too few to tell";
  const ok = hz.filter((x) => x.dates >= MIN_DATES);
  const halvesAll = (x: HorizonCell, f: (v: number) => boolean, which: "net" | "gross") => x.halves.every((hh) => hh[which] != null && f(hh[which] as number));
  if (ok.some((x) => x.net != null && x.net > 0 && (x.tNet ?? 0) >= 3 && halvesAll(x, (v) => v > 0, "net"))) return "passed";
  if (ok.some((x) => x.gross != null && x.gross > 0 && (x.tGross ?? 0) >= 3 && halvesAll(x, (v) => v > 0, "gross"))) return "passed in part";
  if (ok.some((x) => x.gross != null && x.gross < 0 && (x.tGross ?? 0) <= -3 && halvesAll(x, (v) => v < 0, "gross"))) return "points the other way";
  return "no edge";
}

/** The judging gate: at least 1,000 covered companies, or on/after 2027-03-31 with at least 300. */
export function readyToJudge(covered: number, day: string): boolean {
  return covered >= 1000 || (day >= "2027-03-31" && covered >= 300);
}

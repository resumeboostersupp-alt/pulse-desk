// The richer row of the Under $10 "is the business growing?" lists (owner 2026-12-07: "Let's try to upgrade this
// section as well. I love it"). Pure: the loader (cheap-growth.server.ts) hands it what the store already holds and
// the page draws what it returns. DISPLAY ONLY: nothing here feeds the registered growth lists
// (2026-12-02-cheap-growth-forward), their rules, grading or verdicts. The acceleration test that IS registered for
// these rows (2026-12-07-cheap-accel-forward) reads its own frozen rule in cheap-accel.ts, through the same helper.
//
// What each row gains, and where each number comes from:
//   revenue bars   the quarters already stored for the company (Nasdaq's statements, exact; its revenue page for older
//                  quarters, cut to whole millions and kept as a range), the newest eight, each with its year-on-year
//                  change (revenue-accel.ts) and the acceleration marker;
//   gross margin   gross profit over revenue, per statement quarter, from the same statements (stored since 2026-12-07;
//                  a company read before then shows "–" until its weekly re-read);
//   cash from the business   operating cash flow per quarter, as stored (up to eight quarters across reads);
//   runway         cash and short-term investments over the latest quarter's operating outflow, as the frozen facts;
//   share count    the year-on-year change in shares outstanding from the SEC company-facts digest the Under $10
//                  context already stores (cheap-context.ts digestShares); "–" when it has not been read;
//   headlines      the stored headline feed (Yahoo's per-company RSS), newest first, each scored with the frozen
//                  word list (cheap-growth.ts headlineScore).
import { headlineScore, type Facts, type NewsItem, type QuarterFig } from "./cheap-growth.ts";
import { revenueAcceleration, yoySeries, type Accel, type YoyPoint } from "./revenue-accel.ts";

export const UNTESTED = "Untested — shown as context";

export type FlowLike = { end: string; cash: number | null; shortTerm: number | null; ocf: number | null; grossProfit?: number | null };
export type SharesLike = { growth: number | null; now: number | null; nowAsOf: string | null; yearAgoAsOf: string | null; shrankByHalf?: boolean; split?: { day: string | null; ratio: string; suspected: boolean } | null } | null;

export type RowHeadline = { title: string; url: string; date: string; source: string; score: number; lean: "positive" | "negative" | "even" };

export type RowTrend = {
  /** Up to eight quarters, oldest first, each with its revenue range and year-on-year change. */
  bars: YoyPoint[];
  accel: Accel;
  /** Gross margin per statement quarter that has both figures, oldest first. */
  margins: Array<{ end: string; margin: number; approx?: boolean }>;
  /** Why no margin is shown, when none is (the card read "Gross margin –" beside an SEC table with 19.0%; dataaudit M24). */
  marginsWhy?: string | null;
  /** Operating cash flow per stored quarter, oldest first. */
  ocf: Array<{ end: string; ocf: number }>;
  runway: { quarters: number | null; noBurn: boolean; cash: number | null } | null;
  /** Shares outstanding now against about a year earlier; null when not read. */
  dilution: { growth: number | null; asOf: string | null; yearAgoAsOf: string | null; note: string } | null;
  headlines: RowHeadline[];
  headlinesReadAt: string | null;
};

const SAME_DAYS = 10;
const daysBetween = (a: string, b: string): number => Math.round((Date.parse(`${b.slice(0, 10)}T00:00:00Z`) - Date.parse(`${a.slice(0, 10)}T00:00:00Z`)) / 86400000);
const finite = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

const hostOf = (url: string): string => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "–";
  }
};

/** Headlines newest first, each with its frozen word-list score. */
export function scoredHeadlines(items: readonly NewsItem[] | null | undefined, max = 20): RowHeadline[] {
  return [...(items ?? [])]
    .filter((i) => i && typeof i.title === "string" && typeof i.date === "string")
    .sort((a, b) => (a.date < b.date ? 1 : -1))
    .slice(0, max)
    .map((i) => {
      const score = headlineScore(i.title);
      return { title: i.title, url: i.url, date: i.date, source: hostOf(i.url), score, lean: score > 0 ? "positive" : score < 0 ? "negative" : "even" };
    });
}

/** Gross margin for each stored quarter with gross profit and an exact, positive revenue figure for the same quarter. */
/** A rounded revenue whose range is within this share of its middle still gives a margin, marked approximate. */
export const MARGIN_ROUNDING_OK = 0.02;

export function marginSeries(quarters: readonly QuarterFig[], flows: readonly FlowLike[]): Array<{ end: string; margin: number; approx?: boolean }> {
  const out: Array<{ end: string; margin: number; approx?: boolean }> = [];
  for (const f of flows) {
    if (!finite(f.grossProfit)) continue;
    const q = quarters.find((x) => Math.abs(daysBetween(x.end, f.end)) <= SAME_DAYS);
    if (!q?.revenue || !(q.revenue.lo > 0)) continue;
    if (q.revenue.lo === q.revenue.hi) out.push({ end: f.end, margin: f.grossProfit / q.revenue.lo });
    else {
      // A source that rounds revenue to the million: on a large quarter the margin is still good to about a point.
      const mid = (q.revenue.lo + q.revenue.hi) / 2;
      if ((q.revenue.hi - q.revenue.lo) / mid <= MARGIN_ROUNDING_OK) out.push({ end: f.end, margin: f.grossProfit / mid, approx: true });
    }
  }
  return out.sort((a, b) => (a.end < b.end ? -1 : 1));
}

/** Why the margin line is empty, or null when it has figures. */
export function marginsWhy(quarters: readonly QuarterFig[], flows: readonly FlowLike[]): string | null {
  if (marginSeries(quarters, flows).length) return null;
  if (!flows.some((f) => finite(f.grossProfit))) return "no gross profit figure in the stored statements";
  return "the stored revenue is rounded too coarsely to work the margin out";
}

/** "shares +38% in a year". A count that fell by half or more is almost always a reverse split and is not a change. */
export function dilutionOf(s: SharesLike): RowTrend["dilution"] {
  if (!s) return null;
  if (s.split) return { growth: null, asOf: s.nowAsOf, yearAgoAsOf: s.yearAgoAsOf, note: "split, can't compare" };
  if (s.shrankByHalf) return { growth: null, asOf: s.nowAsOf, yearAgoAsOf: s.yearAgoAsOf, note: "share count fell by half or more (a reverse split), so no change is given" };
  if (!finite(s.growth)) return { growth: null, asOf: s.nowAsOf, yearAgoAsOf: s.yearAgoAsOf, note: "no share count a year earlier on file" };
  const g = s.growth;
  const words = Math.abs(g) < 0.005 ? "shares unchanged in a year" : `shares ${g > 0 ? "+" : "−"}${Math.round(Math.abs(g) * 100)}% in a year`;
  return { growth: g, asOf: s.nowAsOf, yearAgoAsOf: s.yearAgoAsOf, note: words };
}

export function rowTrend(args: { quarters: readonly QuarterFig[]; flows?: readonly FlowLike[] | null; facts: Facts | null; shares?: SharesLike; news?: { readAt: string; items: NewsItem[] } | null }): RowTrend {
  const flows = [...(args.flows ?? [])].filter((f) => f && typeof f.end === "string").sort((a, b) => (a.end < b.end ? -1 : 1));
  const all = yoySeries(args.quarters, 12);
  const f = args.facts;
  return {
    bars: all.slice(-8),
    accel: revenueAcceleration(all),
    margins: marginSeries(args.quarters, flows),
    marginsWhy: marginsWhy(args.quarters, flows),
    ocf: flows.filter((x) => finite(x.ocf)).map((x) => ({ end: x.end, ocf: x.ocf as number })),
    runway: f ? { quarters: f.runway, noBurn: f.noBurn, cash: f.cash } : null,
    dilution: dilutionOf(args.shares ?? null),
    headlines: scoredHeadlines(args.news?.items),
    headlinesReadAt: args.news?.readAt ?? null,
  };
}

// ------------------------------------------------------------------ freshness

/** Small companies file a quarterly report within 45 days of the quarter's end and the annual one within 90. */
export const QUARTERLY_FILING_DAYS = 45;
export const ANNUAL_FILING_DAYS = 90;
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

/** The quarter after one ending `end`: a month-end quarter ends three month-ends later (2026-09-30 to 2026-12-31); a
 * 52-53 week quarter 91 days later. */
export function nextQuarterEnd(end: string): string {
  const t = new Date(`${end}T00:00:00Z`);
  const monthEnd = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate() === t.getUTCDate();
  if (!monthEnd) return addDays(end, 91);
  return new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 4, 0)).toISOString().slice(0, 10);
}

export type NextReport = {
  /** The day the next figures are expected, and what that rests on. */
  date: string;
  basis: "earnings date (confirmed)" | "earnings date (estimated)" | "usual filing time";
  /** The figures are past the point where newer ones were expected: amber on the page. */
  late: boolean;
  text: string;
};

/**
 * When newer figures are expected for a company whose newest quarter ended `latestEnd`: the earnings date from the
 * catalyst store when it is after that quarter, else the next quarter's end plus 45 days (the deadline for a
 * quarterly report; an annual report can take 90, so "late" waits for that). Late, read amber, once the expected day
 * (or, without a date, the 90-day deadline) has passed by more than 3 days and the figures are still the old ones.
 */
export function nextReport(latestEnd: string, today: string, earnings?: { date: string; confirmed: boolean } | null): NextReport {
  const nextEnd = nextQuarterEnd(latestEnd);
  if (earnings && earnings.date > addDays(latestEnd, 20)) {
    const late = daysBetween(earnings.date, today) > 3;
    return { date: earnings.date, basis: earnings.confirmed ? "earnings date (confirmed)" : "earnings date (estimated)", late, text: late ? `a newer report was due ${earnings.date}; these figures are not updated yet` : `next report expected ${earnings.confirmed ? "" : "~"}${earnings.date}` };
  }
  const date = addDays(nextEnd, QUARTERLY_FILING_DAYS);
  const annual = addDays(nextEnd, ANNUAL_FILING_DAYS);
  const late = daysBetween(annual, today) > 3;
  if (late) return { date: annual, basis: "usual filing time", late, text: `newer figures were due by ${annual}; not on file yet` };
  // Past the quarterly deadline but inside the annual one: the next report may be the year-end one, which takes longer.
  if (today > date) return { date: annual, basis: "usual filing time", late, text: `next report expected by ~${annual} (a year-end report can take 90 days)` };
  return { date, basis: "usual filing time", late, text: `next report expected ~${date}` };
}

// ------------------------------------------------------------------ sorting and filters

export type GrowthSort = "growth" | "continue" | "accel" | "runway" | "dilution" | "headlines" | "lean" | "price" | "list";
export const GROWTH_SORTS: Array<[GrowthSort, string]> = [
  ["list", "List order"],
  ["continue", "Growth to continue"],
  ["growth", "Revenue growth"],
  ["accel", "Acceleration"],
  ["runway", "Cash runway"],
  ["dilution", "Least dilution"],
  ["headlines", "Most headlines"],
  ["lean", "Headline lean"],
  ["price", "Price"],
];

export type GrowthFilter = "speeding" | "noBurn" | "shortRunway" | "diluting" | "reportSoon";
export const GROWTH_FILTERS: Array<[GrowthFilter, string]> = [
  ["speeding", "Speeding up"],
  ["noBurn", "No cash burn"],
  ["shortRunway", "Runway < 4 quarters"],
  ["diluting", "Diluting > 20%"],
  ["reportSoon", "Report within 14 days"],
];

export type SortableRow = {
  symbol: string;
  name: string;
  price: number | null;
  facts: Facts | null;
  trend: RowTrend | null;
  /** The headline lean the session stored (net word score and count), when there is one. */
  leanNet: number | null;
  leanCount: number | null;
  /** Days from today to the next earnings date, when known. */
  reportInDays: number | null;
  /** The chance that next quarter's revenue beats a year ago (revgrowth-card.ts sortKey); null when none is estimated. */
  continueKey?: number | null;
  order: number;
};

const accelRank = (r: SortableRow): number => {
  const a = r.trend?.accel;
  if (!a) return -99;
  const last = a.path[a.path.length - 1] ?? 0;
  const base = a.state === "speeding up" ? 2 : a.state === "mixed" || a.state === "unclear" ? 1 : a.state === "slowing down" ? 0 : -1;
  return base * 10 + a.run + Math.max(-1, Math.min(1, last)) * 0.1;
};
const runwayRank = (r: SortableRow): number => (r.facts?.noBurn ? Infinity : finite(r.facts?.runway) ? (r.facts!.runway as number) : -1);

export function passesGrowthFilters(r: SortableRow, on: ReadonlySet<GrowthFilter>): boolean {
  if (on.has("speeding") && r.trend?.accel.state !== "speeding up") return false;
  if (on.has("noBurn") && !r.facts?.noBurn) return false;
  if (on.has("shortRunway") && !(finite(r.facts?.runway) && (r.facts!.runway as number) < 4)) return false;
  if (on.has("diluting") && !(finite(r.trend?.dilution?.growth) && (r.trend!.dilution!.growth as number) > 0.2)) return false;
  if (on.has("reportSoon") && !(r.reportInDays != null && r.reportInDays >= 0 && r.reportInDays <= 14)) return false;
  return true;
}

export function matchesSearch(r: SortableRow, q: string): boolean {
  const s = q.trim().toLowerCase();
  if (!s) return true;
  return r.symbol.toLowerCase().includes(s) || r.name.toLowerCase().includes(s) || (r.trend?.headlines ?? []).some((h) => h.title.toLowerCase().includes(s));
}

/** Highest first for every key except price (lowest first) and list order; missing figures go last. */
export function sortGrowthRows<T extends SortableRow>(rows: readonly T[], key: GrowthSort): T[] {
  const val = (r: SortableRow): number | null => {
    switch (key) {
      case "growth":
        return finite(r.facts?.yoy) ? (r.facts!.yoy as number) : null;
      case "continue":
        return finite(r.continueKey) ? (r.continueKey as number) : null;
      case "accel":
        return r.trend ? accelRank(r) : null;
      case "runway":
        return r.facts ? runwayRank(r) : null;
      case "dilution":
        return finite(r.trend?.dilution?.growth) ? -(r.trend!.dilution!.growth as number) : null;
      case "headlines":
        return r.leanCount ?? (r.trend ? r.trend.headlines.length : null);
      case "lean":
        return r.leanNet;
      case "price":
        return finite(r.price) ? -(r.price as number) : null;
      default:
        return -r.order;
    }
  };
  return [...rows].sort((a, b) => {
    const x = val(a);
    const y = val(b);
    if (x == null && y == null) return a.order - b.order;
    if (x == null) return 1;
    if (y == null) return -1;
    return y - x || a.order - b.order;
  });
}

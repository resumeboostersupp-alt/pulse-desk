// "Today's 10" on the Explosive tab (u10explode stage A, 2026-12-12; owner: "lets also try to upgrade our stocks
// under 10 and our explosive tab"). Pure: no server, database or bundler imports.
//
// What this file adds around the frozen explosive4 list, and what it does not:
//   - it does NOT score anything. Every chance is explosive4's frozen chance, read from its stored view;
//   - a row's facts a trader needs before acting: what could sink it (filings the site has read), whether it trades
//     (dollars a day, the one-cent floor on the spread), whether it is new on the list;
//   - the day's joins and leavers against the session before;
//   - a forward record, register 2026-12-12-explosive-top10-forward: each session's ten and fifty highest chances
//     against the ten and fifty that have simply been swinging the most, from the same scored names, graded on
//     explosive4's own label. Ground rules: register 2026-12-12-u10explode-ground-rules.
// Size, not direction: nothing here says up or down.
import type { ContextRow } from "./cheap-context.ts";
import type { E4Chip } from "./explosive4.ts";
import type { PlainLine } from "./plain/say.ts";
import { BIG_MOVE_STOCKS_WHAT } from "./sig24/tested-on.ts";
import { trustFor } from "./plain/trust.ts";

export const RULES_ID = "2026-12-12-u10explode-ground-rules";
export const TOP_ID = "2026-12-12-explosive-top10-forward";
export const TODAY_VIEW_KEY = "explosive-today-view";
export const TOP_KIND = "explosive-top-day";
/** The first session the record may count (the first session after its register entry). */
export const TOP_FIRST_DAY = "2026-12-14";
export const TOP_SEED = 20261212;
/** A session counts for the tens with at least this many scored names, and for the fifties with at least 100. */
export const MIN_NAMES_10 = 30;
export const MIN_NAMES_50 = 100;
/** Under this many dollars traded a day the row says "thin trading" (a display rule, not a tested line). */
export const THIN_DOLLARS = 1_000_000;

const fin = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

// ------------------------------------------------------------------ how much of the model is volatility

export type VolShare = { share: number; base: number; vol: number; model: number; p20Model: number | null; p20Vol: number | null };

/**
 * The share of explosive4's Brier gain over the base rate that recent swings alone already earn, from the stored
 * history arms. Null when an arm is missing or the model did not beat the base rate.
 */
export function volShare(arms: { base?: { brier?: number | null; p20?: number | null } | null; vol?: { brier?: number | null; p20?: number | null } | null; model?: { brier?: number | null; p20?: number | null } | null } | null | undefined): VolShare | null {
  const b = arms?.base?.brier;
  const v = arms?.vol?.brier;
  const m = arms?.model?.brier;
  if (!fin(b) || !fin(v) || !fin(m) || !(b - m > 0)) return null;
  return { share: Math.max(0, Math.min(1, (b - v) / (b - m))), base: b, vol: v, model: m, p20Model: fin(arms?.model?.p20) ? arms!.model!.p20! : null, p20Vol: fin(arms?.vol?.p20) ? arms!.vol!.p20! : null };
}

/** "about two thirds", "about half", "most", … for a share between 0 and 1. */
export function shareWords(x: number): string {
  if (x >= 0.9) return "almost all";
  if (x >= 0.71) return "about three quarters";
  if (x >= 0.6) return "about two thirds";
  if (x >= 0.45) return "about half";
  if (x >= 0.29) return "about a third";
  if (x >= 0.15) return "about a quarter";
  return "little";
}

// ------------------------------------------------------------------ tradability

/**
 * One price tick as a share of the price: the smallest the gap between the best bid and offer can be. US stocks
 * quote in cents at $1 or more and in hundredths of a cent below $1. A floor from arithmetic, not a measured spread.
 */
export function tickShare(price: number): number | null {
  if (!fin(price) || !(price > 0)) return null;
  return (price >= 1 ? 0.01 : 0.0001) / price;
}

/** Dollars traded a day over 20 sessions, back from the model's stored input ln(dollars a day + 1). */
export function dollarsFromLn(lnDollarVol: number | null | undefined): number | null {
  if (!fin(lnDollarVol) || lnDollarVol <= 0 || lnDollarVol >= 25) return null;
  return Math.exp(lnDollarVol) - 1;
}

/** The 20-session sd of daily log returns, back from the model's stored input ln(sd). */
export function sdFromLn(lnSd: number | null | undefined): number | null {
  if (!fin(lnSd) || lnSd <= -7 || lnSd > 0) return null;
  return Math.exp(lnSd);
}

// ------------------------------------------------------------------ what could sink it

export type Risks = {
  /** False when the site has read no filings or chart context for this stock: the row then says so. */
  read: boolean;
  /** Facts that have hurt holders of cheap stocks: each a fact as filed or read, not a judgement or a tested signal. */
  risks: string[];
  /** Facts on the other side (an insider purchase), same standing. */
  helps: string[];
};

const pctUp = (x: number) => `${x >= 0 ? "up" : "down"} ${Math.round(Math.abs(x) * 100)}%`;

/** A stock's risk facts from the Under $10 context store, when that store has read it. Missing parts add nothing. */
export function riskFacts(ctx: ContextRow | null | undefined, dollarVol: number | null): Risks {
  const risks: string[] = [];
  const helps: string[] = [];
  if (fin(dollarVol) && dollarVol < THIN_DOLLARS) risks.push(`Thin trading: about $${Math.round(dollarVol / 1000).toLocaleString("en-US")}K changes hands a day`);
  const read = !!ctx && (ctx.filings != null || ctx.shares != null || ctx.concern != null || ctx.chartRead);
  if (!ctx || !read) return { read: false, risks, helps };
  if (ctx.filings?.listingNotice) risks.push(`Exchange listing notice filed ${ctx.filings.listingNotice.date}`);
  if (ctx.concern && ctx.concern.hits > 0 && ctx.concern.newest) risks.push(`"Going concern" doubt in its reports (newest ${ctx.concern.newest.date})`);
  if (ctx.reverseSplit) risks.push(`Reverse split ${ctx.reverseSplit.numerator}-for-${ctx.reverseSplit.denominator} on ${ctx.reverseSplit.day}`);
  if (ctx.filings && ctx.filings.offerings365 > 0) risks.push(`${ctx.filings.offerings365} share-offering paper${ctx.filings.offerings365 === 1 ? "" : "s"} filed in a year (newest ${ctx.filings.offerings[0]?.form ?? "–"}, ${ctx.filings.offerings[0]?.date ?? "–"})`);
  if (fin(ctx.shares?.growth) && ctx.shares!.growth! >= 0.2) risks.push(`Share count ${pctUp(ctx.shares!.growth!)} in a year`);
  if (fin(ctx.shares?.runwayQuarters) && ctx.shares!.runwayQuarters! < 4) risks.push(`Cash covers about ${ctx.shares!.runwayQuarters!.toFixed(1)} quarters at the last quarter's use`);
  if (ctx.insider && ctx.insider.buys > 0) helps.push(`Insiders bought on the market ${ctx.insider.buys} time${ctx.insider.buys === 1 ? "" : "s"} in 91 days`);
  return { read: true, risks, helps };
}

// ------------------------------------------------------------------ the day's rows

export type TodayRow = {
  id: string;
  name: string;
  price: number;
  band: "under10" | "10to50" | "50plus" | null;
  /** explosive4's frozen chance of a 25% move either way within 10 sessions, and the row's place by it (1 = highest). */
  p: number;
  rank: number;
  /** Place by recent swings alone among the same names (1 = most volatile); null when the bar reading is not stored. */
  swingsRank: number | null;
  /** 20-session sd of daily log returns. */
  sd20: number | null;
  dollarVol: number | null;
  tick: number | null;
  /** Place on the list the session before; null when it was not on it. */
  rankWas: number | null;
  isNew: boolean;
  reasons: string[];
  catalyst: { what: string; date: string; source: string } | null;
  context: E4Chip[];
  risks: string[];
  helps: string[];
  filingsRead: boolean;
};

export type Universe = { eligible: number; shortlist: number; charted: number };

export type TodayView = {
  v: 1;
  builtAt: string;
  day: string | null;
  /** The session the joins and leavers are measured against; null when no earlier list is stored. */
  prevDay: string | null;
  universe: Universe | null;
  rows: TodayRow[];
  joined: string[];
  left: string[];
  tally: TopTally | null;
  /** The fuel-and-spark record's tally (register 2026-12-13-explosive-fuel-spark-forward); absent on older views. */
  spark?: SparkTally | null;
  note: string | null;
};

/** The line that says what the list is drawn from: a shortlist, not the market. */
export function shortlistLine(view: { universe: Universe | null; rows: readonly unknown[] }): string {
  const n = view.rows.length.toLocaleString("en-US");
  const u = view.universe;
  if (!u) return `This list ranks the ${n} stocks whose charts the site read this session, not every stock in the market.`;
  return `This is the top of a shortlist, not of the market: the model scored ${n} stocks whose charts the site read this session (${u.shortlist.toLocaleString("en-US")} picked from ${u.eligible.toLocaleString("en-US")} eligible). A stock outside the shortlist can move just as far and will not appear here.`;
}

/** Places by a key, highest first, ties by symbol (A first). Rows without the key get no place. */
export function placesBy<T extends { id: string }>(rows: readonly T[], key: (r: T) => number | null): Map<string, number> {
  const have = rows.filter((r) => fin(key(r))).slice().sort((a, b) => (key(b) as number) - (key(a) as number) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return new Map(have.map((r, i) => [r.id, i + 1]));
}

/** Who joined and who left between two sessions' lists (each in its own rank order). */
export function listMoves(prev: readonly string[] | null, now: readonly string[]): { joined: string[]; left: string[] } {
  if (!prev) return { joined: [], left: [] };
  const was = new Set(prev);
  const is = new Set(now);
  return { joined: now.filter((s) => !was.has(s)), left: prev.filter((s) => !is.has(s)) };
}

export type TodayFilters = { minDollars: number; minPrice: number; hideUnread: boolean };
export const NO_TODAY_FILTERS: TodayFilters = { minDollars: 0, minPrice: 0, hideUnread: false };
export const DOLLAR_FLOORS: Array<[number, string]> = [[0, "Any trading"], [1_000_000, "$1M a day or more"], [5_000_000, "$5M a day or more"], [20_000_000, "$20M a day or more"]];
export const PRICE_FLOORS: Array<[number, string]> = [[0, "Any price"], [1, "$1 or more"], [2, "$2 or more"], [5, "$5 or more"], [10, "$10 or more"]];

/** A row with no dollar figure is hidden by a dollar floor: the filter cannot vouch for it. */
export function passesToday(r: Pick<TodayRow, "dollarVol" | "price" | "filingsRead">, f: TodayFilters): boolean {
  if (f.minDollars > 0 && !(fin(r.dollarVol) && r.dollarVol >= f.minDollars)) return false;
  if (f.minPrice > 0 && !(r.price >= f.minPrice)) return false;
  if (f.hideUnread && !r.filingsRead) return false;
  return true;
}

// ------------------------------------------------------------------ the forward record (2026-12-12-explosive-top10-forward)

export type TopRec = {
  day: string;
  /** Scored names that session. */
  n: number;
  model10: string[];
  model50: string[];
  swings10: string[];
  swings50: string[];
  random10: string[];
  /** Names the two top-10 lists share. */
  shared10: number;
  /** Share of each top-10 list under $10 and under $2, for the report. */
  under10: { model: number; swings: number };
  under2: { model: number; swings: number };
};

/** FNV-1a over "seed|day|symbol": the placebo list's fixed, reproducible order. */
export function hashOf(day: string, id: string, seed: number = TOP_SEED): number {
  let h = 0x811c9dc5;
  const s = `${seed}|${day}|${id}`;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/**
 * One session's record: the lists as the register entry defines them, all from the same scored names (a name without
 * a stored swing reading is left out of every list, so the lists are drawn from one set). Null with no usable name.
 */
export function topRecord(day: string, scored: ReadonlyArray<{ id: string; p: number; sd20: number | null; price: number }>): TopRec | null {
  const rows = scored.filter((r) => fin(r.p) && fin(r.sd20) && r.sd20 > 0);
  if (!rows.length) return null;
  const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const model = rows.slice().sort((a, b) => b.p - a.p || byId(a, b));
  const swings = rows.slice().sort((a, b) => (b.sd20 as number) - (a.sd20 as number) || byId(a, b));
  const random = rows.slice().sort((a, b) => hashOf(day, a.id) - hashOf(day, b.id) || byId(a, b));
  const ids = (xs: typeof rows, k: number) => xs.slice(0, k).map((r) => r.id);
  const price = new Map(rows.map((r) => [r.id, r.price]));
  const shareUnder = (xs: string[], cut: number) => (xs.length ? xs.filter((s) => (price.get(s) ?? Infinity) < cut).length / xs.length : 0);
  const m10 = ids(model, 10);
  const s10 = ids(swings, 10);
  const inS = new Set(s10);
  return {
    day, n: rows.length,
    model10: m10, model50: ids(model, 50), swings10: s10, swings50: ids(swings, 50), random10: ids(random, 10),
    shared10: m10.filter((s) => inS.has(s)).length,
    under10: { model: shareUnder(m10, 10), swings: shareUnder(s10, 10) },
    under2: { model: shareUnder(m10, 2), swings: shareUnder(s10, 2) },
  };
}

export type ArmGrade = { n: number; big: number; rate: number | null; /** Mean largest absolute close-to-close move in the window, over the names with stored closes. */ meanMax: number | null; withCloses: number };
export type TopGrade = { gradedAt: string; unlabelled: number; model10: ArmGrade; swings10: ArmGrade; random10: ArmGrade; model50: ArmGrade; swings50: ArmGrade; all: ArmGrade };

/**
 * The largest absolute close-to-close move within h sessions after `day`, from a stock's stored closes (ascending
 * days). Null when the day is not stored or fewer than h later closes are.
 */
export function largestMove(days: readonly string[], closes: readonly number[], day: string, h = 10): number | null {
  const i = days.indexOf(day);
  if (i < 0 || i + h > closes.length - 1 || !(closes[i] > 0)) return null;
  let best = 0;
  for (let k = i + 1; k <= i + h; k++) {
    if (!(closes[k] > 0)) return null;
    best = Math.max(best, Math.abs(closes[k] / closes[i] - 1));
  }
  return best;
}

function armOf(ids: readonly string[], big: Readonly<Record<string, 0 | 1>>, maxMove: Readonly<Record<string, number | null>>): ArmGrade {
  let n = 0;
  let b = 0;
  let sum = 0;
  let withCloses = 0;
  for (const s of ids) {
    const y = big[s];
    if (y !== 0 && y !== 1) continue;
    n++;
    b += y;
    const m = maxMove[s];
    if (fin(m)) {
      sum += m;
      withCloses++;
    }
  }
  return { n, big: b, rate: n ? b / n : null, meanMax: withCloses ? sum / withCloses : null, withCloses };
}

/** Grade one session's record from explosive4's own labels for that session; a name it could not label is left out. */
export function gradeTop(rec: TopRec, e4Ids: readonly string[], big: Readonly<Record<string, 0 | 1>>, maxMove: Readonly<Record<string, number | null>>, gradedAt: string): TopGrade {
  const listed = new Set([...rec.model50, ...rec.swings50, ...rec.random10]);
  let unlabelled = 0;
  for (const s of listed) if (big[s] !== 0 && big[s] !== 1) unlabelled++;
  return {
    gradedAt, unlabelled,
    model10: armOf(rec.model10, big, maxMove), swings10: armOf(rec.swings10, big, maxMove), random10: armOf(rec.random10, big, maxMove),
    model50: armOf(rec.model50, big, maxMove), swings50: armOf(rec.swings50, big, maxMove),
    all: armOf(e4Ids, big, maxMove),
  };
}

/** Newey-West t of a mean (Bartlett weights). Null under 3 values or with no spread. */
export function neweyWestT(xs: readonly number[], lag: number): number | null {
  const n = xs.length;
  if (n < 3) return null;
  const m = xs.reduce((a, b) => a + b, 0) / n;
  const d = xs.map((x) => x - m);
  let v = d.reduce((a, x) => a + x * x, 0) / n;
  for (let l = 1; l <= Math.min(lag, n - 1); l++) {
    let c = 0;
    for (let i = l; i < n; i++) c += d[i] * d[i - l];
    v += 2 * (1 - l / (lag + 1)) * (c / n);
  }
  if (!(v > 0)) return null;
  return m / Math.sqrt(v / n);
}

export type ArmTally = { sessions: number; rows: number; big: number; rate: number | null; meanMax: number | null };
export type TopTally = {
  at: string;
  written: number;
  graded: number;
  model10: ArmTally; swings10: ArmTally; random10: ArmTally; model50: ArmTally; swings50: ArmTally; all: ArmTally;
  /** Mean per-session difference in hit rate, model minus swings, with its Newey-West t (lag 9); the registered statistic. */
  d10: { sessions: number; mean: number | null; t: number | null };
  d50: { sessions: number; mean: number | null; t: number | null };
  shared10: number | null;
  unlabelled: number;
  firstDay: string | null;
  lastDay: string | null;
};

export function topTally(days: ReadonlyArray<{ rec: TopRec; grade: TopGrade | null }>, at: string): TopTally {
  const arm = (pick: (g: TopGrade) => ArmGrade, ok: (r: TopRec) => boolean): ArmTally => {
    let sessions = 0;
    let rows = 0;
    let big = 0;
    let sumMax = 0;
    let nMax = 0;
    for (const { rec, grade } of days) {
      if (!grade || !ok(rec)) continue;
      const a = pick(grade);
      if (!a.n) continue;
      sessions++;
      rows += a.n;
      big += a.big;
      if (fin(a.meanMax)) {
        sumMax += a.meanMax * a.withCloses;
        nMax += a.withCloses;
      }
    }
    return { sessions, rows, big, rate: rows ? big / rows : null, meanMax: nMax ? sumMax / nMax : null };
  };
  const ten = (r: TopRec) => r.n >= MIN_NAMES_10;
  const fifty = (r: TopRec) => r.n >= MIN_NAMES_50;
  const diff = (a: (g: TopGrade) => ArmGrade, b: (g: TopGrade) => ArmGrade, ok: (r: TopRec) => boolean) => {
    const ds: number[] = [];
    for (const { rec, grade } of days) {
      if (!grade || !ok(rec)) continue;
      const x = a(grade).rate;
      const y = b(grade).rate;
      if (fin(x) && fin(y)) ds.push(x - y);
    }
    return { sessions: ds.length, mean: ds.length ? ds.reduce((p, q) => p + q, 0) / ds.length : null, t: neweyWestT(ds, 9) };
  };
  const graded = days.filter((d) => d.grade);
  return {
    at, written: days.length, graded: graded.length,
    model10: arm((g) => g.model10, ten), swings10: arm((g) => g.swings10, ten), random10: arm((g) => g.random10, ten),
    model50: arm((g) => g.model50, fifty), swings50: arm((g) => g.swings50, fifty), all: arm((g) => g.all, () => true),
    d10: diff((g) => g.model10, (g) => g.swings10, ten), d50: diff((g) => g.model50, (g) => g.swings50, fifty),
    shared10: days.length ? days.reduce((s, d) => s + d.rec.shared10, 0) / days.length : null,
    unlabelled: graded.reduce((s, d) => s + (d.grade?.unlabelled ?? 0), 0),
    firstDay: days[0]?.rec.day ?? null, lastDay: days[days.length - 1]?.rec.day ?? null,
  };
}

/** The scorecard's one plain sentence. Under 30 graded rows it gives counts and no rate. */
export function tallyLine(t: TopTally | null): string {
  if (!t || !t.written) return `Nothing written yet: the record starts with the ${TOP_FIRST_DAY} session.`;
  if (!t.graded || !t.model10.rows) return `${t.written} session${t.written === 1 ? "" : "s"} written since ${t.firstDay}; none graded yet (a session is graded 10 sessions after it).`;
  const m = t.model10;
  const s = t.swings10;
  if (m.rows < 30) return `${t.graded} of ${t.written} sessions graded. Too few to tell: ${m.big} of the model's ${m.rows} top-10 rows moved 25%, and ${s.big} of the ${s.rows} most volatile.`;
  const r = (x: number | null) => (x == null ? "–" : `${Math.round(x * 100)} in 100`);
  return `${t.graded} of ${t.written} sessions graded. Of the model's top 10 each day, ${r(m.rate)} moved 25% within 10 sessions (${m.big} of ${m.rows}); of the 10 most volatile, ${r(s.rate)} (${s.big} of ${s.rows}); of every scored stock, ${r(t.all.rate)}.`;
}

// ------------------------------------------------------------------ fuel and spark (register 2026-12-13-explosive-fuel-spark-forward)

export const SPARK_ID = "2026-12-13-explosive-fuel-spark-forward";
export const SPARK_KIND = "explosive-spark-day";
/** The first session the spark record may count (the first one a deployed recorder can write after its entry). */
export const SPARK_FIRST_DAY = "2026-12-15";
/** A session counts only with at least this many top-tenth names in each group. */
export const SPARK_MIN_GROUP = 3;

/** One session's written record: the top tenth by chance, each with whether a dated report falls 1 to 10 sessions ahead. */
export type SparkRec = { day: string; n: number; top: Array<[id: string, p: number, report: 0 | 1]>; restWithReport: number };

/** The record from the session's scored rows (chance and whether the row carries a dated report inside 10 sessions). Null under 10 top names. */
export function sparkRecord(day: string, scored: ReadonlyArray<{ id: string; p: number; report: boolean }>): SparkRec | null {
  const rows = scored.filter((r) => fin(r.p));
  const k = Math.ceil(rows.length / 10);
  if (k < 10) return null;
  const sorted = rows.slice().sort((a, b) => b.p - a.p || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const top = sorted.slice(0, k);
  return { day, n: rows.length, top: top.map((r) => [r.id, Math.round(r.p * 1e6) / 1e6, r.report ? 1 : 0]), restWithReport: sorted.slice(k).filter((r) => r.report).length };
}

export type SparkGroup = { n: number; big: number; meanP: number | null; rate: number | null };
export type SparkGrade = { gradedAt: string; unlabelled: number; with: SparkGroup; without: SparkGroup; /** e_with - e_without, null when either group is under SPARK_MIN_GROUP. */ d: number | null };

/** Grade one record on explosive4's own labels for that session. */
export function gradeSpark(rec: SparkRec, big: Readonly<Record<string, 0 | 1>>, gradedAt: string): SparkGrade {
  let unlabelled = 0;
  const g = (want: 0 | 1): SparkGroup & { e: number | null } => {
    let n = 0;
    let b = 0;
    let sp = 0;
    for (const [id, p, rep] of rec.top) {
      if (rep !== want) continue;
      const y = big[id];
      if (y !== 0 && y !== 1) continue;
      n++;
      b += y;
      sp += p;
    }
    return { n, big: b, meanP: n ? sp / n : null, rate: n ? b / n : null, e: n ? (b - sp) / n : null };
  };
  for (const [id] of rec.top) if (big[id] !== 0 && big[id] !== 1) unlabelled++;
  const w = g(1);
  const wo = g(0);
  const d = w.n >= SPARK_MIN_GROUP && wo.n >= SPARK_MIN_GROUP && w.e != null && wo.e != null ? w.e - wo.e : null;
  const strip = ({ e: _e, ...x }: SparkGroup & { e: number | null }): SparkGroup => x;
  return { gradedAt, unlabelled, with: strip(w), without: strip(wo), d };
}

export type SparkTally = {
  at: string; written: number; graded: number; counting: number;
  with: SparkGroup; without: SparkGroup;
  d: { mean: number | null; t: number | null; first: number | null; second: number | null };
  unlabelled: number; firstDay: string | null;
};

export function sparkTally(days: ReadonlyArray<{ rec: SparkRec; grade: SparkGrade | null }>, at: string): SparkTally {
  const sum = (pick: (g: SparkGrade) => SparkGroup): SparkGroup => {
    let n = 0;
    let b = 0;
    let sp = 0;
    for (const { grade } of days) {
      if (!grade) continue;
      const x = pick(grade);
      n += x.n;
      b += x.big;
      sp += (x.meanP ?? 0) * x.n;
    }
    return { n, big: b, meanP: n ? sp / n : null, rate: n ? b / n : null };
  };
  const ds = days.map((x) => x.grade?.d).filter(fin);
  const h = Math.floor(ds.length / 2);
  const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  return {
    at, written: days.length, graded: days.filter((x) => x.grade).length, counting: ds.length,
    with: sum((g) => g.with), without: sum((g) => g.without),
    d: { mean: mean(ds), t: neweyWestT(ds, 9), first: mean(ds.slice(0, h)), second: mean(ds.slice(h)) },
    unlabelled: days.reduce((s, x) => s + (x.grade?.unlabelled ?? 0), 0),
    firstDay: days[0]?.rec.day ?? null,
  };
}

/** The scorecard's line for the spark record. Counts only until 30 counting sessions. */
export function sparkLine(t: SparkTally | null | undefined): string {
  if (!t || !t.written) return `Report inside the window: nothing written yet; the record starts with the ${SPARK_FIRST_DAY} session.`;
  if (!t.graded) return `Report inside the window: ${t.written} session${t.written === 1 ? "" : "s"} written since ${t.firstDay}; none graded yet.`;
  const r = (g: SparkGroup) => (g.n ? `${g.big} of ${g.n} moved 25% against ${Math.round((g.meanP ?? 0) * g.n)} expected from their chances` : "none yet");
  const head = t.counting < 30 ? `Too few to tell (${t.counting} of 30 sessions count so far)` : `${t.counting} sessions count`;
  return `Report inside the window: ${head}. Top-tenth names reporting within 10 sessions: ${r(t.with)}; without a report: ${r(t.without)}.`;
}

// ------------------------------------------------------------------ two chances that must not be subtracted

/**
 * When a row carries both the big-move chance (either way) and the squeeze watch's chance of a 25% RISE, a reader
 * may subtract one from the other and read the rest as the chance of a fall. They come from different tests, fitted
 * on different samples with different inputs, so the difference is not a chance of anything. Null with no squeeze chance.
 */
export function twoChancesLine(bigMove: number, squeezeUp: number | null | undefined): string | null {
  if (!fin(squeezeUp) || !fin(bigMove)) return null;
  const a = Math.round(bigMove * 100);
  const b = Math.round(squeezeUp * 100);
  return `Two different tests: the big-move model says ${a} in 100 for a 25% move either way; the squeeze watch says ${b} in 100 for a 25% rise. They were fitted on different samples with different inputs and cannot be subtracted: ${a} minus ${b} is not the chance of a fall.`;
}

// ------------------------------------------------------------------ the plain three-part lines (plain-reading kit)

/** The plain record line: counts only until 30 graded rows, in trading days. */
export function plainTally(t: TopTally | null): string {
  if (!t || !t.written) return `Live check: starts with the ${TOP_FIRST_DAY} close.`;
  if (!t.graded || !t.model10.rows) return `Live check: ${t.written} day${t.written === 1 ? "" : "s"} written, none graded yet.`;
  const m = t.model10;
  const v = t.swings10;
  return `Live check so far: ${m.big} of ${m.rows} top-10 picks moved 25%, against ${v.big} of ${v.rows} for the 10 most volatile stocks.${m.rows < 30 ? " Too few to tell yet." : ""}`;
}

/** The card's Simple line: what the ten are, what that means, how much to trust it. */
export function todayIntroLine(a: { day: string | null; shown: boolean; volWords: string | null; tally: TopTally | null; testId: string }): PlainLine {
  return {
    says: `These are the 10 stocks the model rates most likely to move 25% or more in the next 10 trading days${a.day ? `, from the ${a.day} close` : ""}.`,
    means: `A big move is more likely here than in other stocks. Which way is not known.${a.volWords ? ` ${a.volWords.replace(/^./, (c) => c.toUpperCase())} of the model's edge is that jumpy stocks stay jumpy.` : ""}`,
    scale: null,
    scaleLabel: null,
    trust: trustFor(a.shown ? "passed-past" : "failed", { what: BIG_MOVE_STOCKS_WHAT, record: plainTally(a.tally), testId: a.testId }),
  };
}

// ------------------------------------------------------------------ u10explode2 stage a: risks on every row, ranges, counts

export type RiskState = { tone: "risk" | "unread" | "clear"; text: string };

/**
 * The row's risk line, never blank: the risks on file; or, when no filings were read for the stock, that they were
 * not read (so an empty line cannot be taken for "no risk"); or, when they were read and nothing turned up, which
 * risks were looked for.
 */
export function riskState(r: Pick<TodayRow, "risks" | "filingsRead">): RiskState {
  if (!r.filingsRead) {
    const known = r.risks.length ? `${r.risks.slice(0, 3).join(" · ")} · ` : "";
    return { tone: "unread", text: `${known}Filings not read yet, so share sales, "going concern" doubt, reverse splits and listing notices are unknown for this stock` };
  }
  if (r.risks.length) return { tone: "risk", text: r.risks.slice(0, 4).join(" · ") };
  return { tone: "clear", text: "None of the risks the site reads is on file (share sales, share growth, cash under 4 quarters, \"going concern\" doubt, reverse splits, listing notices, thin trading)" };
}

/** The count row above the ten: how many trade under $10, carry a risk, were not read, trade thinly. */
export function todayCounts(rows: ReadonlyArray<Pick<TodayRow, "price" | "risks" | "filingsRead" | "dollarVol">>): { n: number; under10: number; withRisk: number; unread: number; thin: number } {
  return {
    n: rows.length,
    under10: rows.filter((r) => r.price < 10).length,
    withRisk: rows.filter((r) => r.filingsRead && r.risks.length > 0).length,
    unread: rows.filter((r) => !r.filingsRead).length,
    thin: rows.filter((r) => fin(r.dollarVol) && r.dollarVol < THIN_DOLLARS).length,
  };
}

export function countsLine(c: ReturnType<typeof todayCounts>): string {
  return `${c.n} names · ${c.under10} under $10 · ${c.withRisk} with a risk on file · ${c.unread} not yet read for risks · ${c.thin} trading under $1M a day`;
}

/**
 * How far the chance holds at its own level, as ranges: the top tenth of chances on held-out history (what it said
 * against what happened) and the 10 highest a date (hits with a 95% range). The range treats the picks as independent;
 * names on one date move together, so the true range is wider, and the line says so.
 */
export function historyRangeLine(a: {
  topTenth: { meanP: number; rate: number; n: number } | null;
  top10: { rate: number | null; dates: number } | null;
  range: (k: number, n: number) => { lo: number; hi: number } | null;
}): string | null {
  const bits: string[] = [];
  if (a.topTenth && fin(a.topTenth.meanP) && fin(a.topTenth.rate)) {
    bits.push(`On held-out past data, the top tenth of chances averaged ${Math.round(a.topTenth.meanP * 100)} in 100 and ${Math.round(a.topTenth.rate * 100)} in 100 of them moved 25% (${a.topTenth.n.toLocaleString("en-US")} stock-days); chances far above that average are rarer and were not checked on their own`);
  }
  if (a.top10 && a.top10.rate != null && fin(a.top10.rate) && a.top10.dates > 0) {
    const n = a.top10.dates * 10;
    const r = a.range(Math.round(a.top10.rate * n), n);
    bits.push(`the 10 highest a day moved 25% about ${Math.round(a.top10.rate * 100)} in 100 times${r ? ` (95% range ${Math.round(r.lo * 100)} to ${Math.round(r.hi * 100)}, from ${n} picks on ${a.top10.dates} days; picks on one day move together, so the true range is wider)` : ""}`);
  }
  if (!bits.length) return null;
  return `${bits.join("; ")}.`;
}

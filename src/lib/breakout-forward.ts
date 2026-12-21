// The breakout forward test (research/register.json 2026-12-05-breakout-rules-forward) and the Explosion radar it
// feeds: pure arithmetic only (no network, no database, no clock). breakout-forward.server.ts reads the prices and
// the store and calls these. The rules are src/lib/breakout-rules.ts unchanged, the same functions the history test
// (scripts/backtest-breakout.mjs) ran.
//
// CHOICES THE ENTRY LEFT OPEN, fixed here on 2026-12-05 before any session was written:
// - Session D is the newest closed NYSE session at the read. Stocks and futures keep bars dated D or earlier; coins
//   keep bars through the last finished UTC day. Each market's own last bar day is stored ("bar day") and grading
//   counts 60 of the market's own bars after it.
// - A market is read when it has at least 300 bars (as in the history sample). No price or volume floor: the list
//   is the board's, already liquid.
// - Ranks (trend template, watchlist) are among the same class's markets on the list that day.
// - Untested flags: epsAccelerating, salesAccelerating, canslim (growthOf on the SEC quarters), crowdedShort (days to
//   cover >= 5 from the stored FINRA reading), watchlistGrowth (watchlist AND canslim). Null when not read.
// - Outcome: as the history entry (stocks: a close 50% above within 60 bars; coins and futures: two typical 60-bar
//   moves, sharpBar at the bar day). Collapse: 40% below. 60-bar return.
// - A market whose read has bars but none on its bar day, 90 or more days after D, counts as no price: a collapse
//   with -100%, unless listed in kv "breakout-forward-bought-out".
// - Tally: month of D; month-block standard errors (breakout-stats.ts), 1,000 resamples; placebo 50 draws per day
//   (seeded 2026120502) of the same number of graded rows per class.
import { RULES, RULE, finishDay, growthOf, lastFire, outcomeAfter, rankDay, readDay, sharpBar, OUTCOME, type AssetKind, type BreakoutBars, type DayRaw, type Growth, type RuleId, type RuleRead, type Stage } from "./breakout-rules.ts";
import { compareMonths, emptyCell, mulberry32, quantile, type Compare, type MonthCell } from "./breakout-stats.ts";
import type { AssetReading } from "./explosive-v3.ts";
import type { AssetE4 } from "./explosive4.ts";

export const FORWARD_ID = "2026-12-05-breakout-rules-forward";
export const FIRST_DAY = "2026-12-07";
export const JUDGE_BY = "2028-01-31";
export const MIN_BARS = 300;
export const TALLY_SEED = 2026120502;
export const PLACEBO_PER_DAY = 50;
export const NEED = { equity: 200, crypto: 60, futures: 60 } as const;
export const NEED_MONTHS = 6;
export type ListKind = "equity" | "crypto" | "futures";

export const UNTESTED_FLAGS = ["epsAccelerating", "salesAccelerating", "canslim", "crowdedShort", "watchlistGrowth"] as const;
export type UntestedFlag = (typeof UNTESTED_FLAGS)[number];
export type FlagId = RuleId | UntestedFlag;
/** Bit order of the stored flags. Never reorder: stored rows depend on it. */
export const FLAG_ORDER: readonly FlagId[] = [...RULES.map((r) => r.id), ...UNTESTED_FLAGS];

export const UNTESTED_WORDS: Record<UntestedFlag, string> = {
  epsAccelerating: "Earnings per share growth speeding up three quarters running (year on year)",
  salesAccelerating: "Sales growth speeding up three quarters running (year on year)",
  canslim: "CAN SLIM growth filter: newest quarter EPS up more than 25% or sales up more than 20% on a year ago",
  crowdedShort: "Days to cover of 5 or more (FINRA short interest over average daily volume)",
  watchlistGrowth: "Breakout watchlist with its growth leg (price part and the CAN SLIM growth filter)",
};

export type Extras = {
  growth: Growth | null;
  daysToCover: number | null;
  shortShare: number | null;
  shortDate: string | null;
  /** When the SEC quarters were last asked for this stock (ms); null or absent: not yet asked. */
  growthAt?: number | null;
};

/** How many stocks a run asks the SEC quarters for (breakout-forward.server.ts reads this). */
export const GROWTH_PER_RUN = 6;

/**
 * The growth line under a stock's checklist. A missing figure says why instead of a bare dash (dataaudit M12: EPS,
 * sales and growth all "–" with no reason): not asked yet (a few stocks a run), asked and no usable quarters, or a
 * year-ago figure missing or not positive for that quarter.
 */
export function growthLine(x: Pick<Extras, "growth" | "growthAt"> | null | undefined, fmt: (v: number | null | undefined) => string): string {
  if (!x || !x.growth) {
    if (!x || x.growthAt == null) return `Growth (SEC filings): not read for this stock yet; the quarters are read for ${GROWTH_PER_RUN} stocks a run, the watchlist first.`;
    return `Growth (SEC filings): read ${new Date(x.growthAt).toISOString().slice(0, 10)}, no usable quarters came back for this stock.`;
  }
  const g = x.growth;
  const three = (xs: Array<number | null>) => [0, 1, 2].map((i) => fmt(xs[i])).join(", ");
  const gap = [...g.epsYoy.slice(0, 3), ...g.salesYoy.slice(0, 3)].some((v) => v == null) ? " A dash: the year-ago figure is missing or not positive, so no growth rate can be worked out." : "";
  return `Growth (SEC filings, newest quarter ${g.newestEnd ?? "–"}): EPS ${three(g.epsYoy)} on a year ago; sales ${three(g.salesYoy)}.${gap}`;
}

/**
 * tabs23: the reason word for an empty growth cell on the Breakout watchlist (27% of its cells were a bare dash in live
 * check 50717983861): "not read yet" (the SEC quarters not asked for this stock yet), "none filed" (asked, no usable
 * quarters: a foreign filer or a fund), "no year-ago" (the quarter a year back is missing or not positive). Null when
 * the cell has a figure.
 */
export function growthWhy(x: Pick<Extras, "growth" | "growthAt"> | null | undefined, value: number | boolean | null | undefined): { word: string; title: string } | null {
  if (value != null) return null;
  if (!x || !x.growth) {
    if (!x || x.growthAt == null) return { word: "not read yet", title: `The SEC quarters have not been read for this stock yet; ${GROWTH_PER_RUN} stocks are read a run, the watchlist first.` };
    return { word: "none filed", title: `Read ${new Date(x.growthAt).toISOString().slice(0, 10)}: no usable quarters came back (a foreign filer or a fund files none).` };
  }
  return { word: "no year-ago", title: "The quarter a year earlier is missing or not positive, so no growth rate can be worked out." };
}

/** One market's reading for session D, before the class ranks. */
export type MarketRead = {
  id: string;
  name: string;
  kind: ListKind;
  barDay: string;
  close: number;
  bars: number;
  window: DayRaw[];
  sharp: number | null;
  swing: number | null;
  /** Coins and futures only: explosive round 3's readings at the last bar (src/lib/explosive-v3.ts; display only). */
  x3?: AssetReading | null;
  /** Coins and futures only: explosive round 4's vector at the last bar (src/lib/explosive4.ts; scored by explosive4.server.ts). */
  x4?: (AssetE4 & { yahoo: string }) | null;
  /** Coins, futures and SPY: signals1's indicator facts at the last bar (src/lib/signals/asset-signal.ts; display only). */
  s1?: import("./signals/asset-signal.ts").StoredFacts | null;
  /** catboll: every market's Bollinger reading at the last bar (src/lib/catboll/bb-assets.ts; display only). */
  bb?: import("./catboll/bb-assets.ts").BbKept | null;
  /** catboll, SPY only: its last 300 closes, for the Bollinger rows' trend filter. */
  bbSpy?: { d: string[]; c: number[] } | null;
};

/** What the page shows for one market. */
export type RadarRow = {
  id: string;
  name: string;
  kind: ListKind;
  barDay: string;
  close: number;
  stage: Stage | null;
  flags: Partial<Record<FlagId, boolean | null>>;
  /** Most recent breakout day in the last 5 sessions and its pivot, per rule with a pivot. */
  fires: Partial<Record<RuleId, { day: string; pivot: number | null }>>;
  setups: DayRaw["setups"];
  rvol: number | null;
  acc: { acc: number; dist: number; net: number } | null;
  rsPercentile: number | null;
  /** The rank inputs, kept so a market off the list can be ranked against this one. */
  rsRaw: number | null;
  r63: number | null;
  r126: number | null;
  high252: number | null;
  low252: number | null;
  atrPct: number | null;
  sharp: number | null;
  extras: Extras | null;
};

/** The read for one market on its newest bar. `earningsOn` is null where there is no calendar. */
export function readMarket(id: string, name: string, kind: ListKind, bars: BreakoutBars): MarketRead | null {
  const n = bars.close.length;
  if (n < MIN_BARS) return null;
  const t = n - 1;
  const window: DayRaw[] = [];
  for (let k = t - RULE.eventWindow + 1; k <= t; k++) window.push(readDay(bars, k, kind as AssetKind, null));
  let swing: number | null = null;
  {
    let s = 0;
    let s2 = 0;
    for (let i = t - 19; i <= t; i++) {
      const r = Math.log(bars.close[i] / bars.close[i - 1]);
      s += r;
      s2 += r * r;
    }
    const v = s2 / 20 - (s / 20) ** 2;
    swing = v >= 0 ? Math.sqrt(v) : null;
  }
  return { id, name, kind, barDay: bars.days[t], close: bars.close[t], bars: n, window, sharp: kind === "equity" ? OUTCOME.explode : sharpBar(bars.close, t), swing };
}

/** The untested growth flags from a stock's SEC growth; null where the figure is missing. */
export function growthFlags(watchlist: boolean | null | undefined, g: Growth | null): Pick<RadarRow["flags"], "epsAccelerating" | "salesAccelerating" | "canslim" | "watchlistGrowth"> {
  const canslim = g?.canslim ?? null;
  return { epsAccelerating: g?.epsAccelerating ?? null, salesAccelerating: g?.salesAccelerating ?? null, canslim, watchlistGrowth: watchlist == null || canslim == null ? null : watchlist && canslim };
}

/**
 * tabs25: the page's rows with the growth read since the session was written. Only a stock whose stored row has no growth
 * is filled; the session's forward record (its own row in estimates) is never touched.
 */
export function fillGrowth(rows: readonly RadarRow[], growth: ReadonlyMap<string, { at: number; growth: Growth | null }>): RadarRow[] {
  return rows.map((r) => {
    const g = r.kind === "equity" && !r.extras?.growth ? growth.get(r.id) : undefined;
    if (!g || (!g.growth && r.extras?.growthAt != null)) return r;
    const extras: Extras = { ...(r.extras ?? { daysToCover: null, shortShare: null, shortDate: null }), growth: g.growth, growthAt: g.at };
    return { ...r, extras, flags: { ...r.flags, ...growthFlags(r.flags.watchlist, g.growth) } };
  });
}

/**
 * Finishes a class's reads: ranks, rule reads, untested flags. `peers` (stored rows of the list) join the ranking
 * without being returned: a market read off the list is ranked against the list's markets of its class.
 */
export function radarRows(reads: readonly MarketRead[], extras: ReadonlyMap<string, Extras>, peers: ReadonlyArray<Pick<RadarRow, "kind" | "rsRaw" | "r63" | "r126">> = []): RadarRow[] {
  const out: RadarRow[] = [];
  for (const kind of ["equity", "crypto", "futures"] as const) {
    const cls = reads.filter((r) => r.kind === kind);
    const others = peers.filter((p) => p.kind === kind);
    const ranks = rankDay([...cls.map((r) => r.window[r.window.length - 1]), ...others]);
    cls.forEach((r, i) => {
      const read: RuleRead = finishDay(r.window, ranks[i], kind, false);
      const last = r.window[r.window.length - 1];
      const ex = kind === "equity" ? extras.get(r.id) ?? null : null;
      const flags: RadarRow["flags"] = { ...read };
      // No earnings calendar is read forward: the episodic pivot is shown as its gap-on-volume reading.
      flags.episodicPivot = null;
      if (kind === "equity") {
        flags.crowdedShort = ex?.daysToCover == null ? null : ex.daysToCover >= RULE.crowdedShortDays;
        Object.assign(flags, growthFlags(read.watchlist, ex?.growth ?? null));
      }
      const fires: RadarRow["fires"] = {};
      for (const rule of RULES) {
        if (rule.kind !== "event" || read[rule.id] !== true) continue;
        const f = lastFire(r.window, rule.id as Parameters<typeof lastFire>[1]);
        if (f) fires[rule.id] = { day: f.day, pivot: f.pivot };
      }
      out.push({
        id: r.id,
        name: r.name,
        kind,
        barDay: r.barDay,
        close: r.close,
        stage: last.stage,
        flags,
        fires,
        setups: last.setups,
        rvol: last.rvol,
        acc: last.acc,
        rsPercentile: ranks[i].rs,
        rsRaw: last.rsRaw,
        r63: last.r63,
        r126: last.r126,
        high252: last.high252,
        low252: last.low252,
        atrPct: last.atrPct,
        sharp: r.sharp,
        extras: ex,
      });
    });
  }
  return out;
}

// ------------------------------------------------------------------ the stored session

/** Flags packed two bits each: 0 not read, 1 false, 2 true. A base-4 string, one character a flag. */
export function packFlags(flags: Partial<Record<FlagId, boolean | null>>): string {
  return FLAG_ORDER.map((id) => (flags[id] == null ? "0" : flags[id] ? "2" : "1")).join("");
}
export function unpackFlag(packed: string, id: FlagId): boolean | null {
  const i = FLAG_ORDER.indexOf(id);
  const ch = packed[i];
  return ch === "2" ? true : ch === "1" ? false : null;
}

export type DayRecord = {
  day: string;
  ids: string[];
  kinds: ListKind[];
  barDays: string[];
  closes: number[];
  sharp: Array<number | null>;
  flags: string[];
  listed: number;
  failed: string[];
  skipped?: string;
};

export function dayRecord(day: string, rows: readonly RadarRow[], listed: number, failed: string[]): DayRecord {
  return {
    day,
    ids: rows.map((r) => r.id),
    kinds: rows.map((r) => r.kind),
    barDays: rows.map((r) => r.barDay),
    closes: rows.map((r) => r.close),
    sharp: rows.map((r) => r.sharp),
    flags: rows.map((r) => packFlags(r.flags)),
    listed,
    failed,
  };
}

/** One market's outcome on a stored day: [up 0/1, collapse 0/1, 60-bar return], "b" bought out, or null (not yet). */
export type Graded = [number, number, number] | "b";

/** The outcome for the market at position i of the record, from a fresh series. Null: not yet decidable. */
export function gradeFrom(rec: DayRecord, i: number, bars: Pick<BreakoutBars, "days" | "close"> | null, nowDay: string, boughtOut: ReadonlySet<string>): Graded | null {
  const bd = rec.barDays[i];
  const k = bars ? bars.days.indexOf(bd) : -1;
  if (bars && k >= 0) {
    if (k + OUTCOME.horizon >= bars.close.length) return null;
    const rise = rec.sharp[i];
    if (rise == null) return null;
    const o = outcomeAfter(bars.close, k, rise);
    return o ? [o.up ? 1 : 0, o.collapse ? 1 : 0, o.ret60] : null;
  }
  const age = (Date.parse(`${nowDay}T00:00:00Z`) - Date.parse(`${rec.day}T00:00:00Z`)) / 86400_000;
  if (age < 90) return null;
  if (boughtOut.has(rec.ids[i])) return "b";
  return [0, 1, -1];
}

// ------------------------------------------------------------------ the tally

export type ForwardVerdict = "collecting" | "HOLDS FORWARD" | "NO EDGE" | "TOO FEW" | "VOID";
export type RuleTally = { id: FlagId; kind: ListKind; compare: Compare; placeboP95: number | null; placeboClears: number | null; verdict: ForwardVerdict; judgedOn: string | null };
export type ForwardTally = { at: string; daysGraded: number; firstDay: string | null; lastDay: string | null; rules: RuleTally[] };

/** Every graded day: its record and the outcomes in the same order. */
export type GradedDay = { rec: DayRecord; outcomes: Array<Graded | null> };

export function forwardTally(days: readonly GradedDay[], nowDay: string, draws = 1000): ForwardTally {
  const rng = mulberry32(TALLY_SEED);
  const sorted = [...days].sort((a, b) => a.rec.day.localeCompare(b.rec.day));
  const rules: RuleTally[] = [];
  for (const kind of ["equity", "crypto", "futures"] as const) {
    for (const id of FLAG_ORDER) {
      if (kind !== "equity" && (UNTESTED_FLAGS as readonly string[]).includes(id)) continue;
      const cells = new Map<string, MonthCell>();
      const placeboCells: Array<Map<string, MonthCell>> = Array.from({ length: PLACEBO_PER_DAY }, () => new Map());
      for (const { rec, outcomes } of sorted) {
        const month = rec.day.slice(0, 7);
        const rows: Array<{ up: number; col: number; flag: boolean }> = [];
        rec.ids.forEach((_, i) => {
          const o = outcomes[i];
          if (rec.kinds[i] !== kind || o == null || o === "b") return;
          rows.push({ up: o[0], col: o[1], flag: unpackFlag(rec.flags[i], id) === true });
        });
        if (!rows.length) continue;
        const cell = cells.get(month) ?? emptyCell();
        cells.set(month, cell);
        let k = 0;
        for (const r of rows) {
          cell.baseN++;
          cell.baseHits += r.up;
          cell.baseCollapses += r.col;
          if (r.flag) {
            k++;
            cell.n++;
            cell.hits += r.up;
            cell.collapses += r.col;
          }
        }
        for (let p = 0; p < PLACEBO_PER_DAY; p++) {
          const pc = placeboCells[p].get(month) ?? emptyCell();
          placeboCells[p].set(month, pc);
          const idx = rows.map((_, j) => j);
          for (let j = 0; j < k; j++) {
            const s = j + Math.floor(rng() * (idx.length - j));
            [idx[j], idx[s]] = [idx[s], idx[j]];
            const r = rows[idx[j]];
            pc.n++;
            pc.hits += r.up;
            pc.collapses += r.col;
          }
          for (const r of rows) {
            pc.baseN++;
            pc.baseHits += r.up;
            pc.baseCollapses += r.col;
          }
        }
      }
      const ordered = [...cells.keys()].sort().map((m) => cells.get(m) as MonthCell);
      const compare = compareMonths(ordered, rng, draws);
      const pz = placeboCells.map((m) => compareMonths([...m.keys()].sort().map((x) => m.get(x) as MonthCell), rng, 100));
      const placeboP95 = quantile(pz.map((c) => c.z), 0.95);
      const holdsBar = (c: Compare) => c.lift != null && c.lift >= 1.5 && c.z != null && c.z >= 2;
      const placeboClears = pz.length ? pz.filter(holdsBar).length / pz.length : null;
      const enough = compare.n >= NEED[kind] && compare.months >= NEED_MONTHS;
      const due = nowDay >= JUDGE_BY;
      let verdict: ForwardVerdict = "collecting";
      if (enough || due) {
        if (placeboClears != null && placeboClears > 0.1) verdict = "VOID";
        else if (!enough) verdict = "TOO FEW";
        else verdict = holdsBar(compare) && compare.z != null && placeboP95 != null && compare.z > placeboP95 ? "HOLDS FORWARD" : "NO EDGE";
      }
      rules.push({ id, kind, compare, placeboP95, placeboClears, verdict, judgedOn: verdict === "collecting" ? null : nowDay });
    }
  }
  return { at: nowDay, daysGraded: sorted.length, firstDay: sorted[0]?.rec.day ?? null, lastDay: sorted[sorted.length - 1]?.rec.day ?? null, rules };
}

/** A judged verdict never changes: the stored one wins over a later recount. */
export function keepJudged(previous: ForwardTally | null, next: ForwardTally): ForwardTally {
  if (!previous) return next;
  const old = new Map(previous.rules.filter((r) => r.verdict !== "collecting").map((r) => [`${r.kind}:${r.id}`, r]));
  return { ...next, rules: next.rules.map((r) => old.get(`${r.kind}:${r.id}`) ?? r) };
}

// ------------------------------------------------------------------ the read window

export const OPENS_UTC_MINUTE = 21 * 60 + 30;
export const SHUTS_UTC_MINUTE = 13 * 60 + 30;

/** Growth from the quarters company-fundamentals keeps (oldest first). */
export const growthFromQuarters = (quarters: ReadonlyArray<{ end: string; epsDiluted: number | null; revenue: number | null }>): Growth =>
  growthOf(quarters.map((q) => ({ end: q.end, eps: q.epsDiluted, revenue: q.revenue })));

/** The note under the radar and the checklist on which rules each kind of market can carry. */
export const VOLUME_NOTE = `Volume rules (pocket pivot, relative volume, accumulation, gaps, the watchlist) are read for stocks only: coins' volume on the feed covers some exchanges and not others, and futures volume drops at every contract roll. Days to cover of ${RULE.crowdedShortDays} or more is read from the stored FINRA short-interest file.`;

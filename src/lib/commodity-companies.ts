// Who is tied to each commodity, and how each company's shares HAVE MOVED with it (2026-12-12; owner: "which
// companies stand to benefit"). Pure: no clock, no network, no database.
//
// WHAT THE NUMBERS ARE. For each company and its commodity: over the last 250 and the last 60 sessions both traded,
// the slope of the share's daily move on the commodity's daily move (how far the shares moved, on average, on a day
// the commodity moved 1%), the correlation of the two, and the same correlation after the S&P 500's move is taken out
// of both. These DESCRIBE the past window. They are not a forecast, and a company that has moved with a commodity is
// not thereby one that will gain from a shortage of it: refiners, packers and pipelines earn margins and volumes, and
// hedges, costs and the whole market move shares too. The page says "has moved with"; "will benefit" appears nowhere
// unless the registered forward test below passes.
//
// FROZEN with register entry 2026-12-12-shortage-producers-forward (research/register.json): BASKET_ROLES,
// BASKET_PURITY, BASKET_MIN, EVENT_GAP_DAYS, TEST_HORIZONS, TEST_COST, basketOf(), groupLevel() and producerEvents()
// in this file, and the company list in commodity-companies-data.ts as committed with the entry. A change to any of
// them is a new entry and a new record.

import { COMMODITY_COMPANIES, type CompanyGroup, type CompanyLink, type Purity, type Role } from "./commodity-companies-data.ts";
import type { Level } from "./shortages.ts";
import { rollDays } from "./futures-roll.ts";

export const REGISTER_PRODUCERS = "2026-12-12-shortage-producers-forward";

// ------------------------------------------------------------------ measured sensitivity

export type DayClose = { d: string; c: number };
export type Sens = {
  /** Slope: the share's average move, in %, on a day the commodity moved 1%. */
  beta: number;
  /** Standard error of the slope. */
  se: number;
  corr: number;
  /** The correlation after the S&P 500's move is taken out of both; null when it could not be computed. */
  partial: number | null;
  /** Paired daily moves used. */
  n: number;
  from: string;
  to: string;
};

export const WINDOW_LONG = 250;
export const WINDOW_SHORT = 60;
/** Fewer paired moves than this and no figure is shown for the window. */
export const MIN_PAIRS: Record<number, number> = { [WINDOW_LONG]: 120, [WINDOW_SHORT]: 40 };

const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
function cov(a: number[], b: number[]): number {
  const ma = mean(a), mb = mean(b);
  let s = 0;
  for (let i = 0; i < a.length; i++) s += (a[i] - ma) * (b[i] - mb);
  return s / (a.length - 1);
}
const corrOf = (a: number[], b: number[]) => {
  const va = cov(a, a), vb = cov(b, b);
  return va > 0 && vb > 0 ? cov(a, b) / Math.sqrt(va * vb) : null;
};

/**
 * Daily log moves of a share, a commodity series and the market on the days all three have a close and so did the
 * session before (a gap in any of the three drops the day, so a move is never measured across a missing session).
 */
export function pairedMoves(share: readonly DayClose[], series: readonly DayClose[], market: readonly DayClose[]): { days: string[]; a: number[]; b: number[]; m: number[] } {
  const s = new Map(series.map((x) => [x.d, x.c]));
  const m = new Map(market.map((x) => [x.d, x.c]));
  const out = { days: [] as string[], a: [] as number[], b: [] as number[], m: [] as number[] };
  let prev: { a: number; b: number; m: number } | null = null;
  for (const x of share) {
    const b = s.get(x.d), mk = m.get(x.d);
    if (b == null || mk == null || !(x.c > 0) || !(b > 0) || !(mk > 0)) {
      prev = null;
      continue;
    }
    if (prev) {
      out.days.push(x.d);
      out.a.push(Math.log(x.c / prev.a));
      out.b.push(Math.log(b / prev.b));
      out.m.push(Math.log(mk / prev.m));
    }
    prev = { a: x.c, b, m: mk };
  }
  return out;
}

/** The last `window` paired moves' slope, correlation and correlation net of the market; null when too few. */
export function sensitivity(moves: ReturnType<typeof pairedMoves>, window: number): Sens | null {
  const n = Math.min(window, moves.days.length);
  if (n < (MIN_PAIRS[window] ?? window)) return null;
  const a = moves.a.slice(-n), b = moves.b.slice(-n), m = moves.m.slice(-n);
  const vb = cov(b, b), va = cov(a, a);
  if (!(vb > 0) || !(va > 0)) return null;
  const beta = cov(a, b) / vb;
  const corr = cov(a, b) / Math.sqrt(va * vb);
  const se = Math.sqrt(Math.max(0, 1 - corr * corr) / (n - 2)) * Math.sqrt(va / vb);
  const am = corrOf(a, m), bm = corrOf(b, m);
  const den = am != null && bm != null ? Math.sqrt((1 - am * am) * (1 - bm * bm)) : 0;
  const partial = am != null && bm != null && den > 1e-9 ? (corr - am * bm) / den : null;
  const r = (x: number, dp: number) => Math.round(x * 10 ** dp) / 10 ** dp;
  return { beta: r(beta, 3), se: r(se, 3), corr: r(corr, 3), partial: partial == null ? null : r(partial, 3), n, from: moves.days[moves.days.length - n], to: moves.days[moves.days.length - 1] };
}

/**
 * `self`: the company IS the group's measuring series (dataaudit2 W3): it is not measured against itself.
 * `rollDays`: how many of the futures series' roll days (futures-roll.ts) were left out of the moves, when any.
 */
export type SensRow = { long: Sens | null; short: Sens | null; last: number | null; lastDay: string | null; self?: true; rollDays?: number };

/** The paired moves without the days on which the futures series moved to its next contract (dataaudit3 item 3). */
export function withoutRollDays(moves: ReturnType<typeof pairedMoves>, seriesSymbol: string | null | undefined): { moves: ReturnType<typeof pairedMoves>; dropped: number } {
  if (!seriesSymbol || !seriesSymbol.endsWith("=F")) return { moves, dropped: 0 };
  const drop = rollDays(seriesSymbol, moves.days, moves.b);
  if (!drop.size) return { moves, dropped: 0 };
  const keep = moves.days.map((d, i) => (drop.has(d) ? -1 : i)).filter((i) => i >= 0);
  return { moves: { days: keep.map((i) => moves.days[i]), a: keep.map((i) => moves.a[i]), b: keep.map((i) => moves.b[i]), m: keep.map((i) => moves.m[i]) }, dropped: drop.size };
}

export function sensRow(share: readonly DayClose[] | undefined, series: readonly DayClose[] | undefined, market: readonly DayClose[] | undefined, seriesSymbol?: string | null): SensRow {
  const lastBar = share?.length ? share[share.length - 1] : null;
  if (!share?.length || !series?.length || !market?.length) return { long: null, short: null, last: lastBar?.c ?? null, lastDay: lastBar?.d ?? null };
  const { moves, dropped } = withoutRollDays(pairedMoves(share, series, market), seriesSymbol);
  const row: SensRow = { long: sensitivity(moves, WINDOW_LONG), short: sensitivity(moves, WINDOW_SHORT), last: lastBar?.c ?? null, lastDay: lastBar?.d ?? null };
  if (dropped) row.rollDays = dropped;
  return row;
}

// ------------------------------------------------------------------ the rank

/** How much of the business the commodity is, as a fixed weight in the rank. */
export const PURITY_WEIGHT: Record<Purity, number> = { pure: 1, mostly: 0.7, diversified: 0.4 };
export const PURITY_WORD: Record<Purity, string> = { pure: "nearly all of the business", mostly: "the largest part of the business", diversified: "one part of a wider business" };
export const ROLE_WORD: Record<Role, string> = {
  producer: "producer",
  services: "equipment and services",
  royalty: "royalty or streaming",
  shipper: "shipping, storage and processing",
  substitute: "substitute",
  fund: "fund",
  hurt: "heavy buyer",
};
export const ROLE_HEADING: Record<Role, string> = {
  producer: "Producers and miners",
  services: "Equipment, inputs and services",
  royalty: "Royalty and streaming",
  shipper: "Shippers, storage and processors",
  substitute: "Substitutes",
  fund: "Funds",
  hurt: "Heavy buyers (higher prices raise their costs)",
};
export const BENEFIT_ROLES: Role[] = ["producer", "royalty", "services", "shipper", "substitute", "fund"];

/**
 * The rank within a side: purity weight times how closely the shares have moved with the commodity over the long
 * window (for a heavy buyer: against it). A company with no measured figure ranks on purity alone, below every
 * measured one. A description of the past window, stated with its weights; not a forecast.
 */
export function rankScore(link: Pick<CompanyLink, "role" | "purity">, s: SensRow | null | undefined): number {
  const c = s?.long?.corr;
  if (c == null) return -1 + PURITY_WEIGHT[link.purity] / 10;
  const signed = link.role === "hurt" ? -c : c;
  return Math.round(PURITY_WEIGHT[link.purity] * Math.max(0, signed) * 1000) / 1000;
}

/** One plain sentence on what was measured. Past tense only. */
export function sensSentence(seriesLabel: string, s: Sens | null, role: Role): string {
  if (!s) return "Too few shared sessions are stored to measure how the shares have moved with it.";
  const per = `${s.beta >= 0 ? "+" : "−"}${Math.abs(s.beta).toFixed(2)}%`;
  const strength = Math.abs(s.corr) < 0.1 ? "next to no link" : Math.abs(s.corr) < 0.3 ? "a weak link" : Math.abs(s.corr) < 0.5 ? "a moderate link" : "a strong link";
  const against = role === "hurt" && s.corr > 0.1 ? " So far the shares have not moved against it, as a buyer's might." : role !== "hurt" && s.corr < -0.1 ? " Over this window the shares moved against it, not with it." : "";
  return `On a day the ${seriesLabel} moved 1%, the shares moved ${per} on average (give or take ${(2 * s.se).toFixed(2)}): ${strength} (correlation ${s.corr.toFixed(2)}${s.partial == null ? "" : `, ${s.partial.toFixed(2)} after the S&P 500's move is taken out`}), over ${s.n} sessions from ${s.from} to ${s.to}.${against}`;
}

// ------------------------------------------------------------------ what a ticker is exposed to

export type Exposure = { group: string; name: string; role: Role; purity: Purity; basis: string; seriesLabel: string; foreign: boolean };

/** Every commodity a ticker is tied to in the list (a company page's "Exposed to" line). */
export function exposuresOf(tickerIn: string, groups: readonly CompanyGroup[] = COMMODITY_COMPANIES): Exposure[] {
  const ticker = tickerIn.trim().toUpperCase();
  const out: Exposure[] = [];
  for (const g of groups) for (const l of g.links) if (l.ticker === ticker) out.push({ group: g.id, name: g.name, role: l.role, purity: l.purity, basis: l.basis, seriesLabel: g.series.label, foreign: !!l.foreign });
  return out;
}

/** Every symbol the daily read asks for: shares, funds, each group's series and comparison fund, and the market. */
export const MARKET_SYMBOL = "SPY";
export function symbolsToRead(groups: readonly CompanyGroup[] = COMMODITY_COMPANIES): string[] {
  const set = new Set<string>([MARKET_SYMBOL]);
  for (const g of groups) {
    set.add(g.series.symbol);
    set.add(g.benchmark);
    for (const l of g.links) set.add(l.ticker);
  }
  return [...set].sort();
}

// ------------------------------------------------------------------ the registered forward test (frozen)

export const BASKET_ROLES: Role[] = ["producer"];
export const BASKET_PURITY: Purity[] = ["pure", "mostly"];
/** A basket needs at least this many producers with closes. */
export const BASKET_MIN = 3;
/** No second event for a group within this many calendar days of its last one. */
export const EVENT_GAP_DAYS = 90;
export const TEST_HORIZONS = [20, 60] as const;
/** 0.1% a side on the basket and on the comparison fund: 0.4% off every event's excess return. */
export const TEST_COST = 0.004;
const TIGHT: Array<Level | null> = ["Tight", "Shortage signals"];

/** The producers whose equal-weight basket the test follows for a group. */
export const basketOf = (g: CompanyGroup): string[] => g.links.filter((l) => BASKET_ROLES.includes(l.role) && BASKET_PURITY.includes(l.purity) && !l.fundOf).map((l) => l.ticker);

/** The group's heavy buyers, reported beside the test. */
export const hurtOf = (g: CompanyGroup): string[] => g.links.filter((l) => l.role === "hurt").map((l) => l.ticker);

/** Every symbol the test's closes are kept for. */
export function panelSymbols(groups: readonly CompanyGroup[] = COMMODITY_COMPANIES): string[] {
  const set = new Set<string>([MARKET_SYMBOL]);
  for (const g of groups) {
    if (basketOf(g).length < BASKET_MIN) continue;
    set.add(g.benchmark);
    for (const t of [...basketOf(g), ...hurtOf(g)]) set.add(t);
  }
  return [...set].sort();
}

/** Whether any of a group's futures rows is at Tight or above among one day's recorded levels; known when one of them had a level (algo12: a row recorded with none is not a level). */
export function groupLevel(g: CompanyGroup, levels: ReadonlyMap<string, Level | null>): { tight: boolean; known: boolean } {
  const ids = g.rows.filter((id) => levels.has(id));
  return { tight: ids.some((id) => TIGHT.includes(levels.get(id) ?? null)), known: ids.some((id) => levels.get(id) != null) };
}

export type ProducerEvent = {
  group: string;
  /** The recorded day the group was first at Tight or above after a recorded day below it. */
  day: string;
  basket: string[];
  benchmark: string;
  /** The group's heavy buyers that day (reported beside the test against the S&P 500 fund; never judged). */
  hurt: string[];
  /** Filled by the step from the kept closes: the first close after `day`, then the closes 20 and 60 sessions on. */
  entryDay: string | null;
  entry: Record<string, number> | null;
  exits: Partial<Record<"20" | "60", { day: string; closes: Record<string, number> }>>;
};

/**
 * New events from two consecutive recorded days of levels. A group crosses when it was known and below Tight on the
 * earlier day and is at Tight or above on the later one, it has a basket of at least BASKET_MIN producers, and its
 * last event is more than EVENT_GAP_DAYS calendar days back. The first recorded day can never make an event.
 */
export function producerEvents(
  prev: { day: string; levels: ReadonlyMap<string, Level | null> } | null,
  now: { day: string; levels: ReadonlyMap<string, Level | null> },
  earlier: readonly ProducerEvent[],
  groups: readonly CompanyGroup[] = COMMODITY_COMPANIES,
): ProducerEvent[] {
  if (!prev || prev.day >= now.day) return [];
  const out: ProducerEvent[] = [];
  for (const g of groups) {
    const basket = basketOf(g);
    if (basket.length < BASKET_MIN) continue;
    const was = groupLevel(g, prev.levels), is = groupLevel(g, now.levels);
    if (!was.known || was.tight || !is.tight) continue;
    const last = earlier.filter((e) => e.group === g.id).map((e) => e.day).sort().pop();
    if (last && (Date.parse(`${now.day}T00:00:00Z`) - Date.parse(`${last}T00:00:00Z`)) / 86400_000 <= EVENT_GAP_DAYS) continue;
    out.push({ group: g.id, day: now.day, basket, benchmark: g.benchmark, hurt: hurtOf(g), entryDay: null, entry: null, exits: {} });
  }
  return out;
}

/** The kept closes the step fills events from: shared session days, oldest first, and each symbol's close per day. */
export type ClosePanel = { days: string[]; by: Record<string, Array<number | null>> };

/**
 * Fills an event's entry and exits from the panel. ENTRY: the first panel day after the event day on which the
 * comparison fund and at least BASKET_MIN basket members have a close (members without one that day are left out for
 * good). EXIT h: the panel day h sessions after the entry day. A figure once written is never rewritten.
 */
export function fillEvent(e: ProducerEvent, panel: ClosePanel): ProducerEvent {
  const at = (sym: string, i: number) => panel.by[sym]?.[i] ?? null;
  let out = e;
  if (!out.entryDay) {
    // algo12: the first LATER day that has the closes, as the entry says; it stopped at the first day after the event.
    const has = (t: string, k: number) => (at(t, k) ?? 0) > 0;
    const i = panel.days.findIndex((d, k) => d > e.day && has(e.benchmark, k) && e.basket.filter((t) => has(t, k)).length >= BASKET_MIN);
    if (i < 0) return e;
    const closes: Record<string, number> = {};
    for (const t of [...e.basket, e.benchmark, ...e.hurt, MARKET_SYMBOL]) {
      const c = at(t, i);
      if (c != null && c > 0) closes[t] = c;
    }
    out = { ...out, entryDay: panel.days[i], entry: closes };
  }
  const i0 = panel.days.indexOf(out.entryDay!);
  if (i0 < 0) return out;
  for (const h of TEST_HORIZONS) {
    const key = String(h) as "20" | "60";
    if (out.exits[key] || i0 + h >= panel.days.length) continue;
    const closes: Record<string, number> = {};
    for (const t of Object.keys(out.entry ?? {})) {
      const c = at(t, i0 + h);
      if (c != null && c > 0) closes[t] = c;
    }
    out = { ...out, exits: { ...out.exits, [key]: { day: panel.days[i0 + h], closes } } };
  }
  return out;
}

export type EventOutcome = { group: string; day: string; h: 20 | 60; basket: number; benchmark: number; excess: number; members: number };

/** One event's outcome at a horizon: equal-weight basket return less the fund's, less costs; null when not yet due. */
export function eventOutcome(e: ProducerEvent, h: 20 | 60): EventOutcome | null {
  const x = e.exits[String(h) as "20" | "60"];
  if (!e.entry || !x) return null;
  const b0 = e.entry[e.benchmark], b1 = x.closes[e.benchmark];
  const rets = e.basket.filter((t) => e.entry![t] != null && x.closes[t] != null).map((t) => x.closes[t] / e.entry![t] - 1);
  if (!(b0 > 0) || !(b1 > 0) || rets.length < BASKET_MIN) return null;
  const basket = mean(rets), benchmark = b1 / b0 - 1;
  return { group: e.group, day: e.day, h, basket, benchmark, excess: basket - benchmark - TEST_COST, members: rets.length };
}

export type ProducerTally = { h: 20 | 60; events: number; months: number; mean: number | null; t: number | null; firstHalf: number | null; secondHalf: number | null; verdict: "too few to tell" | "passed" | "did not pass" };

/** The registered unit: events averaged within the calendar month of the event day, then a t on the monthly means. */
export function producerTally(events: readonly ProducerEvent[], h: 20 | 60): ProducerTally {
  const outs = events.map((e) => eventOutcome(e, h)).filter((x): x is EventOutcome => x != null).sort((a, b) => a.day.localeCompare(b.day));
  const byMonth = new Map<string, number[]>();
  for (const o of outs) byMonth.set(o.day.slice(0, 7), [...(byMonth.get(o.day.slice(0, 7)) ?? []), o.excess]);
  const months = [...byMonth.keys()].sort().map((k) => mean(byMonth.get(k)!));
  if (outs.length < 20 || months.length < 8) return { h, events: outs.length, months: months.length, mean: months.length ? mean(months) : null, t: null, firstHalf: null, secondHalf: null, verdict: "too few to tell" };
  const mu = mean(months);
  const sd = Math.sqrt(cov(months, months));
  const t = sd > 0 ? mu / (sd / Math.sqrt(months.length)) : null;
  const half = Math.floor(months.length / 2);
  const first = mean(months.slice(0, half)), second = mean(months.slice(half));
  const pass = mu > 0 && t != null && t >= 2 && first > 0 && second > 0;
  return { h, events: outs.length, months: months.length, mean: mu, t, firstHalf: first, secondHalf: second, verdict: pass ? "passed" : "did not pass" };
}

/** Reported only: the heavy buyers' equal-weight return less the S&P 500 fund's, no costs taken. */
export function hurtOutcome(e: ProducerEvent, h: 20 | 60): { excess: number; members: number } | null {
  const x = e.exits[String(h) as "20" | "60"];
  if (!e.entry || !x) return null;
  const m0 = e.entry[MARKET_SYMBOL], m1 = x.closes[MARKET_SYMBOL];
  const rets = e.hurt.filter((t) => e.entry![t] != null && x.closes[t] != null).map((t) => x.closes[t] / e.entry![t] - 1);
  if (!(m0 > 0) || !(m1 > 0) || !rets.length) return null;
  return { excess: mean(rets) - (m1 / m0 - 1), members: rets.length };
}

/** The day the test is judged at the latest, and the events with a 60-session outcome that judge it sooner. */
export const JUDGE_BY = "2027-12-31";
export const JUDGE_EVENTS = 30;

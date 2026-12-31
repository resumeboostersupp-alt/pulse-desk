// algo34 (register 2026-12-31-algo34-price-after-buy-counts): can we tell, in a sensible time, whether prices move toward our BUYs
// after we show them? The rule of the count: kinds, waits, the cut before an event's end, controls, and the days a test would need.
// Pure, and no figure here is a later price of a BUY of ours: moves are the controls' only.
import { startBounds, type StartFacts } from "../game-start.ts";
import { tickerGameDay } from "../game-day.ts";

export const COUNTS_ID = "2026-12-31-algo34-price-after-buy-counts";
const MIN = 60_000, H = 60 * MIN;
export type Kind = "fair" | "own" | "leans" | "hockey" | "coins" | "nba" | "lines";
export type Wait = "hour" | "day";
export const KINDS: ReadonlyArray<{ kind: Kind; name: string; main: Wait }> = [
  { kind: "fair", name: "BUY on the boards by an outside chance", main: "day" },
  { kind: "own", name: "BUY on the boards by our own chance", main: "day" },
  { kind: "leans", name: "Best bets by an outside view, a model or a difference with the news", main: "day" },
  { kind: "hockey", name: "hockey cards", main: "hour" },
  { kind: "coins", name: "Bitcoin and Ether cards", main: "hour" },
  { kind: "nba", name: "NBA cards", main: "hour" },
  { kind: "lines", name: "cards from bookmakers' odds", main: "hour" },
];
/** Every figure is the entry's. Times in milliseconds, prices in dollars, `effect` in cents. */
export const RULE = {
  hour: { from: 45 * MIN, near: 60 * MIN, to: 90 * MIN }, day: { from: 22 * H, near: 24 * H, to: 26 * H },
  before: 45 * MIN, after: 10 * MIN, controls: 5, leastControls: 2, within: 0.05, spread: 0.1, apartTimes: 2,
  weatherBefore: 30 * H, closeBefore: H, decidedLow: 0.03, decidedHigh: 0.97,
  effect: 2, z: 2.9 + 0.84, shared: 0.2, mostDays: 183, recentDays: 7, rowsDays: 14, groups: 30, readFrom: "2027-01-14", readBy: "2027-02-28",
} as const;

/** The kind a shown row counts under; "pair" is a bet of two legs, which the question does not fit. Null: a kind the entry does not name. */
export function kindOf(r: { what: string; kind: string }): Kind | "pair" | null {
  if (r.what === "buy") return r.kind === "fair" || r.kind === "own" ? r.kind : ["cross", "ladder"].includes(r.kind) ? "pair" : null;
  if (r.what === "lean") return ["best-outside-view", "best-model-flag", "best-divergence"].includes(r.kind) ? "leans" : ["best-lock-in", "best-price-saving"].includes(r.kind) ? "pair" : null;
  if (r.what !== "card") return null;
  return r.kind.startsWith("nhl-") ? "hockey" : r.kind === "coin-day" ? "coins" : r.kind.startsWith("nba-") ? "nba" : r.kind === "line-winner" ? "lines" : null;
}

export type Bet = { venue: string; id: string; subject: string | null; closesAt: string | null; /** starts somebody stated for its game */ stated?: ReadonlyArray<string | null | undefined>; /** since when the exchange calls it not trading */ shutAt?: string | null };
export type Cut = "kind of bet not known" | "start not known" | "no close known" | "ends too soon" | "not trading";
const ms = (x: string | null | undefined) => (x ? Date.parse(x) : NaN);
/** The moment from which a price may already show how the bet ended. By time only: no price is looked at. */
export function safeUntil(b: Bet): { until: number; why: Cut } | { until: null; why: Cut } {
  const facts: StartFacts = { venue: b.venue, id: b.id, stated: b.stated }, stated = (b.stated ?? []).some((x) => Number.isFinite(ms(x))), closes = ms(b.closesAt);
  let end: number;
  if (b.subject === "Sports" || stated || (b.venue === "kalshi" && tickerGameDay(b.id))) {
    const s = startBounds(facts);
    if ((s.known !== "time" && s.known !== "day") || !Number.isFinite(s.lo)) return { until: null, why: "start not known" };
    // A close before the stated start would end it sooner.
    end = Number.isFinite(closes) ? Math.min(s.lo, closes) : s.lo;
  } else if (b.subject == null) return { until: null, why: "kind of bet not known" };
  else if (!Number.isFinite(closes)) return { until: null, why: "no close known" };
  else end = closes - (b.subject === "Weather" ? RULE.weatherBefore : RULE.closeBefore);
  const shut = ms(b.shutAt);
  return Number.isFinite(shut) && shut < end ? { until: shut, why: "not trading" } : { until: end, why: "ends too soon" };
}
/** Of the times a price was stored, the one nearest the wait that lies inside it and strictly before the cut. */
export function laterTime(ats: readonly number[], shown: number, wait: Wait, until: number): number | null {
  const w = RULE[wait], ok = ats.filter((t) => t >= shown + w.from && t <= shown + w.to && t < until);
  return ok.length ? ok.reduce((a, t) => (Math.abs(t - shown - w.near) < Math.abs(a - shown - w.near) ? t : a)) : null;
}
/** Whether a later price stands, or the reason there is none. */
export function laterOf(b: Bet, ats: readonly number[], shown: number, wait: Wait): { at: number } | { cut: Cut } | { none: true } {
  const s = safeUntil(b);
  if (s.until == null || s.until <= shown + RULE[wait].from) return { cut: s.why };
  const at = laterTime(ats, shown, wait, s.until);
  return at == null ? { none: true } : { at };
}

export type Quoted = Bet & { event: string; bid: number; ask: number };
const mid = (q: { bid: number; ask: number }) => (q.bid + q.ask) / 2;
/** Up to five bets like ours, by what was known at the showing. One a question, the closest price first. */
export function controlsFor(ours: Quoted, all: readonly Quoted[], shown: number, wait: Wait, notThese: ReadonlySet<string>): Quoted[] {
  const left = ms(ours.closesAt) - shown, p = mid(ours);
  if (!(left > 0) || ours.subject == null) return [];
  const fit = all.filter((q) => {
    const l = ms(q.closesAt) - shown, s = safeUntil(q);
    return q.venue === ours.venue && q.subject === ours.subject && q.event !== ours.event && !notThese.has(`${q.venue}|${q.event}`) && q.bid > 0 && q.ask < 1 && q.ask >= q.bid && q.ask - q.bid <= RULE.spread + 1e-9
      && Math.abs(mid(q) - p) <= RULE.within + 1e-9 && l >= left / RULE.apartTimes && l <= left * RULE.apartTimes && s.until != null && s.until > shown + RULE[wait].from;
  }).sort((a, b) => Math.abs(mid(a) - p) - Math.abs(mid(b) - p) || (a.id < b.id ? -1 : 1));
  const seen = new Set<string>();
  return fit.filter((q) => !seen.has(q.event) && seen.add(q.event)).slice(0, RULE.controls);
}
/** A control's move in cents; null when its later price may be an ending in disguise. */
export function moveOf(first: { bid: number; ask: number }, later: { bid: number; ask: number }): number | null {
  const a = mid(first), b = mid(later), inside = (x: number) => x >= RULE.decidedLow && x <= RULE.decidedHigh;
  return inside(a) && !inside(b) ? null : (b - a) * 100;
}

/** One showing's controls: how far their moves lie apart. What they share is gone, as it would be in a test. */
export type Group = { kind: Kind; wait: Wait; unit: string; shownAt: string; n: number; sumSq: number };
export function groupOf(key: Pick<Group, "kind" | "wait" | "unit" | "shownAt">, moves: readonly number[]): Group | null {
  if (moves.length < RULE.leastControls) return null;
  const m = moves.reduce((a, x) => a + x, 0) / moves.length;
  return { ...key, n: moves.length, sumSq: moves.reduce((a, x) => a + (x - m) ** 2, 0) };
}
/** The spread of one case, ours less the mean of its controls, in cents. */
export function spreadOf(groups: readonly Group[]): { groups: number; one: number | null; ofACase: number | null } {
  const df = groups.reduce((a, g) => a + g.n - 1, 0), n = groups.reduce((a, g) => a + g.n, 0) / (groups.length || 1);
  if (!df) return { groups: groups.length, one: null, ofACase: null };
  const one = Math.sqrt(groups.reduce((a, g) => a + g.sumSq, 0) / df);
  return { groups: groups.length, one, ofACase: one * Math.sqrt(1 + 1 / n) };
}
/** Days until a true move of `effect` cents is seen 80 times in 100; null without a case a day to count on. */
export function daysNeeded(casesADay: number, ofACase: number, effect: number): number | null {
  if (!(casesADay > 0) || !(ofACase >= 0)) return null;
  const share = casesADay <= 1 ? 1 / casesADay : RULE.shared + (1 - RULE.shared) / casesADay;
  return Math.max(1, Math.ceil((RULE.z * ofACase / effect) ** 2 * share - 1e-9));
}
export type Decision = "NOT READ YET" | "TOO EARLY" | "KEEP THE PRICES FIRST" | "A TEST MAY BE BUILT" | "NOT JUDGEABLE";
/** The entry's decision for one kind. `stored`, `controlled`: shares of the cases whose wait is over and that no cut left out. */
export function decide(x: { today: string; daysOfRows: number; groups: number; stored: number | null; controlled: number | null; days: number | null }): Decision {
  if (x.today < RULE.readFrom) return "NOT READ YET";
  if (x.daysOfRows < RULE.rowsDays) return x.today <= RULE.readBy ? "NOT READ YET" : "TOO EARLY";
  // No new case in a week: no number of days is enough.
  if (x.days == null && x.groups >= RULE.groups) return "NOT JUDGEABLE";
  if (x.stored != null && x.controlled != null && (x.stored < 0.7 || x.controlled < 0.7)) return "KEEP THE PRICES FIRST";
  if (x.groups < RULE.groups || x.days == null) return x.today <= RULE.readBy ? "NOT READ YET" : "TOO EARLY";
  return x.days <= RULE.mostDays ? "A TEST MAY BE BUILT" : "NOT JUDGEABLE";
}

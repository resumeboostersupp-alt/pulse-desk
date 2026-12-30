// rise7 (2026-12-30-rise7-rises-with-no-cause-found): what we can name beside a big rise, and how often the same turns up
// beside the same stock on ordinary days. Pure: sessions, closes and stored days in, names out. "Beside" is all it says:
// no paper is read, so nothing here is called the reason.
import { NEWS, type Kind, type Spots } from "./events.ts";
import { middle, type Window } from "./rises.ts";

export const CAUSE = {
  later: 4, peers: 5, group: 0.03, groupLong: 1 / 3, goods: 0.03, market: 0.02, crowd: 20, crowdMove: 0.15, fresh: 60, cover: 5, coverLag: 8,
  draws: 5, apart: 20, seed: 20261230, points: 0.01, times: 2,
} as const;

/** The 8-K kinds a company may file up to four working days after the thing itself, and the activist's own paper. */
export const LATER: readonly Kind[] = ["agreement", "agreement-ended", "deal-closed", "bankruptcy", "listing-notice", "chiefs", "other-news", "activist"];

/** Causes held or worked out here that no earlier round set beside the rises. One session only, but for "group". */
export const JOINS = [
  { id: "group", what: "Its industry rose with it" },
  { id: "goods", what: "Its raw material or coin rose" },
  { id: "market", what: "SPY itself rose 2% or more" },
  { id: "crowd", what: "20 or more stocks jumped that day" },
  { id: "fed", what: "A Fed decision day" },
  { id: "report", what: "Quarterly or yearly report filed" },
  { id: "warning", what: "Late notice, auditor or restatement paper" },
  { id: "later", what: "A news paper filed one to four sessions later" },
  { id: "split", what: "A split took effect" },
  { id: "dividend", what: "First day without the dividend" },
  { id: "stake", what: "A passive stake or a run of insider forms" },
  { id: "sale", what: "A share sale or offering paper" },
  { id: "short", what: "Many shares sold short (5 days or more to buy back)" },
  { id: "fresh", what: "New to the market (60 sessions or fewer)" },
] as const;
export type Join = (typeof JOINS)[number]["id"];
/** Things true of the stock for weeks, not events of the day: described, never named as a cause. */
export const STATES: readonly Join[] = ["short", "fresh"];

/** What an industry digs up, pumps or grows, as the fund that follows it. Named before any count. Our history holds no fund for
 * natural gas or uranium (those histories are still to be loaded), so gas and uranium stocks have none. */
export const GOODS: Readonly<Record<string, readonly string[]>> = {
  "Oil & Gas Production": ["BNO"], "Integrated oil Companies": ["BNO"], "Oilfield Services/Equipment": ["BNO"], "Oil and Gas Field Machinery": ["BNO"], "Oil Refining/Marketing": ["BNO"], "Oil/Gas Transmission": ["BNO"],
  "Precious Metals": ["GLD", "SLV"], "Metal Mining": ["CPER", "GLD", "SLV"], "Other Metals and Minerals": ["CPER"], "Steel/Iron Ore": ["SLX"], "Aluminum": ["DBB"],
  "Mining & Quarrying of Nonmetallic Minerals (No Fuels)": ["LIT"], "Farming/Seeds/Milling": ["DBA"],
};
/** Companies whose business is coins, by ticker, since no industry says so. */
export const COIN_STOCKS: ReadonlySet<string> = new Set(["MSTR", "MARA", "RIOT", "CLSK", "HUT", "BITF", "CIFR", "IREN", "WULF", "BTBT", "COIN", "CAN", "HIVE", "CORZ", "GLXY", "BTDR", "BTCS", "SMLR", "GREE", "SDIG", "EBON", "BMNR", "SBET"]);
export const COIN_FUND = "GBTC";

type Row = ArrayLike<number>;
/** Growth over SPY's between two closes, less one. */
export const over = (c: Row, spy: Row, a: number, t: number): number => c[t] / c[a] / (spy[t] / spy[a]) - 1;
/** Any of the sorted sessions within [from, to]. */
export const hit = (s: Row | undefined, from: number, to: number): boolean => { if (s) for (let k = 0; k < s.length; k++) if (s[k] >= from && s[k] <= to) return true; return false; };

/** The middle growth over SPY of the others of an industry from a to t; null with fewer than five others. */
export function groupMove(C: readonly Row[], spy: Row, ids: readonly number[], i: number, a: number, t: number): number | null {
  const g: number[] = [];
  for (const j of ids) if (j !== i) { const x = over(C[j], spy, a, t); if (Number.isFinite(x)) g.push(x); }
  return g.length < CAUSE.peers ? null : middle(g.sort((p, q) => p - q));
}
/** The line an industry's middle stock must reach: 3% in a session, a third of the rise's own line over longer ones. */
export const groupLine = (w: Window, line: number): number => (w === 1 ? CAUSE.group : line * CAUSE.groupLong);

const named: ReadonlySet<string> = new Set(NEWS);
export type Beside = { news: Kind[]; joins: Join[] };
export type Case = { i: number; w: Window; spots: Spots; a: number; t: number };
/** All that a study holds, a row a stock. */
export type Held = {
  C: readonly Row[]; spy: Row; events: ReadonlyArray<ReadonlyMap<Kind, readonly number[]> | undefined>; industry: ReadonlyArray<string | null>; peers: ReadonlyMap<string, readonly number[]>;
  funds: Readonly<Record<string, Row>>; coin: ReadonlyArray<boolean>; crowd: Row; fed: ReadonlySet<number>; reports: ReadonlyArray<Row | undefined>; warnings: ReadonlyArray<Row | undefined>;
  dividends: ReadonlyArray<Row | undefined>; cover: ReadonlyArray<ReadonlyArray<readonly [number, number]> | undefined>; first: Row; line: number;
};

/** Everything named beside one stock from the close of a to the close of t. */
export function beside(h: Held, x: Case): Beside {
  const { i, a, t, w } = x, days = new Set(x.spots.days), ev = h.events[i], news: Kind[] = [], joins: Join[] = [];
  const on = (k: Kind) => ev?.get(k)?.some((s) => days.has(s)) ?? false;
  if (ev) for (const k of ev.keys()) if (named.has(k) && on(k)) news.push(k);
  const ind = h.industry[i], m = ind ? groupMove(h.C, h.spy, h.peers.get(ind) ?? [], i, a, t) : null;
  if (m != null && m >= groupLine(w, h.line)) joins.push("group");
  if (w !== 1) return { news, joins };
  const up = (f: string) => { const c = h.funds[f]; return c != null && c[a] > 0 && c[t] / c[a] - 1 >= CAUSE.goods; };
  if ((ind ? GOODS[ind] ?? [] : []).some(up) || (h.coin[i] && up(COIN_FUND))) joins.push("goods");
  if (h.spy[t] / h.spy[a] - 1 >= CAUSE.market) joins.push("market");
  if (h.crowd[t] - (over(h.C[i], h.spy, a, t) >= CAUSE.crowdMove ? 1 : 0) >= CAUSE.crowd) joins.push("crowd");
  if (h.fed.has(t)) joins.push("fed");
  if (hit(h.reports[i], a, t)) joins.push("report");
  if (hit(h.warnings[i], a, t)) joins.push("warning");
  if (LATER.some((k) => hit(ev?.get(k), t + 1, t + CAUSE.later))) joins.push("later");
  if (on("split")) joins.push("split");
  if (hit(h.dividends[i], a, t)) joins.push("dividend");
  if (on("passive-stake") || on("insider-forms")) joins.push("stake");
  if (on("share-sale") || on("offering")) joins.push("sale");
  let days2 = -1; for (const [s, d] of h.cover[i] ?? []) if (s <= a - CAUSE.coverLag) days2 = d;
  if (days2 >= CAUSE.cover) joins.push("short");
  if (a - h.first[i] < CAUSE.fresh) joins.push("fresh");
  return { news, joins };
}

/** Of the cases, the share a cause stands for beyond luck: x beside the rises, y beside the same stocks on ordinary days. */
export const beyond = (x: number, y: number): number => (y >= 1 ? 0 : (x - y) / (1 - y));
/** The registered line for joining a cause: a point or more beyond ordinary days even at the low end, and twice as common. */
export const earns = (id: Join, r: { x: number; y: number; from: number }): boolean => !STATES.includes(id) && r.from >= CAUSE.points && r.x >= CAUSE.times * r.y;

/** Ordinary stretches of the same stock: `may(a)` lets a start through; up to five by lot, in the order drawn. */
export function ordinary(starts: readonly number[], lot: () => number, may: (a: number) => boolean, take: number = CAUSE.draws): number[] {
  const out: number[] = [], left = [...starts];
  while (left.length && out.length < take) { const k = Math.floor(lot() * left.length), a = left[k]; left[k] = left[left.length - 1]; left.pop(); if (may(a)) out.push(a); }
  return out;
}
/** Company value then: shares as last filed before the day, at that day's price, whatever splits came between. */
export function valueThen(shares: ReadonlyArray<readonly [number, number, number]> | undefined, C: Row, P: Row, a: number): number | null {
  let v: number | null = null;
  for (const [known, asOf, n] of shares ?? []) if (known < a && asOf >= 0 && C[asOf] > 0) v = n * P[asOf] * (C[a] / C[asOf]);
  return v != null && v > 0 && Number.isFinite(v) ? v : null;
}
export const valueBand = (v: number | null): string => (v == null ? "not known" : v < 3e8 ? "under $300M" : v < 2e9 ? "$300M to $2B" : v < 1e10 ? "$2B to $10B" : "$10B or more");
export const priceBand = (p: number): string => (p < 1 ? "under $1" : p < 5 ? "$1 to $5" : p < 10 ? "$5 to $10" : p < 20 ? "$10 to $20" : p < 50 ? "$20 to $50" : "$50 or more");
/** How far past the window's line the rise went, over SPY. */
export const riseBand = (over: number, line: number): string => (over < line * 1.5 ? "up to 1.5 times the line" : over < line * 2.5 ? "1.5 to 2.5 times" : "over 2.5 times");

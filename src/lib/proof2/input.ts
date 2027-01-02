// proof2 (register 2027-01-01-proof1-what-happened-to-our-picks): from the written lists and the stored prices to the one object both
// programs read (research/proof/rules.md, "What goes in"). Pure: it asks nobody, and it looks at no change after a pick.
// The choices made here were written down before any price after a pick was read: research/proof/round2.md, section 2.
import { isSession, nextSession, sessionCloseMs, closeMinuteOf, OPEN_MINUTE } from "../nyse-calendar.ts";
import { FIELD_CHECK } from "../rise/bars.ts";
import type { Input } from "../proof1/after.ts";
import { page, wasShown, WINDOWS, type List } from "../proof1/lists.ts";
import { picksOf, type Written } from "../proof1/picks.ts";

/** A few sessions before the first list, so that a split on the first day has a close before it. */
export const FROM = "2026-11-25";
/** The mark that keeps a pick made while its list was off the page apart from the ones visitors saw. */
export const BACKGROUND = " (background)";

export type PickRow = { list: string; symbol: string; written: string; price: number | null; day: string; last: string; named: number; alreadyThere: boolean; open: boolean; stay: number };
export type WindowRow = { symbol: string; day: string; at: string; price: number | null };
/** Every pick, in the order of the lists. A list shown up to a day is two lists here: what was shown, and what came after. */
export function pickRows(read: ReadonlyArray<readonly [List, readonly Written[]]>, windows: readonly WindowRow[]): PickRow[] {
  const out: PickRow[] = [];
  for (const [l, written] of read) for (const p of picksOf(l.id, l.every, written)) {
    const list = l.shownTo && !wasShown(l, p.day) ? `${l.id}${BACKGROUND}` : l.id;
    out.push({ list, symbol: p.symbol, written: p.at, price: p.price, day: p.day, last: p.last, named: p.named, alreadyThere: p.alreadyThere, open: p.open, stay: p.stay });
  }
  for (const w of windows) out.push({ list: WINDOWS.kind, symbol: w.symbol, written: w.at, price: w.price, day: w.day, last: w.day, named: 1, alreadyThere: false, open: false, stay: 1 });
  return out;
}

/** One stock's stored rows, as they stand in the stores. */
export type Stock = {
  s: string;
  /** The store with opens: as traded, each split and payout on its own day. */
  eod: Array<[day: string, open: number | null, high: number | null, low: number | null, close: number, split: number | null, payout: number | null]>;
  /** The second store: closes only, on the share count of the day they were read. */
  daily: Array<[day: string, close: number, readOn: string]>;
  splits: Array<[day: string, ratio: number]>; payouts: Array<[day: string, cash: number]>;
  /** Splits found from a step in the closes, as new shares for one old. */ found: Array<[day: string, ratio: number]>;
};
export type ListingEvent = { day: string; symbol: string; event: string; from?: string; to?: string; name?: string };
export type Left = { symbol: string; leftOn: string; lastDay: string | null; stoppedOn: string | null; why: string | null };
/** Steps settled by hand, each with the stored record it was settled from (research/proof/settled.json). */
export type Settled = { real: Array<{ symbol: string; day: string; from: string }>; splits: Array<{ symbol: string; day: string; ratio: number; from: string }> };
export const NOTHING_SETTLED: Settled = { real: [], splits: [] };

const log = (a: number, b: number) => Math.abs(Math.log(a / b)), big = (r: number) => Math.max(r, 1 / r);
const daysApart = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;
const good = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x) && x > 0;

/**
 * One row for each split, from up to three records of it. Records within 7 days of each other and 2% of each other's size are one split.
 * Its day is the one on which the traded close took the step, within a one-day move of 35%; when none did, the first record's own day
 * (the sums then show the step that did not come, or came on another day, as a price in doubt).
 */
export function splitsOf(x: Stock): Array<[day: string, ratio: number]> {
  const rows = [...x.eod.flatMap((r): Array<[string, number]> => (good(r[5]) && r[5] !== 1 ? [[r[0], r[5]]] : [])), ...x.splits, ...x.found].filter((r) => good(r[1]) && r[1] !== 1);
  const groups: Array<Array<[string, number]>> = [];
  for (const r of rows) {
    const g = groups.find((g) => daysApart(g[0][0], r[0]) <= 7 && log(g[0][1], r[1]) <= 0.02);
    if (g) g.push(r); else groups.push([r]);
  }
  const closes = x.eod.filter((r) => good(r[4])).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  const steps = (day: string, ratio: number) => { const i = closes.findIndex((r) => r[0] === day); return i > 0 && log(closes[i][4] / closes[i - 1][4], 1 / ratio) <= 0.3; };
  return groups.map((g): [string, number] => [(g.find(([d, r]) => steps(d, r)) ?? g[0])[0], g[0][1]]).sort((a, b) => (a[0] < b[0] ? -1 : 1));
}
/** Payouts by their day; the second record counts only where the first has none within 7 days. */
export function payoutsOf(x: Stock): Array<[day: string, cash: number]> {
  const own = x.eod.flatMap((r): Array<[string, number]> => (good(r[6]) ? [[r[0], r[6]]] : []));
  return [...own, ...x.payouts.filter((p) => good(p[1]) && !own.some((o) => daysApart(o[0], p[0]) <= 7))].sort((a, b) => (a[0] < b[0] ? -1 : 1));
}
/** A close of the second store as it was traded: a split between its day and the day it was read has already been taken out of it, so it is put back. */
export const asTraded = (row: Stock["daily"][number], splits: ReadonlyArray<readonly [string, number]>): number => splits.reduce((c, [d, r]) => (d > row[0] && d <= row[2] ? c * r : c), row[1]);

export type Quotes = Record<string, [number | null, number | null]>;
/**
 * A stock's days: the first store's open and close, the second store's close on a day the first has none. An open is left out by the
 * rules of the site's one reader: outside the day's own range, or three times away from both its close and the close before.
 * `apart`: days on which the two stores' closes are more than 2% from each other. The first store's is used, and the day is looked at by hand.
 */
export function quotesOf(x: Stock, splits = splitsOf(x)): { quotes: Quotes; apart: string[] } {
  const quotes: Quotes = {}, apart: string[] = [], slack = 1 + 1e-4;
  let before: number | null = null;
  for (const [day, o, h, l, c, sf] of [...x.eod].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    if (!good(c) || !isSession(day)) continue;
    const was: number = before == null ? c : before / (good(sf) ? sf : 1);
    const ok = good(o) && Math.min(big(o / c), big(o / was)) < 3 && !(good(h) && o > h * slack) && !(good(l) && o * slack < l);
    quotes[day] = [ok ? o : null, c];
    before = c;
  }
  for (const r of x.daily) {
    if (!good(r[1]) || !isSession(r[0])) continue;
    const c = asTraded(r, splits), first = quotes[r[0]]?.[1];
    if (first == null) quotes[r[0]] = [null, c];
    else if (big(first / c) > 1.02) apart.push(r[0]);
  }
  return { quotes, apart: apart.sort() };
}

const opens = (day: string) => new Date(sessionCloseMs(day)! - (closeMinuteOf(day)! - OPEN_MINUTE) * 60_000).toISOString();
/** Sessions from FROM to ten past `to`: a pick of the last evening has a first session to wait for. */
export function sessionsTo(to: string): Input["sessions"] {
  const out: Input["sessions"] = [];
  let past = 0;
  for (let d = isSession(FROM) ? FROM : nextSession(FROM); past < 10; d = nextSession(d)) { out.push({ day: d, opens: opens(d) }); if (d > to) past++; }
  return out;
}
/** The newest closed session the stores have in full: nine in ten of the closes the fullest of the last six has. */
export function throughOf(prices: Input["prices"], lastClosed: string): string | null {
  const n = new Map<string, number>();
  for (const q of Object.values(prices)) for (const [d, [, c]] of Object.entries(q)) if (c != null && d <= lastClosed) n.set(d, (n.get(d) ?? 0) + 1);
  const days = [...n.keys()].sort().slice(-6), most = Math.max(0, ...days.map((d) => n.get(d)!));
  return days.reverse().find((d) => n.get(d)! >= 0.9 * most) ?? null;
}

/** Renames and tickers taken over, from the exchanges' own listing files as they were kept. */
export function changesOf(events: readonly ListingEvent[]): { renames: Input["renames"]; taken: Input["taken"] } {
  const renames: Input["renames"] = [], taken: Input["taken"] = [], left = new Map<string, string | null>();
  for (const e of [...events].sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0) || Number(Boolean(a.from) || a.event === "listed") - Number(Boolean(b.from) || b.event === "listed"))) {
    const s = page(e.symbol), to = e.to ? page(e.to) : null;
    if (e.event === "ticker-change" && to && to !== s) { renames.push([s, to, e.day]); left.set(s, null); }
    else if (e.event === "delisted") left.set(s, e.name ?? "");
    else if ((e.event === "listed" || (e.event === "ticker-change" && e.from)) && left.has(s)) {
      // Back under its own name is the same company; another name, or any arrival after it moved to a new ticker, is another one.
      if (left.get(s) == null || left.get(s)!.trim().toLowerCase() !== (e.name ?? "").trim().toLowerCase()) taken.push([s, e.day]);
      left.delete(s);
    }
  }
  return { renames, taken };
}
/**
 * The first day a stock no longer trades. Settled: the session after its last close. Not settled: the day it left the exchanges' files,
 * unless closes go on after it (it still trades, off the exchange: no end).
 */
export function endsOf(left: readonly Left[]): Input["ends"] {
  return left.flatMap((l): Input["ends"] => {
    const s = page(l.symbol);
    if (l.stoppedOn) return [[s, nextSession(l.stoppedOn), l.why]];
    return l.lastDay && l.lastDay >= l.leftOn ? [] : [[s, l.leftOn, l.why]];
  });
}

export type Parts = { picks: readonly PickRow[]; stocks: readonly Stock[]; events: readonly ListingEvent[]; left: readonly Left[]; lastClosed: string; settled?: Settled };
export type Built = { input: Input; /** [ticker, day]: the two stores' closes are apart. */ apart: Array<[string, string]>; /** Tickers no store has a price for. */ none: string[] };
export function buildInput(p: Parts): Built {
  const prices: Input["prices"] = {}, splits: Input["splits"] = [], payouts: Input["payouts"] = [], apart: Built["apart"] = [], none: string[] = [], done = p.settled ?? NOTHING_SETTLED;
  for (const x of p.stocks) {
    const own = done.splits.filter((r) => r.symbol === x.s).map((r): [string, number] => [r.day, r.ratio]);
    // A split settled by hand stands in place of any record of it nearby.
    const ss = [...splitsOf(x).filter((r) => !own.some((o) => daysApart(o[0], r[0]) <= 7)), ...own], q = quotesOf(x, ss);
    if (Object.keys(q.quotes).length) prices[x.s] = q.quotes; else none.push(x.s);
    for (const [d, r] of ss) splits.push([x.s, d, r]);
    for (const [d, c] of payoutsOf(x)) payouts.push([x.s, d, c]);
    for (const d of q.apart) apart.push([x.s, d]);
  }
  const through = throughOf(prices, p.lastClosed) ?? FROM;
  return {
    input: {
      sessions: sessionsTo(through), through, openChecked: FIELD_CHECK.open === "passed", payoutsHeld: true, prices, splits, payouts, ...changesOf(p.events), ends: endsOf(p.left),
      real: done.real.map((r): [string, string] => [r.symbol, r.day]), picks: p.picks.map(({ list, symbol, written, price }) => ({ list, symbol, written, price })),
    },
    apart, none,
  };
}
/** Every ticker whose prices are needed: the picks', and the new ones of those that changed theirs. */
export function tickersOf(picks: readonly PickRow[], events: readonly ListingEvent[]): string[] {
  const all = new Set(picks.map((p) => p.symbol)), { renames } = changesOf(events);
  for (const [from, to] of [...renames].sort((a, b) => (a[2] < b[2] ? -1 : 1))) if (all.has(from)) all.add(to);
  return [...all].sort();
}

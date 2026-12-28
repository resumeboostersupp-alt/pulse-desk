// buys10: the counts of one SEC fails-to-deliver file, exactly as register 2026-12-28-buys8-fails-file-prices-dry fixes
// them. Pure. The file lists each security with undelivered shares on a settlement day and the price of the day before;
// the question is whether it could stand in for the past prices of companies that no longer trade.
import type { FtdRow } from "../history/digest.ts";
import { addDays, isSession, previousSession, sessionsBetween } from "../nyse-calendar.ts";

export const FAILS_ID = "2026-12-28-buys8-fails-file-prices-dry";
/** The entry's thresholds, fixed before any file was read. */
export const BAR = { agree: 0.98, within: 0.01, sessions: 0.6, minDollarVol: 1e6, gapSessions: 5, nearShare: 0.5 } as const;
/** "in or just before that half month": the sessions before its first day that still count. */
export const JUST_BEFORE = 5;
/** Days after a half month ends before its file is asked for (the SEC posts one about two weeks to a month later). */
export const PUBLISH_DAYS = 20;

/** A ticker as the files write it: letters and digits alone. */
export const bareTicker = (s: string): string => s.toUpperCase().replace(/[^A-Z0-9]/g, "");

export type Half = { name: string; from: string; to: string };
/** The newest half month whose file should be out by `today`. */
export function newestHalf(today: string): Half {
  const cut = addDays(today, -PUBLISH_DAYS), month = cut.slice(0, 7), prev = addDays(`${month}-01`, -1).slice(0, 7);
  const half = (m: string, h: "a" | "b"): Half => ({ name: `cnsfails${m.replace("-", "")}${h}`, from: `${m}-${h === "a" ? "01" : "16"}`, to: h === "a" ? `${m}-15` : new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).toISOString().slice(0, 10) });
  return [half(month, "b"), half(month, "a"), half(prev, "b")].find((h) => h.to <= cut)!;
}
export function sessionsOf(h: Half): string[] {
  const out: string[] = [];
  for (let d = h.from; d <= h.to; d = addDays(d, 1)) if (isSession(d)) out.push(d);
  return out;
}

export type Listed = { symbol: string; closes: ReadonlyMap<string, number>; dollarVol: number | null };
export type Gone = { symbol: string; name: string; leftOn: string; lastDay: string | null; lastClose: number | null };
const BANDS = [["under $1M a day", 0, 1e6], ["$1M to $20M a day", 1e6, 2e7], ["$20M a day or more", 2e7, Infinity]] as const;
const word = (s: string) => s.toUpperCase().replace(/[^A-Z0-9 ]/g, " ").trim().split(/\s+/).filter((w) => w !== "THE")[0] ?? "";
const share = (a: number, b: number): number | null => (b ? Math.round((a / b) * 1e4) / 1e4 : null);

export type TrialRow = FtdRow & { name?: string };
export function trialCounts(half: Half, rows: readonly TrialRow[], listed: readonly Listed[], gone: readonly Gone[]) {
  const by = new Map<string, TrialRow[]>();
  for (const r of rows) { const k = bareTicker(r.symbol), a = by.get(k); if (a) a.push(r); else by.set(k, [r]); }
  const days = sessionsOf(half), start = days[0];
  const stock = new Set([...listed.map((x) => bareTicker(x.symbol)), ...gone.map((x) => bareTicker(x.symbol))]);
  const stockRows = rows.filter((r) => stock.has(bareTicker(r.symbol)));
  let joined = 0, agree = 0;
  const bands = BANDS.map(([label, lo, hi]) => {
    let stocks = 0, have = 0, none = 0;
    for (const x of listed) {
      if (x.dollarVol == null || !x.closes.size || x.dollarVol < lo || x.dollarVol >= hi) continue;
      stocks++;
      // one price a settlement day; the price belongs to the session before it
      const priced = new Map((by.get(bareTicker(x.symbol)) ?? []).filter((r) => r.price != null && days.includes(r.settle_day)).map((r) => [r.settle_day, r.price!]));
      have += priced.size;
      if (!priced.size) none++;
      for (const [d, p] of priced) {
        const c = x.closes.get(previousSession(d));
        if (c == null || !(c > 0)) continue;
        joined++;
        if (Math.abs(p / c - 1) <= BAR.within) agree++;
      }
    }
    return { band: label, stocks, sessionsPriced: share(have, stocks * days.length), stocksWithNone: share(none, stocks), have, of: stocks * days.length };
  });
  let first = start;
  for (let i = 0; i < JUST_BEFORE; i++) first = previousSession(first);
  const cases = gone.filter((g) => g.leftOn >= first && g.leftOn <= half.to && g.lastDay != null);
  const gaps: number[] = [];
  let near = 0, otherName = 0, sameLast = 0;
  for (const g of cases) {
    const all = (by.get(bareTicker(g.symbol)) ?? []).filter((r) => r.price != null);
    // a reused ticker is another company: the file's own name must start with the same word
    const mine = all.filter((r) => !r.name || !g.name || word(r.name) === word(g.name));
    if (all.length && !mine.length) otherName++;
    const last = mine.reduce<TrialRow | null>((a, r) => (!a || r.settle_day > a.settle_day ? r : a), null);
    if (!last) continue;
    const at = previousSession(last.settle_day), gap = at <= g.lastDay! ? sessionsBetween(at, g.lastDay!) : sessionsBetween(g.lastDay!, at);
    gaps.push(at < g.lastDay! ? -gap : gap);
    if (gap <= BAR.gapSessions) near++;
    if (mine.some((r) => previousSession(r.settle_day) === g.lastDay && g.lastClose && Math.abs(r.price! / g.lastClose - 1) <= BAR.within)) sameLast++;
  }
  gaps.sort((a, b) => a - b);
  const liquid = bands.slice(1), liquidShare = share(liquid.reduce((a, b) => a + b.have, 0), liquid.reduce((a, b) => a + b.of, 0));
  const agreeShare = share(agree, joined), nearShare = share(near, cases.length);
  const bars = { agree: agreeShare != null && agreeShare >= BAR.agree, sessions: liquidShare != null && liquidShare >= BAR.sessions, near: nearShare != null && nearShare >= BAR.nearShare };
  return {
    registerId: FAILS_ID, file: half.name, from: half.from, to: half.to, sessions: days.length,
    rows: { all: rows.length, stock: stockRows.length, stockWithPrice: share(stockRows.filter((r) => r.price != null).length, stockRows.length) },
    bands: bands.map(({ have: _h, of: _o, ...b }) => b), liquidSessionsPriced: liquidShare,
    joined, within1pct: agreeShare,
    left: { companies: cases.length, priced: share(gaps.length, cases.length), withinFiveSessions: nearShare, medianGapSessions: gaps.length ? gaps[gaps.length >> 1] : null, lastCloseItself: share(sameLast, cases.length), tickerNowAnotherName: otherName },
    bars, worthFullRead: bars.agree && bars.sessions && bars.near,
  };
}
export type TrialCounts = ReturnType<typeof trialCounts>;

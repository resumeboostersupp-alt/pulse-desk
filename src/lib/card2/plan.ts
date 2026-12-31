// card2 (register 2026-12-31-card2-lines-on-time-rule): which leagues' lines are worth a request today, and when. From the stored open
// bets alone. Pure: no clock, store or network.
import { easternDay } from "../sports-slate.ts";
import type { Asked } from "./games.ts";
import { LEAGUES, READ, type League } from "./ids.ts";

const MIN = 60_000;
export type Open = Asked & { bid: number | null; ask: number | null; seenAt: string | null };
/** One league's day: its open bets on who wins, its games, and the hour of starts that holds the most of those bets. */
export type Day = { league: League; bets: number; games: number; first: number; inGroup: number };

export function dayOf(open: readonly Open[], now: number): Day[] {
  const today = easternDay(now), by = new Map<League, Open[]>();
  for (const x of open) if (x.start != null && easternDay(x.start) === today) by.set(x.league, [...(by.get(x.league) ?? []), x]);
  const order = Object.keys(LEAGUES);
  return [...by].map(([league, xs]): Day => {
    const starts = [...new Set(xs.map((x) => x.start!))].sort((a, b) => a - b);
    let first = starts[0], most = 0;
    for (const s of starts) { const n = xs.filter((x) => x.start! >= s && x.start! < s + READ.groupMin * MIN).length; if (n > most) [first, most] = [s, n]; }
    return { league, bets: xs.length, games: new Set(xs.map((x) => x.game)).size, first, inGroup: most };
  }).sort((a, b) => b.bets - a.bets || order.indexOf(a.league) - order.indexOf(b.league));
}

export type Used = { day: number; month: number };
/** What the budget still allows: 0 as soon as the older readers of this source could go short. */
export function roomOf(used: Used, readsToday: number, now: number): { reads: number; why: string | null } {
  const d = new Date(now), left = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate() - d.getUTCDate();
  const month = READ.monthStop - READ.others * left - used.month, day = READ.dayStop - used.day, mine = READ.perDay - readsToday, reads = Math.max(0, Math.min(month, day, mine));
  return { reads, why: reads ? null : mine <= 0 ? "today's three reads are made" : month <= 0 ? "the month's allowance is kept for the older readers" : "the day's allowance is kept for the older readers" };
}

/** A price of both sides, read within the last quarter of an hour. */
export const freshPrice = (x: Pick<Open, "bid" | "ask" | "seenAt">, now: number): boolean => x.bid != null && x.ask != null && x.bid > 0 && x.ask < 1 && x.ask >= x.bid && now - Date.parse(x.seenAt ?? "") <= READ.freshMin * MIN;
const ahead = (d: Day, now: number) => (d.first - now) / MIN;

/** The leagues to read now, and why each of the day's first three is not. */
export function dueNow(open: readonly Open[], done: ReadonlySet<string>, used: Used, now: number): { read: League[]; why: Record<string, string>; days: Day[] } {
  const days = dayOf(open, now), room = roomOf(used, done.size, now), why: Record<string, string> = {}, read: League[] = [];
  for (const d of days.slice(0, READ.perDay)) {
    const min = ahead(d, now);
    if (done.has(d.league)) why[d.league] = "read today";
    else if (min > READ.toMin) why[d.league] = "its games are not close enough yet";
    else if (min < READ.fromMin) why[d.league] = "its games were too close or had begun";
    else if (!open.some((x) => x.league === d.league && x.start != null && easternDay(x.start) === easternDay(now) && x.start > now && freshPrice(x, now))) why[d.league] = "no fresh price to set beside it";
    else if (read.length >= room.reads) why[d.league] = room.why ?? "the allowance ends here";
    else read.push(d.league);
  }
  return { read, why, days };
}

/** One Kalshi side a game for the free places of the half-hourly price re-read, just before a read is due: its yes and no prices serve both teams. */
export function pricesFor(open: readonly Open[], done: ReadonlySet<string>, now: number): string[] {
  const leagues = new Set(dayOf(open, now).slice(0, READ.perDay).filter((d) => !done.has(d.league) && ahead(d, now) >= READ.fromMin && ahead(d, now) <= READ.askPricesToMin).map((d) => d.league));
  const one = new Map<string, Open>();
  for (const x of open) if (x.q.venue === "kalshi" && leagues.has(x.league) && x.start != null && x.start - now > READ.fromMin * MIN && easternDay(x.start) === easternDay(now) && (one.get(x.game)?.q.id ?? "~") > x.q.id) one.set(x.game, x);
  return [...one.values()].sort((a, b) => a.start! - b.start! || a.q.id.localeCompare(b.q.id)).slice(0, READ.mostIds).map((x) => x.q.id);
}

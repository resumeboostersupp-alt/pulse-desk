// cause2: what the minute reader is asked for, one request unit at a time. The list is drawn outside the site by
// scripts/cause2-days.mjs and sent in once (/api/jobs?cause=minutes-enroll). Names and days only. Pure.
import { nyToUtc } from "../halts.ts";
import { closeMinuteOf } from "../nyse-calendar.ts";
import { HELD_BACK } from "../rise/rises.ts";
import { RULE } from "./minute.ts";

/** What is read, in this order: the days drawn in cause1; the days picked by what could be seen at the time (three lots, one request a session); every other big move. */
export const LIST_NAMES = ["drawn", "seen", "moves"] as const;
export type ListName = (typeof LIST_NAMES)[number];
/** Stocks asked for together, SPY not counted. */
export const MOST = 40;
/** Nothing after this day is asked for: open forward records hold what comes later. */
export const LAST_DAY = "2026-12-01", FIRST_DAY = "2019-01-03";
/** The tickers are those of this day; the feed follows a renamed company back from it. */
export const NAMES_OF = "2026-12-24";
export type DayUnit = { list: ListName; from: string; to: string; part: number; symbols: string[] };

export const idOf = (u: Pick<DayUnit, "list" | "to" | "part">): string => `${LIST_NAMES.indexOf(u.list) + 1}:${u.to}:${u.part}`;
export const lineOf = (u: DayUnit): string => [u.list, u.from, u.to, u.part, u.symbols.join(",")].join(" ");
const DAY = /^\d{4}-\d{2}-\d{2}$/, NAME = /^[A-Z]{1,5}(?:\.[A-Z]{1,2})?$/;
/** Why a unit may not be asked for, or null. */
export function shut(u: Pick<DayUnit, "from" | "to">): string | null {
  if (!DAY.test(u.from) || !DAY.test(u.to) || !(u.from < u.to) || Date.parse(u.to) - Date.parse(u.from) > 7 * 86_400_000) return "not a day and the session before it";
  if (u.from <= HELD_BACK.to && u.to >= HELD_BACK.from) return "2023 and 2024 stay closed";
  return u.to > LAST_DAY ? "after the last day" : u.to < FIRST_DAY ? "before the first day" : null;
}
/** The list as sent. One line that is not right refuses the whole of it. */
export function unitsFrom(text: string): DayUnit[] {
  const seen = new Set<string>();
  return text.trim().split("\n").filter(Boolean).map((l) => {
    const [list, from, to, part, names, more] = l.split(" "), symbols = (names ?? "").split(","), u = { list: list as ListName, from, to, part: Number(part), symbols }, bad = (why: string): never => { throw new Error(`${why}: ${l.slice(0, 60)}`); };
    if (more !== undefined || !LIST_NAMES.includes(u.list) || !/^\d{1,3}$/.test(part ?? "")) return bad("not a line of the list");
    if (!symbols.length || symbols.length > MOST || new Set(symbols).size !== symbols.length || !symbols.every((s) => NAME.test(s) && s !== "SPY")) return bad("tickers");
    const why = shut(u); if (why) return bad(why);
    if (seen.has(idOf(u))) return bad("twice in the list");
    seen.add(idOf(u)); return u;
  });
}
const moment = (day: string, minute: number): string => { const t = nyToUtc(day, `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}:00`); if (!t) throw new Error(`not a day: ${day}`); return new Date(t).toISOString().replace(".000Z", "Z"); };
/** The request's window: an hour before the close of the session before, to the last minute before the day's close. */
export const windowFor = (u: Pick<DayUnit, "from" | "to">): { start: string; end: string; close: string } => ({ start: moment(u.from, (closeMinuteOf(u.from) ?? 960) - RULE.hour), end: moment(u.to, (closeMinuteOf(u.to) ?? 960) - 1), close: moment(u.from, closeMinuteOf(u.from) ?? 960) });
export const pathFor = (u: Pick<DayUnit, "from" | "to" | "symbols">, token: string | null): string => {
  const w = windowFor(u), p = new URLSearchParams({ symbols: ["SPY", ...u.symbols].join(","), timeframe: "1Min", start: w.start, end: w.end, limit: "10000", feed: "sip", adjustment: "split", asof: NAMES_OF, sort: "asc" });
  if (token) p.set("page_token", token);
  return `/v2/stocks/bars?${p}`;
};

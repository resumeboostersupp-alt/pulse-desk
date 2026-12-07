// When a winners list is worth acting on.
//
// A list is formed from one month-end's closes. The edge was scored month by
// month after that: it cleared the bar in the first month, just missed in the
// second, and was gone after. So the tested window is the calendar month that
// follows the ranking, and the next list replaces it at that month's end.
import { lastSessionOfMonth, newYorkNow } from "./nyse-calendar.ts";

export type BuyWindow = {
  /** The last day of the ranking month, YYYY-MM-DD. */
  formed: string;
  /** The ranking month's last trading session, YYYY-MM-DD: the close the list was ranked on (May 2026 ends on a Sunday, so the 29th). */
  formedClose: string;
  /** The last trading session of the month after it, YYYY-MM-DD: a month that ends on a weekend or a holiday closes on the session before. */
  closes: string;
  /** Whole days from today to the close, never below zero. */
  daysLeft: number;
  /** open: inside the tested month. last: its final day. stale: past it, so a newer list is due. early: the ranking month has not ended. */
  state: "open" | "last" | "stale" | "early";
};

/** The latest calendar month that has ended, "YYYY-MM", read in UTC. The US close on a month's last day falls before midnight UTC, so the month is complete by then. */
export function lastFullMonth(today: Date): string {
  const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1));
  return d.toISOString().slice(0, 7);
}

const lastDay = (year: number, month: number) => new Date(Date.UTC(year, month + 1, 0));
const iso = (date: Date) => date.toISOString().slice(0, 10);

/** `asOf` is the ranking month, "YYYY-MM". `today` is read as a New York date, the exchange's own. */
export function buyWindow(asOf: string, today: Date): BuyWindow | null {
  const match = /^(\d{4})-(\d{2})$/.exec(asOf);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const formed = lastDay(year, month);
  const closes = new Date(`${lastSessionOfMonth(iso(lastDay(year, month + 1)))}T00:00:00Z`);
  const day = Date.parse(`${newYorkNow(today.getTime()).day}T00:00:00Z`);
  const daysLeft = Math.max(0, Math.round((closes.getTime() - day) / 86400000));
  const state = day <= formed.getTime() ? "early" : day > closes.getTime() ? "stale" : daysLeft === 0 ? "last" : "open";
  return { formed: iso(formed), formedClose: lastSessionOfMonth(iso(formed)), closes: iso(closes), daysLeft, state };
}

const SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * The stretch a winners-list gain is measured over, for a ranking month
 * "YYYY-MM": from the close twelve months before it to the close one month
 * before it. That is eleven months, with the latest month left out on
 * purpose, so it must not be labelled as the past twelve.
 */
export function gainSpan(asOf: string): string | null {
  const match = /^(\d{4})-(\d{2})$/.exec(asOf);
  if (!match) return null;
  const index = Number(match[1]) * 12 + Number(match[2]) - 1;
  const name = (i: number) => `${SHORT[((i % 12) + 12) % 12]} ${String(Math.floor(i / 12)).slice(2)}`;
  return `End ${name(index - 12)} to end ${name(index - 1)}`;
}

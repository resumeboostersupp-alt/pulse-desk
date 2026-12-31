// card20: when a bet ends, in words and in New York time: "tonight at 9:30 PM ET", never only a number of hours. The days are counted
// on New York's calendar, so midnight and the two clock changes give the right word. Pure: the clock is handed in.
import { NY, nyDay } from "../card1/ids.ts";

const DAY = 86400_000;
const dayNumber = (day: string) => Date.parse(`${day}T00:00:00Z`) / DAY;
const nyParts = (t: number) => {
  const [h, m, half] = new Date(t).toLocaleTimeString("en-US", { timeZone: NY, hour: "numeric", minute: "2-digit" }).split(/[:\s]/);
  return { h: Number(h), m: String(m), pm: half === "PM" };
};
/** "9:30 PM", "5 PM", "noon", "midnight". */
export function hourWords(t: number): string {
  const { h, m, pm } = nyParts(t);
  if (h === 12 && m === "00") return pm ? "noon" : "midnight";
  return `${h}${m === "00" ? "" : `:${m}`} ${pm ? "PM" : "AM"}`;
}
/** Midnight belongs to the day it ends: 12 AM on Saturday is Friday at midnight. */
const dayOf = (t: number) => nyDay(hourWords(t) === "midnight" ? t - 60_000 : t);
const named = (day: string, o: Intl.DateTimeFormatOptions) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", ...o });

/** "tonight at about 9:30 PM ET", "tomorrow (Friday) at 5 PM ET", "on February 14 at noon ET". `about`: the end is a rough one. */
export function endWords(t: number, now: number, about = false): string {
  if (t - now < 10 * 60_000) return "in the next few minutes";
  const day = dayOf(t), today = nyDay(now), apart = dayNumber(day) - dayNumber(today), { h, pm } = nyParts(t), hour = hourWords(t);
  const late = hour === "midnight" || (pm && h !== 12 && h >= 6);
  const on = apart <= 0 ? (late ? "tonight" : "today") : apart === 1 ? `tomorrow (${named(day, { weekday: "long" })})` : apart < 7 ? `on ${named(day, { weekday: "long" })}` : `on ${named(day, { month: "long", day: "numeric", ...(day.slice(0, 4) === today.slice(0, 4) ? {} : { year: "numeric" }) })}`;
  return `${on} at ${about ? "about " : ""}${hour} ET`;
}
const some = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
/** How long that is from now, to stand beside the hour. */
export function awayWords(t: number, now: number): string {
  const min = (t - now) / 60_000;
  return min < 90 ? `in about ${Math.max(10, Math.round(min / 10) * 10)} minutes` : min < 48 * 60 ? `in about ${some(Math.round(min / 60), "hour")}` : `in about ${some(Math.round(min / 1440), "day")}`;
}
export const upper = (s: string) => s.slice(0, 1).toUpperCase() + s.slice(1);

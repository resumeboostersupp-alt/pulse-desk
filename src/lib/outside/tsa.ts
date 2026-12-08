// TSA checkpoint travel numbers (tsa.gov/travel/passenger-volumes, an HTML table, no key): for a question on how
// many people US airport checkpoints screen in one day or one week, the latest days published, the same weekdays a
// year earlier, and, for a week, the running total so far. TSA posts the numbers on weekday mornings (later in
// holiday weeks), one day behind.
//
// Context only, with one exception: when every day the question covers is already published, the explicit dates
// come from the question itself, the close is more than six hours away and the figure is clear of the outcome's
// boundary by at least half a percent, the answer is in effect known, and a chance of 99 in 100 is set for where it
// falls (1 in 100 kept for a late correction or a misread rule). A partly published week never gets a chance.

import { politeFetch } from "../polite-fetch.ts";
import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";
import { parseLevel, type Level } from "./cboe.ts";
import { addDays, datesIn, dayText, nyDay } from "./treasury-yields.ts";

export type Day = { date: string; count: number };
export type Period = { start: string; end: string; explicit: boolean };
export type TsaMatch = { kind: "day" | "week"; measure: "total" | "average" | null; period: Period | null };

const NOT_COUNTS = /\b(pre-?check|wait times?|lines?|strike|shutdown|layoffs?|officers?|agents?|administrator|nominee|confiscat\w*|firearms?|guns?|lawsuit|privati[sz]\w*|funding|budget|staff\w*|real id|id requirement|liquids?|shoes?|facial|biometric|clear\b|global entry|no-fly|ban|fees?)\b/i;

/** Whether a question is about TSA checkpoint counts, and for which period; null when not plainly so. */
export function matchTsa(q: OutsideQuestion, now: number): TsaMatch | null {
  const title = q.title ?? "";
  const rules = q.rules ?? "";
  if (!/\btsa\b/i.test(title)) return null;
  if (!/\b(check[- ]?ins?|passengers?|travell?ers?|screen(ed|s|ings?)?|throughput|numbers|volumes?|people|flyers?)\b/i.test(title)) return null;
  if (NOT_COUNTS.test(title)) return null;
  // Deadline, record and "any day" questions ("a record by Dec 31", "3 million on a single day in 2026") count
  // whenever it happens: not one day's or one week's figure.
  if (/\b(record|by|before|any day|single day|one day|ever|busiest|highest|lowest|most|least|in 20\d\d|this year|year)\b/i.test(title)) return null;
  const text = `${title} ${rules}`;
  const average = /\baverage\b|\bavg\b|\bper day\b|\bdaily average\b/i.test(text);
  const total = /\btotal\b|\bcombined\b|\bsum\b/i.test(text);
  const measure = average === total ? null : average ? "average" : "total";
  const anchor = q.closesAt ? Date.parse(q.closesAt) : now;
  const weekWords = /\bweek(ly)?\b|\b7[- ]day\b|\bseven days\b/i.test(title);
  const period = periodOf(q, weekWords, Number.isFinite(anchor) ? anchor : now);
  // A span of several days ("Nov 23 - Nov 29") is a week question even without the word.
  const week = weekWords || (period != null && period.end > period.start);
  return { kind: week ? "week" : "day", measure: week ? measure : "total", period };
}

/**
 * The days a question covers. An explicit "from <date> to/through <date>" (or "<date> - <date>") in the title or
 * rules gives an exact span. A one-day question takes the title's one date. "Week of <date>" or "week ending
 * <date>" gives an assumed Monday-to-Sunday week, marked not explicit, which never earns a chance.
 */
export function periodOf(q: OutsideQuestion, week: boolean, anchor: number): Period | null {
  const MONTH = String.raw`(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s+\d{4})?|\d{1,2}\/\d{1,2}\/\d{4}`;
  const span = new RegExp(`(?:from\\s+|between\\s+)?(?:\\w+day,?\\s+)?(${MONTH})\\s*(?:-|–|to|through|and|until)\\s*(?:\\w+day,?\\s+)?(${MONTH})`, "i");
  const titleDates = [...new Set(datesIn(q.title ?? "", anchor))];
  // A one-day title ("TSA screen on Dec 6?") keeps its day: a span in the rules may be the publication window.
  const texts = !week && titleDates.length === 1 ? [q.title ?? ""] : [q.title ?? "", q.rules ?? ""];
  for (const text of texts) {
    const m = span.exec(text);
    if (!m) continue;
    const a = datesIn(m[1], anchor)[0];
    // A second date with no month ("Dec 1 - 7") is not read; both ends must be full dates.
    const b = datesIn(m[2], anchor)[0];
    if (a && b && b >= a && (Date.parse(b) - Date.parse(a)) / 86400000 <= 7) return { start: a, end: b, explicit: true };
  }
  if (!week) return titleDates.length === 1 ? { start: titleDates[0], end: titleDates[0], explicit: true } : null;
  const of = /\bweek of\b/i.test(q.title ?? "");
  const ending = /\bweek ending\b/i.test(q.title ?? "");
  if (titleDates.length === 1 && (of || ending)) {
    const d = titleDates[0];
    const wd = new Date(`${d}T00:00:00Z`).getUTCDay();
    const monday = addDays(d, ending ? -6 : -((wd + 6) % 7));
    return { start: monday, end: addDays(monday, 6), explicit: false };
  }
  return null;
}

/** The (date, count) rows of a TSA passenger-volumes page, any order in, oldest first out. */
export function parseTsaHtml(html: string): Day[] {
  if (typeof html !== "string") return [];
  const out = new Map<string, number>();
  const re = /<tr[^>]*>\s*<td[^>]*>\s*(\d{1,2})\/(\d{1,2})\/(\d{4})\s*<\/td>\s*<td[^>]*>\s*([\d,]+)\s*<\/td>/g;
  for (const m of html.matchAll(re)) {
    const n = Number(m[4].replace(/,/g, ""));
    if (Number.isFinite(n) && n > 10000 && n < 10000000) out.set(`${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`, n);
  }
  return [...out.entries()].map(([date, count]) => ({ date, count })).sort((a, b) => (a.date < b.date ? -1 : 1));
}

/** "2.73 million". */
export function millions(n: number): string {
  return `${(n / 1e6).toFixed(n >= 1e7 ? 1 : 2)} million`;
}

function signed(p: number): string {
  if (Math.abs(p) < 0.0005) return "0.0%";
  return `${p >= 0 ? "+" : "−"}${Math.abs(p * 100).toFixed(1)}%`;
}

function weekday(day: string): string {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });
}

/** Level of an outcome label for a count, reading "million(s)" and "M" as millions. */
export function countLevel(label: string, title: string): Level | null {
  const fix = (s: string) => (s ?? "").replace(/(\d)\s*(?:million|mil)\b/gi, "$1m").replace(/(\d)\s*(?:thousand)\b/gi, "$1k");
  const raw = /^\s*yes\s*$/i.test(label ?? "") ? title : label;
  return parseLevel(fix(raw), fix(title));
}

/** Whether a count falls in a level, and how far it is from the nearest boundary, as a share of the count. */
export function levelFit(x: number, level: Level): { inside: boolean; margin: number } {
  const ends = level.kind === "above" ? [level.lo] : level.kind === "below" ? [level.hi] : [level.lo, level.hi];
  const inside = level.kind === "above" ? x >= level.lo : level.kind === "below" ? x < level.hi : x >= level.lo && x <= level.hi;
  return { inside, margin: Math.min(...ends.map((e) => Math.abs(x - e))) / x };
}

export const MIN_HOURS = 6;
export const MIN_MARGIN = 0.005;

export function buildTsaRead(args: { question: OutsideQuestion; match: TsaMatch; days: Day[]; now: number }): OutsideRead | null {
  const { question, match, days, now } = args;
  if (days.length < 7) return null;
  const by = new Map(days.map((d) => [d.date, d.count]));
  const last = days[days.length - 1];
  const yearAgo = (d: string) => by.get(addDays(d, -364));
  const recent = days.slice(-3).reverse().map((d) => {
    const ly = yearAgo(d.date);
    return `${weekday(d.date)}: ${millions(d.count)}${ly ? ` (${signed(d.count / ly - 1)} on the same weekday last year)` : ""}`;
  });
  const read: OutsideRead = {
    id: "tsa-checkpoint",
    source: "TSA (checkpoint travel numbers)",
    url: "https://www.tsa.gov/travel/passenger-volumes",
    label: "People screened at US airport checkpoints",
    value: `${millions(last.count)} on ${weekday(last.date)}`,
    detail: `Latest days: ${recent.join("; ")}. TSA posts each day's count the next weekday morning, later in holiday weeks, so the newest day is usually yesterday or older.`,
    asOf: `${last.date}T23:59:00.000Z`,
  };
  const period = match.period;
  if (!period) return read;
  const span: string[] = [];
  for (let d = period.start; d <= period.end; d = addDays(d, 1)) span.push(d);
  const have = span.filter((d) => by.has(d));
  const total = have.reduce((s, d) => s + by.get(d)!, 0);
  const lyDays = span.map((d) => yearAgo(d)).filter((x): x is number => x != null);
  const lyTotal = lyDays.length === span.length ? lyDays.reduce((s, n) => s + n, 0) : null;
  const complete = have.length === span.length;
  let figure: number | null = null;
  if (match.kind === "week") {
    const sameDaysLy = have.map((d) => yearAgo(d)).filter((x): x is number => x != null);
    const sameLy = sameDaysLy.length === have.length && have.length ? sameDaysLy.reduce((s, n) => s + n, 0) : null;
    read.label = `TSA count for ${dayText(period.start)} to ${dayText(period.end)}${period.explicit ? "" : " (assumed Monday to Sunday)"}`;
    read.value = `${millions(total)} over ${have.length} of ${span.length} days${complete ? ` (average ${millions(total / span.length)} a day)` : ""}`;
    read.detail = `${have.length ? `So far ${millions(total)} people over ${have.length} published day${have.length === 1 ? "" : "s"}${sameLy ? `, ${signed(total / sameLy - 1)} on the same weekdays last year` : ""}.` : "No day of this week is published yet."} ${lyTotal ? `The same week last year totalled ${millions(lyTotal)} (average ${millions(lyTotal / span.length)} a day). ` : ""}${read.detail}`;
    if (complete) figure = match.measure === "average" ? total / span.length : match.measure === "total" ? total : null;
  } else {
    const d = period.start;
    if (by.has(d)) {
      const ly = yearAgo(d);
      read.label = `TSA count for ${weekday(d)}`;
      read.value = millions(by.get(d)!);
      read.detail = `TSA screened ${millions(by.get(d)!)} people on ${dayText(d)}${ly ? `, ${signed(by.get(d)! / ly - 1)} on the same weekday last year` : ""}. ${read.detail}`;
      figure = by.get(d)!;
    } else {
      const ly = yearAgo(d);
      if (ly) read.detail += ` On the same weekday last year (${dayText(addDays(d, -364))}) it was ${millions(ly)}.`;
    }
  }
  // A complete week whose wording names neither a total nor an average has its figure read from the outcome's size
  // below; anything else without a figure has nothing published to compare.
  if (!complete || (figure == null && !(match.kind === "week" && match.measure == null))) {
    read.detail += " No chance is given until every day the question covers is published.";
    return read;
  }
  const lead = question.outcomes[0];
  const level = lead ? countLevel(lead.label, question.title) : null;
  const closesAt = question.closesAt ? Date.parse(question.closesAt) : NaN;
  if (!lead || !level || !period.explicit || !Number.isFinite(closesAt) || closesAt - now < MIN_HOURS * 3600000) return read;
  // Average or total, read from the outcome's size when the wording does not say: a level of a few million is a
  // daily figure, one of ten million or more is a week's total. Anything else is not read.
  const ends = level.kind === "above" ? [level.lo] : level.kind === "below" ? [level.hi] : [level.lo, level.hi];
  const looksDaily = ends.every((e) => e >= 5e5 && e <= 6e6);
  const looksWeekly = ends.every((e) => e >= 7e6 && e <= 4e7);
  if (match.kind === "week" && match.measure == null) figure = looksDaily ? total / span.length : looksWeekly ? total : null;
  if (figure == null) return read;
  // The outcome's size must agree with the figure it is compared with.
  const dailyScale = match.kind === "day" || match.measure === "average" || (match.measure == null && looksDaily);
  if (dailyScale ? !looksDaily : !looksWeekly) return read;
  const fit = levelFit(figure, level);
  if (fit.margin < MIN_MARGIN) {
    read.detail += " The published figure sits within half a percent of the outcome's boundary, so no chance is given.";
    return read;
  }
  read.chance = fit.inside ? 0.99 : 0.01;
  read.chanceFor = lead.label;
  read.method = `Every day this question covers is already published by TSA, and the ${match.kind === "week" ? (figure === total ? "week's total" : "week's daily average") : "day's count"} of ${millions(figure)} is ${fit.inside ? "inside" : "outside"} this outcome's range by more than half a percent; 1 in 100 is kept for a late correction or a misread rule.`;
  return read;
}

async function getText(url: string): Promise<string | null> {
  try {
    const res = await politeFetch(url, { headers: { "User-Agent": "PulseDesk/1.0", Accept: "text/html" }, signal: AbortSignal.timeout(8000) });
    if (res.status !== 200) return null;
    return await res.text();
  } catch {
    return null;
  }
}

/** Last year's page is finished: kept 24 hours per year (apiaudit 2026-12-08) instead of read with every question. */
const pastPages = new Map<number, { at: number; text: string }>();
async function lastYearPage(year: number, now: number): Promise<string | null> {
  const kept = pastPages.get(year);
  if (kept && now - kept.at < 24 * 3600_000) return kept.text;
  const text = await getText(`https://www.tsa.gov/travel/passenger-volumes/${year}`);
  if (text && parseTsaHtml(text).length) pastPages.set(year, { at: now, text });
  return text;
}

/** This year's page and last year's page. Two requests (one when last year's was read in the last day). Never throws. */
export async function fetchTsa(now: number): Promise<Day[]> {
  try {
    const year = Number(nyDay(now).slice(0, 4));
    const [cur, prev] = await Promise.all([getText("https://www.tsa.gov/travel/passenger-volumes"), lastYearPage(year - 1, now)]);
    const all = [...parseTsaHtml(cur ?? ""), ...parseTsaHtml(prev ?? "")];
    const by = new Map(all.map((d) => [d.date, d.count]));
    return [...by.entries()].map(([date, count]) => ({ date, count })).sort((a, b) => (a.date < b.date ? -1 : 1));
  } catch {
    return [];
  }
}

export const readTsa: OutsideReader = async (question, now) => {
  try {
    const match = matchTsa(question, now);
    if (!match) return [];
    const days = await fetchTsa(now);
    if (days.length < 7) return [];
    const last = days[days.length - 1].date;
    if ((Date.parse(`${nyDay(now)}T00:00:00Z`) - Date.parse(`${last}T00:00:00Z`)) / 86400000 > 7) return [];
    const read = buildTsaRead({ question, match, days, now });
    return read ? [read] : [];
  } catch {
    return [];
  }
};

export default readTsa;

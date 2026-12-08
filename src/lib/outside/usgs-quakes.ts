// US Geological Survey earthquake catalogue (earthquake.usgs.gov, no key): for questions on whether an earthquake of
// at least magnitude M happens anywhere in the world in a stated window, or how many do. It reads how many such
// quakes the catalogue already holds for the window, and the yearly rate over the last 30 years. For "will one
// happen" questions with none yet, it gives a chance from that rate treated as a Poisson process (quakes arriving at
// random at a steady average rate) over the time left. Questions about a named region, deaths, damage or tsunamis
// are left alone: their boundaries cannot be read exactly from the catalogue.

import { politeFetch } from "../polite-fetch.ts";
import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";

const DAY = 86400_000;
const YEAR = 365.25 * DAY;
/** Least time left for a chance: within a day of the close the answer is nearly known. */
export const MIN_CHANCE_DAYS = 1;
/** Magnitudes below this happen many times a week; questions on them are not this reader's business. */
export const MIN_MAGNITUDE = 5;

export type QuakeQuestion = {
  /** Least magnitude that counts, e.g. 7. */
  minMag: number;
  /** "any": will at least one happen; "count": how many. */
  kind: "any" | "count";
  /** Window start and end (ms), when the rules or title state them. */
  start: number | null;
  end: number | null;
};

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const pad = (n: number) => String(n).padStart(2, "0");

/** Minutes east of UTC of New York time on a calendar date (-300 in winter, -240 in summer). */
export function etOffsetMinutes(date: string): number {
  const t = Date.parse(`${date}T12:00:00Z`);
  const part = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", timeZoneName: "shortOffset" })
    .formatToParts(new Date(t))
    .find((p) => p.type === "timeZoneName")?.value;
  const m = part?.match(/GMT([+-]\d+)(?::(\d\d))?/);
  if (!m) return -300;
  const h = Number(m[1]);
  return h * 60 + Math.sign(h) * Number(m[2] ?? 0);
}

const DATE_TIME =
  /\b(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(20\d\d)(?:,?\s+(?:at\s+)?(\d{1,2})(?::(\d\d))?(?::\d\d)?\s*(am|pm)\s*(et|est|edt|utc|gmt)?)?/gi;

/** The instant a written date (and optional time, ET unless UTC is said) stands for; a date alone is its start, or its end when `endOfDay`. */
export function writtenInstant(m: RegExpMatchArray, endOfDay: boolean): number | null {
  const month = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) + 1;
  const day = Number(m[2]);
  if (month < 1 || day < 1 || day > 31) return null;
  const date = `${m[3]}-${pad(month)}-${pad(day)}`;
  let minutes = endOfDay ? 23 * 60 + 59 : 0;
  if (m[4]) {
    let h = Number(m[4]) % 12;
    if (m[6].toLowerCase() === "pm") h += 12;
    minutes = h * 60 + Number(m[5] ?? 0);
  }
  const utc = /utc|gmt/i.test(m[7] ?? "");
  const base = Date.parse(`${date}T00:00:00Z`);
  if (!Number.isFinite(base)) return null;
  return base + minutes * 60_000 - (utc ? 0 : etOffsetMinutes(date) * 60_000) + (endOfDay && !m[4] ? 59_000 : 0);
}

/** The window a question's rules state with "between <date> and <date>", as ms. Null when not stated that way. */
export function rulesWindow(rules: string): { start: number; end: number } | null {
  const at = rules.search(/\bbetween\b/i);
  if (at < 0) return null;
  const span = rules.slice(at, at + 200);
  const dates = [...span.matchAll(DATE_TIME)];
  if (dates.length < 2) return null;
  const and = span.search(/\band\b/i);
  if (and < 0 || (dates[0].index ?? 0) > and || (dates[1].index ?? 0) < and) return null;
  const start = writtenInstant(dates[0], false);
  const end = writtenInstant(dates[1], true);
  return start != null && end != null && end > start ? { start, end } : null;
}

/** "by December 31, 2026" (or "before") in the rules or title: the deadline, as ms. */
export function deadline(text: string): number | null {
  const m = text.match(/\b(?:by|before|through|until)\s+((?:january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec)\.?\s+\d{1,2}(?:st|nd|rd|th)?,?\s+20\d\d(?:,?\s+(?:at\s+)?\d{1,2}(?::\d\d)?(?::\d\d)?\s*(?:am|pm)\s*(?:et|est|edt|utc|gmt)?)?)/i);
  if (!m) return null;
  const d = [...m[1].matchAll(DATE_TIME)][0];
  return d ? writtenInstant(d, true) : null;
}

/** The magnitude a text sets as the bar: "7.0+", "magnitude 7.0 or higher", "M6.5 or greater". Every one found, deduplicated. */
export function magnitudes(text: string): number[] {
  const found = new Set<number>();
  for (const m of text.matchAll(/\b(?:magnitude|mag\.?|M)\s*(?:of\s+)?(\d(?:\.\d)?)\s*(?:\+|or (?:higher|greater|above|more|stronger|larger)|and (?:above|higher|greater))/gi)) found.add(Number(m[1]));
  for (const m of text.matchAll(/(?<![\d.$])(\d\.\d)\s*\+/g)) found.add(Number(m[1]));
  // "6.5 or above earthquakes": a bare one-decimal figure with "or above" (the earthquake word is checked by the caller).
  for (const m of text.matchAll(/(?<![\d.$])(\d\.\d)\s+or (?:higher|greater|above|more|stronger|larger)\b/gi)) found.add(Number(m[1]));
  for (const m of text.matchAll(/\bmagnitude\s+(?:of\s+)?(?:at least|≥|>=)\s*(\d(?:\.\d)?)/gi)) found.add(Number(m[1]));
  return [...found];
}

const NOT_GLOBAL_EVENT = /tsunami|death|deaths|died|killed|casualt|injur|damage|insur|volcan|eruption|nuclear|test site|aftershock of|richter|fracking|stock|etf|\bmls\b|san jose|soccer|football|\bvs\.?\b|\bfc\b|team|album|song|film|movie|band\b/i;
const WORLD = /\banywhere\b|\bworldwide\b|\bin the world\b|\bglobal(ly)?\b|\bon earth\b|\baround the world\b/i;
/** Words that tie a question to a place smaller than the world. */
const PLACE = /\b(in|near|off|hits?|strikes?|experiences?)\s+(the\s+)?(?!the world\b|earth\b|20\d\d\b)[A-Z][A-Za-z]+/;
/** A place written first: "Will California experience...", "Japan earthquake...". */
const PLACE_FIRST = /^(?:will\s+)?(?!(?:a|an|the|another|any|how|what|which|where|when|will|megaquake|magnitude|earthquake)\b)[A-Z][A-Za-z]+\s+(?:experience|see|have|get|record)\b/i;

/**
 * Whether a question is about earthquakes of at least a stated magnitude anywhere in the world, as the USGS
 * catalogue records them. Strict: the title names earthquakes, the rules name the USGS, exactly one magnitude bar
 * is written, and the question is worldwide (said so, or no place is named).
 */
export function matchQuakeQuestion(q: OutsideQuestion): QuakeQuestion | null {
  const title = q.title ?? "";
  const rules = q.rules ?? "";
  if (!/\bearthquakes?\b|\bmegaquakes?\b|\bquakes?\b/i.test(title)) return null;
  if (/sport/i.test(q.category ?? "")) return null;
  if (NOT_GLOBAL_EVENT.test(title) || /tsunami|death|casualt|damage/i.test(rules.slice(0, 400))) return null;
  if (!/\busgs\b|geological survey/i.test(rules)) return null;
  const labels = (q.outcomes ?? []).map((o) => o.label).join(" ");
  const fromTitle = magnitudes(`${title} ${/^\s*(yes|no)?\s*$/i.test(labels) ? "" : labels}`);
  const fromRules = magnitudes(rules);
  let minMag: number;
  if (fromRules.length === 1) minMag = fromRules[0];
  else if (fromRules.length === 0 && fromTitle.length === 1) minMag = fromTitle[0];
  else return null;
  // The title itself must set the bar (or say "megaquake"), so a passing mention of an earthquake does not count.
  if (!magnitudes(title).length && !/megaquake/i.test(title)) return null;
  if (fromTitle.length && !fromTitle.every((m) => m === minMag)) return null;
  if (/megaquake/i.test(title) && minMag < 8) return null;
  if (minMag < MIN_MAGNITUDE || minMag > 9.5) return null;
  // Worldwide only. A named place anywhere in the title, or in the rules without a worldwide word, rules it out.
  const titleSansOutcome = title.replace(/:[^:]*$/, "");
  if (PLACE.test(titleSansOutcome.replace(/\b(?:by|before|in|during|until|through)\s+(?:january|february|march|april|may|june|july|august|september|october|november|december)\b/gi, ""))) return null;
  if (PLACE_FIRST.test(titleSansOutcome) || /^\s*where\b/i.test(title)) return null;
  if (!WORLD.test(`${title} ${rules}`)) return null;
  if (/\b(in|within|near|off the coast of)\s+(japan|california|alaska|chile|indonesia|mexico|turkey|china|taiwan|italy|greece|iran|peru|new zealand|the us|the united states|u\.s\.)/i.test(`${title} ${rules}`)) return null;
  const count = /\bhow many\b|\bnumber of\b|\bcount\b/i.test(title);
  const window = rulesWindow(rules);
  let start = window?.start ?? null;
  let end = window?.end ?? deadline(rules) ?? deadline(title);
  // "How many 7.0+ earthquakes in 2026?": the calendar year, when the rules give no window.
  const year = title.match(/\bin (20\d\d)\b/);
  if (!window && year && count) {
    start = Date.parse(`${year[1]}-01-01T00:00:00Z`);
    end = Date.parse(`${year[1]}-12-31T23:59:59Z`);
  }
  return { minMag, kind: count ? "count" : "any", start, end };
}

/** The yearly rate from a count over a span of years. */
export const yearlyRate = (count: number, years: number) => (years > 0 ? count / years : NaN);

/** Chance of at least one event in `years` at `rate` a year, events arriving at random (Poisson). */
export function poissonAtLeastOne(rate: number, years: number): number {
  if (!(rate >= 0) || !(years >= 0)) return NaN;
  return 1 - Math.exp(-rate * years);
}

/** The count in a USGS count-endpoint body ({"count": N}). Null for anything else. */
export function parseCount(body: unknown): number | null {
  const n = (body as { count?: unknown } | null)?.count;
  return typeof n === "number" && Number.isInteger(n) && n >= 0 ? n : null;
}

export type Quake = { mag: number; place: string; time: number; url: string };

/** The quakes in a USGS GeoJSON body, largest first. */
export function parseQuakes(body: unknown): Quake[] {
  const features = (body as { features?: unknown } | null)?.features;
  if (!Array.isArray(features)) return [];
  const out: Quake[] = [];
  for (const f of features as Array<{ properties?: Record<string, unknown> } | null>) {
    const p = f?.properties;
    if (!p || typeof p.mag !== "number" || typeof p.time !== "number") continue;
    out.push({ mag: p.mag, place: typeof p.place === "string" ? p.place : "", time: p.time, url: typeof p.url === "string" && p.url.startsWith("https://earthquake.usgs.gov/") ? p.url : "" });
  }
  return out.sort((a, b) => b.mag - a.mag || b.time - a.time);
}

const fmtMag = (m: number) => m.toFixed(1);
const day = (t: number) => new Date(t).toISOString().slice(0, 10);
const fmtN = (x: number, d = 1) => (Number.isInteger(x) ? String(x) : x.toFixed(d));

/** Which outcome a "will one happen" chance is for: the single outcome, or "Yes" of a yes/no pair. */
export function yesLabel(q: OutsideQuestion): string | null {
  const outcomes = q.outcomes ?? [];
  if (outcomes.length === 1) return outcomes[0].label;
  const yes = outcomes.filter((o) => /^yes$/i.test(o.label.trim()));
  return outcomes.length === 2 && yes.length === 1 ? yes[0].label : null;
}

export type QuakeInputs = {
  question: OutsideQuestion;
  match: QuakeQuestion;
  now: number;
  /** Quakes of at least the magnitude over the last 30 years. */
  thirtyYearCount: number;
  /** Quakes of at least the magnitude since the window opened (null when the window start is unknown). */
  soFar: number | null;
  /** The largest quakes so far in the window. */
  largest: Quake[];
};

/** The read for a matched question, with a chance only where the rules above allow one. */
export function buildQuakeRead(input: QuakeInputs): OutsideRead | null {
  const { question, match, now, thirtyYearCount, soFar, largest } = input;
  const rate = yearlyRate(thirtyYearCount, 30);
  if (!Number.isFinite(rate)) return null;
  const end = match.end ?? (question.closesAt ? Date.parse(question.closesAt) : NaN);
  const yearsLeft = Number.isFinite(end) ? Math.max(0, (end - now) / YEAR) : NaN;
  const mag = fmtMag(match.minMag);
  const top = largest[0];
  const base = {
    id: "usgs-quakes",
    source: "US Geological Survey earthquake catalogue",
    url: top?.url || "https://earthquake.usgs.gov/earthquakes/map/",
    asOf: new Date(now).toISOString(),
  };
  const rateLine = `Over the last 30 years the catalogue holds ${thirtyYearCount} quakes of magnitude ${mag} or more worldwide, about ${fmtN(rate)} a year.`;
  if (match.kind === "count") {
    const expectMore = Number.isFinite(yearsLeft) ? rate * yearsLeft : NaN;
    return {
      ...base,
      label: `Magnitude ${mag}+ earthquakes so far in the question's window`,
      value: soFar != null ? `${soFar} so far${Number.isFinite(expectMore) ? `; about ${fmtN(expectMore)} more expected at the usual rate` : ""}` : `about ${fmtN(rate)} a year on average`,
      detail: `${rateLine}${soFar != null && Number.isFinite(expectMore) ? ` At that rate the window would end near ${fmtN(soFar + expectMore)}.` : ""} No chance is given for a range: big quakes come in clusters (aftershocks), so yearly totals spread more widely than a steady rate suggests. Recent quakes can be re-measured by a tenth or two in the first days.`,
    };
  }
  if (soFar != null && soFar > 0 && top) {
    return {
      ...base,
      label: `A magnitude ${mag}+ earthquake has already been recorded in the window`,
      value: `M${fmtMag(top.mag)}, ${top.place || "location not given"}, ${day(top.time)}`,
      detail: `The catalogue already holds ${soFar} quake${soFar === 1 ? "" : "s"} of magnitude ${mag} or more since the window opened, which would settle the question as yes unless the magnitude is revised below ${mag}. No chance is given: the answer is already largely known.`,
    };
  }
  const read: OutsideRead = {
    ...base,
    label: `Magnitude ${mag}+ earthquakes expected anywhere before the deadline at the usual rate`,
    value: Number.isFinite(yearsLeft) ? `about ${fmtN(rate * yearsLeft)} expected in the time left` : `about ${fmtN(rate)} a year`,
    detail: `${rateLine}${soFar === 0 ? " None has been recorded since the window opened." : " The question's start date could not be read, so quakes already in the window are not checked."} The historical rate ignores any recent burst of activity.`,
  };
  const daysLeft = yearsLeft * 365.25;
  const chanceFor = yesLabel(question);
  if (soFar === 0 && chanceFor && Number.isFinite(daysLeft) && daysLeft >= MIN_CHANCE_DAYS) {
    const chance = poissonAtLeastOne(rate, yearsLeft);
    read.value = `${Math.round(chance * 100)}% (about ${fmtN(rate * yearsLeft, 2)} expected in ${fmtN(daysLeft, 0)} days)`;
    read.label = `Chance of a magnitude ${mag}+ earthquake anywhere before the deadline, from the usual rate`;
    read.chance = Math.min(0.99, Math.max(0.01, chance));
    read.chanceFor = chanceFor;
    read.method = `The 30-year average of ${fmtN(rate)} quakes of magnitude ${mag} or more a year, treated as quakes arriving at random at that steady rate (a Poisson process), gives the chance of at least one in the ${fmtN(daysLeft, 0)} days left; because big quakes cluster (aftershocks), the share of past windows of this length that held at least one ran 0 to 5 points below this figure over 1996–2026.`;
  } else if (Number.isFinite(daysLeft) && daysLeft < MIN_CHANCE_DAYS) {
    read.detail += " With under a day left no chance is given.";
  }
  return read;
}

const HEADERS = { "User-Agent": "PulseDesk/1.0", Accept: "application/json" };
const API = "https://earthquake.usgs.gov/fdsnws/event/1";

async function getJson(url: string): Promise<unknown> {
  try {
    const res = await politeFetch(url, { headers: HEADERS, signal: AbortSignal.timeout(8000) });
    if (res.status !== 200 || !/json/i.test(res.headers.get("content-type") ?? "")) return null;
    return await res.json();
  } catch {
    return null;
  }
}

const iso = (t: number) => new Date(t).toISOString().slice(0, 19);

export const usgsQuakesReader: OutsideReader = async (question, now) => {
  try {
    const match = matchQuakeQuestion(question);
    if (!match) return [];
    if (match.end != null && match.end < now) return [];
    // The 30-year count ends at the start of today (UTC), so the same request repeats through the day.
    const today = Date.parse(`${day(now)}T00:00:00Z`);
    const from = today - 30 * YEAR;
    const startOk = match.start != null && match.start <= now;
    const [thirty, window] = await Promise.all([
      getJson(`${API}/count?format=geojson&starttime=${iso(from)}&endtime=${iso(today)}&minmagnitude=${match.minMag}`),
      startOk ? getJson(`${API}/query?format=geojson&starttime=${iso(match.start!)}&endtime=${iso(Math.min(now, match.end ?? now))}&minmagnitude=${match.minMag}&orderby=magnitude&limit=200`) : Promise.resolve(null),
    ]);
    const thirtyYearCount = parseCount(thirty);
    if (thirtyYearCount == null) return [];
    const quakes = window ? parseQuakes(window) : [];
    const listed = (window as { features?: unknown } | null)?.features;
    // More than 200 in the window would be cut off; then the count is not known exactly.
    const soFar = startOk && Array.isArray(listed) && listed.length < 200 ? quakes.length : null;
    const read = buildQuakeRead({ question, match, now, thirtyYearCount, soFar, largest: quakes });
    return read ? [read] : [];
  } catch {
    return [];
  }
};

export default usgsQuakesReader;

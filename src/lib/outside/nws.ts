// National Weather Service (api.weather.gov): the forecast high or low for the station a temperature question
// settles on, and the station's daily climate report, the document those questions are settled from.
// Context only: the forecast is one figure, not a chance, so no chance is set here.
//
// The station table, the temperature-question matcher and the range parser are exported for the
// weather-models reader, which reads the same questions.
import { politeFetch } from "../polite-fetch.ts";
import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";

export type TempKind = "high" | "low";

export type Station = {
  /** ICAO code, e.g. "KNYC". */
  id: string;
  /** Which city in a question's title this station serves. */
  city: string;
  /** The station's name as a reader would know it. */
  name: string;
  lat: number;
  lon: number;
  /** The location code of its daily climate report (product CLI). */
  cli: string;
  tz: string;
  /** Words in a question's rules that name this station. */
  named: RegExp;
};

// Coordinates for Central Park, O'Hare, Miami, Austin and Los Angeles are the ones src/lib/weather.functions.ts
// uses. Midway, LaGuardia, Denver and Philadelphia are the airports' published positions.
export const STATIONS: Station[] = [
  { id: "KNYC", city: "nyc", name: "Central Park, New York", lat: 40.78, lon: -73.97, cli: "NYC", tz: "America/New_York", named: /central park|\bKNYC\b/i },
  { id: "KLGA", city: "nyc", name: "LaGuardia Airport, New York", lat: 40.78, lon: -73.88, cli: "LGA", tz: "America/New_York", named: /la ?guardia|\bKLGA\b/i },
  { id: "KMDW", city: "chicago", name: "Chicago Midway Airport", lat: 41.79, lon: -87.75, cli: "MDW", tz: "America/Chicago", named: /midway|\bKMDW\b/i },
  { id: "KORD", city: "chicago", name: "Chicago O'Hare Airport", lat: 41.98, lon: -87.9, cli: "ORD", tz: "America/Chicago", named: /o['’]?hare|\bKORD\b/i },
  { id: "KMIA", city: "miami", name: "Miami International Airport", lat: 25.8, lon: -80.29, cli: "MIA", tz: "America/New_York", named: /miami international|\bKMIA\b/i },
  { id: "KAUS", city: "austin", name: "Austin-Bergstrom Airport", lat: 30.19, lon: -97.67, cli: "AUS", tz: "America/Chicago", named: /bergstrom|\bKAUS\b/i },
  { id: "KLAX", city: "la", name: "Los Angeles International Airport", lat: 33.94, lon: -118.41, cli: "LAX", tz: "America/Los_Angeles", named: /los angeles international|\bKLAX\b|\bLAX\b/i },
  { id: "KDEN", city: "denver", name: "Denver International Airport", lat: 39.85, lon: -104.66, cli: "DEN", tz: "America/Denver", named: /denver international|\bKDEN\b/i },
  { id: "KPHL", city: "philadelphia", name: "Philadelphia International Airport", lat: 39.87, lon: -75.23, cli: "PHL", tz: "America/New_York", named: /philadelphia international|\bKPHL\b/i },
];

/** City words in a title. "LA" only in capitals, so the word "la" in a name does not count. */
const CITY_WORDS: Array<[string, RegExp]> = [
  ["nyc", /\bnew york\b|\bnyc\b|\bcentral park\b/i],
  ["chicago", /\bchicago\b/i],
  ["miami", /\bmiami\b/i],
  ["austin", /\baustin\b/i],
  ["la", /\blos angeles\b|\bLA\b/],
  ["denver", /\bdenver\b/i],
  ["philadelphia", /\bphiladelphia\b|\bphilly\b/i],
];

const CITY_STATE: Record<string, string> = { nyc: "new york", chicago: "illinois", miami: "florida", austin: "texas", la: "california", denver: "colorado", philadelphia: "pennsylvania" };
const US_STATES = ["alabama", "alaska", "arizona", "arkansas", "california", "colorado", "connecticut", "delaware", "florida", "georgia", "hawaii", "idaho", "illinois", "indiana", "iowa", "kansas", "kentucky", "louisiana", "maine", "maryland", "massachusetts", "michigan", "minnesota", "mississippi", "missouri", "montana", "nebraska", "nevada", "new hampshire", "new jersey", "new mexico", "new york", "north carolina", "north dakota", "ohio", "oklahoma", "oregon", "pennsylvania", "rhode island", "south carolina", "south dakota", "tennessee", "texas", "utah", "vermont", "virginia", "washington", "west virginia", "wisconsin", "wyoming", "ontario", "quebec"];

/** Stations near these cities that this table does not carry. A question settled on one of them is left alone. */
const OTHER_STATIONS = /camp mabry|\bKATT\b|downtown los angeles|\bKCQT\b|\bUSC\b|\bJFK\b|kennedy airport|newark|\bKEWR\b|fort lauderdale|\bKFLL\b|centennial airport|northeast philadelphia|\bKPNE\b/i;

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** YYYY-MM-DD of an instant in a time zone. */
export function localDate(at: number | string, tz: string): string {
  const t = typeof at === "number" ? at : Date.parse(at);
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(t));
}

const pad = (n: number) => String(n).padStart(2, "0");

/**
 * The first calendar date written in a text: "2026-12-02", "Dec 2, 2026", "December 2nd". With no year, the year
 * that puts the date closest to `ref` (YYYY-MM-DD).
 */
export function dateInText(text: string, ref: string): string | null {
  const iso = text.match(/\b(20\d\d)-(\d\d)-(\d\d)\b/);
  const named = text.match(/\b(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec)\b\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b(?:,?\s+(20\d\d))?/i);
  if (iso && (!named || (iso.index ?? 0) < (named.index ?? 0))) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  if (!named) return null;
  const month = MONTHS.indexOf(named[1].slice(0, 3).toLowerCase()) + 1;
  const day = Number(named[2]);
  if (month < 1 || day < 1 || day > 31) return null;
  if (named[3]) return `${named[3]}-${pad(month)}-${pad(day)}`;
  const refYear = Number(ref.slice(0, 4));
  const refMs = Date.parse(`${ref}T00:00:00Z`);
  let best: string | null = null;
  let gap = Infinity;
  for (const year of [refYear - 1, refYear, refYear + 1]) {
    const candidate = `${year}-${pad(month)}-${pad(day)}`;
    const d = Math.abs(Date.parse(`${candidate}T00:00:00Z`) - refMs);
    if (d < gap) { gap = d; best = candidate; }
  }
  return best;
}

/**
 * The day a question's rules are about, when the title gives none. Rules often name other dates too (when the
 * report is issued, when the question closes), so a date is taken only when it is the only one written, or the
 * only one written right after "for" or "on" ("recorded in Central Park for December 2, 2026"). Otherwise null.
 */
export function dayInRules(rules: string, ref: string): string | null {
  const DATE = /\b(?:20\d\d-\d\d-\d\d|(?:january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec)\b\.?\s+\d{1,2}(?:st|nd|rd|th)?\b(?:,?\s+20\d\d)?)/gi;
  const all = new Set<string>();
  const afterFor = new Set<string>();
  const afterOn = new Set<string>();
  for (const m of rules.matchAll(DATE)) {
    const d = dateInText(m[0], ref);
    if (!d) continue;
    all.add(d);
    const before = rules.slice(Math.max(0, (m.index ?? 0) - 24), m.index ?? 0);
    if (/\bfor\s+(the\s+(day|date)\s+(of\s+)?)?$/i.test(before)) afterFor.add(d);
    else if (/\bon\s+(the\s+(day|date)\s+(of\s+)?)?$/i.test(before)) afterOn.add(d);
  }
  if (all.size === 1) return [...all][0];
  // "For <day>" names the day measured. "On" is also how rules say when the question closes or the report comes
  // out ("for December 3 ... closes on December 4"), so an "on" date counts only when no "for" date is written.
  if (afterFor.size === 1) return [...afterFor][0];
  if (afterFor.size === 0 && afterOn.size === 1) return [...afterOn][0];
  return null;
}

export type TempQuestion = { kind: TempKind; station: Station; date: string; note: string | null };

/**
 * Whether a question asks for the day's highest (or lowest) temperature at one of the stations above, on one date.
 * Strict: one city in the title, a station the rules name or the city's only station, a date, and °F.
 */
export function matchTempQuestion(q: OutsideQuestion, now: number): TempQuestion | null {
  const title = q.title ?? "";
  const rules = q.rules ?? "";
  const all = `${title}\n${rules}`;
  const high = /\b(highest|high|maximum|max)\s+temp(erature)?s?\b/i.test(title);
  const low = /\b(lowest|low|minimum|min)\s+temp(erature)?s?\b/i.test(title);
  if (high === low) return null;
  if (/°\s*C\b|celsius|heat index|feels like|wind chill|dew ?point|water temp|ocean|sea surface/i.test(all)) return null;
  // Not one day's reading: averages, records, months, seasons, years.
  if (/\baverage|\bmean\b|\brecord|all[- ]time|\bnormal\b|\bmonth|\bweek|\byear|\bseason|\bannual|\bhottest\b|\bcoldest\b|\bwarmest\b|\bin (january|february|march|april|may|june|july|august|september|october|november|december)\b(?!\.?\s*\d)/i.test(title)) return null;
  const cities = CITY_WORDS.filter(([, re]) => re.test(title)).map(([city]) => city);
  if (cities.length !== 1) return null;
  const city = cities[0];
  // A same-named town in another state ("Philadelphia, Mississippi", "Austin, Minnesota").
  const ownState = CITY_STATE[city];
  if (US_STATES.some((s) => s !== ownState && new RegExp(`\\b${s}\\b`, "i").test(title))) return null;
  if (OTHER_STATIONS.test(all)) return null;
  const named = STATIONS.filter((s) => s.named.test(all));
  let station: Station | undefined;
  let note: string | null = null;
  if (named.length === 1) station = named[0];
  else if (named.length > 1) return null;
  else {
    const local = STATIONS.filter((s) => s.city === city);
    if (local.length !== 1) return null;
    station = local[0];
    note = `The question's rules do not name a station; this assumes ${station.name}.`;
  }
  if (station.city !== city) return null;
  const today = localDate(now, station.tz);
  // The date must be written in the title or rules. The close time is not used: exchanges often close a day's
  // temperature question the next morning, so it can name the wrong day.
  const date = dateInText(title, today) ?? dayInRules(rules, today);
  if (!date) return null;
  return { kind: high ? "high" : "low", station, date, note };
}

export type Range = { lo: number; hi: number };

/** A temperature outcome such as "47° to 48°", "48-49°F", "52° or above", "<45°" as whole-degree bounds. */
export function parseRange(label: string): Range | null {
  const s = (label ?? "").replace(/\*\*/g, "").trim();
  if (/°\s*C\b|celsius/i.test(s)) return null;
  let m = s.match(/(-?\d+)\s*°?\s*F?\s*(?:or (?:above|higher|more)|\+)/i);
  if (m) return { lo: Number(m[1]), hi: Infinity };
  m = s.match(/(-?\d+)\s*°?\s*F?\s*or (?:below|lower|less)/i);
  if (m) return { lo: -Infinity, hi: Number(m[1]) };
  m = s.match(/between\s+(-?\d+)\s*°?\s*F?\s*and\s+(-?\d+)/i) ?? s.match(/(-?\d+)\s*°?\s*F?\s*(?:to|–|—|-)\s*(-?\d+)\s*°?/i);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    return { lo: Math.min(a, b), hi: Math.max(a, b) };
  }
  m = s.match(/^(?:<|below|under|less than)\s*(-?\d+)/i);
  if (m) return { lo: -Infinity, hi: Number(m[1]) - 1 };
  m = s.match(/^(?:>|above|over|more than|greater than)\s*(-?\d+)/i);
  if (m) return { lo: Number(m[1]) + 1, hi: Infinity };
  return null;
}

/** The outcome label whose range holds a whole-degree reading, or null when none does or the labels are not ranges. */
export function rangeHolding(outcomes: Array<{ label: string }>, temp: number): string | null {
  const t = Math.round(temp);
  const hits = outcomes.filter((o) => {
    const r = parseRange(o.label);
    return r != null && t >= r.lo && t <= r.hi;
  });
  return hits.length === 1 ? hits[0].label : null;
}

export const cToF = (c: number) => (c * 9) / 5 + 32;

/** Hours in an ISO 8601 duration such as "PT13H" or "P1DT18H". */
export function durationHours(d: string): number {
  const m = d.match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?$/);
  if (!m) return NaN;
  return Number(m[1] ?? 0) * 24 + Number(m[2] ?? 0) + Number(m[3] ?? 0) / 60;
}

type GridValue = { validTime?: string; value?: number | null };

/**
 * From a forecastGridData body, the forecast high or low (°F) for a local date: the period whose midpoint falls on
 * that date. NWS gives highs as 7am–8pm periods and lows as 7pm–9am periods, so a low is the night leading into it.
 */
export function gridTemp(body: unknown, kind: TempKind, date: string, tz: string): { f: number; updated: string | null } | null {
  const props = (body as { properties?: Record<string, unknown> } | null)?.properties;
  const layer = props?.[kind === "high" ? "maxTemperature" : "minTemperature"] as { uom?: string; values?: GridValue[] } | undefined;
  if (!layer || !Array.isArray(layer.values)) return null;
  const celsius = !layer.uom || /degC/i.test(layer.uom);
  for (const row of layer.values) {
    if (typeof row?.value !== "number" || typeof row.validTime !== "string") continue;
    const [start, dur] = row.validTime.split("/");
    const hours = durationHours(dur ?? "");
    const t0 = Date.parse(start);
    if (!Number.isFinite(hours) || !Number.isFinite(t0) || hours < 6) continue;
    if (localDate(t0 + (hours / 2) * 3600_000, tz) !== date) continue;
    return { f: celsius ? cToF(row.value) : row.value, updated: typeof props?.updateTime === "string" ? props.updateTime : null };
  }
  return null;
}

export type ClimateReport = {
  /** YYYY-MM-DD the report covers. */
  date: string;
  high: number | null;
  low: number | null;
  /** True when the report covers a finished day; false when it is a same-day reading so far. */
  final: boolean;
  /** "4:00 PM" for a same-day report, when stated. */
  asOfTime: string | null;
};

/** Reads the date, maximum and minimum from a daily climate report's text (product CLI). */
export function parseClimateReport(text: string): ClimateReport | null {
  if (typeof text !== "string") return null;
  const head = text.match(/CLIMATE SUMMARY FOR\s+([A-Z]+)\s+(\d{1,2})\s+(\d{4})/i);
  if (!head) return null;
  const month = MONTHS.indexOf(head[1].slice(0, 3).toLowerCase()) + 1;
  if (month < 1) return null;
  const date = `${head[3]}-${pad(month)}-${pad(Number(head[2]))}`;
  const temp = text.split(/TEMPERATURE \(F\)/i)[1];
  if (!temp) return null;
  const block = temp.split(/PRECIPITATION/i)[0];
  const read = (word: string) => {
    const m = block.match(new RegExp(`^\\s*${word}\\s+(-?\\d+|MM)`, "mi"));
    return m && m[1] !== "MM" ? Number(m[1]) : null;
  };
  const sameDay = text.match(/VALID TODAY AS OF\s+(\d{1,2})(\d{2})\s*(AM|PM)/i);
  const yesterday = /^\s*YESTERDAY\s*$/im.test(block);
  return {
    date,
    high: read("MAXIMUM"),
    low: read("MINIMUM"),
    final: yesterday || (!sameDay && !/VALID (TODAY )?AS OF/i.test(text)),
    asOfTime: sameDay && !yesterday ? `${Number(sameDay[1])}:${sameDay[2]} ${sameDay[3].toUpperCase()}` : null,
  };
}

/** Plain wording of what an observed reading means for the question's ranges. */
export function observedDetail(kind: TempKind, outcomes: Array<{ label: string }>, reading: number, final: boolean): string {
  const holding = rangeHolding(outcomes, reading);
  if (final) return holding ? `That falls in the "${holding}" range, which is how the question settles unless the report is corrected.` : "None of the question's ranges could be matched to this reading.";
  const word = kind === "high" ? "high" : "low";
  const ruled = outcomes.filter((o) => {
    const r = parseRange(o.label);
    return r != null && (kind === "high" ? r.hi < reading : r.lo > reading);
  });
  const tail = ruled.length ? ` Ranges entirely ${kind === "high" ? "below" : "above"} ${reading}° are already out.` : "";
  return `The day's ${word} so far can only move ${kind === "high" ? "up" : "down"} from here before midnight.${tail}`;
}

const HEADERS = { "User-Agent": "PulseDesk/1.0", Accept: "application/geo+json" };

async function get(url: string): Promise<unknown> {
  const res = await politeFetch(url, { headers: HEADERS, signal: AbortSignal.timeout(8000) });
  if (res.status !== 200) throw new Error(`status ${res.status}`);
  return res.json();
}

const fmt = (f: number) => `${Math.round(f)}°F`;

export const nwsReader: OutsideReader = async (question, now) => {
  try {
    const match = matchTempQuestion(question, now);
    if (!match) return [];
    const { kind, station, date, note } = match;
    const today = localDate(now, station.tz);
    const reads: OutsideRead[] = [];
    const word = kind === "high" ? "high" : "low";
    if (date >= today) {
      try {
        const points = (await get(`https://api.weather.gov/points/${station.lat},${station.lon}`)) as { properties?: { forecastGridData?: string } };
        const grid = points?.properties?.forecastGridData;
        if (typeof grid === "string" && grid.startsWith("https://api.weather.gov/")) {
          const found = gridTemp(await get(grid), kind, date, station.tz);
          if (found) {
            const holding = rangeHolding(question.outcomes ?? [], found.f);
            reads.push({
              id: "nws-forecast",
              source: "National Weather Service",
              url: `https://forecast.weather.gov/MapClick.php?lat=${station.lat}&lon=${station.lon}`,
              label: `Official forecast ${word} for ${station.name} on ${date}`,
              value: fmt(found.f),
              detail: `${holding ? `That falls in the "${holding}" range. ` : ""}This is the weather service's forecast for the few square kilometres around the station, one figure rather than a chance; on the day the reading often lands a degree or two away.${kind === "low" ? " Its forecast low is for the night leading into this date, while the official report's low covers midnight to midnight, so the two can differ." : ""}${note ? ` ${note}` : ""}`,
              asOf: found.updated && Number.isFinite(Date.parse(found.updated)) ? new Date(found.updated).toISOString() : new Date(now).toISOString(),
            });
          }
        }
      } catch { /* the climate report below can still be read */ }
    }
    if (date <= today) {
      try {
        const product = (await get(`https://api.weather.gov/products/types/CLI/locations/${station.cli}/latest`)) as { productText?: string; issuanceTime?: string };
        const report = parseClimateReport(product?.productText ?? "");
        const reading = report ? (kind === "high" ? report.high : report.low) : null;
        if (report && report.date === date && reading != null) {
          // A report for today is never the final word, whatever its wording: the day is not over.
          report.final = report.final && report.date < today;
          reads.push({
            id: "nws-climate-report",
            source: "National Weather Service daily climate report",
            url: `https://forecast.weather.gov/product.php?site=NWS&issuedby=${station.cli}&product=CLI&format=txt`,
            label: report.final ? `Official ${word} at ${station.name} on ${date}` : `Official ${word} so far at ${station.name} today`,
            value: report.final ? fmt(reading) : `${fmt(reading)}${report.asOfTime ? ` as of ${report.asOfTime}` : " so far"}`,
            detail: `${observedDetail(kind, question.outcomes ?? [], reading, report.final)} The question's own rule says who decides. For a day's high or low, Kalshi's rules now name The Weather Company, which should give the same number.${note ? ` ${note}` : ""}`,
            asOf: product.issuanceTime && Number.isFinite(Date.parse(product.issuanceTime)) ? new Date(product.issuanceTime).toISOString() : new Date(now).toISOString(),
          });
        }
      } catch { /* no report read */ }
    }
    return reads;
  } catch {
    return [];
  }
};

export default nwsReader;

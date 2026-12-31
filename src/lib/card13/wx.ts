// card13: 'wx-card-v1' (register 2026-12-31-card13-weather-high-history), live from what the site already keeps (register
// 2026-12-31-card13-weather-high-forward, "live"). No price enters. Pure: no clock, store or network. research/card13/wx.mjs and
// second.py are the two programs it was fitted and read with; wx.test.ts holds this one to their figures.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { bucketChance } from "../events.ts";
import { WX } from "./fit.ts";
import { LIVE, type Source } from "./ids.ts";

export type City = keyof typeof WX.B;
export type CityDef = { city: City; series: string; station: string; /** hours behind UTC, standard time all year */ off: number; name: string; place: string; /** what a rule in the older words must call the place */ rule: RegExp; /** what a rule in The Weather Company's words must call it, letter for letter (register 2026-12-31-wx1-weather-high-source-forward) */ said: string; kept: "board" | "more" };
/** The seven cities, with the station the exchange's rules name. Boston and Washington have no fitted part, so no chance. */
export const CITIES: readonly CityDef[] = [
  { city: "AUS", series: "KXHIGHAUS", station: "KAUS", off: 6, name: "Austin", place: "Austin-Bergstrom Airport", rule: /\baustin\b.*\bbergstrom\b|\bbergstrom\b/i, said: "Austin (CLIAUS)", kept: "board" },
  { city: "CHI", series: "KXHIGHCHI", station: "KMDW", off: 6, name: "Chicago", place: "Chicago Midway Airport", rule: /\bmidway\b/i, said: "Chicago (CLIMDW)", kept: "board" },
  { city: "DEN", series: "KXHIGHDEN", station: "KDEN", off: 7, name: "Denver", place: "Denver Airport", rule: /\bdenver\b/i, said: "Denver (CLIDEN)", kept: "more" },
  { city: "LAX", series: "KXHIGHLAX", station: "KLAX", off: 8, name: "Los Angeles", place: "Los Angeles Airport", rule: /\blos angeles\b.*\bairport\b/i, said: "Los Angeles (CLILAX)", kept: "board" },
  { city: "MIA", series: "KXHIGHMIA", station: "KMIA", off: 5, name: "Miami", place: "Miami Airport", rule: /\bmiami\b.*\bairport\b/i, said: "Miami (CLIMIA)", kept: "board" },
  { city: "NY", series: "KXHIGHNY", station: "KNYC", off: 5, name: "New York", place: "Central Park", rule: /\bcentral park\b/i, said: "New York City (CLINYC)", kept: "more" },
  { city: "PHIL", series: "KXHIGHPHIL", station: "KPHL", off: 5, name: "Philadelphia", place: "Philadelphia Airport", rule: /\bphiladelphia\b.*\bairport\b/i, said: "Philadelphia (CLIPHL)", kept: "more" },
];

/** The three forecasts' high for the day, the misses and the models' record of days 2 to 22 before, the readings of days 2 to 8 before. */
export type Inputs = { day: string; models: readonly number[]; misses: readonly number[]; apart: readonly number[]; week: readonly number[] };
export type Curve = { middle: number; width: number; plainMiddle: number; plainWidth: number; x: number[]; mean: number };
const mean = (a: readonly number[]) => a.reduce((s, v) => s + v, 0) / a.length;

/** The curve of the day's high; null when an input is too thin. */
export function curveOf(city: City, i: Inputs): Curve | null {
  if (i.models.length !== 3 || i.apart.length !== 3 || ![...i.models, ...i.apart, ...i.misses, ...i.week].every(Number.isFinite) || i.misses.length < LIVE.leastDays) return null;
  const m = mean(i.models), a = mean(i.misses), S = Math.max(1, Math.sqrt(i.misses.reduce((s, v) => s + (v - a) ** 2, 0) / (i.misses.length - 1)));
  const t = (2 * Math.PI * (Math.round((Date.parse(`${i.day}T00:00:00Z`) - Date.parse(`${i.day.slice(0, 4)}-01-01T00:00:00Z`)) / 864e5) + 1)) / 365.25;
  const x = [1, a, i.models[0] - m - i.apart[0], i.models[1] - m - i.apart[1], i.week.length >= LIVE.leastWeek ? m - mean(i.week) : 0, Math.sin(t), Math.cos(t)];
  const middle = m + x.reduce((s, v, k) => s + v * WX.B[city][k], 0);
  const width = Math.max(1, Math.exp(WX.c0 + WX.c1 * Math.log(S) + WX.c2 * Math.log(0.5 + Math.max(...i.models) - Math.min(...i.models))));
  return { middle, width, plainMiddle: m + a, plainWidth: S, x, mean: m };
}
const below = (z: number) => 1 / (1 + Math.exp((-z * Math.PI) / Math.sqrt(3)));
export type Range = { lo: number | null; hi: number | null };
/** Our chance that the reading, a whole degree, falls in the range; both ends are in it. */
export const chanceOf = (c: Curve, r: Range) => (r.hi == null ? 1 : below((r.hi + 0.5 - c.middle) / c.width)) - (r.lo == null ? 0 : below((r.lo - 0.5 - c.middle) / c.width));
/** The same for the plain version: the mean, moved by the whole mean miss, with a bell curve. */
export const plainOf = (c: Curve, r: Range) => bucketChance({ type: r.lo == null ? "less_or_equal" : r.hi == null ? "greater_or_equal" : "between", floor: r.lo, cap: r.hi }, [c.plainMiddle], c.plainWidth);

const MON = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
export const eventOf = (c: Pick<CityDef, "series">, day: string) => `${c.series}-${day.slice(2, 4)}${MON[Number(day.slice(5, 7)) - 1]}${day.slice(8, 10)}`;
export type Question = { id: string; outcome: string; rule: string | null };
const same = (a: Range, b: Range) => a.lo === b.lo && a.hi === b.hi;
/** The degrees some words name: "47-48°", "50° or above", "less than 42°". Null when they do not say it plainly. */
function rangeIn(text: string): Range | null {
  const t = text.replace(/\*/g, ""), found: Range[] = [];
  const add = (re: RegExp, f: (a: number, b: number) => Range) => { const m = re.exec(t); if (m) found.push(f(Number(m[1]), Number(m[2]))); };
  add(/(-?\d+)\s*°?F?\s*(?:-|–|to|and)\s*(-?\d+)\s*°/i, (lo, hi) => ({ lo, hi }));
  add(/(-?\d+)\s*°?F?\s*or (?:above|higher|more)/i, (lo) => ({ lo, hi: null }));
  add(/(-?\d+)\s*°?F?\s*or (?:below|lower|less)/i, (hi) => ({ lo: null, hi }));
  add(/(?:greater|more|higher) than\s*(-?\d+)/i, (x) => ({ lo: x + 1, hi: null }));
  add(/(?:less|lower) than\s*(-?\d+)/i, (x) => ({ lo: null, hi: x - 1 }));
  return found.length === 1 && (found[0].lo == null || found[0].hi == null || found[0].lo <= found[0].hi) ? found[0] : null;
}
/** Who decides, by the rule's own words; null when it names neither or both. Kalshi's rules named the Weather Service's report; since December 2026 at the latest they name The Weather Company. */
export function sourceOf(rule: string | null): Source | null {
  const twc = /\bWeather Company\b/i.test(rule ?? ""), nws = /\bNational Weather Service\b/i.test(rule ?? "");
  return twc === nws ? null : twc ? "twc" : "nws";
}
/** The whole rule in the new words, as stored on 30 December 2026: place, date, degrees. One other word and it is not taken. */
const TWC = /^If the maximum temperature recorded at (.+?) for ([A-Z][a-z]{2} \d{1,2}, \d{4}), is (between -?\d+--?\d+|less than -?\d+|greater than -?\d+)° fahrenheit according to The Weather Company, then the market resolves to Yes\.$/;
/** The range a question asks about, or why it gets no chance. The rule, the label and the ticker must agree; anything unsure is left out. */
export function readRange(c: CityDef, day: string, q: Question): Range | { why: string } {
  const event = eventOf(c, day), rule = (q.rule ?? "").replace(/\*/g, "").replace(/\s+/g, " ").trim();
  if (!q.id.startsWith(`${event}-`)) return { why: "another day or city" };
  if (!rule) return { why: "no stored rule" };
  const by = sourceOf(rule), dateIn = (month: "long" | "short") => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month, day: "numeric", year: "numeric" });
  if (by === "twc") {
    const m = TWC.exec(rule);
    if (!m) return { why: "the rule is not in the words we know" };
    if (m[1] !== c.said) return { why: "the rule names another place" };
    return m[2] === dateIn("short") ? degreesOf(q, `${m[3]}°`) : { why: "the rule names another day" };
  }
  const is = by !== "nws" ? null : /^(.*?as reported by (?:the )?National Weather Service.{0,60}?Climatological Report \(Daily\)),? is (.*?),? (?:then )?the market resolves to Yes/i.exec(rule);
  if (!is || !/(?:highest|maximum) temperature/i.test(is[1])) return { why: "the rule is not in the words we know" };
  if (!c.rule.test(is[1])) return { why: "the rule names another place" };
  return is[1].includes(dateIn("long")) ? degreesOf(q, is[2]) : { why: "the rule names another day" };
}
/** The degrees of the rule, when the label and the ticker say the same. */
function degreesOf(q: Question, said: string): Range | { why: string } {
  const a = rangeIn(said), b = rangeIn(q.outcome), t = /-([BT])(-?\d+(?:\.\d+)?)$/.exec(q.id);
  if (!a || !b || !same(a, b) || !t) return { why: "the degrees are not sure" };
  const n = Number(t[2]), ok = t[1] === "B" ? a.lo != null && a.hi != null && n >= a.lo && n <= a.hi : a.lo == null ? a.hi != null && (n === a.hi || n === a.hi + 1) : a.hi == null && (n === a.lo || n === a.lo - 1);
  return ok ? a : { why: "the degrees are not sure" };
}
/** "44 to 45 degrees", "50 degrees or more". */
export const degrees = (r: Range) => (r.lo == null ? `${r.hi} degrees or less` : r.hi == null ? `${r.lo} degrees or more` : r.lo === r.hi ? `${r.lo} degrees` : `${r.lo} to ${r.hi} degrees`);

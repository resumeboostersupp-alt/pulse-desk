// The US Treasury's daily par yield curve (home.treasury.gov, no key): for a question about the 2-, 5-, 10- or
// 30-year Treasury yield, the latest published yield, how it moved over the past week and month and, for "how high
// / how low will it go" questions, the highest and lowest so far in the question's window. A chance is set only for
// a question about the yield ON one date that settles on this same Treasury table, by a plain empirical method: the
// share of past moves over the same number of trading days that would land the yield in the outcome's range. Never
// for "will it touch" questions, never within twelve hours of the close, never on the target day itself.
//
// The old CSV and XML paths under /resource-center/.../daily-treasury-rates.csv/ answer 404 since late 2026; the
// working files are the yearly archives below (found from the TextView page's own script).
//
// This file also holds small helpers shared by mortgage-rates.ts and tsa.ts: percent levels, dates and the
// empirical-chance arithmetic.

import { politeFetch } from "../polite-fetch.ts";
import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";

// ---------------------------------------------------------------------------------------------------------------
// Shared helpers: percent levels, dates, empirical chances.
// ---------------------------------------------------------------------------------------------------------------

/** A range of a percent figure: each end may be open (absent), inclusive or strict. */
export type PctLevel = { lo?: number; loIncl?: boolean; hi?: number; hiIncl?: boolean };

const PNUM = String.raw`(\d{1,2}(?:\.\d{1,3})?)\s*%?`;

function norm(text: string): string {
  return (text ?? "")
    .toLowerCase()
    .replace(/[–—−]/g, "-")
    .replace(/≥/g, " at least ")
    .replace(/≤/g, " at most ")
    .replace(/\s+/g, " ")
    .trim();
}

/** "above" / "below" when a title names a blank level ("10-year yield above ___ on Dec 31?"); else null. */
function pctTitleDirection(title: string): "above" | "below" | null {
  const t = norm(title);
  const up = /\b(above|over|at least|greater than|higher than|more than|how high)\b/.test(t);
  const down = /\b(below|under|less than|lower than|at most|how low)\b/.test(t);
  return up === down ? null : up ? "above" : "below";
}

/**
 * The percent range an outcome label names: "Above 6.25%", "6.25% or above", "6.20% to 6.29%", "6.2-6.3%",
 * "Below 6%", "≥ 4.5%", or "Yes" with the level in the title. Every number must be a plausible rate (0.1 to 20).
 * Anything that reads two ways, names basis points or names no percent at all gives null.
 */
export function parsePctLevel(label: string, title = ""): PctLevel | null {
  const raw = /^\s*yes\s*$/i.test(label ?? "") ? title : label;
  const t = norm(raw);
  if (!t || /\bbps?\b|basis point|\bcut\b|\bhike\b/.test(t)) return null;
  // A label needs a percent sign, or the title does (Polymarket's "<event>: 6.25" shape keeps the % in the title).
  if (!/%|percent/.test(t) && !/%|percent|yield|rate/.test(norm(title))) return null;
  const ok = (n: number) => Number.isFinite(n) && n >= 0.1 && n <= 20;
  const found: PctLevel[] = [];
  for (const m of t.matchAll(new RegExp(`(?:between\\s+)?${PNUM}\\s*(?:-|to|and)\\s*${PNUM}`, "g"))) {
    const lo = Number(m[1]);
    const hi = Number(m[2]);
    if (ok(lo) && ok(hi) && hi > lo) found.push({ lo, loIncl: true, hi, hiIncl: true });
  }
  if (found.length === 0) {
    const rules: Array<[RegExp, (n: number) => PctLevel]> = [
      // Polymarket defines ↑ and ↓ as "equal to or above / below".
      [new RegExp(`(?:\\bat least\\b|>=|↑)\\s*${PNUM}`, "g"), (n) => ({ lo: n, loIncl: true })],
      [new RegExp(`${PNUM}\\s*(?:or (?:above|higher|more)\\b|\\+(?!\\d))`, "g"), (n) => ({ lo: n, loIncl: true })],
      [new RegExp(`(?:\\babove\\b|\\bover\\b|\\bgreater than\\b|\\bhigher than\\b|\\bmore than\\b|>(?!=))\\s*${PNUM}`, "g"), (n) => ({ lo: n, loIncl: false })],
      [new RegExp(`(?:\\bat most\\b|<=|↓)\\s*${PNUM}`, "g"), (n) => ({ hi: n, hiIncl: true })],
      [new RegExp(`${PNUM}\\s*or (?:below|lower|less)\\b`, "g"), (n) => ({ hi: n, hiIncl: true })],
      [new RegExp(`(?:\\bbelow\\b|\\bunder\\b|\\bless than\\b|\\blower than\\b|<(?!=))\\s*${PNUM}`, "g"), (n) => ({ hi: n, hiIncl: false })],
    ];
    for (const [re, make] of rules) {
      for (const m of t.matchAll(re)) {
        const n = Number(m[1]);
        if (ok(n)) found.push(make(n));
      }
    }
    if (found.length === 0) {
      const bare = /^\s*(\d{1,2}(?:\.\d{1,3})?)\s*%?\s*$/.exec(t);
      const dir = pctTitleDirection(title);
      if (bare && ok(Number(bare[1])) && dir) found.push(dir === "above" ? { lo: Number(bare[1]), loIncl: false } : { hi: Number(bare[1]), hiIncl: false });
    }
  }
  const keys = new Set(found.map((f) => JSON.stringify(f)));
  return keys.size === 1 ? found[0] : null;
}

/** Whether a value falls in a percent range. */
export function inPctLevel(x: number, level: PctLevel): boolean {
  const eps = 1e-9;
  if (level.lo != null && (level.loIncl ? x < level.lo - eps : x <= level.lo + eps)) return false;
  if (level.hi != null && (level.hiIncl ? x > level.hi + eps : x >= level.hi - eps)) return false;
  return true;
}

/** "above 6.25%", "6.20% to 6.29%", "at or below 6%" for a sentence. */
export function describePctLevel(level: PctLevel): string {
  const f = (n: number) => `${n.toFixed(2)}%`;
  if (level.lo != null && level.hi != null) return `between ${f(level.lo)} and ${f(level.hi)}`;
  if (level.lo != null) return `${level.loIncl ? "at or above" : "above"} ${f(level.lo)}`;
  if (level.hi != null) return `${level.hiIncl ? "at or below" : "below"} ${f(level.hi)}`;
  return "anywhere";
}

/**
 * Every change over `steps` rows in a series (oldest first), from overlapping windows: series[i + steps] - series[i].
 */
export function changesOver(series: number[], steps: number): number[] {
  const out: number[] = [];
  if (!(steps >= 1)) return out;
  for (let i = 0; i + steps < series.length; i++) {
    const d = series[i + steps] - series[i];
    if (Number.isFinite(d)) out.push(d);
  }
  return out;
}

/**
 * The share of past changes that, added to the latest figure and rounded to the published precision, land in the
 * range. Null with fewer than `minSamples` changes.
 */
export function empiricalChance(latest: number, changes: number[], level: PctLevel, decimals = 2, minSamples = 200): number | null {
  if (!Number.isFinite(latest) || changes.length < minSamples) return null;
  const k = 10 ** decimals;
  let hit = 0;
  for (const d of changes) if (inPctLevel(Math.round((latest + d) * k) / k, level)) hit++;
  return hit / changes.length;
}

const MONTHS: Record<string, number> = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
const MONTH_RE = String.raw`(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?`;

/** A calendar day as "YYYY-MM-DD". */
export function isoDay(y: number, m0: number, d: number): string {
  return `${y}-${String(m0 + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** The New York calendar day of a moment, as "YYYY-MM-DD". */
export function nyDay(ms: number): string {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
  return p;
}

/** Days from one "YYYY-MM-DD" to another (whole days, may be negative). */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
}

/** Adds days to a "YYYY-MM-DD". */
export function addDays(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
}

/** Monday to Friday days after `from` up to and including `to` (US holidays are not removed). */
export function weekdaysBetween(from: string, to: string): number {
  let n = 0;
  for (let d = addDays(from, 1); d <= to; d = addDays(d, 1)) {
    const wd = new Date(`${d}T00:00:00Z`).getUTCDay();
    if (wd !== 0 && wd !== 6) n++;
  }
  return n;
}

/**
 * Every calendar date written in the text ("Dec 31, 2026", "December 4", "12/31/2026"), as "YYYY-MM-DD", in order.
 * A date with no year takes the year that puts it nearest `anchor` (the question's close, or now).
 */
export function datesIn(text: string, anchor: number): string[] {
  const out: Array<{ at: number; day: string }> = [];
  const anchorYear = new Date(anchor).getUTCFullYear();
  const valid = (y: number, m0: number, d: number) => d >= 1 && d <= new Date(Date.UTC(y, m0 + 1, 0)).getUTCDate();
  for (const m of (text ?? "").matchAll(new RegExp(`\\b${MONTH_RE}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s+(\\d{4})\\b)?`, "gi"))) {
    const m0 = MONTHS[m[1].slice(0, 3).toLowerCase()];
    const d = Number(m[2]);
    let y = m[3] ? Number(m[3]) : NaN;
    if (!m[3]) {
      let best = anchorYear;
      for (const cand of [anchorYear - 1, anchorYear, anchorYear + 1]) {
        if (Math.abs(Date.UTC(cand, m0, d) - anchor) < Math.abs(Date.UTC(best, m0, d) - anchor)) best = cand;
      }
      y = best;
    }
    if (m0 != null && valid(y, m0, d)) out.push({ at: m.index ?? 0, day: isoDay(y, m0, d) });
  }
  for (const m of (text ?? "").matchAll(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g)) {
    const y = Number(m[3]);
    const m0 = Number(m[1]) - 1;
    const d = Number(m[2]);
    if (m0 >= 0 && m0 < 12 && valid(y, m0, d)) out.push({ at: m.index ?? 0, day: isoDay(y, m0, d) });
  }
  return out.sort((a, b) => a.at - b.at).map((x) => x.day);
}

/** "Dec 1, 2026" for a "YYYY-MM-DD". */
export function dayText(day: string): string {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" });
}

export function pct(n: number, digits = 2): string {
  return `${n.toFixed(digits)}%`;
}

/** "+0.13 points" / "-0.05 points" for a change in a rate. */
export function pointsText(d: number): string {
  return `${d >= 0 ? "+" : "−"}${Math.abs(d).toFixed(2)} points`;
}

// ---------------------------------------------------------------------------------------------------------------
// Treasury yields.
// ---------------------------------------------------------------------------------------------------------------

export type Tenor = "2" | "5" | "10" | "30";
export const TENOR_COLUMN: Record<Tenor, string> = { "2": "2 Yr", "5": "5 Yr", "10": "10 Yr", "30": "30 Yr" };

export type YieldRow = { date: string; values: Partial<Record<Tenor, number>> };
export type YieldMatch = { tenor: Tenor; mode: "close" | "touch" | null; treasurySettled: boolean };

const FOREIGN = /\b(german|germany|bunds?|japan|japanese|jgbs?|gilts?|uk|britain|british|ital(y|ian)|btps?|french|france|oats?|canad(a|ian)|australia|australian|chin(a|ese)|spain|spanish|greek|greece|euro|eurozone|india|brazil|mexico|swiss|korea)\b/i;
const NOT_LEVEL = /\b(spread|curve|invert(s|ed)?|inversion|real yield|tips|breakeven|auction|bid[- ]to[- ]cover|mortgage|futures|etf|tlt|ief|tbt|minus|vs\.?|versus|difference|2s10s|steepen|flatten|corporate|junk|muni|municipal|dividend|earnings|treasury secretary|bessent|default|downgrade|rating)\b/i;

/** Which Treasury yield a question is about, and whether it is about the yield on a date or ever touching a level. */
export function matchYield(q: OutsideQuestion): YieldMatch | null {
  const title = q.title ?? "";
  const rules = q.rules ?? "";
  if (!/\byields?\b/i.test(title)) return null;
  if (FOREIGN.test(title) || NOT_LEVEL.test(title)) return null;
  const tenors = new Set<Tenor>();
  for (const m of title.matchAll(/\b(2|5|10|30)(?:[- ]?(?:year|yr)s?\b|y\b)/gi)) tenors.add(m[1] as Tenor);
  if (tenors.size !== 1) return null;
  // The title says Treasury (or US), or the rules do; a bare "10-year yield" is too loose on its own.
  if (!/\btreasur(y|ies)\b|\bt-?notes?\b|\bt-?bonds?\b|\bu\.?s\.?\b/i.test(title) && !/\btreasury\b/i.test(rules)) return null;
  if (FOREIGN.test(rules.slice(0, 300))) return null;
  const tenor = [...tenors][0];
  const touchTitle = /\bhow (high|low)\b|\bgo before\b|\bget before\b|\b(hit|hits|reach|reaches|touch|touches|ever|peak|at any (time|point))\b/i.test(title);
  const touchRules = /\bany (date|day|trading day|time|point)\b|\breaches or\b|\bat any point\b/i.test(rules);
  const closeTitle = /\b(on|close|closes|closing|end|ends|settle|settles|finish|finishes)\b/i.test(title);
  // A month's or week's average is not the yield on one date.
  const average = /\b(average|avg|mean|monthly|weekly)\b/i.test(`${title} ${rules}`);
  const mode = touchTitle || touchRules ? "touch" : closeTitle && !average ? "close" : null;
  const treasurySettled = /daily treasury par yield|par yield curve|home\.treasury\.gov|treasury\.gov\/resource-center/i.test(rules);
  return { tenor, mode, treasurySettled };
}

/** Rows of a Treasury par-yield CSV ("Date,"1 Mo",...,"10 Yr",...") oldest first; null when it is not that CSV. */
export function parseTreasuryCsv(csv: string): YieldRow[] | null {
  if (typeof csv !== "string" || /^\s*</.test(csv)) return null;
  const lines = csv.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return null;
  const head = lines[0].split(",").map((h) => h.replace(/"/g, "").trim());
  if (head[0] !== "Date") return null;
  const col: Partial<Record<Tenor, number>> = {};
  for (const t of Object.keys(TENOR_COLUMN) as Tenor[]) {
    const i = head.indexOf(TENOR_COLUMN[t]);
    if (i > 0) col[t] = i;
  }
  if (col["10"] == null) return null;
  const rows: YieldRow[] = [];
  for (const line of lines.slice(1)) {
    const cells = line.split(",").map((c) => c.replace(/"/g, "").trim());
    const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(cells[0] ?? "");
    if (!m) continue;
    const values: Partial<Record<Tenor, number>> = {};
    for (const t of Object.keys(col) as Tenor[]) {
      const v = cells[col[t]!];
      const n = v === "" || v == null ? NaN : Number(v);
      if (Number.isFinite(n) && n > 0 && n < 30) values[t] = n;
    }
    rows.push({ date: `${m[3]}-${m[1]}-${m[2]}`, values });
  }
  return rows.length ? rows.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)) : null;
}

/** Joins yearly files into one series, oldest first, one row per date. */
export function mergeRows(...lists: Array<YieldRow[] | null>): YieldRow[] {
  const by = new Map<string, YieldRow>();
  for (const list of lists) for (const r of list ?? []) by.set(r.date, r);
  return [...by.values()].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/** The start of a "between <date> and <date>" window in the rules, as "YYYY-MM-DD"; null when none. */
export function windowStart(rules: string, anchor: number): string | null {
  const m = new RegExp(`\\bbetween\\s+(${MONTH_RE}\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+\\d{4})`, "i").exec(rules ?? "");
  if (!m) return null;
  return datesIn(m[1], anchor)[0] ?? null;
}

/** The day a "yield on <date>" question is about: the title's one date, else the rules' "on <date>"; null otherwise. */
export function targetDay(q: OutsideQuestion, anchor: number): string | null {
  const inTitle = [...new Set(datesIn(q.title ?? "", anchor))];
  if (inTitle.length === 1) return inTitle[0];
  if (inTitle.length > 1) return null;
  const onRules = new RegExp(`\\b(?:on|for)\\s+(${MONTH_RE}\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s+\\d{4})?|\\d{1,2}\\/\\d{1,2}\\/\\d{4})`, "gi");
  const found = [...new Set([...(q.rules ?? "").matchAll(onRules)].map((m) => datesIn(m[1], anchor)[0]).filter(Boolean))];
  return found.length === 1 ? found[0] : null;
}

/** Most trading days ahead for a chance; past this the overlapping windows are too few to be independent. */
export const MAX_STEPS = 60;
/** Least time left before the close for a chance. */
export const MIN_HOURS = 12;

export function buildYieldRead(args: { question: OutsideQuestion; match: YieldMatch; rows: YieldRow[]; history: YieldRow[] | null; now: number }): OutsideRead | null {
  const { question, match, rows, history, now } = args;
  const series = rows.filter((r) => r.values[match.tenor] != null);
  if (series.length < 5) return null;
  const last = series[series.length - 1];
  const latest = last.values[match.tenor]!;
  const name = `${match.tenor}-year Treasury yield`;
  const back = (days: number) => {
    const cut = addDays(last.date, -days);
    const prior = series.filter((r) => r.date <= cut);
    return prior.length ? prior[prior.length - 1].values[match.tenor]! : null;
  };
  const wk = back(7);
  const mo = back(30);
  const moves = [wk != null ? `${pointsText(latest - wk)} over the past week` : "", mo != null ? `${pointsText(latest - mo)} over the past month` : ""].filter(Boolean).join(" and ");
  const year = last.date.slice(0, 4);
  const read: OutsideRead = {
    id: `treasury-par-yield-${match.tenor}y`,
    source: "US Treasury (daily par yield curve)",
    url: `https://home.treasury.gov/resource-center/data-chart-center/interest-rates/TextView?type=daily_treasury_yield_curve&field_tdr_date_value=${year}`,
    label: `Latest official ${name}`,
    value: `${pct(latest)} on ${dayText(last.date)}`,
    detail: `The Treasury's published ${name} (the yearly interest rate the market demands to lend to the US government for ${match.tenor} years) was ${pct(latest)} at the close on ${dayText(last.date)}${moves ? `, ${moves}` : ""}. A "point" here is one percentage point. The table is published once a day after the market closes, so it does not show today's moves until evening.`,
    asOf: `${last.date}T21:00:00.000Z`,
  };
  const lead = question.outcomes[0];
  const level = lead ? parsePctLevel(lead.label, question.title) : null;

  if (match.mode === "touch") {
    // The question's own window when its rules give a start date. Some say only "from market creation", a day not
    // in the rules: then the past year is shown as background, with no claim that a level is already reached
    // (live 2026-12-01: a "5.3%" market priced at 26 was open although 5.31% was printed before it was created).
    const start = windowStart(question.rules, now);
    const from = start ?? addDays(last.date, -365);
    const inWindow = series.filter((r) => r.date >= from);
    if (inWindow.length) {
      let hi = inWindow[0];
      let lo = inWindow[0];
      for (const r of inWindow) {
        if (r.values[match.tenor]! > hi.values[match.tenor]!) hi = r;
        if (r.values[match.tenor]! < lo.values[match.tenor]!) lo = r;
      }
      read.detail += ` ${start ? `Since ${dayText(start)}, the start of this question's window,` : "Over the past year"} the daily figure has ranged from ${pct(lo.values[match.tenor]!)} (${dayText(lo.date)}) to ${pct(hi.values[match.tenor]!)} (${dayText(hi.date)}).`;
      if (!start) read.detail += " This question counts only days after it was created, a date its rules do not give, so earlier figures in that range may not count.";
      if (start && level && level.lo != null && level.hi == null && inPctLevel(hi.values[match.tenor]!, level)) read.detail += ` That high is already ${describePctLevel(level)}, which by the rules' wording would settle this outcome.`;
      else if (start && level && level.hi != null && level.lo == null && inPctLevel(lo.values[match.tenor]!, level)) read.detail += ` That low is already ${describePctLevel(level)}, which by the rules' wording would settle this outcome.`;
    }
    read.detail += " No chance is given for whether the yield touches a level on any day: the daily path is not well described by end-point moves.";
    return read;
  }

  if (match.mode !== "close" || !level) return read;
  const target = targetDay(question, question.closesAt ? Date.parse(question.closesAt) : now);
  const closesAt = question.closesAt ? Date.parse(question.closesAt) : NaN;
  const reason = (s: string) => {
    read.detail += ` ${s}`;
    return read;
  };
  if (!match.treasurySettled) return reason("No chance is given: this question's rules do not name the Treasury's par yield table as the source, and other sources quote slightly different yields.");
  if (!target) return reason("No chance is given: the question's date could not be read with certainty.");
  if (!Number.isFinite(closesAt) || closesAt - now < MIN_HOURS * 3600000) return reason(`No chance is given within ${MIN_HOURS} hours of the close.`);
  if (target <= nyDay(now)) return reason("No chance is given on or after the question's own day, when part of the answer is already known.");
  const steps = weekdaysBetween(last.date, target);
  if (steps < 1 || steps > MAX_STEPS) return reason(`No chance is given more than ${MAX_STEPS} trading days ahead.`);
  const all = mergeRows(history, rows).filter((r) => r.values[match.tenor] != null).map((r) => r.values[match.tenor]!);
  const changes = changesOver(all, steps);
  const p = empiricalChance(latest, changes, level, 2, 200);
  if (p == null) return reason("No chance is given: too little history was available.");
  // Never a flat 0 or 100 from a finite sample: a move bigger than any in the sample can always happen.
  const floor = 1 / (changes.length + 1);
  read.chance = Math.round(Math.min(1 - floor, Math.max(floor, p)) * 1000) / 1000;
  read.chanceFor = lead!.label;
  read.method = `Starting from the latest published ${name} of ${pct(latest)} (${dayText(last.date)}), each of the ${changes.length} past moves over ${steps} trading days in the Treasury's table since ${dayText(history?.[0]?.date ?? rows[0].date)} was added to it, and the share that ended ${describePctLevel(level)} is the chance; US holidays are not removed from the day count, and calm or stormy past spells weigh the same as now.`;
  return read;
}

const ARCHIVE = "https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rate-archives/par-yield-curve-rates-";

async function getText(url: string, accept: string): Promise<string | null> {
  try {
    const res = await politeFetch(url, { headers: { "User-Agent": "PulseDesk/1.0", Accept: accept }, signal: AbortSignal.timeout(8000) });
    if (res.status !== 200) return null;
    return await res.text();
  } catch {
    return null;
  }
}

/**
 * A finished year's file no longer changes, yet every yield question (and the futures and macro tabs) downloaded it
 * again. Past years are kept 24 hours in memory (apiaudit 2026-12-08); the current year is always read.
 */
const PAST_YEAR_KEEP_MS = 24 * 3600_000;
const pastYears = new Map<number, { at: number; rows: YieldRow[] }>();

/** One year's par yield rows. One request (none for a past year read in the last day). Never throws. */
export async function fetchYieldYear(year: number, now: number = Date.now()): Promise<YieldRow[] | null> {
  try {
    const past = year < new Date(now).getUTCFullYear();
    const kept = past ? pastYears.get(year) : undefined;
    if (kept && now - kept.at < PAST_YEAR_KEEP_MS) return kept.rows;
    const text = await getText(`${ARCHIVE}${year}.csv`, "text/csv");
    const rows = text ? parseTreasuryCsv(text) : null;
    if (past && rows && rows.length) pastYears.set(year, { at: now, rows });
    return rows;
  } catch {
    return null;
  }
}

export const readTreasuryYields: OutsideReader = async (question, now) => {
  try {
    const match = matchYield(question);
    if (!match) return [];
    const year = Number(nyDay(now).slice(0, 4));
    const [cur, prev] = await Promise.all([fetchYieldYear(year), fetchYieldYear(year - 1)]);
    const rows = mergeRows(prev, cur);
    if (rows.length < 5) return [];
    const last = rows[rows.length - 1].date;
    if (daysBetween(last, nyDay(now)) > 10) return [];
    // A third year only when a chance may be given, for at least 500 days of history.
    const history = match.mode === "close" && match.treasurySettled ? await fetchYieldYear(year - 2) : null;
    const read = buildYieldRead({ question, match, rows, history, now });
    return read ? [read] : [];
  } catch {
    return [];
  }
};

export default readTreasuryYields;

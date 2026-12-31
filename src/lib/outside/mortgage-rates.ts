// Freddie Mac's weekly Primary Mortgage Market Survey (PMMS, freddiemac.com/pmms, a CSV history with no key): for
// a question about the US 30-year fixed mortgage rate, the latest weekly figure, its change from the week before,
// and where it falls among the question's outcomes. A chance is set only when the question settles on PMMS and is
// about the figure for one week a few weeks ahead, by a plain empirical method: the share of past changes over
// the same number of weeks (from the last ten years, at least 200 of them) that would land the rate in the
// outcome's range. Never for "will it touch" questions, never within twelve hours of the close.

import { politeFetch } from "../polite-fetch.ts";
import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";
import { changesOver, datesIn, dayText, daysBetween, describePctLevel, empiricalChance, inPctLevel, nyDay, parsePctLevel, pct, pointsText } from "./treasury-yields.ts";

export type PmmsRow = { date: string; rate30: number };
export type MortgageMatch = { mode: "close" | "touch" | null; pmmsSettled: boolean };

const NOT_THE_RATE = /\b(refinanc\w*|applications?|mba|purchase index|demand|jumbo|fha|va loans?|delinquen\w*|foreclos\w*|originations?|spread|vs\.?|versus|home prices?|sales|starts|mortgage news daily|mnd|zillow|bankrate|arm|adjustable|15[- ]?(year|yr)|5\/1|points paid|lock)\b/i;

/** Whether a question is about the US 30-year fixed mortgage rate; null when not plainly so. */
export function matchMortgage(q: OutsideQuestion): MortgageMatch | null {
  const title = q.title ?? "";
  const rules = q.rules ?? "";
  if (!/\bmortgage rates?\b|\bmortgage\b.*\brate\b/i.test(title)) return null;
  if (NOT_THE_RATE.test(title)) return null;
  if (/\b(uk|canada|canadian|australia|britain|british|euro)\b/i.test(title)) return null;
  // The 30-year term must be named in the title or the rules, and the 15-year must not be in the title.
  if (!/\b30[- ]?(year|yr)\b/i.test(`${title} ${rules}`)) return null;
  // "Fall below 6% by June", "drop under 6% in 2026": counts whenever it happens, so treated like a touch.
  const touch =
    /\b(hit|hits|reach|reaches|touch|touches|ever|how high|how low|at any (time|point)|any week|by|before|fall|falls|drop|drops|dip|dips|sink|sinks|rise|rises|climb|climbs)\b|\bin 20\d\d\b/i.test(title) ||
    /\bany (week|time|point|release)\b/i.test(rules);
  const close = /\b(on|this week|next week|week of|week ending|for the week)\b/i.test(title) || datesIn(title, Date.now()).length === 1;
  return { mode: touch ? "touch" : close ? "close" : null, pmmsSettled: /freddie mac|\bpmms\b|primary mortgage market survey/i.test(`${title} ${rules}`) };
}

/** Rows of Freddie Mac's PMMS_history.csv (date M/D/YYYY, pmms30, ...), oldest first; null when it is not that CSV. */
export function parsePmmsCsv(csv: string): PmmsRow[] | null {
  if (typeof csv !== "string" || /^\s*</.test(csv)) return null;
  const lines = csv.split(/\r?\n/).filter((l) => l.trim());
  const head = (lines[0] ?? "").split(",").map((h) => h.replace(/"/g, "").trim().toLowerCase());
  const di = head.indexOf("date");
  const ri = head.indexOf("pmms30");
  if (di < 0 || ri < 0) return null;
  const rows: PmmsRow[] = [];
  for (const line of lines.slice(1)) {
    const cells = line.split(",").map((c) => c.replace(/"/g, "").trim());
    const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(cells[di] ?? "");
    const r = Number(cells[ri]);
    if (!m || cells[ri] === "" || !Number.isFinite(r) || r <= 0 || r > 25) continue;
    rows.push({ date: `${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`, rate30: r });
  }
  return rows.length ? rows.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)) : null;
}

/** The day the question is about: the title's one date, else the day it closes (New York); null when unclear. */
export function mortgageTargetDay(q: OutsideQuestion, now: number): string | null {
  const anchor = q.closesAt ? Date.parse(q.closesAt) : now;
  const dates = [...new Set(datesIn(q.title ?? "", anchor))];
  if (dates.length === 1) return dates[0];
  if (dates.length > 1) return null;
  return q.closesAt && Number.isFinite(anchor) ? nyDay(anchor) : null;
}

/** Weekly releases between the latest one and the target day: 0 when the target's figure is already out. */
export function weeksAhead(latest: string, target: string): number {
  return Math.floor(daysBetween(latest, target) / 7);
}

/** How many of the latest weeks feed the empirical changes (ten years). */
export const HISTORY_WEEKS = 520;
export const MAX_WEEKS = 13;
export const MIN_HOURS = 12;

export function buildMortgageRead(args: { question: OutsideQuestion; match: MortgageMatch; rows: PmmsRow[]; now: number }): OutsideRead | null {
  const { question, match, rows, now } = args;
  if (rows.length < 2) return null;
  const last = rows[rows.length - 1];
  const prev = rows[rows.length - 2];
  const yearAgo = rows.filter((r) => r.date <= `${Number(last.date.slice(0, 4)) - 1}${last.date.slice(4)}`).pop();
  const read: OutsideRead = {
    id: "freddie-mac-pmms-30y",
    source: "Freddie Mac (weekly mortgage survey)",
    url: "https://www.freddiemac.com/pmms",
    label: "Latest US 30-year fixed mortgage rate (Freddie Mac survey)",
    value: `${pct(last.rate30)} on ${dayText(last.date)} (${pointsText(last.rate30 - prev.rate30)} on the week)`,
    detail: `Freddie Mac's weekly survey put the average 30-year fixed mortgage rate at ${pct(last.rate30)} for the week of ${dayText(last.date)}, against ${pct(prev.rate30)} a week earlier${yearAgo ? ` and ${pct(yearAgo.rate30)} a year earlier` : ""}. It is an average of loan applications from the week before, released on Thursdays (a day earlier in holiday weeks), so it trails daily rate quotes.`,
    asOf: new Date(Math.min(Date.parse(`${last.date}T16:00:00Z`), now)).toISOString(), // a survey put out early for a holiday carries the coming day: never later than the reading
  };
  const lead = question.outcomes[0];
  const level = lead ? parsePctLevel(lead.label, question.title) : null;
  if (level) read.detail += ` The latest figure is ${inPctLevel(last.rate30, level) ? "inside" : "outside"} the leading outcome's range (${describePctLevel(level)}).`;
  const reason = (s: string) => {
    read.detail += ` ${s}`;
    return read;
  };
  if (match.mode === "touch") return reason("No chance is given for whether the rate touches a level in any week.");
  if (match.mode !== "close" || !level || !lead) return read;
  if (!match.pmmsSettled) return reason("No chance is given: this question's rules do not name Freddie Mac's survey as the source, and other mortgage-rate surveys differ by a few tenths.");
  const closesAt = question.closesAt ? Date.parse(question.closesAt) : NaN;
  if (!Number.isFinite(closesAt) || closesAt - now < MIN_HOURS * 3600000) return reason(`No chance is given within ${MIN_HOURS} hours of the close.`);
  const target = mortgageTargetDay(question, now);
  if (!target) return reason("No chance is given: the question's week could not be read with certainty.");
  // The survey comes out on Thursdays. A date on another day ("week of Dec 14", a Monday) could mean that week's
  // Thursday release or the one before, which shifts the count of weeks ahead by one: no chance then.
  if (new Date(`${target}T12:00:00Z`).getUTCDay() !== 4) return reason("No chance is given: the question's date is not a Thursday, the survey's release day, so which week's figure settles it is not certain.");
  const k = weeksAhead(last.date, target);
  if (k < 1) return reason("The figure for this question's week looks to be out already, so no chance is computed: check it against the question's own rules.");
  if (k > MAX_WEEKS) return reason(`No chance is given more than ${MAX_WEEKS} weeks ahead.`);
  const recent = rows.slice(-HISTORY_WEEKS).map((r) => r.rate30);
  const changes = changesOver(recent, k);
  const p = empiricalChance(last.rate30, changes, level, 2, 200);
  if (p == null) return reason("No chance is given: too little history was available.");
  const floor = 1 / (changes.length + 1);
  read.chance = Math.round(Math.min(1 - floor, Math.max(floor, p)) * 1000) / 1000;
  read.chanceFor = lead.label;
  read.method = `Starting from the latest survey rate of ${pct(last.rate30)} (${dayText(last.date)}), each of the ${changes.length} past changes over ${k} week${k === 1 ? "" : "s"} in the survey's last ${recent.length} weeks (since ${dayText(rows[rows.length - recent.length].date)}) was added to it, and the share that ended ${describePctLevel(level)} is the chance; calm and stormy past spells weigh the same as now.`;
  return read;
}

const CSV_URL = "https://www.freddiemac.com/pmms/docs/PMMS_history.csv";

/**
 * The survey is weekly (Thursdays), but the whole history file was downloaded again by every mortgage question, the
 * Economy tab's model card and the exam ledger. A good read is kept one hour in memory and shared by callers asking
 * at once (apiaudit 2026-12-08), so a new week's figure is at most an hour late; a failed read is not kept.
 */
const PMMS_KEEP_MS = 3600_000;
let pmmsKept: { at: number; rows: PmmsRow[] } | null = null;
let pmmsAsking: Promise<PmmsRow[] | null> | null = null;

/** The whole weekly history. One request (none when read in the last hour). Never throws. */
export async function fetchPmms(now: number = Date.now()): Promise<PmmsRow[] | null> {
  if (pmmsKept && now - pmmsKept.at < PMMS_KEEP_MS) return pmmsKept.rows;
  if (pmmsAsking) return pmmsAsking;
  pmmsAsking = readPmms().then((rows) => {
    if (rows && rows.length) pmmsKept = { at: now, rows };
    return rows;
  });
  try {
    return await pmmsAsking;
  } finally {
    pmmsAsking = null;
  }
}

/** For tests: forget the kept history. */
export function resetPmms(): void {
  pmmsKept = null;
  pmmsAsking = null;
}

async function readPmms(): Promise<PmmsRow[] | null> {
  try {
    const res = await politeFetch(CSV_URL, { headers: { "User-Agent": "PulseDesk/1.0", Accept: "text/csv" }, signal: AbortSignal.timeout(8000) });
    if (res.status !== 200) return null;
    return parsePmmsCsv(await res.text());
  } catch {
    return null;
  }
}

export const readMortgageRates: OutsideReader = async (question, now) => {
  try {
    const match = matchMortgage(question);
    if (!match) return [];
    const rows = await fetchPmms();
    if (!rows || rows.length < 2) return [];
    if (daysBetween(rows[rows.length - 1].date, nyDay(now)) > 21) return [];
    const read = buildMortgageRead({ question, match, rows, now });
    return read ? [read] : [];
  } catch {
    return [];
  }
};

export default readMortgageRates;

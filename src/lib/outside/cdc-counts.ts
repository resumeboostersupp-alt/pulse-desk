// CDC's weekly notifiable disease tables (NNDSS, data.cdc.gov dataset x9gk-5huc, a Socrata API that needs no key):
// for US measles, whooping cough (pertussis) and mpox, the year's running total as of the latest published week, the
// pace per week over the last four weeks, and which of the question's ranges the total is in. For Kalshi's
// "Will there be more than <N> measles cases in <year>?" (KXMEASLES), "How many whooping cough cases this year?"
// (KXPERTUSSIS) and the like.
//
// Context only. These tables are provisional, revised for weeks afterwards, and they are NOT the count on CDC's
// measles page (www.cdc.gov/measles/data-research), which is what measles questions usually settle on: that page
// counts confirmed cases as health departments report them to CDC's measles team, and the two tallies can differ.
// CDC's own page refused a script (HTTP 403) on 2026-12-02, so it is not read. One request per disease and year,
// kept for 6 hours (the tables change once a week).
import { politeFetch } from "../polite-fetch.ts";
import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";
import { bandsHolding, parseAmount, STATES } from "./gas-prices.ts";

const API = "https://data.cdc.gov/resource/x9gk-5huc.json";
export const DATA_PAGE = "https://data.cdc.gov/NNDSS/NNDSS-Weekly-Data/x9gk-5huc";
const HEADERS = { "User-Agent": "PulseDesk/1.0", Accept: "application/json" };
const CACHE_MS = 6 * 3600_000;

export type Disease = "measles" | "pertussis" | "mpox";
const LABELS: Record<Disease, string[]> = {
  measles: ["Measles, Indigenous", "Measles, Imported"],
  pertussis: ["Pertussis"],
  mpox: ["Mpox"],
};
const NAMES: Record<Disease, string> = { measles: "measles", pertussis: "whooping cough (pertussis)", mpox: "mpox" };

export type WeekTotal = { year: number; week: number; total: number; parts: Record<string, number> };

/** The MMWR week's last day (a Saturday) as YYYY-MM-DD: week 1 is the first Sunday-to-Saturday week with four or more days in the year. */
export function mmwrWeekEnd(year: number, week: number): string {
  const jan1 = Date.UTC(year, 0, 1);
  const dow = new Date(jan1).getUTCDay();
  const firstSunday = dow <= 3 ? jan1 - dow * 86_400_000 : jan1 + (7 - dow) * 86_400_000;
  return new Date(firstSunday + ((week - 1) * 7 + 6) * 86_400_000).toISOString().slice(0, 10);
}

/** How many MMWR weeks a year has (52 or 53). */
export function mmwrWeeksIn(year: number): number {
  return Math.round((Date.parse(mmwrWeekEnd(year + 1, 1)) - Date.parse(mmwrWeekEnd(year, 1))) / (7 * 86_400_000));
}

/**
 * The year-to-date total for each published week, summing the disease's labels ("m3" is the current year's running
 * total in these tables). A week is kept only when every label has a running total.
 */
export function parseNndss(body: unknown, disease: Disease): WeekTotal[] {
  if (!Array.isArray(body)) return [];
  const want = LABELS[disease];
  const by = new Map<string, WeekTotal>();
  for (const r of body as Array<Record<string, unknown>>) {
    const label = typeof r?.label === "string" ? r.label : "";
    if (!want.includes(label) || r.states !== "U.S. Residents") continue;
    const year = Number(r.year);
    const week = Number(r.week);
    const ytd = Number(r.m3);
    if (!Number.isInteger(year) || !Number.isInteger(week) || week < 1 || week > 53 || typeof r.m3 !== "string" || !Number.isFinite(ytd) || ytd < 0) continue;
    const key = `${year}-${week}`;
    const cur = by.get(key) ?? { year, week, total: 0, parts: {} };
    if (cur.parts[label] != null) continue;
    cur.parts[label] = ytd;
    cur.total += ytd;
    by.set(key, cur);
  }
  return [...by.values()].filter((w) => want.every((l) => w.parts[l] != null)).sort((a, b) => b.year - a.year || b.week - a.week);
}

export type CdcQuestion = { disease: Disease; year: number; line: number | null };

/**
 * Whether a question asks for the US count of one of these diseases in one calendar year. Strict: the disease and
 * "cases" are named; a state, county, city or another country, deaths, outbreaks, emergencies, averages over a
 * presidency and anything but a yearly total are refused. The year is the one named, or the closing year for "this
 * year".
 */
export function matchCdcQuestion(q: Pick<OutsideQuestion, "title" | "rules" | "closesAt">, now: number): CdcQuestion | null {
  const title = q.title ?? "";
  const disease: Disease | null = /\bmeasles\b/i.test(title) ? "measles" : /whooping cough|pertussis/i.test(title) ? "pertussis" : /\bmpox\b|monkeypox/i.test(title) ? "mpox" : null;
  if (!disease || !/\bcases?\b/i.test(title)) return null;
  if (STATES.test(title) || /\b(canada|mexico|europe|world|global|worldwide|england|uk|china|india|africa|county|outbreak|death|died|hospital|emergency|pheic|pandemic|average|administration|per (?:day|week|month)|weekly|in a (?:single )?week|seven-day|7-day|vaccin|wastewater)\b/i.test(title)) return null;
  // A month's count, or the total by a date, is not the year's running total now.
  if (/\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b|\bmay \d|\bin may\b|\bQ[1-4]\b|\bquarter\b|\bby (?:the )?end of\b(?! (?:the )?(?:year|20\d\d))|\b(?:week|month) (?:of|ending)\b|\bvs\.?\b|\bversus\b|\bcompared\b/i.test(title)) return null;
  // The line ("more than 2000 cases") is not a year: years are read with any number after a comparison word taken out.
  const CMP = /\b(?:more than|over|above|at least|exceed|exceeds|fewer than|less than|under|below)\s+(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?\s*[kK]?)\b/;
  const named = title.replace(new RegExp(CMP.source, "gi"), " ").match(/\b(20\d\d)\b/g);
  let year: number;
  if (named && new Set(named).size === 1) year = Number(named[0]);
  else if (!named && /\bthis year\b/i.test(title)) {
    // "This year" is the year now; a yearly question can close a few weeks into the next year, once the count is in.
    year = new Date(now).getUTCFullYear();
    if (q.closesAt) {
      const c = Date.parse(q.closesAt);
      if (!Number.isFinite(c) || c < Date.UTC(year, 0, 1) || c > Date.UTC(year + 1, 3, 1)) return null;
    }
  } else return null;
  const lineRaw = title.match(new RegExp(CMP.source, "i"))?.[1];
  const line = lineRaw ? parseAmount(lineRaw.replace(/\s+/g, "")) : null;
  return { disease, year, line };
}

const fmt = (n: number) => Math.round(n).toLocaleString("en-US");

/** The read for a matched question. Null when the tables have no week of that year. Pure. */
export function buildCdcRead(q: OutsideQuestion, m: CdcQuestion, weeks: WeekTotal[], now: number): OutsideRead | null {
  const ofYear = weeks.filter((w) => w.year === m.year);
  const last = ofYear[0];
  if (!last) return null;
  const back = ofYear.find((w) => w.week === last.week - 4) ?? null;
  const pace = back ? (last.total - back.total) / 4 : null;
  const end = mmwrWeekEnd(last.year, last.week);
  const parts = Object.keys(last.parts).length > 1 ? ` (${Object.entries(last.parts).map(([k, v]) => `${fmt(v)} ${k.replace(/^.*,\s*/, "").toLowerCase()}`).join(", ")})` : "";
  const yearWeeks = mmwrWeeksIn(m.year);
  const left = Math.max(0, yearWeeks - last.week);
  const atPace = pace != null && left > 0 ? last.total + pace * left : null;
  const { parsed, holding } = bandsHolding(last.total, q.outcomes ?? []);
  const where = parsed ? (holding.length ? `The total so far is in "${holding.join('", "')}". ` : "The total so far is in none of this question's ranges as listed. ") : "";
  const lineText = m.line != null ? `The question's line is ${fmt(m.line)}: ${last.total > m.line ? "already passed" : `${fmt(m.line - last.total)} more cases to go`}. ` : "";
  return {
    id: `cdc-nndss-${m.disease}`,
    source: "CDC (weekly notifiable disease tables)",
    url: DATA_PAGE,
    label: `US ${NAMES[m.disease]} cases reported in ${m.year}, CDC's weekly tables`,
    value: `${fmt(last.total)} through week ${last.week} (ending ${end})${parts}${pace != null ? `; about ${fmt(pace)} a week over the last four weeks` : ""}`,
    detail:
      `${lineText}${where}` +
      `${atPace != null ? `If the last four weeks' pace held for the ${left} weeks left in the year, the year would end near ${fmt(atPace)}; outbreaks start and fade quickly, so that is arithmetic, not a forecast. ` : ""}` +
      `These are CDC's provisional weekly tables of cases reported by states (NNDSS), revised for weeks afterwards; ${m.disease === "measles" ? "they are not the count on CDC's measles page, which measles questions usually settle on, and the two can differ." : "check which CDC count the question's rules name, as CDC publishes more than one."}`,
    asOf: new Date(now).toISOString(),
  };
}

const memo = new Map<string, { at: number; weeks: WeekTotal[] }>();

/** One disease's weekly rows for a year, newest first; kept 6 hours. Never throws: a failure gives [] (and is not kept). */
export async function loadWeeks(disease: Disease, year: number, now: number): Promise<WeekTotal[]> {
  const key = `${disease}-${year}`;
  const hit = memo.get(key);
  if (hit && now - hit.at < CACHE_MS) return hit.weeks;
  try {
    const labels = LABELS[disease].map((l) => `'${l}'`).join(",");
    const params = new URLSearchParams({
      $where: `label in(${labels}) AND states='U.S. Residents' AND year='${year}'`,
      $order: "sort_order DESC",
      $limit: String(LABELS[disease].length * 8),
    });
    const res = await politeFetch(`${API}?${params}`, { headers: HEADERS, signal: AbortSignal.timeout(8000) });
    if (res.status !== 200 || !/json/i.test(res.headers.get("content-type") ?? "")) return [];
    const weeks = parseNndss(await res.json(), disease);
    if (weeks.length) memo.set(key, { at: now, weeks });
    return weeks;
  } catch {
    return [];
  }
}

export const cdcCountsReader: OutsideReader = async (question, now) => {
  try {
    const m = matchCdcQuestion(question, now);
    if (!m) return [];
    const weeks = await loadWeeks(m.disease, m.year, now);
    const read = buildCdcRead(question, m, weeks, now);
    return read ? [read] : [];
  } catch {
    return [];
  }
};

export default cdcCountsReader;

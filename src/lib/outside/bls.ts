// US Bureau of Labor Statistics, key-less public API v1: the latest published CPI, unemployment rate and nonfarm
// payrolls, shown as context (the last figure and the one before it) on questions about the next release.
//
// RATE LIMIT FOR THE INTEGRATOR: v1 without a key allows only about 25 requests a day per address. This reader
// makes at most one request per question and keeps each series in memory for 6 hours, but a serverless instance
// may not live that long: the integrator MUST cache `fetchBlsSeries(seriesId)` (or this reader's output) for
// several hours; the figures change once a month. On "REQUEST_NOT_PROCESSED" (limit reached) the reader returns [].
//
// Response shape (checked 2026-12-01): { status: "REQUEST_SUCCEEDED", Results: { series: [{ seriesID, data: [
//   { year: "2026", period: "M10", periodName: "October", latest: "true", value: "337.476",
//     footnotes: [{ code: "P", text: "preliminary" }] }, ...newest first, about three years ] }] } }

import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";

const ID = "bls";
const SOURCE = "US Bureau of Labor Statistics";
const API = "https://api.bls.gov/publicAPI/v1/timeseries/data/";
const CACHE_MS = 6 * 60 * 60 * 1000;

export const SERIES_IDS = {
  cpiSa: "CUSR0000SA0", // CPI-U all items, seasonally adjusted (monthly change)
  cpiNsa: "CUUR0000SA0", // CPI-U all items, not seasonally adjusted (12-month change, the headline)
  coreSa: "CUSR0000SA0L1E", // CPI-U less food and energy, seasonally adjusted
  coreNsa: "CUUR0000SA0L1E", // CPI-U less food and energy, not seasonally adjusted
  unemployment: "LNS14000000", // unemployment rate, seasonally adjusted
  payrolls: "CES0000000001", // total nonfarm employment, thousands, seasonally adjusted
} as const;

export type BlsPoint = { year: number; month: number; value: number; preliminary: boolean };
export type BlsTopic = "cpi" | "coreCpi" | "unemployment" | "payrolls";
export type BlsMatch = { topic: BlsTopic; measure: "mom" | "yoy" | null; seriesId: string };

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/** Monthly points, newest first; null on an unexpected shape or a refused request. */
export function parseBlsResponse(json: unknown, seriesId: string): BlsPoint[] | null {
  const j = json as { status?: string; Results?: { series?: Array<{ seriesID?: string; data?: unknown[] }> } };
  if (!j || j.status !== "REQUEST_SUCCEEDED") return null;
  const s = j.Results?.series?.find((x) => x.seriesID === seriesId);
  if (!s || !Array.isArray(s.data)) return null;
  const out: BlsPoint[] = [];
  for (const raw of s.data) {
    const d = raw as { year?: string; period?: string; value?: string; footnotes?: Array<{ code?: string }> };
    const m = d.period?.match(/^M(0[1-9]|1[0-2])$/);
    const value = Number(d.value);
    if (!m || !d.year || !Number.isFinite(value)) continue;
    out.push({
      year: Number(d.year),
      month: Number(m[1]) - 1,
      value,
      preliminary: Array.isArray(d.footnotes) && d.footnotes.some((f) => f?.code === "P"),
    });
  }
  out.sort((a, b) => b.year - a.year || b.month - a.month);
  return out.length ? out : null;
}

const NON_US =
  /\b(uk|u\.k\.|britain|british|england|scotland|wales|london|euro ?zone|euro area|europe\w*|eu|hicp|rpi|canada|canadian|toronto|japan\w*|tokyo|china|chinese|germany|german|berlin|australia\w*|sydney|new zealand|india|mexico|brazil|france|french|paris|turkey|turkish|argentina|korea\w*|ecb|ons|statcan|swiss|switzerland|russia\w*|italy|italian|spain|spanish|sweden|swedish|norway|norwegian|denmark|danish|poland|polish|netherlands|dutch|belgium|austria|ireland|irish|israel\w*|south africa|singapore|hong kong|taiwan|thailand|indonesia|philippines|vietnam|nigeria|egypt|kenya|chile|colombia|peru|venezuela|saudi|uae|world|global)\b/i;
// A US state, city or region (the BLS publishes those as other series): these readers carry the national ones only.
const US_PLACE =
  /\b(alabama|alaska|arizona|arkansas|california|colorado|connecticut|delaware|florida|georgia|hawaii|idaho|illinois|indiana|iowa|kansas|kentucky|louisiana|maine|maryland|massachusetts|michigan|minnesota|mississippi|missouri|montana|nebraska|nevada|new hampshire|new jersey|new mexico|new york|north carolina|north dakota|ohio|oklahoma|oregon|pennsylvania|rhode island|south carolina|south dakota|tennessee|texas|utah|vermont|virginia|washington|west virginia|wisconsin|wyoming|puerto rico|nyc|los angeles|chicago|houston|dallas|miami|atlanta|boston|seattle|denver|phoenix|philadelphia|detroit|san francisco|minneapolis|st\.? louis|baltimore|tampa|san diego|metro\w*|city|county|state|statewide|regional|region|northeast|midwest|south|west)\b/i;
// A part of the CPI, or another price index, rather than all items (or core).
const NOT_HEADLINE =
  /\b(food|energy|shelter|rent|owners'? equivalent|oer|gas(?:oline)?|fuel|electricity|airline|airfares?|used (?:cars?|vehicles?)|new (?:cars?|vehicles?)|apparel|medical|eggs?|beef|coffee|services|goods|supercore|super-core|transportation|tobacco|chained|c-cpi\w*|cpi-w|trimmed|median|sticky|ppi|producer|import prices?|export prices?)\b/i;
const CORE_PHRASE = /\b(ex(?:cl(?:\.|uding)?)?|less|minus|without)\s+food\s+(?:and|&)\s+energy\b/gi;

/** Every percentage written in a text: "Above 0.3%" and "≤-0.2%" give [0.3, -0.2]. */
export function percents(text: string): number[] {
  return [...text.replace(/−/g, "-").matchAll(/(-?\d+(?:\.\d+)?)\s*%/g)].map((m) => Number(m[1]));
}

/** Rules text without "the monthly BLS report" and the like ("monthly" there is how often it comes out, not the measure). */
export function withoutMonthlyReport(rules: string): string {
  return rules.replace(
    /\bmonthly\s+(?:(?:bls|bea|bureau of labor statistics|bureau of economic analysis|cpi|pce|consumer price index|official|government)\s+(?:\([\w-]+\)\s+)?)*(?:news\s+)?(?:reports?|releases?|publications?|data)\b/gi,
    "",
  );
}

/** Which BLS series a question is about, or null. */
export function matchBlsQuestion(q: OutsideQuestion): BlsMatch | null {
  const t = q.title;
  if (NON_US.test(t) || US_PLACE.test(t)) return null;
  if (NON_US.test(q.rules) && !/\b(u\.s\.|united states|bls|bureau of labor statistics)\b/i.test(q.rules)) return null;
  const isCpi = /\bcpi(-u)?\b|consumer price index/i;
  const YOY = /year[- ]over[- ]year|\byoy\b|12[- ]month|twelve[- ]month|annual(?!ized)|from a year (earlier|ago)/i;
  const MOM = /month[- ]over[- ]month|\bm\/?o\/?m\b|monthly|one[- ]month|from the (previous|prior) month/i;
  if (isCpi.test(t) || (/\binflation\b/i.test(t) && isCpi.test(q.rules) && !/\bpce\b/i.test(`${t} ${q.rules}`))) {
    if (/\bpce\b/i.test(t)) return null;
    if (NOT_HEADLINE.test(t.replace(CORE_PHRASE, ""))) return null;
    const core = /\bcore\b/i.test(t) || new RegExp(CORE_PHRASE.source, "i").test(t);
    const ty = YOY.test(t), tm = MOM.test(t);
    let measure: "mom" | "yoy" | null = ty !== tm ? (ty ? "yoy" : "mom") : null;
    if (!measure) {
      // "The monthly BLS report" says how often the report comes out, not which change the question is about.
      const rules = withoutMonthlyReport(q.rules);
      const ry = YOY.test(rules), rm = MOM.test(rules);
      if (ry !== rm) measure = ry ? "yoy" : "mom";
    }
    // The size of the question's percentages decides when the words do not: a monthly change is a fraction of a
    // percent, a 12-month change a few percent. Still unknown, or the words and sizes disagree: say nothing rather
    // than show the other change.
    const xs = percents(`${t} ${(q.outcomes ?? []).map((o) => o.label).join(" ")}`);
    const looksMom = xs.length > 0 && xs.every((x) => Math.abs(x) <= 1.2);
    const looksYoy = xs.length > 0 && xs.every((x) => x >= 1.5);
    if (!measure) measure = looksMom ? "mom" : looksYoy ? "yoy" : null;
    else if ((measure === "mom" && looksYoy) || (measure === "yoy" && looksMom)) return null;
    if (!measure) return null;
    const seriesId = measure === "yoy" ? (core ? SERIES_IDS.coreNsa : SERIES_IDS.cpiNsa) : core ? SERIES_IDS.coreSa : SERIES_IDS.cpiSa;
    return { topic: core ? "coreCpi" : "cpi", measure, seriesId };
  }
  if (/\bunemployment rate\b|\bjobless rate\b/i.test(t) && !/\b(claims|youth|black|hispanic|teen|u-?6)\b/i.test(t)) {
    return { topic: "unemployment", measure: null, seriesId: SERIES_IDS.unemployment };
  }
  // A bare "payrolls" or "jobs added" may be one company's; it counts only when the title or rules name the national
  // nonfarm figure or its source.
  if (
    /\b(nonfarm|non-farm) payrolls?\b|\bpayrolls\b|\bjobs report\b|\bjobs added\b|\bnfp\b/i.test(t) &&
    !/\badp\b|private payrolls|jolts|openings|claims/i.test(t) &&
    /\b(non-?farm|nfp|employment situation|bureau of labor statistics|bls)\b/i.test(`${t} ${q.rules}`)
  ) {
    return { topic: "payrolls", measure: null, seriesId: SERIES_IDS.payrolls };
  }
  return null;
}

const monthName = (p: BlsPoint) => `${MONTH_NAMES[p.month]} ${p.year}`;
const sign = (x: number, digits: number) => `${x > 0 ? "+" : x < 0 ? "-" : ""}${Math.abs(x).toFixed(digits)}`;

/** A change in thousands of jobs as "+165,000". */
export function jobs(thousands: number): string {
  return `${thousands > 0 ? "+" : thousands < 0 ? "-" : ""}${(Math.abs(thousands) * 1000).toLocaleString("en-US")}`;
}

/** Percent change between two index points, rounded to one decimal as the BLS publishes. */
export function pctChange(newer: number, older: number): number {
  return Math.round(((newer / older - 1) * 100 + 1e-9) * 10) / 10;
}

function find(points: BlsPoint[], year: number, month: number): BlsPoint | undefined {
  return points.find((p) => p.year === year && p.month === month);
}

export type BlsSummary = { label: string; value: string; detail: string; asOf: string };

/** The latest figure and the one before it, in plain words. */
export function summarise(match: BlsMatch, points: BlsPoint[]): BlsSummary | null {
  if (points.length < 3) return null;
  const [p0, p1, p2] = points;
  const asOf = new Date(Date.UTC(p0.year, p0.month, 1)).toISOString();
  const prelim = p0.preliminary ? " The latest month is marked preliminary and may be revised." : "";
  const already = " This is the last figure already published, not a forecast of the next one.";
  if (match.topic === "cpi" || match.topic === "coreCpi") {
    const name = match.topic === "coreCpi" ? "Core CPI (prices excluding food and energy)" : "CPI (consumer prices)";
    if (match.measure === "yoy") {
      const y0 = find(points, p0.year - 1, p0.month);
      const y1 = find(points, p1.year - 1, p1.month);
      if (!y0 || !y1) return null;
      return {
        label: `${name}: latest published change from a year earlier`,
        value: `${sign(pctChange(p0.value, y0.value), 1)}% in ${monthName(p0)}, after ${sign(pctChange(p1.value, y1.value), 1)}% in ${monthName(p1)}`,
        detail: `Worked out from the BLS's unadjusted index the way its 12-month headline is.${already}${prelim}`,
        asOf,
      };
    }
    return {
      label: `${name}: latest published change from the month before`,
      value: `${sign(pctChange(p0.value, p1.value), 1)}% in ${monthName(p0)}, after ${sign(pctChange(p1.value, p2.value), 1)}% in ${monthName(p1)}`,
      detail: `Worked out from the BLS's seasonally adjusted index (adjusted to remove normal yearly swings), rounded to one decimal as the BLS publishes.${already}${prelim}`,
      asOf,
    };
  }
  if (match.topic === "unemployment") {
    return {
      label: "US unemployment rate: latest published",
      value: `${p0.value.toFixed(1)}% in ${monthName(p0)}, after ${p1.value.toFixed(1)}% in ${monthName(p1)}`,
      detail: `The share of people in the labour force who are looking for work and have none, seasonally adjusted.${already}${prelim}`,
      asOf,
    };
  }
  const d0 = Math.round(p0.value - p1.value);
  const d1 = Math.round(p1.value - p2.value);
  return {
    label: "US nonfarm payrolls: latest published monthly change",
    value: `${jobs(d0)} jobs in ${monthName(p0)}, after ${jobs(d1)} in ${monthName(p1)}`,
    detail: `The change in the number of jobs at US employers outside farming, seasonally adjusted. Recent months are often revised by tens of thousands.${already}${prelim}`,
    asOf,
  };
}

const memo = new Map<string, { at: number; points: BlsPoint[] }>();

/** One request; cache the result for hours (see the note at the top). */
export async function fetchBlsSeries(seriesId: string, now: number = Date.now()): Promise<BlsPoint[] | null> {
  const hit = memo.get(seriesId);
  if (hit && now - hit.at < CACHE_MS) return hit.points;
  try {
    const res = await fetch(API + encodeURIComponent(seriesId), {
      headers: { "User-Agent": "PulseDesk/1.0", Accept: "application/json" },
      signal: AbortSignal.timeout(8000),
    });
    if (res.status !== 200) return null;
    const points = parseBlsResponse(await res.json(), seriesId);
    if (points) memo.set(seriesId, { at: now, points });
    return points;
  } catch {
    return null;
  }
}

export const readBls: OutsideReader = async (question, now) => {
  try {
    const match = matchBlsQuestion(question);
    if (!match) return [];
    const points = await fetchBlsSeries(match.seriesId, now);
    if (!points) return [];
    const s = summarise(match, points);
    if (!s) return [];
    return [
      {
        id: ID,
        source: SOURCE,
        url: `https://data.bls.gov/timeseries/${match.seriesId}`,
        label: s.label,
        value: s.value,
        detail: s.detail,
        asOf: s.asOf,
      },
    ];
  } catch {
    return [];
  }
};

export default readBls;

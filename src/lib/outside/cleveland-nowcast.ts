// Cleveland Fed inflation nowcast (CPI, core CPI, PCE, core PCE) for CPI / PCE questions.
//
// SIZE WARNING FOR THE INTEGRATOR: each source file is about 7.7 MB of JSON (nowcast_month.json for
// month-over-month, nowcast_year.json for year-over-year) holding every target month since 2013. One question needs
// one of them. This module keeps the small parsed summary in memory for 3 hours, but a serverless instance may not
// live that long: cache `fetchNowcastSummary("mom" | "yoy")` (a few KB) for a few hours on the integrator's side and
// never fetch the raw files per page view. The nowcast updates once each weekday morning.
//
// File shape (checked 2026-12-01): an array, one entry per target month, each
//   { chart: { subcaption: "2026-11", _comment: "2026-12-01 00:00" },
//     categories: [{ category: [{ label: "11/30" }, { label: "PCE Oct", vline: "true" }, ...] }],
//     dataset: [{ seriesname: "CPI Inflation", data: [{ value: "0.41" }, ...] }, ...,
//               { seriesname: "Actual CPI Inflation", data: [{ value: "" }, ..., { value: "0.35" }] }] }
// The nowcast series stop on the day the official figure is published, where the "Actual" series gets its value.
//
// Chance: the nowcast's own track record is in the same file. For every past month with a published figure, the
// miss (actual minus nowcast) is taken at the same number of daily updates into the month as today's nowcast, so
// an early nowcast is judged against early misses. Adding each past miss to today's nowcast, rounding to one
// decimal as the BLS publishes, and counting how often an outcome's condition holds gives its chance.

import { politeFetch } from "../polite-fetch.ts";
import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";

const ID = "cleveland-nowcast";
const SOURCE = "Federal Reserve Bank of Cleveland (inflation nowcast)";
const PAGE = "https://www.clevelandfed.org/indicators-and-data/inflation-nowcasting";
const FILE_URL = {
  mom: "https://www.clevelandfed.org/-/media/files/webcharts/inflationnowcasting/nowcast_month.json",
  yoy: "https://www.clevelandfed.org/-/media/files/webcharts/inflationnowcasting/nowcast_year.json",
} as const;
const MIN_HISTORY = 24;
const CACHE_MS = 3 * 60 * 60 * 1000;

export type Measure = "mom" | "yoy";
export type SeriesKey = "cpi" | "coreCpi" | "pce" | "corePce";
const SERIES: Record<SeriesKey, { now: string; actual: string; name: string }> = {
  cpi: { now: "CPI Inflation", actual: "Actual CPI Inflation", name: "CPI" },
  coreCpi: { now: "Core CPI Inflation", actual: "Actual Core CPI Inflation", name: "core CPI" },
  pce: { now: "PCE Inflation", actual: "Actual PCE Inflation", name: "PCE inflation" },
  corePce: { now: "Core PCE Inflation", actual: "Actual Core PCE Inflation", name: "core PCE inflation" },
};
const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

export type TargetNowcast = {
  year: number;
  month: number; // 0-11
  latest: Partial<Record<SeriesKey, number>>;
  /** Past misses (actual - nowcast) at the same number of updates into the month. */
  errors: Partial<Record<SeriesKey, number[]>>;
};
export type NowcastSummary = { measure: Measure; asOf: string; targets: TargetNowcast[] };

type Entry = {
  chart?: { subcaption?: string; _comment?: string };
  dataset?: Array<{ seriesname?: string; data?: Array<{ value?: string }> }>;
};

function values(entry: Entry, seriesname: string): number[] | null {
  const s = entry.dataset?.find((d) => d.seriesname === seriesname);
  if (!s || !Array.isArray(s.data)) return null;
  return s.data.map((d) => (d && typeof d.value === "string" && d.value !== "" ? Number(d.value) : NaN));
}

function target(entry: Entry): { year: number; month: number } | null {
  const m = entry.chart?.subcaption?.match(/^(\d{4})-(\d{1,2})$/);
  if (!m) return null;
  const month = Number(m[2]) - 1;
  return month >= 0 && month < 12 ? { year: Number(m[1]), month } : null;
}

/** Reduce the 7.7 MB file to today's nowcasts for the unreleased months plus horizon-matched past misses. */
export function summariseNowcastFile(json: unknown, measure: Measure): NowcastSummary | null {
  if (!Array.isArray(json) || json.length === 0) return null;
  const entries = json as Entry[];
  const open: Array<{ e: Entry; t: { year: number; month: number } }> = [];
  // A target month stays open for a series until that series' official figure is in (PCE comes weeks after CPI).
  const unreleased = (e: Entry, key: SeriesKey) => {
    const act = values(e, SERIES[key].actual);
    return act !== null && act.every((v) => Number.isNaN(v));
  };
  for (const e of entries.slice(-4)) {
    const t = target(e);
    if (!t) continue;
    if ((Object.keys(SERIES) as SeriesKey[]).some((k) => unreleased(e, k))) open.push({ e, t });
  }
  if (open.length === 0) return null;
  const asOf = entries[entries.length - 1]?.chart?._comment ?? "";
  const targets: TargetNowcast[] = [];
  for (const { e, t } of open) {
    const tn: TargetNowcast = { year: t.year, month: t.month, latest: {}, errors: {} };
    for (const key of Object.keys(SERIES) as SeriesKey[]) {
      if (!unreleased(e, key)) continue;
      const now = values(e, SERIES[key].now)?.filter((v) => Number.isFinite(v));
      if (!now || now.length === 0) continue;
      tn.latest[key] = now[now.length - 1];
      const k = now.length;
      const errs: number[] = [];
      for (const past of entries) {
        if (past === e) continue;
        const actual = values(past, SERIES[key].actual)?.find((v) => Number.isFinite(v));
        if (actual === undefined) continue;
        const path = values(past, SERIES[key].now)?.filter((v) => Number.isFinite(v));
        if (!path || path.length === 0) continue;
        errs.push(actual - path[Math.min(k, path.length) - 1]);
      }
      tn.errors[key] = errs;
    }
    targets.push(tn);
  }
  return { measure, asOf, targets };
}

export type Threshold =
  | { op: ">" | ">=" | "<" | "<="; x: number }
  | { op: "range"; lo: number; hi: number }
  | { op: "="; x: number };

/** "Above 0.3%", "0.3% or more", "Between 0.2% and 0.3%", "0.2% to 0.3%", "Below 0.1%", "0.3%". */
export function parseThreshold(label: string): Threshold | null {
  const l = label.toLowerCase().replace(/−/g, "-");
  const nums = [...l.matchAll(/(-?\d+(?:\.\d+)?)\s*%/g)].map((m) => Number(m[1]));
  if (nums.length === 2 && /\b(to|and|through|-|–)\b|–|\d%?\s*-\s*-?\d/.test(l)) {
    return { op: "range", lo: Math.min(nums[0], nums[1]), hi: Math.max(nums[0], nums[1]) };
  }
  if (nums.length !== 1) return null;
  const x = nums[0];
  if (/\b(at least|or (more|higher|above))\b|≥|>=/.test(l)) return { op: ">=", x };
  if (/\b(at most|or (less|lower|below))\b|≤|<=/.test(l)) return { op: "<=", x };
  if (/\b(above|over|more than|greater than|higher than|exceed\w*)\b|>/.test(l)) return { op: ">", x };
  if (/\b(below|under|less than|lower than)\b|</.test(l)) return { op: "<", x };
  if (/^\s*(exactly\s+)?-?\d+(\.\d+)?\s*%\s*$/.test(l)) return { op: "=", x };
  return null;
}

export const round1 = (v: number) => Math.round(v * 10 + 1e-9) / 10;

export function meets(v: number, t: Threshold): boolean {
  const r = round1(v);
  const eps = 1e-9;
  switch (t.op) {
    case ">": return r > t.x + eps;
    case ">=": return r >= t.x - eps;
    case "<": return r < t.x - eps;
    case "<=": return r <= t.x + eps;
    case "=": return Math.abs(r - t.x) < eps;
    case "range": return r >= t.lo - eps && r <= t.hi + eps;
  }
}

/** Share of past misses that, added to today's nowcast, land in the outcome (with a half-count smoothing). */
export function empiricalChance(nowcast: number, errors: number[], t: Threshold): { chance: number; hits: number; n: number } | null {
  if (errors.length < MIN_HISTORY) return null;
  let hits = 0;
  for (const e of errors) if (meets(nowcast + e, t)) hits++;
  return { chance: (hits + 0.5) / (errors.length + 1), hits, n: errors.length };
}

const NON_US =
  /\b(uk|u\.k\.|britain|british|england|scotland|wales|london|euro ?zone|euro area|europe\w*|eu|hicp|rpi|canada|canadian|toronto|japan\w*|tokyo|china|chinese|germany|german|berlin|australia\w*|sydney|new zealand|india|mexico|brazil|france|french|paris|turkey|turkish|argentina|korea\w*|ecb|ons|statcan|swiss|switzerland|russia\w*|italy|italian|spain|spanish|sweden|swedish|norway|norwegian|denmark|danish|poland|polish|netherlands|dutch|belgium|austria|ireland|irish|israel\w*|south africa|singapore|hong kong|taiwan|thailand|indonesia|philippines|vietnam|nigeria|egypt|kenya|chile|colombia|peru|venezuela|saudi|uae|world|global)\b/i;
// A state, city or region of the US: the nowcast is for the national index only.
const US_PLACE =
  /\b(alabama|alaska|arizona|arkansas|california|colorado|connecticut|delaware|florida|georgia|hawaii|idaho|illinois|indiana|iowa|kansas|kentucky|louisiana|maine|maryland|massachusetts|michigan|minnesota|mississippi|missouri|montana|nebraska|nevada|new hampshire|new jersey|new mexico|new york|north carolina|north dakota|ohio|oklahoma|oregon|pennsylvania|rhode island|south carolina|south dakota|tennessee|texas|utah|vermont|virginia|washington|west virginia|wisconsin|wyoming|puerto rico|nyc|los angeles|chicago|houston|dallas|miami|atlanta|boston|seattle|denver|phoenix|philadelphia|detroit|san francisco|minneapolis|st\.? louis|baltimore|tampa|san diego|metro\w*|city|county|state|statewide|regional|region|northeast|midwest|south|west)\b/i;
// A part of the index, or another price index, rather than the all-items (or core) figure.
const NOT_HEADLINE =
  /\b(food|energy|shelter|rent|owners'? equivalent|oer|gas(?:oline)?|fuel|electricity|natural gas|airline|airfares?|used (?:cars?|vehicles?)|new (?:cars?|vehicles?)|apparel|medical|eggs?|beef|coffee|services|goods|supercore|super-core|transportation|tobacco|chained|c-cpi\w*|cpi-w|trimmed|median|sticky|ppi|producer|import prices?|export prices?)\b/i;
const headlineOnly = (title: string) =>
  !NOT_HEADLINE.test(title.replace(/\b(ex(?:cl(?:\.|uding)?)?|less|minus|without)\s+food\s+(?:and|&)\s+energy\b/gi, ""));

export type CpiQuestion = { series: SeriesKey; measure: Measure; year: number | null; month: number };

/**
 * The one reference month named in the text ("November 2026", "Nov '26", "November"). A dated mention such as
 * "December 10, 2026" is a release or closing date, not the month the figure is for, so it is skipped.
 */
export function monthAndYear(text: string): { month: number; year: number | null } | null {
  const re =
    /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b\.?(?:\s+(\d{1,2})(?:st|nd|rd|th)?\b(?!\d))?(?:,?\s*(?:(\d{4})|'(\d{2}))\b)?/gi;
  const found: Array<{ month: number; year: number | null }> = [];
  for (const m of text.matchAll(re)) {
    const word = m[1].toLowerCase();
    if (m[2]) continue; // a day: a dated mention
    if (word === "may" && !m[3] && !m[4]) continue;
    const month = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"].indexOf(word.slice(0, 3));
    let year: number | null = null;
    if (m[3]) year = Number(m[3]);
    else if (m[4]) year = 2000 + Number(m[4]);
    found.push({ month, year });
  }
  const months = new Set(found.map((f) => f.month));
  if (months.size !== 1) return null;
  return found.find((f) => f.year !== null) ?? found[0];
}

/** "By March 2027", "before June", "until December", "in any month", "at any point": a deadline, not one month. */
export const DEADLINE =
  /\b(by|before|until|no later than)\s+(the\s+end\s+of\s+)?(jan(uary)?|feb(ruary)?|mar(ch)?|apr(il)?|may|june?|july?|aug(ust)?|sep(t(ember)?)?|oct(ober)?|nov(ember)?|dec(ember)?)\b|\bany month\b|\bat any (point|time)\b/i;

/**
 * Rules text without "the monthly BLS report" and the like: "monthly" there names how often the report comes out,
 * not the measure, and it otherwise makes a 12-month question look like a month-over-month one.
 */
export function withoutMonthlyReport(rules: string): string {
  return rules.replace(
    /\bmonthly\s+(?:(?:bls|bea|bureau of labor statistics|bureau of economic analysis|cpi|pce|consumer price index|official|government|personal income and outlays)\s+(?:\([\w-]+\)\s+)?)*(?:news\s+)?(?:reports?|releases?|publications?|data)\b/gi,
    "",
  );
}

/** Which nowcast series, measure and month a question is about, or null. */
export function matchCpiQuestion(q: OutsideQuestion): CpiQuestion | null {
  const title = q.title;
  if (NON_US.test(title) || US_PLACE.test(title) || !headlineOnly(title)) return null;
  const isPce = /\bpce\b|personal consumption expenditures?/i;
  const isCpi = /\bcpi(-u)?\b|consumer price index|consumer prices/i;
  let family: "cpi" | "pce" | null = null;
  if (isPce.test(title) && !isCpi.test(title)) family = "pce";
  else if (isCpi.test(title) && !isPce.test(title)) family = "cpi";
  else if (/\binflation\b/i.test(title) && !isPce.test(title) && !isCpi.test(title)) {
    if (isCpi.test(q.rules) && !isPce.test(q.rules)) family = "cpi";
    else if (isPce.test(q.rules) && !isCpi.test(q.rules)) family = "pce";
  }
  if (!family) return null;
  if (NON_US.test(q.rules) && !/\b(u\.s\.|us|united states|bls|bureau of labor statistics|bea)\b/i.test(q.rules)) return null;
  const core = /\bcore\b|\b(ex(?:cl(?:\.|uding)?)?|less|minus|without)\s+food\s+(?:and|&)\s+energy\b/i.test(title);
  const series: SeriesKey = family === "cpi" ? (core ? "coreCpi" : "cpi") : core ? "corePce" : "pce";

  // A deadline ("by March 2027", "before June") or "any month" asks whether some release up to then crosses a line,
  // not what one month's figure is, so one month's nowcast does not answer it.
  if (DEADLINE.test(title)) return null;

  const YOY = /year[- ]over[- ]year|\byoy\b|12[- ]month|twelve[- ]month|annual(?!ized)|from a year (earlier|ago)|over the (last|past) year/i;
  const MOM = /month[- ]over[- ]month|\bm\/?o\/?m\b|monthly|one[- ]month|from the (previous|prior) month|month-to-month/i;
  let measure: Measure | null = null;
  const ty = YOY.test(title), tm = MOM.test(title);
  if (ty !== tm) measure = ty ? "yoy" : "mom";
  else {
    const rules = withoutMonthlyReport(q.rules);
    const ry = YOY.test(rules), rm = MOM.test(rules);
    if (ry !== rm) measure = ry ? "yoy" : "mom";
  }
  // Fall back on, and check against, the size of the thresholds.
  const xs: number[] = [];
  for (const o of q.outcomes) {
    const t = parseThreshold(o.label);
    if (t) xs.push(t.op === "range" ? t.hi : t.x);
  }
  const tt = parseThreshold(title);
  if (tt) xs.push(tt.op === "range" ? tt.hi : tt.x);
  if (xs.length > 0) {
    const looksMom = xs.every((x) => Math.abs(x) <= 1.2);
    const looksYoy = xs.every((x) => x >= 1.5);
    if (!measure) measure = looksMom ? "mom" : looksYoy ? "yoy" : null;
    else if (measure === "mom" && xs.some((x) => Math.abs(x) > 2)) return null;
  }
  if (!measure) return null;

  const my = monthAndYear(title) ?? monthAndYear(q.rules.slice(0, 400));
  if (!my) return null;
  return { series, measure, year: my.year, month: my.month };
}

export function findTarget(summary: NowcastSummary, cq: CpiQuestion): TargetNowcast | null {
  const hits = summary.targets.filter((t) => t.month === cq.month && (cq.year === null || t.year === cq.year));
  return hits.length === 1 ? hits[0] : null;
}

export const fmt = (v: number) => {
  const r = Math.round(v * 100) / 100;
  return `${r < 0 ? "-" : ""}${Math.abs(r).toFixed(2)}%`;
};
const pc = (x: number) => `${Math.round(x * 100)}%`;

const memo = new Map<Measure, { at: number; summary: NowcastSummary }>();

/** One ~7.7 MB request (15 s timeout); the result is a few KB and should be cached by the caller. */
export async function fetchNowcastSummary(measure: Measure, now: number = Date.now()): Promise<NowcastSummary | null> {
  const hit = memo.get(measure);
  if (hit && now - hit.at < CACHE_MS) return hit.summary;
  try {
    const res = await politeFetch(FILE_URL[measure], {
      headers: { "User-Agent": "PulseDesk/1.0", Accept: "application/json" },
      signal: AbortSignal.timeout(15000),
    });
    if (res.status !== 200) return null;
    const summary = summariseNowcastFile(JSON.parse(await res.text()), measure);
    if (summary) memo.set(measure, { at: now, summary });
    return summary;
  } catch {
    return null;
  }
}

export function buildReads(q: OutsideQuestion, cq: CpiQuestion, summary: NowcastSummary): OutsideRead[] {
  const t = findTarget(summary, cq);
  if (!t) return [];
  const v = t.latest[cq.series];
  if (v === undefined) return [];
  const errors = t.errors[cq.series] ?? [];
  const name = SERIES[cq.series].name;
  const monthName = `${MONTH_NAMES[t.month]} ${t.year}`;
  const measureWords = cq.measure === "mom" ? "change from the month before" : "change from a year earlier";
  const asOfIso = (() => {
    const m = summary.asOf.match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).toISOString() : new Date().toISOString();
  })();
  const sorted = errors.map((e) => Math.abs(e)).sort((a, b) => a - b);
  const typicalMiss = sorted.length ? sorted[Math.floor(sorted.length / 2)] : null;

  const yesNo = q.outcomes.some((o) => /^yes$/i.test(o.label.trim()));
  const pairs: Array<{ label: string; t: Threshold }> = [];
  if (yesNo) {
    const th = parseThreshold(q.title);
    const yes = q.outcomes.find((o) => /^yes$/i.test(o.label.trim()));
    if (th && yes) pairs.push({ label: yes.label, t: th });
  } else {
    for (const o of q.outcomes) {
      const th = parseThreshold(o.label);
      if (th) pairs.push({ label: o.label, t: th });
    }
  }
  const inside = yesNo ? [] : pairs.filter((p) => meets(v, p.t)).map((p) => `"${p.label}"`);

  const reads: OutsideRead[] = [
    {
      id: ID,
      source: SOURCE,
      url: PAGE,
      label: `Cleveland Fed nowcast of ${monthName} ${name} (${measureWords})`,
      value: fmt(v),
      detail:
        `A "nowcast" is the Cleveland Fed's model estimate of the figure before it is published, built from daily oil and weekly gasoline prices and past inflation. ` +
        `Rounded to one decimal as the BLS publishes, it would be ${round1(v).toFixed(1)}%` +
        (inside.length ? `, which falls in ${inside.join(", ")}. ` : pairs.length && !yesNo ? ", which meets none of the listed outcomes. " : ". ") +
        (typicalMiss !== null
          ? `At this point in the month its typical miss has been about ${typicalMiss.toFixed(2)} percentage points, so it is a guide, not the answer.`
          : "It is a model estimate, not the official figure."),
      asOf: asOfIso,
    },
  ];

  for (const p of pairs) {
    if (reads.length >= 7) break;
    const ec = empiricalChance(v, errors, p.t);
    if (!ec) continue;
    reads.push({
      id: ID,
      source: SOURCE,
      url: PAGE,
      label: `Nowcast-based chance: ${p.label}`,
      value: `about ${pc(ec.chance)}`,
      detail:
        `How often the official ${name} figure would have landed in "${p.label}" if the nowcast missed the way it has in the past (${ec.hits} of ${ec.n} months since 2013). ` +
        `It ignores news the model does not see, such as shifts in rents or car prices.`,
      chance: ec.chance,
      chanceFor: p.label,
      method:
        `Added each of the nowcast's ${ec.n} past misses at the same point in the month to today's ${fmt(v)}, rounded each to one decimal as the BLS publishes, and counted the share that meet this outcome (with half a count added for smoothing).`,
      asOf: asOfIso,
    });
  }
  return reads;
}

export const readClevelandNowcast: OutsideReader = async (question, now) => {
  try {
    const cq = matchCpiQuestion(question);
    if (!cq) return [];
    const summary = await fetchNowcastSummary(cq.measure, now);
    if (!summary) return [];
    return buildReads(question, cq, summary);
  } catch {
    return [];
  }
};

export default readClevelandNowcast;

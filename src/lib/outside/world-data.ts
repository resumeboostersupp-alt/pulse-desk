// The latest official figure for a country's inflation, unemployment or GDP growth, from the statistics offices'
// own key-less services, for questions about one of those figures outside the US:
//   - the euro area and EU members: Eurostat's dissemination API (HICP, ECOICOP 2 dataset prc_hicp_minr;
//     unemployment une_rt_m; quarterly GDP namq_10_gdp);
//   - the United Kingdom: the Office for National Statistics' time-series pages (CPI D7G7 and D7OE, unemployment
//     MGSX, GDP IHYQ and IHYR), which also give the date of the next release;
//   - Canada: Statistics Canada's Web Data Service (CPI vector 41690973, unemployment 2062815, real GDP 62305752);
//   - other countries, and any "whole year" question: the World Bank's yearly figures (inflation, unemployment and
//     GDP growth), which run a year or more behind.
// The IMF DataMapper API was tried and refused this machine on 2026-12-01 (403), so it is not used.
// The figure is always for the same measure the question uses where the source has it (12-month or 1-month rate,
// quarter-on-quarter or year-on-year growth); when it does not, the reader says nothing. Policy rates are left to
// central-banks.ts and the US to bls.ts, cleveland-nowcast.ts and gdpnow.ts. Context only, never a chance: last
// month's figure is not a forecast of the next one. Requests per question: 1 or 2.

import { politeFetch } from "../polite-fetch.ts";
import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";

const UA = { "User-Agent": "PulseDesk/1.0", Accept: "application/json" };

export type Indicator = "inflation" | "unemployment" | "gdp";
export type Measure = "yoy" | "mom" | "qoq" | "qoq-annualized" | "rate" | "annual";
export type Area = { code: string; name: string; source: "eurostat" | "ons" | "statcan" | "worldbank"; eurostat?: string[]; wb: string };

const AREAS: Array<[RegExp, Area]> = [
  [/\b(euro ?zone|euro area)\b/i, { code: "EA", name: "the euro area", source: "eurostat", eurostat: ["EA21", "EA", "EA20"], wb: "EMU" }],
  [/\b(uk|united kingdom|britain|british)\b|\bu\.k\./i, { code: "UK", name: "the UK", source: "ons", wb: "GB" }],
  [/\b(canada|canadian)\b/i, { code: "CA", name: "Canada", source: "statcan", wb: "CA" }],
  [/\b(germany|german)\b/i, { code: "DE", name: "Germany", source: "eurostat", eurostat: ["DE"], wb: "DE" }],
  [/\b(france|french)\b/i, { code: "FR", name: "France", source: "eurostat", eurostat: ["FR"], wb: "FR" }],
  [/\b(italy|italian)\b/i, { code: "IT", name: "Italy", source: "eurostat", eurostat: ["IT"], wb: "IT" }],
  [/\b(spain|spanish)\b/i, { code: "ES", name: "Spain", source: "eurostat", eurostat: ["ES"], wb: "ES" }],
  [/\b(netherlands|dutch)\b/i, { code: "NL", name: "the Netherlands", source: "eurostat", eurostat: ["NL"], wb: "NL" }],
  [/\b(ireland|irish)\b/i, { code: "IE", name: "Ireland", source: "eurostat", eurostat: ["IE"], wb: "IE" }],
  [/\b(poland|polish)\b/i, { code: "PL", name: "Poland", source: "eurostat", eurostat: ["PL"], wb: "PL" }],
  [/\b(sweden|swedish)\b/i, { code: "SE", name: "Sweden", source: "eurostat", eurostat: ["SE"], wb: "SE" }],
  [/\b(japan|japanese)\b/i, { code: "JP", name: "Japan", source: "worldbank", wb: "JP" }],
  [/\b(china|chinese)\b/i, { code: "CN", name: "China", source: "worldbank", wb: "CN" }],
  [/\b(india|indian)\b/i, { code: "IN", name: "India", source: "worldbank", wb: "IN" }],
  [/\b(brazil|brazilian)\b/i, { code: "BR", name: "Brazil", source: "worldbank", wb: "BR" }],
  [/\b(mexico|mexican)\b/i, { code: "MX", name: "Mexico", source: "worldbank", wb: "MX" }],
  [/\b(argentina|argentine|argentinian)\b/i, { code: "AR", name: "Argentina", source: "worldbank", wb: "AR" }],
  [/\b(turkey|turkish|t[üu]rkiye)\b/i, { code: "TR", name: "Türkiye", source: "worldbank", wb: "TR" }],
  [/(?<!north )\b(south korea|korea|korean)\b(?![- ]north)/i, { code: "KR", name: "South Korea", source: "worldbank", wb: "KR" }],
  [/\b(south africa|south african)\b/i, { code: "ZA", name: "South Africa", source: "worldbank", wb: "ZA" }],
  [/\b(australia|australian)\b/i, { code: "AU", name: "Australia", source: "worldbank", wb: "AU" }],
  [/\b(russia|russian)\b/i, { code: "RU", name: "Russia", source: "worldbank", wb: "RU" }],
];
const US = /\b(us|usa|united states|america|american|bls|bea)\b|\bu\.s\./i;
const NOT_A_FIGURE =
  /\b(core|recession|policy rate|interest rates?|bank of|central bank|reserve bank|ecb|boe|boj|tariffs?|food|gas|petrol|oil|rent|housing|wages?|youth|inflation-?adjusted|real wage|forecast by|imf|oecd|world gdp|global)\b/i;

const MONTH_IN_TITLE = /\b(january|february|march|april|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)\b/i;

/** `seasonal`: for year-on-year GDP, whether the rules settle on the seasonally adjusted figure (else unadjusted). */
export type WorldMatch = { area: Area; indicator: Indicator; measure: Measure; seasonal?: boolean };

/** What official figure a question is about: one area, one indicator, one measure; null when unsure. */
export function matchWorld(q: OutsideQuestion): WorldMatch | null {
  const title = q.title ?? "";
  const rules = q.rules ?? "";
  const hits = AREAS.filter(([re]) => re.test(title));
  if (hits.length !== 1 || US.test(title)) return null;
  if (NOT_A_FIGURE.test(title)) return null;
  let area = hits[0][1];
  const indicator: Indicator | null = /\b(inflation|cpi|hicp|consumer prices?)\b/i.test(title)
    ? "inflation"
    : /\b(unemployment|jobless)\b/i.test(title)
      ? "unemployment"
      : /\b(gdp|gross domestic product)\b/i.test(title)
        ? "gdp"
        : null;
  if (!indicator) return null;
  const both = `${title} ${rules}`;
  // A whole year's figure (the yearly average or a full-year growth rate), unless the rules settle on one month's
  // 12-month rate ("over the 12-month period ending December 2026"), which is the monthly measure.
  const yearly = /\bannual\b.*\b20\d\d\b|\bin 20\d\d\??$|\bfull[- ]year\b|\bfor (the year )?20\d\d\??$/i.test(title);
  const twelveMonth = /\b12-month (period|rate|change)\b|\byear[- ]over[- ]year\b|\byear on year\b/i.test(rules);
  let measure: Measure;
  if (indicator === "unemployment") {
    if (yearly) return null;
    measure = "rate";
  } else if (indicator === "inflation") {
    if (/\b(monthly|mom|m\/m|month[- ]over[- ]month|month[- ]on[- ]month)\b/i.test(title)) measure = "mom";
    else if (yearly && !twelveMonth) measure = "annual";
    else measure = "yoy";
  } else {
    if (yearly) measure = "annual";
    else if (/\bannuali[sz]ed\b/i.test(both)) measure = "qoq-annualized";
    else if (/\b(qoq|q\/q|quarter[- ]on[- ](the )?(previous|prior|preceding)[- ]quarter|quarter[- ]over[- ]quarter|compared with the most recent quarter)\b/i.test(both)) measure = "qoq";
    else if (/\b(yoy|y\/y|year[- ]on[- ]year|year[- ]over[- ]year|same quarter (of |in )?(the )?(previous|prior) year|same quarter a year earlier)\b/i.test(both)) measure = "yoy";
    else return null;
  }
  // Yearly figures, and countries without a monthly service, come from the World Bank. It has only yearly
  // figures, so a one-month, one-quarter or unemployment question about those countries gets nothing, and a
  // 12-month inflation question for a whole year gets the yearly average with that difference spelled out.
  if (measure === "annual") area = { ...area, source: "worldbank" };
  if (area.source === "worldbank") {
    if (indicator === "unemployment" || measure === "mom" || (indicator === "gdp" && measure !== "annual")) return null;
    // One month or one quarter is not a yearly figure ("may" only next to a year, since it is also a verb).
    if (MONTH_IN_TITLE.test(title) || /\bmay\s+20\d\d\b|\bq[1-4]\b|\bquarter/i.test(title)) return null;
    measure = "annual";
  }
  if (measure === "qoq-annualized" && area.source !== "statcan") return null;
  if (indicator === "gdp" && measure === "yoy") {
    // "not seasonally adjusted" also contains "seasonally adjusted": look for the negative first. Rules that name
    // both, or neither while stating rules, are not plain enough to choose a series.
    const nsa = /\b(not|non)[- ]seasonally[- ]adjusted\b|\bseasonally unadjusted\b|\bunadjusted\b/i.test(rules);
    const sa = /\bseasonally(?: and calendar)?[- ]adjusted\b/i.test(rules.replace(/\b(not|non)[- ]seasonally[- ]adjusted\b/gi, ""));
    if (nsa && sa) return null;
    return { area, indicator, measure, seasonal: !rules.trim() || sa };
  }
  return { area, indicator, measure };
}

/** "2026-11" -> "November 2026"; "2026-Q3" -> "Q3 2026". */
export function eurostatPeriod(t: string): string {
  const m = t.match(/^(\d{4})-(\d{2})$/);
  if (m) return `${["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][Number(m[2]) - 1]} ${m[1]}`;
  const q = t.match(/^(\d{4})-Q([1-4])$/);
  return q ? `Q${q[2]} ${q[1]}` : t;
}

/** One published figure: the period it covers, its value (percent), and when it was published if known. */
export type Figure = { period: string; value: number };
export type Series = { latest: Figure; previous: Figure | null; updated: string | null; nextRelease: string | null };

// ---------------------------------------------------------------------------------------------------------------
// Parsers.
// ---------------------------------------------------------------------------------------------------------------

/** Eurostat JSON-stat 2.0, filtered to one series per geo: the geo (by preference) with the latest period. */
export function parseEurostat(json: unknown, geoPreference: string[]): Series | null {
  try {
    const j = json as { id: string[]; size: number[]; value: Record<string, number>; dimension: Record<string, { category: { index: Record<string, number> } }>; updated?: string };
    if (!Array.isArray(j?.id) || !Array.isArray(j?.size) || !j.value || !j.dimension) return null;
    const timeAt = j.id.indexOf("time");
    const geoAt = j.id.indexOf("geo");
    if (timeAt < 0 || geoAt < 0) return null;
    // Every other dimension must be filtered to one value.
    if (j.size.some((s, i) => i !== timeAt && i !== geoAt && s !== 1)) return null;
    const strides = j.size.map((_, i) => j.size.slice(i + 1).reduce((a, b) => a * b, 1));
    const times = Object.entries(j.dimension.time.category.index).sort((a, b) => a[1] - b[1]).map(([k]) => k);
    const geos = j.dimension.geo.category.index;
    let best: { geo: string; points: Figure[] } | null = null;
    for (const geo of geoPreference) {
      const gi = geos[geo];
      if (gi === undefined) continue;
      const points: Figure[] = [];
      times.forEach((t, ti) => {
        const v = j.value[String(gi * strides[geoAt] + ti * strides[timeAt])];
        if (typeof v === "number" && Number.isFinite(v)) points.push({ period: eurostatPeriod(t), value: v, key: t } as Figure & { key: string });
      });
      if (!points.length) continue;
      const key = (f: Figure) => (f as Figure & { key: string }).key;
      if (!best || key(points[points.length - 1]) > key(best.points[best.points.length - 1])) best = { geo, points };
    }
    if (!best) return null;
    const p = best.points.map((f) => ({ period: f.period, value: f.value }));
    return { latest: p[p.length - 1], previous: p.length > 1 ? p[p.length - 2] : null, updated: typeof j.updated === "string" ? j.updated : null, nextRelease: null };
  } catch {
    return null;
  }
}

const MON3 = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const MONTH_FULL = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** ONS labels in plain words: "2026 OCT" -> "October 2026", "2026 JUL-SEP" -> "July to September 2026", "2026 Q3" -> "Q3 2026". */
export function onsPeriod(label: string): string {
  const one = label.match(/^(\d{4}) ([A-Z]{3})$/);
  if (one && MON3.includes(one[2])) return `${MONTH_FULL[MON3.indexOf(one[2])]} ${one[1]}`;
  const span = label.match(/^(\d{4}) ([A-Z]{3})-([A-Z]{3})$/);
  if (span && MON3.includes(span[2]) && MON3.includes(span[3])) return `${MONTH_FULL[MON3.indexOf(span[2])]} to ${MONTH_FULL[MON3.indexOf(span[3])]} ${span[1]}`;
  const q = label.match(/^(\d{4}) (Q[1-4])$/);
  return q ? `${q[2]} ${q[1]}` : label;
}

/** An ONS time-series "/data" JSON: the last two months or quarters, the release date and the next release. */
export function parseOns(json: unknown, freq: "months" | "quarters"): Series | null {
  try {
    const j = json as Record<string, unknown> & { description?: { releaseDate?: string; nextRelease?: string } };
    const rows = (j?.[freq] as Array<{ label?: string; date?: string; value?: string; updateDate?: string }> | undefined) ?? [];
    const pts = rows.filter((r) => r && r.value !== "" && Number.isFinite(Number(r.value))).map((r) => ({ period: onsPeriod(String(r.label ?? r.date ?? "")), value: Number(r.value), updated: r.updateDate ?? null }));
    if (!pts.length) return null;
    const last = pts[pts.length - 1];
    return {
      latest: { period: last.period, value: last.value },
      previous: pts.length > 1 ? { period: pts[pts.length - 2].period, value: pts[pts.length - 2].value } : null,
      updated: j.description?.releaseDate ?? last.updated,
      nextRelease: typeof j.description?.nextRelease === "string" && j.description.nextRelease.trim() ? j.description.nextRelease.trim() : null,
    };
  } catch {
    return null;
  }
}

export type StatcanPoint = { refPer: string; value: number; releaseTime: string | null };

/** Statistics Canada WDS getDataFromVectorsAndLatestNPeriods: vector id -> points, oldest first. */
export function parseStatcan(json: unknown): Map<number, StatcanPoint[]> | null {
  if (!Array.isArray(json)) return null;
  const out = new Map<number, StatcanPoint[]>();
  for (const item of json as Array<{ status?: string; object?: { vectorId?: number; vectorDataPoint?: Array<Record<string, unknown>> } }>) {
    if (item?.status !== "SUCCESS" || typeof item.object?.vectorId !== "number") continue;
    const pts = (item.object.vectorDataPoint ?? [])
      .filter((p) => typeof p.refPer === "string" && typeof p.value === "number" && Number.isFinite(p.value))
      .map((p) => ({ refPer: String(p.refPer), value: Number(p.value), releaseTime: typeof p.releaseTime === "string" ? p.releaseTime : null }))
      .sort((a, b) => (a.refPer < b.refPer ? -1 : 1));
    if (pts.length) out.set(item.object.vectorId, pts);
  }
  return out.size ? out : null;
}

const round1 = (x: number) => Math.round(x * 10) / 10;

/** Percent change from an index, rounded to one decimal as the agencies publish it. */
export function pctChange(now: number, then: number): number {
  return round1((now / then - 1) * 100);
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "2026-07-01" -> "October 2026" (monthly) or "Q3 2026" (quarterly). */
export function statcanPeriod(refPer: string, quarterly: boolean): string {
  const [y, m] = refPer.split("-").map(Number);
  return quarterly ? `Q${Math.floor((m - 1) / 3) + 1} ${y}` : `${MONTHS[m - 1]} ${y}`;
}

/** A Statistics Canada series as the measure the question uses, from the raw points. */
export function statcanSeries(points: StatcanPoint[], indicator: Indicator, measure: Measure): Series | null {
  const n = points.length;
  const quarterly = indicator === "gdp";
  const at = (i: number) => points[i];
  const make = (i: number): Figure | null => {
    if (i < 0) return null;
    if (indicator === "unemployment") return { period: statcanPeriod(at(i).refPer, false), value: at(i).value };
    const lag = measure === "yoy" ? (quarterly ? 4 : 12) : 1;
    if (i - lag < 0) return null;
    const ratio = at(i).value / at(i - lag).value;
    const value = measure === "qoq-annualized" ? round1((ratio ** 4 - 1) * 100) : pctChange(at(i).value, at(i - lag).value);
    // Months must follow each other exactly (no gap in the data).
    const [y1, m1] = at(i).refPer.split("-").map(Number);
    const [y0, m0] = at(i - lag).refPer.split("-").map(Number);
    if ((y1 - y0) * 12 + (m1 - m0) !== lag * (quarterly ? 3 : 1)) return null;
    return { period: statcanPeriod(at(i).refPer, quarterly), value };
  };
  const latest = make(n - 1);
  if (!latest) return null;
  return { latest, previous: make(n - 2), updated: at(n - 1).releaseTime, nextRelease: null };
}

/** World Bank API v2 JSON: the latest two years with a value. */
export function parseWorldBank(json: unknown): Series | null {
  try {
    const rows = (json as unknown[])?.[1] as Array<{ date?: string; value?: number | null }> | undefined;
    if (!Array.isArray(rows)) return null;
    const pts = rows.filter((r) => typeof r?.value === "number" && Number.isFinite(r.value) && /^\d{4}$/.test(String(r.date))).map((r) => ({ period: String(r.date), value: r.value as number })).sort((a, b) => (a.period < b.period ? -1 : 1));
    if (!pts.length) return null;
    const lastUpdated = ((json as unknown[])?.[0] as { lastupdated?: string } | undefined)?.lastupdated ?? null;
    return { latest: pts[pts.length - 1], previous: pts.length > 1 ? pts[pts.length - 2] : null, updated: lastUpdated, nextRelease: null };
  } catch {
    return null;
  }
}

/**
 * Many countries' yearly figures from one World Bank answer (api/v2/country/US;EMU;.../indicator/X?format=json):
 * country id -> year -> value, plus the file's lastupdated. For the model-sources features (model-features.ts); the
 * same host and User-Agent as the question reader above. Null on any other shape.
 */
export type WorldBankHistory = { updated: string | null; byCountry: Record<string, Record<number, number>> };
export function parseWorldBankHistory(json: unknown): WorldBankHistory | null {
  const head = Array.isArray(json) ? (json[0] as { lastupdated?: unknown } | undefined) : undefined;
  const rows = Array.isArray(json) ? (json[1] as Array<{ country?: { id?: unknown }; countryiso3code?: unknown; date?: unknown; value?: unknown }> | undefined) : undefined;
  if (!Array.isArray(rows)) return null;
  const byCountry: Record<string, Record<number, number>> = {};
  for (const r of rows) {
    const id = typeof r?.country?.id === "string" ? r.country.id : null;
    const year = /^\d{4}$/.test(String(r?.date)) ? Number(r.date) : null;
    if (!id || year == null || typeof r.value !== "number" || !Number.isFinite(r.value)) continue;
    (byCountry[id] ??= {})[year] = r.value;
    // Aggregates answer under a two-letter id of their own (the euro area "EMU" comes back as "XC"), so each row is
    // also kept under its three-letter code, which is the code the request used.
    const iso3 = typeof r.countryiso3code === "string" ? r.countryiso3code : null;
    if (iso3 && iso3 !== id) (byCountry[iso3] ??= {})[year] = r.value;
  }
  return { updated: typeof head?.lastupdated === "string" ? head.lastupdated : null, byCountry };
}

export const WB_HISTORY_COUNTRIES = ["US", "EMU", "GB", "JP", "AU", "NZ", "CA", "CH"] as const;
export const worldBankHistoryUrl = (indicator: string, from: number, to: number) =>
  `https://api.worldbank.org/v2/country/${WB_HISTORY_COUNTRIES.join(";")}/indicator/${indicator}?format=json&date=${from}:${to}&per_page=500`;

/** One request; null on any failure (failure-silent). */
export async function fetchWorldBankHistory(indicator: string, from: number, to: number, fetchImpl: typeof fetch = fetch): Promise<WorldBankHistory | null> {
  try {
    const res = await fetchImpl(worldBankHistoryUrl(indicator, from, to), { headers: UA, signal: AbortSignal.timeout(15_000) });
    if (!res.ok) {
      await res.body?.cancel().catch(() => undefined);
      return null;
    }
    return parseWorldBankHistory(await res.json());
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Where each figure lives.
// ---------------------------------------------------------------------------------------------------------------

type Plan = { kind: "json" | "statcan"; urls: string[]; page: string; source: string; what: string; body?: string; freq?: "months" | "quarters" };

const EUROSTAT = "https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data";
const ONS = "https://www.ons.gov.uk";
const WB_INDICATOR: Partial<Record<Indicator, string>> = { inflation: "FP.CPI.TOTL.ZG", gdp: "NY.GDP.MKTP.KD.ZG" };

const WHAT: Record<Indicator, Record<string, string>> = {
  inflation: { yoy: "consumer price inflation over 12 months", mom: "consumer price change over one month", annual: "consumer price inflation, yearly average" },
  unemployment: { rate: "unemployment rate (seasonally adjusted)" },
  gdp: { qoq: "real GDP growth on the previous quarter", yoy: "real GDP growth on the same quarter a year earlier", "qoq-annualized": "real GDP growth on the previous quarter, annualized", annual: "real GDP growth over the year" },
};

export function planFor(m: WorldMatch): Plan | null {
  const what = WHAT[m.indicator][m.measure];
  if (!what) return null;
  const { area } = m;
  if (area.source === "eurostat") {
    const geo = (area.eurostat ?? []).map((g) => `geo=${g}`).join("&");
    if (m.indicator === "inflation") {
      const unit = m.measure === "mom" ? "RCH_M" : "RCH_A";
      return { kind: "json", urls: [`${EUROSTAT}/prc_hicp_minr?${geo}&unit=${unit}&coicop18=TOTAL&lastTimePeriod=3`], page: "https://ec.europa.eu/eurostat/databrowser/view/prc_hicp_minr/default/table", source: "Eurostat (HICP)", what };
    }
    if (m.indicator === "unemployment") {
      return { kind: "json", urls: [`${EUROSTAT}/une_rt_m?${geo}&s_adj=SA&age=TOTAL&sex=T&unit=PC_ACT&lastTimePeriod=3`], page: "https://ec.europa.eu/eurostat/databrowser/view/une_rt_m/default/table", source: "Eurostat (labour force survey)", what };
    }
    const unit = m.measure === "qoq" ? "CLV_PCH_PRE" : "CLV_PCH_SM";
    // Year-on-year growth comes seasonally adjusted or not, as the question's rules say (Destatis' headline is not).
    const sAdj = m.measure === "yoy" && m.seasonal === false ? "NSA" : "SCA";
    const whatAdj = m.measure === "yoy" ? `${what} (${sAdj === "NSA" ? "not seasonally adjusted" : "seasonally adjusted"})` : what;
    return { kind: "json", urls: [`${EUROSTAT}/namq_10_gdp?${geo}&unit=${unit}&s_adj=${sAdj}&na_item=B1GQ&lastTimePeriod=3`], page: "https://ec.europa.eu/eurostat/databrowser/view/namq_10_gdp/default/table", source: "Eurostat (national accounts)", what: whatAdj };
  }
  if (area.source === "ons") {
    if (m.indicator === "inflation") {
      const path = m.measure === "mom" ? "/economy/inflationandpriceindices/timeseries/d7oe/mm23" : "/economy/inflationandpriceindices/timeseries/d7g7/mm23";
      return { kind: "json", urls: [`${ONS}${path}/data`], page: `${ONS}${path}`, source: "Office for National Statistics", what, freq: "months" };
    }
    if (m.indicator === "unemployment") {
      const path = "/employmentandlabourmarket/peoplenotinwork/unemployment/timeseries/mgsx/lms";
      return { kind: "json", urls: [`${ONS}${path}/data`], page: `${ONS}${path}`, source: "Office for National Statistics", what, freq: "months" };
    }
    const cdid = m.measure === "qoq" ? "ihyq" : "ihyr";
    // The first estimate (dataset PN2) and the full quarterly accounts (QNA): whichever was published last.
    return { kind: "json", urls: [`${ONS}/economy/grossdomesticproductgdp/timeseries/${cdid}/pn2/data`, `${ONS}/economy/grossdomesticproductgdp/timeseries/${cdid}/qna/data`], page: `${ONS}/economy/grossdomesticproductgdp/timeseries/${cdid}/pn2`, source: "Office for National Statistics", what, freq: "quarters" };
  }
  if (area.source === "statcan") {
    const [vector, n, pid] =
      m.indicator === "inflation" ? [41690973, m.measure === "mom" ? 3 : 14, "1810000401"] : m.indicator === "unemployment" ? [2062815, 2, "1410028701"] : [62305752, 6, "3610010401"];
    return {
      kind: "statcan",
      urls: ["https://www150.statcan.gc.ca/t1/wds/rest/getDataFromVectorsAndLatestNPeriods"],
      body: JSON.stringify([{ vectorId: vector, latestN: n }]),
      page: `https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=${pid}`,
      source: "Statistics Canada",
      what,
    };
  }
  const ind = WB_INDICATOR[m.indicator];
  if (!ind || m.measure !== "annual") return null;
  return { kind: "json", urls: [`https://api.worldbank.org/v2/country/${area.wb}/indicator/${ind}?format=json&mrv=3`], page: `https://data.worldbank.org/indicator/${ind}?locations=${area.wb}`, source: "World Bank (yearly data)", what: m.indicator === "inflation" ? WHAT.inflation.annual : WHAT.gdp.annual };
}

// ---------------------------------------------------------------------------------------------------------------
// The read.
// ---------------------------------------------------------------------------------------------------------------

const fmt = (x: number) => `${x.toFixed(1)}%`;

export function buildWorldRead(args: { match: WorldMatch; plan: Plan; series: Series; now: number }): OutsideRead {
  const { match, plan, series, now } = args;
  const { latest, previous } = series;
  const yearly = plan.source.startsWith("World Bank");
  const next = series.nextRelease ? ` The next figure is due ${series.nextRelease}.` : "";
  const limit = yearly
    ? "These are yearly figures, published a year or more after the year ends, and the measure can differ from the one this question settles on (for example a yearly average rather than December's 12-month rate)."
    : "This is the latest figure already published, not a forecast of the next one; figures can be revised after first release.";
  const asOfMs = series.updated ? Date.parse(series.updated.length === 16 ? `${series.updated}:00Z` : series.updated) : NaN;
  return {
    id: "world-data",
    source: plan.source,
    url: plan.page,
    label: `Latest official figure: ${match.area.name}, ${plan.what}`,
    value: `${fmt(latest.value)} for ${latest.period}${previous ? ` (${fmt(previous.value)} for ${previous.period})` : ""}`,
    detail: `${plan.source} puts ${match.area.name}'s ${plan.what} at ${fmt(latest.value)} for ${latest.period}${previous ? `, after ${fmt(previous.value)} for ${previous.period}` : ""}.${next} ${limit}`,
    asOf: Number.isFinite(asOfMs) ? new Date(asOfMs).toISOString() : new Date(now).toISOString(),
  };
}

async function getJson(url: string, body?: string): Promise<unknown | null> {
  try {
    const res = await politeFetch(url, {
      method: body ? "POST" : "GET",
      headers: body ? { ...UA, "Content-Type": "application/json" } : UA,
      body,
      signal: AbortSignal.timeout(8000),
    });
    if (res.status !== 200) return null;
    const text = await res.text();
    if (/^\s*</.test(text)) return null;
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export const readWorldData: OutsideReader = async (question, now) => {
  try {
    const match = matchWorld(question);
    if (!match) return [];
    const plan = planFor(match);
    if (!plan) return [];
    let series: Series | null = null;
    if (plan.kind === "statcan") {
      const pts = parseStatcan(await getJson(plan.urls[0], plan.body));
      const first = pts ? [...pts.values()][0] : null;
      series = first ? statcanSeries(first, match.indicator, match.measure) : null;
    } else if (match.area.source === "eurostat" && plan.source.startsWith("Eurostat")) {
      series = parseEurostat(await getJson(plan.urls[0]), match.area.eurostat ?? []);
    } else if (plan.freq) {
      const all = await Promise.all(plan.urls.map((u) => getJson(u)));
      for (const j of all) {
        const s = parseOns(j, plan.freq);
        if (s && (!series || (s.updated ?? "") > (series.updated ?? ""))) series = s;
      }
    } else {
      series = parseWorldBank(await getJson(plan.urls[0]));
    }
    if (!series) return [];
    return [buildWorldRead({ match, plan, series, now })];
  } catch {
    return [];
  }
};

export default readWorldData;

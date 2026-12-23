// US Energy Information Administration open data (api.eia.gov, API v2, free key from
// https://www.eia.gov/opendata/register.php): the weekly US retail price of regular gasoline and of diesel, and the
// daily spot price of WTI crude, Brent crude and Henry Hub natural gas, for gas-price, diesel and oil/natural-gas
// price questions.
//
// KEY: EIA_API_KEY. With none set this reader returns [] and makes no request. EIA's documentation says the key "must
// always appear in the URL; it will not be detected in the HTTP headers" (https://www.eia.gov/opendata/documentation.php),
// so the request URL carries it as api_key: that URL is built inside `loadEiaSeries` only and is never returned,
// cached by, logged or put in an error. The "url" of every read is a public EIA web page.
//
// FREE TIER: EIA publishes no number; its docs say programs "must throttle the number of the requests they make per
// second and per hour" or the key is suspended for a cool-down (APIv2.1.0 technical documentation,
// https://www.eia.gov/opendata/documentation/APIv2.1.0.pdf). Terms (https://www.eia.gov/opendata/terms-of-service.php)
// allow building a service on the API, ask that EIA be named as the source, and forbid implying endorsement or
// altering content. EIA data is public domain (https://www.eia.gov/about/copyrights_reuse.php). This reader keeps each
// series 6 hours (weekly series) or 3 hours (daily series): at most five series, so at most ~40 requests a day.
//
// RESPONSE SHAPE relied on (documentation.php and APIv2.1.0.pdf p.12-14): { response: { total, dateFormat, frequency,
//   data: [ { period: "2026-11-24", <facet columns>, value: 3.061, "value-units"?: ... } ] }, request, apiVersion }.
// For the petroleum routes the data column is named "value" (requested with data[0]=value); EIA rows are known to
// carry it as a number or a numeric string, and "units" beside it; both are accepted. Rows are requested newest first
// (sort[0][column]=period&sort[0][direction]=desc) and filtered to one series with facets[series][]=<id>.
//
// Review note: EIA's own documentation shows rows only for the electricity route, where the data column is "price" with
// "price-units"; the petroleum rows' "value"/"units" names are from third-party examples of petroleum/pri/spt (RWTC rows
// with value as a string, e.g. "92.69", units "$/BBL"). RNGWHHD sits on route natural-gas/pri/fut because EIA's dnav
// table NG_PRI_FUT ("Natural Gas Spot and Futures Prices (NYMEX)", https://www.eia.gov/dnav/ng/ng_pri_fut_s1_d.htm)
// holds the Henry Hub spot row; if a live call shows otherwise, only that series gives [].
// The title must ask about a price (PRICE_CONTEXT) before an oil or natural-gas series is attached, so "Brent" the
// singer, "West Texas" the university or a gas-stove ban never get a price.
//
// Context only: no chance is stated. The read says which of the question's ranges the latest figure is in, and that
// AAA's daily average (gas-prices.ts) or the futures settlement, not this figure, is what most questions settle on.

import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";
import { bandsHolding, STATES } from "./gas-prices.ts";
import { envKey, isStopStatus } from "./env-key.ts";

export const ENV = "EIA_API_KEY";
const API = "https://api.eia.gov/v2/";

export type EiaSeriesId = "gas" | "diesel" | "wti" | "brent" | "henryhub";

export type EiaSeriesDef = {
  route: string;
  series: string;
  frequency: "weekly" | "daily";
  name: string;
  unit: string;
  page: string;
  cacheMs: number;
};

export const SERIES: Record<EiaSeriesId, EiaSeriesDef> = {
  gas: {
    route: "petroleum/pri/gnd",
    series: "EMM_EPMR_PTE_NUS_DPG",
    frequency: "weekly",
    name: "US regular gasoline, all formulations, retail (EIA weekly survey)",
    unit: "a gallon",
    page: "https://www.eia.gov/petroleum/gasdiesel/",
    cacheMs: 6 * 3600_000,
  },
  diesel: {
    route: "petroleum/pri/gnd",
    series: "EMD_EPD2D_PTE_NUS_DPG",
    frequency: "weekly",
    name: "US on-highway diesel, retail (EIA weekly survey)",
    unit: "a gallon",
    page: "https://www.eia.gov/petroleum/gasdiesel/",
    cacheMs: 6 * 3600_000,
  },
  wti: {
    route: "petroleum/pri/spt",
    series: "RWTC",
    frequency: "daily",
    name: "WTI crude oil spot price at Cushing, Oklahoma",
    unit: "a barrel",
    page: "https://www.eia.gov/dnav/pet/pet_pri_spt_s1_d.htm",
    cacheMs: 3 * 3600_000,
  },
  brent: {
    route: "petroleum/pri/spt",
    series: "RBRTE",
    frequency: "daily",
    name: "Brent crude oil spot price (Europe)",
    unit: "a barrel",
    page: "https://www.eia.gov/dnav/pet/pet_pri_spt_s1_d.htm",
    cacheMs: 3 * 3600_000,
  },
  henryhub: {
    route: "natural-gas/pri/fut",
    series: "RNGWHHD",
    frequency: "daily",
    name: "Henry Hub natural gas spot price",
    unit: "a million Btu",
    page: "https://www.eia.gov/dnav/ng/hist/rngwhhdd.htm",
    cacheMs: 3 * 3600_000,
  },
};

export type EiaPoint = { period: string; value: number };

/** Rows of one series, newest first, from an API v2 /data response. Null on any shape this does not recognise. */
export function parseEiaResponse(json: unknown, series: string): EiaPoint[] | null {
  const data = (json as { response?: { data?: unknown } } | null)?.response?.data;
  if (!Array.isArray(data)) return null;
  const out: EiaPoint[] = [];
  for (const raw of data) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as { period?: unknown; value?: unknown; series?: unknown };
    if (typeof r.series === "string" && r.series !== series) continue;
    if (typeof r.period !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(r.period)) continue;
    const v = typeof r.value === "number" ? r.value : typeof r.value === "string" && r.value.trim() !== "" ? Number(r.value) : NaN;
    if (!Number.isFinite(v) || v <= 0) continue;
    out.push({ period: r.period, value: v });
  }
  out.sort((a, b) => (a.period < b.period ? 1 : a.period > b.period ? -1 : 0));
  return out.length ? out : null;
}

const NOT_PUMP = /natural gas|\bNG\b|henry hub|jet fuel|heating oil|propane|\bgas fees?\b|\bgwei\b|ethereum|\bETH\b|gas tax|gaza|petrol|canada|europe|\bUK\b/i;
const NOT_OIL = /heating oil|olive oil|palm oil|oil (?:company|companies|stocks?|majors?|spill|rig)|exxon|chevron|shell plc|\bopec\b(?!.*price)|oilers|\bcooking oil/i;
const TOUCH = /\bhit\b|\breach\b|\btouch\b|any (?:date|day|time)|at any (?:time|point)|above or below|\bby (?:the )?end\b|\bby (?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? \d|\b(?:high|low)est\b/i;

/** The title asks about a price: the word, a dollar figure, a barrel, a settle/close, or a level to hit, top or fall below. */
const PRICE_CONTEXT = /\bprices?\b|\$\s?\d|\bbarrels?\b|\bsettle\w*|\bclos(?:e|es|ing)\b|\b(?:hit|reach|top|above|below|over|under|exceed)\s+\$?\d/i;

export type EiaMatch = { id: EiaSeriesId; touch: boolean; settlesOnEia: boolean };

/** Which EIA series a question is about, or null. */
export function matchEiaQuestion(q: Pick<OutsideQuestion, "title" | "rules">): EiaMatch | null {
  const title = q.title ?? "";
  const rules = q.rules ?? "";
  const touch = TOUCH.test(title);
  const settlesOnEia = /\bEIA\b|energy information administration|eia\.gov/i.test(rules);
  if (/\bnatural gas\b|\bhenry hub\b/i.test(title)) {
    if (/\b(storage|inventor\w*|exports?|imports?|production|LNG)\b/i.test(title)) return null;
    if (!PRICE_CONTEXT.test(title)) return null;
    return { id: "henryhub", touch, settlesOnEia };
  }
  if (/\bdiesel\b/i.test(title) && /\bprices?\b|\baverage\b|\bcost\b|\$\s?\d/i.test(title)) {
    if (STATES.test(title) || /\b(canada|europe|uk|germany|india)\b/i.test(title)) return null;
    return { id: "diesel", touch, settlesOnEia };
  }
  if (/\b(gas(?:oline)? prices?|price of (?:regular )?gas(?:oline)?|gas average|gas hit|average (?:price of )?gas(?:oline)?)\b/i.test(title)) {
    if (NOT_PUMP.test(title) || STATES.test(title) || /\b(diesel|premium|mid-?grade|E85)\b/i.test(title)) return null;
    if (/\bthan (?!\$?\d)/i.test(title)) return null;
    return { id: "gas", touch, settlesOnEia };
  }
  if (/\b(wti|west texas|crude(?: oil)?|oil prices?|price of oil|brent|oil (?:hit|close|settle|above|below|reach))\b/i.test(title)) {
    if (NOT_OIL.test(title)) return null;
    // "Brent", "West Texas" and "crude" also name people, a university and other things: a price must be asked about.
    if (!PRICE_CONTEXT.test(title)) return null;
    if (/\b(inventor\w*|stockpiles?|production|output|exports?|imports?|rig count|barrels per day|bpd|SPR|strategic petroleum)\b/i.test(title)) return null;
    return { id: /\bbrent\b/i.test(title) ? "brent" : "wti", touch, settlesOnEia };
  }
  return null;
}

const money = (n: number, id: EiaSeriesId) => `$${n.toFixed(id === "gas" || id === "diesel" ? 3 : 2)}`;

/** The read for a matched question. Pure. */
export function buildEiaRead(q: OutsideQuestion, m: EiaMatch, points: EiaPoint[], now: number): OutsideRead | null {
  const def = SERIES[m.id];
  if (!points.length) return null;
  const [p0, p1] = points;
  const span = def.frequency === "weekly" ? "the week before" : "the trading day before";
  const parts = [`${money(p0.value, m.id)} ${def.unit} on ${p0.period}`];
  if (p1) parts.push(`${money(p1.value, m.id)} ${span} (${p1.period})`);
  const { parsed, holding } = bandsHolding(p0.value, q.outcomes ?? []);
  let where = "";
  if (m.touch) where = "This question asks whether a level is reached at any point in its period, so this figure only says where the price starts from. ";
  else if (parsed > 0) where = holding.length ? `The latest figure is in the range "${holding.join('", "')}". ` : "The latest figure is in none of this question's ranges as listed. ";
  const basis = m.settlesOnEia
    ? "The question's rules name the EIA, so this series may be the one it settles on; check the rules for the exact series and date. "
    : m.id === "gas" || m.id === "diesel"
      ? "Most pump-price questions settle on AAA's daily average, which runs a few cents from EIA's Monday survey. "
      : "Most oil and gas price questions settle on the front-month futures price, which can differ from the spot price by cents to a few dollars. ";
  const lag = def.frequency === "daily" ? "EIA posts daily spot prices a few days after the fact. " : "EIA surveys stations each Monday and publishes the same day or the next. ";
  return {
    id: `eia-${m.id}`,
    source: "US Energy Information Administration",
    url: def.page,
    label: def.name,
    value: parts.join("; "),
    detail: `${where}${basis}${lag}A past price is not a forecast.`,
    asOf: Number.isFinite(Date.parse(`${p0.period}T12:00:00Z`)) ? new Date(`${p0.period}T12:00:00Z`).toISOString() : new Date(now).toISOString(),
  };
}

/** The request URL for one series. Holds the key: callers must never return, cache by or log it. */
function requestUrl(def: EiaSeriesDef, key: string): string {
  const p = new URLSearchParams();
  p.set("api_key", key);
  p.set("frequency", def.frequency);
  p.append("data[0]", "value");
  p.append("facets[series][]", def.series);
  p.set("sort[0][column]", "period");
  p.set("sort[0][direction]", "desc");
  p.set("offset", "0");
  p.set("length", "10");
  return `${API}${def.route}/data/?${p.toString()}`;
}

const memo = new Map<EiaSeriesId, { at: number; points: EiaPoint[] }>();
/** Series that just failed (not 200, unreadable, thrown): not asked again for FAIL_MS, so a bad day is not one request per question. */
const failed = new Map<EiaSeriesId, number>();
/** Requests in flight, so questions read at the same moment share one request. */
const pending = new Map<EiaSeriesId, Promise<EiaPoint[] | null>>();
const FAIL_MS = 15 * 60_000;
let stopped = false;
let stopStatus: number | null = null;
/** audit12: the refusal status that stopped this server's EIA reads (null while it reads), so a caller can pause and say so. */
export const eiaStopStatus = (): number | null => (stopped ? stopStatus : null);

/** Test hook: forget the cache and the stop flag. */
export function resetEiaForTests(): void {
  memo.clear();
  failed.clear();
  pending.clear();
  stopped = false;
  stopStatus = null;
}

/** One series, newest first. Null with no key, after a 429/403, or on any failure. Never throws. */
export async function loadEiaSeries(id: EiaSeriesId, now: number, fetcher: typeof fetch = fetch): Promise<EiaPoint[] | null> {
  const key = envKey(ENV);
  if (!key || stopped) return null;
  const def = SERIES[id];
  const hit = memo.get(id);
  if (hit && now - hit.at < def.cacheMs) return hit.points;
  const fail = failed.get(id);
  if (fail != null && now - fail < FAIL_MS) return null;
  const inflight = pending.get(id);
  if (inflight) return inflight;
  const run = (async (): Promise<EiaPoint[] | null> => {
    try {
      // The URL holds the key, so the request goes as a Request object: the shared fetch memo (src/lib/fetch-memo.ts)
      // passes Request objects straight through and never stores their address as a memo key.
      const req = new Request(requestUrl(def, key), { headers: { Accept: "application/json", "User-Agent": "PulseDesk/1.0" }, signal: AbortSignal.timeout(8000) });
      const res = await fetcher(req);
      if (isStopStatus(res.status)) {
        stopped = true;
        stopStatus = res.status;
        return null;
      }
      const points = res.status === 200 ? parseEiaResponse(await res.json(), def.series) : null;
      if (points) memo.set(id, { at: now, points });
      else failed.set(id, now);
      return points;
    } catch {
      failed.set(id, now);
      return null;
    }
  })();
  pending.set(id, run);
  try {
    return await run;
  } finally {
    pending.delete(id);
  }
}

export const eiaEnergyReader: OutsideReader = async (question, now) => {
  try {
    if (!envKey(ENV)) return [];
    const m = matchEiaQuestion(question);
    if (!m) return [];
    if (question.closesAt && Date.parse(question.closesAt) < now - 86_400_000) return [];
    const points = await loadEiaSeries(m.id, now);
    if (!points) return [];
    const read = buildEiaRead(question, m, points, now);
    return read ? [read] : [];
  } catch {
    return [];
  }
};

export default eiaEnergyReader;

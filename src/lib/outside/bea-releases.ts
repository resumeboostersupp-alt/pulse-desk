// US Bureau of Economic Analysis data API (apps.bea.gov/api, free UserID from https://apps.bea.gov/api/signup/): the
// latest published quarterly change in real GDP and the latest monthly PCE price index (headline and core), for
// questions on the next GDP or PCE release. Context only: the last released figure and its release date, never a
// chance (the GDPNow and Cleveland Fed readers carry the forecasts).
//
// KEY: BEA_API_KEY (the 36-character UserID). With none set this reader returns [] and makes no request. BEA documents
// the UserID only as a query parameter ("https://apps.bea.gov/api/data/?&UserID=Your-36Character-Key&method=GetData
// ..."), so it travels in the request URL; that URL is built inside `loadBeaTable` only and is never returned, cached
// by, logged or put in an error.
//
// FREE TIER (BEA API User Guide, April 20 2026, https://apps.bea.gov/api/_pdf/bea_web_service_api_user_guide.pdf,
// "API Calling Limits"): 100 requests a minute, 100 MB a minute, 30 errors a minute; over any of them, every request
// errors for about a minute, with HTTP 429 and a Retry-After header. Registration needs a name, a real email and
// acceptance of BEA's terms of service. This reader keeps each table 6 hours (the figures change once a month); it
// reads at most two tables, so at most 8 requests a day. A 429 or 403 stops it for the life of the process.
//
// RESPONSE SHAPE relied on (same guide, GetData examples and Appendix B "NIPA Dataset Result Data"):
//   { BEAAPI: { Request: {...}, Results: { Dimensions: [...], Data: [ { TableName: "T10101", SeriesCode: "A191RL",
//     LineNumber: "1", LineDescription: "Gross domestic product", TimePeriod: "2026Q3", METRIC_NAME: "...",
//     CL_UNIT: "...", UNIT_MULT: "0", DataValue: "4.3", NoteRef: "T10101" }, ... ],
//     Notes: [ { NoteRef: "...", NoteText: "... Last updated: February 5, 2026 ..." } ] } } }
// Line names checked against BEA's own series names as mirrored by DBnomics (https://db.nomics.world/BEA/NIPA-T20804):
// line 1 "Personal consumption expenditures (PCE)", line 25 "PCE excluding food and energy"; the table title there
// carries "- LastRevised: November 25, 2026", the note form noteDate reads.
// TimePeriod is YYYY, YYYYQn or YYYYMx; DataValue is "formatted with commas". An error comes back as
// { BEAAPI: { Request, Results: { Error: { APIErrorCode, APIErrorDescription } } } }.
//
// Tables: T10101 (Table 1.1.1, percent change from preceding period in real GDP, quarterly, seasonally adjusted at
// annual rates; line 1 "Gross domestic product") and T20804 (Table 2.8.4, price indexes for PCE by major type of
// product, monthly; the lines "Personal consumption expenditures (PCE)" and "PCE excluding food and energy").

import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";
import { percents, withoutMonthlyReport } from "./bls.ts";
import { envKey, isStopStatus } from "./env-key.ts";

export const ENV = "BEA_API_KEY";
const API = "https://apps.bea.gov/api/data/";
const CACHE_MS = 6 * 3600_000;
const GDP_PAGE = "https://www.bea.gov/data/gdp/gross-domestic-product";
const PCE_PAGE = "https://www.bea.gov/data/personal-consumption-expenditures-price-index";

export type BeaRow = { line: string; description: string; period: string; value: number };
export type BeaTable = { rows: BeaRow[]; updated: string | null };

/** "2026Q3" → { year, q }, "2026M10"/"2026M1" → { year, m (0-11) }. */
export function parsePeriod(p: string): { year: number; q?: number; m?: number } | null {
  let mm = p.match(/^(\d{4})Q([1-4])$/);
  if (mm) return { year: Number(mm[1]), q: Number(mm[2]) };
  mm = p.match(/^(\d{4})M(\d{1,2})$/);
  if (mm && Number(mm[2]) >= 1 && Number(mm[2]) <= 12) return { year: Number(mm[1]), m: Number(mm[2]) - 1 };
  return null;
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** A "Last updated: February 5, 2026" / "LastRevised: October 30, 2026" date in the notes, as YYYY-MM-DD. */
export function noteDate(notes: unknown): string | null {
  if (!Array.isArray(notes)) return null;
  for (const n of notes) {
    const t = typeof (n as { NoteText?: unknown })?.NoteText === "string" ? (n as { NoteText: string }).NoteText : "";
    const m = t.match(/last\s*(?:revised|updated)(?:\s+on)?\s*:?\s*([A-Z][a-z]+)\.?\s+(\d{1,2}),?\s+(\d{4})/i);
    if (!m) continue;
    const mi = MONTHS.findIndex((x) => x.toLowerCase().startsWith(m[1].toLowerCase().slice(0, 3)));
    if (mi < 0) continue;
    return `${m[3]}-${String(mi + 1).padStart(2, "0")}-${m[2].padStart(2, "0")}`;
  }
  return null;
}

/** The data rows of a GetData response. Null on an error result or any shape this does not recognise. */
export function parseBeaResponse(json: unknown, table: string): BeaTable | null {
  const results = (json as { BEAAPI?: { Results?: unknown; Error?: unknown } } | null)?.BEAAPI?.Results as
    | { Data?: unknown; Notes?: unknown; Error?: unknown }
    | Array<{ Data?: unknown; Notes?: unknown }>
    | undefined;
  if (!results) return null;
  const r = Array.isArray(results) ? results[0] : results;
  if (!r || (r as { Error?: unknown }).Error || !Array.isArray(r.Data)) return null;
  const rows: BeaRow[] = [];
  for (const raw of r.Data) {
    const d = raw as { TableName?: unknown; LineNumber?: unknown; LineDescription?: unknown; TimePeriod?: unknown; DataValue?: unknown };
    if (typeof d?.TableName === "string" && d.TableName !== table) continue;
    if (typeof d?.TimePeriod !== "string" || !parsePeriod(d.TimePeriod)) continue;
    const v = typeof d.DataValue === "string" ? Number(d.DataValue.replace(/,/g, "")) : typeof d.DataValue === "number" ? d.DataValue : NaN;
    if (!Number.isFinite(v)) continue;
    rows.push({ line: String(d.LineNumber ?? ""), description: typeof d.LineDescription === "string" ? d.LineDescription.trim() : "", period: d.TimePeriod, value: v });
  }
  return rows.length ? { rows, updated: noteDate(r.Notes) } : null;
}

function order(a: BeaRow, b: BeaRow): number {
  const pa = parsePeriod(a.period)!;
  const pb = parsePeriod(b.period)!;
  return pb.year - pa.year || (pb.q ?? pb.m ?? 0) - (pa.q ?? pa.m ?? 0);
}

/** One line's rows, newest first. */
export function lineRows(t: BeaTable, pick: (r: BeaRow) => boolean): BeaRow[] {
  return t.rows.filter(pick).sort(order);
}

const NON_US =
  /\b(uk|u\.k\.|britain|british|england|euro ?zone|euro area|europe\w*|eu|canada|canadian|japan\w*|china|chinese|germany|german|australia\w*|new zealand|india|mexico|brazil|france|french|italy|spain|korea\w*|russia\w*|turkey|switzerland|swiss|world|global|state|county|metro\w*)\b/i;

export type BeaMatch = { topic: "gdp" } | { topic: "pce"; core: boolean; measure: "mom" | "yoy" };

/** Whether a question is about US GDP or the PCE price index, and which figure. */
export function matchBeaQuestion(q: Pick<OutsideQuestion, "title" | "rules" | "outcomes">): BeaMatch | null {
  const t = q.title ?? "";
  if (NON_US.test(t)) return null;
  if (/\bgdp\b|gross domestic product/i.test(t)) {
    if (/\bgdp ?now\b|per capita|nominal|by industry|\bgdi\b|deflator|price index/i.test(t)) return null;
    return { topic: "gdp" };
  }
  if (/\bpce\b|personal consumption expenditures?/i.test(t)) {
    if (/\b(spending|outlays|real|income|saving)\b/i.test(t) && !/\b(price|inflation|index)\b/i.test(t)) return null;
    const core = /\bcore\b|excluding food|ex(?:\.|cl\.?)? food|less food/i.test(t);
    const YOY = /year[- ]over[- ]year|\byoy\b|12[- ]month|twelve[- ]month|annual(?!ized)|from a year (?:earlier|ago)/i;
    const MOM = /month[- ]over[- ]month|\bm\/?o\/?m\b|monthly|one[- ]month|from the (?:previous|prior) month/i;
    const ty = YOY.test(t), tm = MOM.test(t);
    let measure: "mom" | "yoy" | null = ty !== tm ? (ty ? "yoy" : "mom") : null;
    if (!measure) {
      const rules = withoutMonthlyReport(q.rules ?? "");
      const ry = YOY.test(rules), rm = MOM.test(rules);
      if (ry !== rm) measure = ry ? "yoy" : "mom";
    }
    const xs = percents(`${t} ${(q.outcomes ?? []).map((o) => o.label).join(" ")}`);
    const looksMom = xs.length > 0 && xs.every((x) => Math.abs(x) <= 1.2);
    const looksYoy = xs.length > 0 && xs.every((x) => x >= 1.5);
    if (!measure) measure = looksMom ? "mom" : looksYoy ? "yoy" : null;
    else if ((measure === "mom" && looksYoy) || (measure === "yoy" && looksMom)) return null;
    if (!measure) return null;
    return { topic: "pce", core, measure };
  }
  return null;
}

const sign = (x: number) => `${x > 0 ? "+" : x < 0 ? "-" : ""}${Math.abs(x).toFixed(1)}`;
const pct = (newer: number, older: number) => Math.round(((newer / older - 1) * 100 + 1e-9) * 10) / 10;
const qName = (p: string) => {
  const x = parsePeriod(p)!;
  return x.q ? `Q${x.q} ${x.year}` : `${MONTHS[x.m!]} ${x.year}`;
};
const released = (d: string | null) => (d ? `BEA's table says it was last updated ${d}. ` : "");

/** The read for a matched question. Pure. */
export function buildBeaRead(m: BeaMatch, table: BeaTable, now: number): OutsideRead | null {
  const already = "This is the last figure already published, not a forecast of the next one, and BEA revises each quarter's and month's figures in later releases.";
  const asOf = table.updated ? new Date(`${table.updated}T12:00:00Z`).toISOString() : new Date(now).toISOString();
  if (m.topic === "gdp") {
    const rows = lineRows(table, (r) => r.line === "1" || /^gross domestic product$/i.test(r.description)).filter((r) => parsePeriod(r.period)?.q);
    if (rows.length < 2) return null;
    const [a, b] = rows;
    return {
      id: "bea-gdp",
      source: "US Bureau of Economic Analysis",
      url: GDP_PAGE,
      label: "US real GDP: latest published change (annual rate)",
      value: `${sign(a.value)}% in ${qName(a.period)}, after ${sign(b.value)}% in ${qName(b.period)}`,
      detail: `Percent change from the quarter before, seasonally adjusted and expressed at an annual rate, as in BEA's Table 1.1.1. ${released(table.updated)}${already}`,
      asOf,
    };
  }
  const pick = m.core ? (r: BeaRow) => /^PCE excluding food and energy$/i.test(r.description) : (r: BeaRow) => /^Personal consumption expenditures(?: \(PCE\))?$/i.test(r.description);
  const rows = lineRows(table, pick).filter((r) => parsePeriod(r.period)?.m != null);
  if (rows.length < 3) return null;
  const name = m.core ? "Core PCE prices (excluding food and energy)" : "PCE prices";
  if (m.measure === "mom") {
    const [a, b, c] = rows;
    return {
      id: "bea-pce",
      source: "US Bureau of Economic Analysis",
      url: PCE_PAGE,
      label: `${name}: latest published change from the month before`,
      value: `${sign(pct(a.value, b.value))}% in ${qName(a.period)}, after ${sign(pct(b.value, c.value))}% in ${qName(b.period)}`,
      detail: `Worked out from BEA's monthly price index (Table 2.8.4), rounded to one decimal as BEA publishes; BEA's own rounded figure can differ by 0.1 in rare cases. ${released(table.updated)}${already}`,
      asOf,
    };
  }
  const yearAgo = (r: BeaRow) => {
    const p = parsePeriod(r.period)!;
    return rows.find((x) => {
      const px = parsePeriod(x.period)!;
      return px.year === p.year - 1 && px.m === p.m;
    });
  };
  const [a, b] = rows;
  const ay = yearAgo(a), by = yearAgo(b);
  if (!ay || !by) return null;
  return {
    id: "bea-pce",
    source: "US Bureau of Economic Analysis",
    url: PCE_PAGE,
    label: `${name}: latest published change from a year earlier`,
    value: `${sign(pct(a.value, ay.value))}% in ${qName(a.period)}, after ${sign(pct(b.value, by.value))}% in ${qName(b.period)}`,
    detail: `Worked out from BEA's monthly price index (Table 2.8.4), rounded to one decimal as BEA publishes. ${released(table.updated)}${already}`,
    asOf,
  };
}

/** The request URL for one table. Holds the key: callers must never return, cache by or log it. */
function requestUrl(key: string, table: string, frequency: "Q" | "M", years: string): string {
  const p = new URLSearchParams({ UserID: key, method: "GetData", DataSetName: "NIPA", TableName: table, Frequency: frequency, Year: years, ResultFormat: "JSON" });
  return `${API}?${p.toString()}`;
}

const memo = new Map<string, { at: number; table: BeaTable }>();
/** Tables that just failed: not asked again for FAIL_MS (BEA counts errors too: 30 a minute locks the key out). */
const failed = new Map<string, number>();
/** Requests in flight, so questions read at the same moment share one request. */
const pending = new Map<string, Promise<BeaTable | null>>();
const FAIL_MS = 15 * 60_000;
let stopped = false;

export function resetBeaForTests(): void {
  memo.clear();
  failed.clear();
  pending.clear();
  stopped = false;
}

/** One NIPA table for the given years. Null with no key, after a 429/403, or on any failure. Never throws. */
export async function loadBeaTable(table: "T10101" | "T20804", now: number, fetcher: typeof fetch = fetch): Promise<BeaTable | null> {
  const key = envKey(ENV);
  if (!key || stopped) return null;
  const y = new Date(now).getUTCFullYear();
  const years = table === "T10101" ? `${y - 1},${y}` : `${y - 2},${y - 1},${y}`;
  const cacheKey = `${table}|${years}`;
  const hit = memo.get(cacheKey);
  if (hit && now - hit.at < CACHE_MS) return hit.table;
  const fail = failed.get(cacheKey);
  if (fail != null && now - fail < FAIL_MS) return null;
  const inflight = pending.get(cacheKey);
  if (inflight) return inflight;
  const run = (async (): Promise<BeaTable | null> => {
    try {
      // The URL holds the key, so the request goes as a Request object: the shared fetch memo (src/lib/fetch-memo.ts)
      // passes Request objects straight through and never stores their address as a memo key.
      const req = new Request(requestUrl(key, table, table === "T10101" ? "Q" : "M", years), {
        headers: { Accept: "application/json", "User-Agent": "PulseDesk/1.0" },
        signal: AbortSignal.timeout(10000),
      });
      const res = await fetcher(req);
      if (isStopStatus(res.status)) {
        stopped = true;
        return null;
      }
      const parsed = res.status === 200 ? parseBeaResponse(await res.json(), table) : null;
      if (parsed) memo.set(cacheKey, { at: now, table: parsed });
      else failed.set(cacheKey, now);
      return parsed;
    } catch {
      failed.set(cacheKey, now);
      return null;
    }
  })();
  pending.set(cacheKey, run);
  try {
    return await run;
  } finally {
    pending.delete(cacheKey);
  }
}

export const beaReleasesReader: OutsideReader = async (question, now) => {
  try {
    if (!envKey(ENV)) return [];
    const m = matchBeaQuestion(question);
    if (!m) return [];
    const table = await loadBeaTable(m.topic === "gdp" ? "T10101" : "T20804", now);
    if (!table) return [];
    const read = buildBeaRead(m, table, now);
    return read ? [read] : [];
  } catch {
    return [];
  }
};

export default beaReleasesReader;

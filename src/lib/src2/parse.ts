// Free sources, round 2 of 10 (owner 2026-12-24: "10 rounds of trying to add as many free sources as possible").
// Pure parsers, addresses and formulas for the round. No request, no clock, no key anywhere here.
//
//   NWS GFS MOS (MAV) through api.weather.gov (an already-read, already-declared host): the GFS model output
//     statistics bulletin for each weather station, the station-tuned daytime high and overnight low the forecasters
//     and the price are said to read. Text product type "MAV" at /products/types/MAV/locations/<LOC>/latest. Whether
//     the API carries the type, and which location codes it uses, is checked by the dry probe on the deployed server
//     first (src2.server.ts probeSrc2); the reader stays off until then.
//   cflmi-ue-v1 (register 2026-12-25-src2-cflmi-unemployment-chance-forward): the chance that the BLS rate, as
//     published to one decimal, lands above a rung, from the Chicago Fed's real-time forecast (src1) and a spread fixed
//     here before any row exists. A forward record only: never shown as this site's chance until its test passes.
//
// Formats. The MAV bulletin's layout is NOAA MDL's documented one (station header, DT, HR, then one row per element;
// N/X holds the 12-hour max at the 00 UTC column and the 12-hour min at the 12 UTC column, °F, right-aligned under
// the hour). The API's JSON shapes are its OpenAPI document's (api.weather.gov/openapi.json, read once 2026-12-25).
// A shape the parser does not know parses to nothing, never to a wrong figure.

// ------------------------------------------------------------------ NWS GFS MOS (MAV)
export const NWS_HOST = "api.weather.gov";
export const MOS_TYPE = "MAV";
/** The page a person can open: the NWS API's own documentation (the MOS text products are among its products). */
export const MOS_PAGE = "https://www.weather.gov/documentation/services-web-api";
export const mosTypesUrl = () => `https://${NWS_HOST}/products/types`;
export const mosLocationsUrl = (type = MOS_TYPE) => `https://${NWS_HOST}/products/types/${type}/locations`;
export const mosLatestUrl = (loc: string, type = MOS_TYPE) => `https://${NWS_HOST}/products/types/${type}/locations/${encodeURIComponent(loc)}/latest`;

const HOUR = 3600_000;

/** The product type codes the API lists ({ "@graph": [{ productCode, productName }] }). Pure. */
export function parseProductTypes(json: unknown): Array<{ code: string; name: string | null }> {
  const g = json && typeof json === "object" ? (json as Record<string, unknown>)["@graph"] : null;
  if (!Array.isArray(g)) return [];
  const out: Array<{ code: string; name: string | null }> = [];
  for (const r of g) {
    if (!r || typeof r !== "object") continue;
    const code = (r as Record<string, unknown>).productCode;
    const name = (r as Record<string, unknown>).productName;
    if (typeof code === "string" && code.trim()) out.push({ code: code.trim(), name: typeof name === "string" ? name : null });
  }
  return out;
}

/** A type's location codes: { locations: { LAX: "name" | null } } or an @graph list of { locationId | id }. Pure. */
export function parseTypeLocations(json: unknown): string[] {
  if (!json || typeof json !== "object") return [];
  const o = json as Record<string, unknown>;
  if (o.locations && typeof o.locations === "object" && !Array.isArray(o.locations)) return Object.keys(o.locations as object).sort();
  const g = o["@graph"];
  if (Array.isArray(g)) return g.map((r) => (r && typeof r === "object" ? ((r as Record<string, unknown>).locationId ?? (r as Record<string, unknown>).id) : null)).filter((x): x is string => typeof x === "string").sort();
  return [];
}

/** A product's text and issuance time from /products/{id} or /latest. Pure. */
export function productText(json: unknown): { text: string; issued: string | null } | null {
  if (!json || typeof json !== "object") return null;
  const o = json as Record<string, unknown>;
  if (typeof o.productText !== "string" || !o.productText.trim()) return null;
  const t = typeof o.issuanceTime === "string" && Number.isFinite(Date.parse(o.issuanceTime)) ? new Date(Date.parse(o.issuanceTime)).toISOString() : null;
  return { text: o.productText, issued: t };
}

export type MosTemp = { kind: "high" | "low"; /** The US station's local date the figure is for. */ date: string; f: number; validAt: string };
export type MosStation = { id: string; model: string; cycle: string; temps: MosTemp[] };

const MOS_HEADER = /^\s*([A-Z][A-Z0-9]{3})\s+(GFS|NAM|GFSX|NBM)\s+MOS\s+GUIDANCE\s+(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{2})00\s+UTC/;

/**
 * Every station block in a MOS bulletin (one product may hold one station or many). For each: the N/X row's values at
 * the 00 UTC column (the daytime high of the US date before) and the 12 UTC column (the overnight low ending that
 * morning). Values are read by column position under the HR row; one off by a character is tolerated; anything else
 * (blank, 999, letters, outside -80..140 °F) stays out, never zero. Pure.
 */
export function parseMosBulletin(text: string): MosStation[] {
  const lines = String(text ?? "").replace(/\r/g, "").split("\n");
  const out: MosStation[] = [];
  for (let i = 0; i < lines.length; i++) {
    const m = MOS_HEADER.exec(lines[i]);
    if (!m) continue;
    const cycleMs = Date.UTC(Number(m[5]), Number(m[3]) - 1, Number(m[4]), Number(m[6]));
    if (!Number.isFinite(cycleMs)) continue;
    const body: string[] = [];
    for (let j = i + 1; j < lines.length && !MOS_HEADER.test(lines[j]); j++) body.push(lines[j]);
    const hr = body.find((l) => /^\s*HR\s/.test(l));
    const nx = body.find((l) => /^\s*N\/X\s/.test(l));
    if (!hr || !nx) continue;
    // Each HR column: where its digits end, and its valid time (hours run forward; a smaller hour is the next day).
    const cols: Array<{ end: number; valid: number }> = [];
    const re = /\d{2}/g;
    let t: RegExpExecArray | null;
    let prev = -1;
    let day = Date.UTC(Number(m[5]), Number(m[3]) - 1, Number(m[4]));
    const head = hr.indexOf("HR") + 2;
    re.lastIndex = head;
    while ((t = re.exec(hr))) {
      const h = Number(t[0]);
      if (h > 23) continue;
      if (prev < 0) { if (day + h * HOUR <= cycleMs) day += 24 * HOUR; }
      else if (h <= prev) day += 24 * HOUR;
      prev = h;
      cols.push({ end: t.index + 2, valid: day + h * HOUR });
    }
    const temps: MosTemp[] = [];
    const vre = /-?\d+/g;
    vre.lastIndex = nx.indexOf("N/X") + 3;
    let v: RegExpExecArray | null;
    while ((v = vre.exec(nx))) {
      const end = v.index + v[0].length;
      const col = cols.find((c) => c.end === end) ?? cols.find((c) => Math.abs(c.end - end) === 1);
      if (!col) continue;
      const f = Number(v[0]);
      if (!Number.isFinite(f) || f < -80 || f > 140) continue;
      const vh = new Date(col.valid).getUTCHours();
      if (vh !== 0 && vh !== 12) continue;
      const date = new Date(vh === 0 ? col.valid - HOUR : col.valid).toISOString().slice(0, 10);
      temps.push({ kind: vh === 0 ? "high" : "low", date, f, validAt: new Date(col.valid).toISOString() });
    }
    if (temps.length) out.push({ id: m[1], model: m[2], cycle: new Date(cycleMs).toISOString(), temps });
  }
  return out;
}

/** The MOS figure for a station, kind and local date, or null. Pure. */
export const mosFor = (s: MosStation | null | undefined, kind: "high" | "low", date: string): MosTemp | null => s?.temps.find((t) => t.kind === kind && t.date === date) ?? null;

// ------------------------------------------------------------------ cflmi-ue-v1: a forward chance from the Chicago Fed forecast
/**
 * Frozen before any row exists (register 2026-12-25-src2-cflmi-unemployment-chance-forward). SIGMA is the spread of
 * the unrounded rate around the bank's forecast, in percentage points. The bank publishes 50% and 68% bands only as a
 * chart, with no figure, so SIGMA is set in advance from the usual size of a one-month miss of the US rate by a
 * real-time forecast (about 0.1 point), widened to 0.12; it is fitted to no outcome.
 */
export const CFLMI_UE = { version: "cflmi-ue-v1", registerId: "2026-12-25-src2-cflmi-unemployment-chance-forward", sigma: 0.12, kind: "cflmi-ue" } as const;

const MONTH_RE = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{4})\b/i;
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** The month an unemployment question is about, "YYYY-MM", from its title ("Unemployment rate in Dec 2026"). Pure. */
export function ueMonthOfTitle(title: string): string | null {
  if (!/\bunemployment rate\b/i.test(title ?? "") || /\b(claims|youth|black|hispanic|teen|u-?6|state|county)\b/i.test(title)) return null;
  const m = MONTH_RE.exec(title);
  if (!m) return null;
  return `${m[2]}-${String(MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) + 1).padStart(2, "0")}`;
}

export type UeRung = { op: "above" | "atLeast" | "below" | "atMost" | "exactly"; x: number };
/** A contract's rung from its label: "Above 4.3%", "4.3% or above", "At least 4.3%", "Below 4.0%", "4.2%". Pure. */
export function ueRungOfLabel(label: string): UeRung | null {
  const s = String(label ?? "").trim();
  const num = /(\d{1,2}(?:\.\d)?)\s*%/.exec(s);
  if (!num) return null;
  const x = Number(num[1]);
  if (!(x > 0 && x < 30)) return null;
  if (/\b(above|over|more than|greater than|higher than)\b|^>\s*\d/i.test(s) && !/or (more|above|higher)|at least/i.test(s)) return { op: "above", x };
  if (/at least|or (more|above|higher)|≥|>=/i.test(s)) return { op: "atLeast", x };
  if (/\b(below|under|less than|lower than)\b|^<\s*\d/i.test(s) && !/or (less|below|lower)|at most/i.test(s)) return { op: "below", x };
  if (/at most|or (less|below|lower)|≤|<=/i.test(s)) return { op: "atMost", x };
  if (/^\d{1,2}(?:\.\d)?\s*%$/.test(s)) return { op: "exactly", x };
  return null;
}

/** Standard normal CDF (Abramowitz and Stegun 7.1.26 through erf, error under 1.5e-7). Pure. */
export function normCdf(z: number): number {
  const t = 1 / (1 + 0.3275911 * Math.abs(z) / Math.SQRT2);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(z * z) / 2);
  return z >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}

/**
 * The chance the published rate (the unrounded rate Y ~ Normal(forecast, sigma), published as Y rounded to one
 * decimal) meets the rung. "Above 4.3%" = published > 4.3 = Y >= 4.35. Clipped to [0.01, 0.99]. Pure.
 */
export function ueChance(forecast: number, rung: UeRung, sigma: number = CFLMI_UE.sigma): number {
  const P = (cut: number) => 1 - normCdf((cut - forecast) / sigma); // P(Y >= cut)
  const r = Math.round(rung.x * 10) / 10;
  const p =
    rung.op === "above" ? P(r + 0.05)
    : rung.op === "atLeast" ? P(r - 0.05)
    : rung.op === "below" ? 1 - P(r - 0.05)
    : rung.op === "atMost" ? 1 - P(r + 0.05)
    : P(r - 0.05) - P(r + 0.05);
  return Math.min(0.99, Math.max(0.01, Math.round(p * 10000) / 10000));
}

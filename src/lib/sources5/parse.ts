// Sources round 5: addresses and parsers for the four readers built (catalog.ts). Pure: no request, no clock read, no
// key value kept. A key is only ever placed into the one request that needs it, by the server side (sources5.server.ts).
//
// Shapes. OpenFIGI's answer was seen live on 2026-12-05 and again on 2026-12-20 (three key-less requests from the
// builder, research/sources5/audit.md). FIRMS's address and columns are from its own API page (2026-12-20). OpenAQ v3's
// and CourtListener v4's addresses and field names are from general knowledge of those APIs, NOT from a page read:
// an answer of another shape parses to nothing (an empty read, the last good copy kept), never to a wrong figure.
// Check both on their first live read.

// ------------------------------------------------------------------ OpenFIGI
export const OPENFIGI_HOST = "api.openfigi.com";
export const OPENFIGI_URL = `https://${OPENFIGI_HOST}/v3/mapping`;
/** Jobs a request may carry: 10 without a key, 100 with one (its documentation's table). */
export const figiBatch = (keyed: boolean) => (keyed ? 100 : 10);

/**
 * The ticker as OpenFIGI writes it: a class, unit, warrant or right suffix after "." or "-" becomes "/"
 * ("BRK.B" and "BRK-B" to "BRK/B", "ALUB-U" to "ALUB/U"). Seen live 2026-12-20: "ALUB-U" had no identifier and
 * "ALUB/U" was found as a Unit; seven of seven units the same.
 */
export function figiTicker(symbol: string): string {
  const s = String(symbol ?? "").trim().toUpperCase();
  return s.replace(/^([A-Z0-9]+)[.-]([A-Z]{1,3})$/, "$1/$2");
}
export const figiBody = (symbols: readonly string[]) => JSON.stringify(symbols.map((s) => ({ idType: "TICKER", idValue: figiTicker(s), exchCode: "US" })));

export type FigiVerdict = "trades" | "other-type" | "not-found";
export type FigiRow = { symbol: string; asked: string; verdict: FigiVerdict; figi: string | null; shareClassFigi: string | null; securityType: string | null; name: string | null; at: string };
/** Security types that are a share: a symbol found as one is still trading under its identifier. */
const SHARE_TYPES = /^(common stock|adr|ordinary shares|reit|mlp|ndr|gdr|tracking stk|dutch cert|receipt|ny reg shrs|savings share|preference|right|unit|warrant)$/i;
const OTHER_THAN_COMMON = /^(right|unit|warrant|preference)$/i;

/**
 * One mapping answer, aligned job for job with the symbols asked. A "warning" ("No identifier found.") is a verdict
 * (not-found); an "error" or a missing job is not, and that symbol is left for the next read. An answer that is not an
 * array of the same length is a bad answer: nothing. Pure.
 */
export function parseFigiRows(symbols: readonly string[], json: unknown, at: string): FigiRow[] {
  if (!Array.isArray(json) || json.length !== symbols.length) return [];
  const out: FigiRow[] = [];
  json.forEach((job, i) => {
    const symbol = symbols[i];
    const j = job as { data?: unknown; warning?: unknown; error?: unknown } | null;
    if (!j || typeof j !== "object") return;
    const base = { symbol, asked: figiTicker(symbol), at };
    if (Array.isArray(j.data) && j.data.length) {
      const m = j.data[0] as Record<string, unknown>;
      const s = (x: unknown) => (typeof x === "string" && x.trim() ? x.trim() : null);
      if (!s(m.figi)) return;
      const type = s(m.securityType2) ?? s(m.securityType);
      out.push({ ...base, verdict: type && OTHER_THAN_COMMON.test(type) ? "other-type" : type && SHARE_TYPES.test(type) ? "trades" : "other-type", figi: s(m.figi), shareClassFigi: s(m.shareClassFIGI), securityType: type, name: s(m.name), at });
    } else if (typeof j.warning === "string" && /no identifier/i.test(j.warning)) {
      out.push({ ...base, verdict: "not-found", figi: null, shareClassFigi: null, securityType: null, name: null, at });
    }
  });
  return out;
}

export type FigiSummary = { asked: number; trades: number; otherType: number; notFound: number; byType: Record<string, number>; joins: Array<{ shareClassFigi: string; symbols: string[] }> };
/** The counts the Sources page shows, and symbols that share one share-class FIGI (one security under two tickers). Pure. */
export function figiSummary(rows: readonly FigiRow[]): FigiSummary {
  const byType: Record<string, number> = {};
  const byClass = new Map<string, string[]>();
  for (const r of rows) {
    if (r.securityType) byType[r.securityType] = (byType[r.securityType] ?? 0) + 1;
    if (r.shareClassFigi) byClass.set(r.shareClassFigi, [...(byClass.get(r.shareClassFigi) ?? []), r.symbol]);
  }
  return {
    asked: rows.length,
    trades: rows.filter((r) => r.verdict === "trades").length,
    otherType: rows.filter((r) => r.verdict === "other-type").length,
    notFound: rows.filter((r) => r.verdict === "not-found").length,
    byType,
    joins: [...byClass].filter(([, s]) => s.length > 1).map(([shareClassFigi, symbols]) => ({ shareClassFigi, symbols: [...symbols].sort() })),
  };
}
/** The next symbols to ask: never asked, then the oldest answers past a week. Pure. */
export function figiNext(candidates: readonly string[], kept: readonly FigiRow[], n: number, now: number): string[] {
  const last = new Map(kept.map((r) => [r.symbol, Date.parse(r.at)]));
  const due = [...new Set(candidates)].filter((s) => !last.has(s) || now - (last.get(s) as number) > 7 * 86_400_000);
  return due.sort((a, b) => (last.get(a) ?? 0) - (last.get(b) ?? 0) || a.localeCompare(b)).slice(0, n);
}

// ------------------------------------------------------------------ NASA FIRMS
export const FIRMS_HOST = "firms.modaps.eosdis.nasa.gov";
export const FIRMS_SOURCE = "VIIRS_SNPP_NRT";
/** The lower 48 states, west,south,east,north (its page: "west,south,east,north"). */
export const FIRMS_BOX = "-125,24,-66,50";
/** "/api/area/csv/[MAP_KEY]/[SOURCE]/[AREA_COORDINATES]/[DAY_RANGE]": the last day. */
export const firmsUrl = (key: string) => `https://${FIRMS_HOST}/api/area/csv/${encodeURIComponent(key)}/${FIRMS_SOURCE}/${FIRMS_BOX}/1`;

export type FireDetection = { lat: number; lon: number; date: string; time: string; confidence: string; frp: number | null };
/** The CSV, or null when it is not one (an "Invalid MAP_KEY." page, an error text). A header alone is a day with no fires. Pure. */
export function parseFirmsCsv(text: unknown): FireDetection[] | null {
  if (typeof text !== "string") return null;
  const lines = text.trim().split(/\r?\n/);
  const head = (lines[0] ?? "").split(",").map((h) => h.trim().toLowerCase());
  const col = (n: string) => head.indexOf(n);
  const [la, lo, d, t, c, f] = ["latitude", "longitude", "acq_date", "acq_time", "confidence", "frp"].map(col);
  if (la < 0 || lo < 0 || d < 0) return null;
  const out: FireDetection[] = [];
  for (const line of lines.slice(1)) {
    const x = line.split(",");
    const lat = Number(x[la]);
    const lon = Number(x[lo]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || !/^\d{4}-\d{2}-\d{2}$/.test(x[d] ?? "")) continue;
    const frp = f >= 0 && String(x[f] ?? "").trim() !== "" ? Number(x[f]) : NaN;
    out.push({ lat, lon, date: x[d], time: t >= 0 ? String(x[t] ?? "").padStart(4, "0") : "", confidence: c >= 0 ? String(x[c] ?? "").trim().toLowerCase() : "", frp: Number.isFinite(frp) ? frp : null });
  }
  return out;
}

export type City = { city: string; name: string; lat: number; lon: number };
export type FireSummary = {
  /** When the file was read. */
  at: string;
  /** Detections over the box in the last day, and those VIIRS marks high confidence ("h"). */
  total: number;
  high: number;
  newestDate: string | null;
  cities: Array<{ city: string; name: string; within100km: number; high: number; nearestKm: number | null; maxFrp: number | null }>;
};
const R_KM = 6371;
export function km(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}
/** One summary row: the day's count and, per followed city, the detections within 100 km. Pure. */
export function fireSummary(dets: readonly FireDetection[], cities: readonly City[], at: string): FireSummary {
  return {
    at,
    total: dets.length,
    high: dets.filter((x) => x.confidence === "h" || x.confidence === "high").length,
    newestDate: dets.reduce<string | null>((m, x) => (m == null || x.date > m ? x.date : m), null),
    cities: cities.map((c) => {
      const near = dets.map((x) => ({ x, d: km(c, x) })).filter((p) => p.d <= 100);
      const frps = near.map((p) => p.x.frp).filter((v): v is number => v != null);
      return { city: c.city, name: c.name, within100km: near.length, high: near.filter((p) => p.x.confidence === "h" || p.x.confidence === "high").length, nearestKm: near.length ? Math.round(Math.min(...near.map((p) => p.d))) : null, maxFrp: frps.length ? Math.max(...frps) : null };
    }),
  };
}

// ------------------------------------------------------------------ OpenAQ v3
export const OPENAQ_HOST = "api.openaq.org";
export const openaqHeaders = (key: string) => ({ "X-API-Key": key, Accept: "application/json" });
/** Monitors with a PM2.5 sensor (parameter 2) within 25 km of a point. */
export const openaqLocationsUrl = (c: { lat: number; lon: number }) => `https://${OPENAQ_HOST}/v3/locations?coordinates=${c.lat.toFixed(4)},${c.lon.toFixed(4)}&radius=25000&limit=20&parameters_id=2`;
export const openaqLatestUrl = (locationId: number) => `https://${OPENAQ_HOST}/v3/locations/${locationId}/latest`;

export type AqMonitor = { locationId: number; sensorId: number; station: string; provider: string | null; distanceKm: number };
/** The nearest monitor that has a PM2.5 sensor. Pure. */
export function parseOpenaqLocations(json: unknown, c: { lat: number; lon: number }): AqMonitor | null {
  const results = (json as { results?: unknown } | null)?.results;
  if (!Array.isArray(results)) return null;
  let best: AqMonitor | null = null;
  for (const r of results as Array<Record<string, unknown>>) {
    const id = Number(r?.id);
    const co = r?.coordinates as { latitude?: unknown; longitude?: unknown } | undefined;
    const lat = Number(co?.latitude);
    const lon = Number(co?.longitude);
    const sensor = (Array.isArray(r?.sensors) ? (r.sensors as Array<Record<string, unknown>>) : []).find((s) => String((s?.parameter as { name?: unknown } | undefined)?.name ?? "").toLowerCase() === "pm25");
    if (!Number.isInteger(id) || !sensor || !Number.isInteger(Number(sensor.id)) || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const d = km(c, { lat, lon });
    // The query asks within 25 km; a monitor further off is not that city's reading.
    if (d > 30) continue;
    if (!best || d < best.distanceKm) best = { locationId: id, sensorId: Number(sensor.id), station: String(r.name ?? `location ${id}`), provider: typeof (r.provider as { name?: unknown } | undefined)?.name === "string" ? String((r.provider as { name: string }).name) : null, distanceKm: Math.round(d * 10) / 10 };
  }
  return best;
}
/** The PM2.5 sensor's newest value (µg/m³) and its time. Out-of-range values are no reading. Pure. */
export function parseOpenaqLatest(json: unknown, sensorId: number): { pm25: number; measuredAt: string } | null {
  const results = (json as { results?: unknown } | null)?.results;
  if (!Array.isArray(results)) return null;
  const r = (results as Array<Record<string, unknown>>).find((x) => Number(x?.sensorsId) === sensorId);
  const v = Number(r?.value);
  const at = (r?.datetime as { utc?: unknown } | undefined)?.utc;
  if (!r || !Number.isFinite(v) || v < 0 || v > 1000 || typeof at !== "string" || !Number.isFinite(Date.parse(at))) return null;
  return { pm25: v, measuredAt: new Date(Date.parse(at)).toISOString() };
}

// ------------------------------------------------------------------ CourtListener v4
export const CL_HOST = "www.courtlistener.com";
export const clHeaders = (token: string) => ({ Authorization: `Token ${token}`, Accept: "application/json" });
/** Names per request and requests per read (5 a minute, 50 an hour, 125 a day: research/sources5/audit.md). */
export const CL_NAMES_PER_ASK = 12;
export const CL_ASKS_PER_READ = 2;
export const CL_COMPANIES = 120;
export const CL_DAYS_BACK = 3;

const SUFFIXES: ReadonlyArray<[RegExp, string]> = [[/\bcorporation$/, "corp"], [/\bincorporated$/, "inc"], [/\bcompany$/, "co"], [/\blimited$/, "ltd"], [/\bp ?l ?c$/, "plc"]];
/** Lower case, no periods or commas, "the" and "(the)" dropped, spaces collapsed, the corporate suffix in its short form. Pure. */
export function canonName(name: string): string {
  let s = String(name ?? "").toLowerCase().replace(/\(the\)/g, " ").replace(/[.,]/g, "").replace(/\s+/g, " ").trim().replace(/^the /, "");
  for (const [re, to] of SUFFIXES) s = s.replace(re, to);
  return s;
}
/** Whether a case name carries the company's exact legal name, as whole words ("Apple Inc", never "Apple" or "Pineapple Inc"). Pure. */
export function exactNameIn(caseName: string, companyName: string): boolean {
  const c = canonName(companyName);
  if (!c) return false;
  const hay = ` ${String(caseName ?? "").toLowerCase().replace(/\(the\)/g, " ").replace(/[.,]/g, "").replace(/\s+/g, " ")} `;
  const words = hay.split(" ").map((w) => SUFFIXES.reduce((x, [re, to]) => x.replace(re, to), w)).join(" ");
  const esc = c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^a-z0-9&])${esc}($|[^a-z0-9&])`).test(words);
}

const CLASS_TAIL = /\s+(class [a-z].*|common stock.*|capital stock.*|ordinary shares.*|american depositary.*|sponsored adr.*|unsponsored.*|ads\b.*|new york registry.*|registered\b.*|subordinate voting.*|pfd\b.*|zones\b.*)$/i;
const LEGAL = /\b(inc|incorporated|corporation|corp|company|co|ltd|limited|plc|p\.?l\.?c|n\.?v|s\.?a|se|ag|a\/s|llc|lp|pbc|holdings|group)\.?$/i;
/**
 * The followed companies' legal names: the largest listed companies by market value, share-class words cut, one per
 * company. Only names that carry a corporate suffix or run to two words or more: a one-word name ("ConocoPhillips") is
 * left out, because a lone word cannot be told from a person or a place in a case name. Pure.
 */
export function companyNames(markets: ReadonlyArray<{ s: string; n: string; cap: number }>, n = CL_COMPANIES): Array<{ symbol: string; name: string }> {
  const seen = new Set<string>();
  const out: Array<{ symbol: string; name: string }> = [];
  for (const m of [...markets].sort((a, b) => b.cap - a.cap)) {
    const name = String(m.n ?? "").replace(/\s*\(the\)\s*$/i, "").replace(CLASS_TAIL, "").replace(/\s+/g, " ").trim();
    if (!name || (!LEGAL.test(name) && name.split(" ").length < 2)) continue;
    const key = canonName(name);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ symbol: m.s, name });
    if (out.length >= n) break;
  }
  return out;
}
/** The query: dockets whose case name holds one of the names (long and short suffix both), filed on or after `from`. */
export function clSearchUrl(names: readonly string[], from: string): string {
  // The search matches words, so case and punctuation do not matter; the long and the short suffix are both asked.
  const phrases = [...new Set(names.flatMap((n) => [n.replace(/["()]/g, "").replace(/\s+/g, " ").trim().toLowerCase(), canonName(n)]).filter(Boolean).map((p) => `"${p}"`))];
  const q = `caseName:(${phrases.join(" OR ")}) AND dateFiled:[${from} TO *]`;
  return `https://${CL_HOST}/api/rest/v4/search/?type=d&order_by=${encodeURIComponent("dateFiled desc")}&q=${encodeURIComponent(q)}`;
}

export type Docket = { id: string; symbol: string; company: string; caseName: string; court: string | null; docketNumber: string | null; filed: string; url: string | null; readAt: string };
/** Dockets from one answer whose case name holds one of the asked names exactly. Pure. */
export function parseClDockets(json: unknown, asked: ReadonlyArray<{ symbol: string; name: string }>, readAt: string): Docket[] {
  const results = (json as { results?: unknown } | null)?.results;
  if (!Array.isArray(results)) return [];
  const out: Docket[] = [];
  for (const r of results as Array<Record<string, unknown>>) {
    const caseName = typeof r?.caseName === "string" ? r.caseName : null;
    const filed = typeof r?.dateFiled === "string" && /^\d{4}-\d{2}-\d{2}/.test(r.dateFiled) ? r.dateFiled.slice(0, 10) : null;
    const id = r?.docket_id ?? r?.id;
    if (!caseName || !filed || id == null) continue;
    const hit = asked.find((a) => exactNameIn(caseName, a.name));
    if (!hit) continue;
    const path = typeof r.docket_absolute_url === "string" && r.docket_absolute_url.startsWith("/") ? r.docket_absolute_url : null;
    out.push({ id: String(id), symbol: hit.symbol, company: hit.name, caseName, court: typeof r.court === "string" ? r.court : typeof r.court_id === "string" ? r.court_id : null, docketNumber: typeof r.docketNumber === "string" ? r.docketNumber : null, filed, url: path ? `https://${CL_HOST}${path}` : null, readAt });
  }
  return out;
}
/** Which slice of the names a read asks: the read count since the epoch picks the next CL_NAMES_PER_ASK × CL_ASKS_PER_READ. Pure. */
export function clBatches(names: ReadonlyArray<{ symbol: string; name: string }>, readIndex: number): Array<Array<{ symbol: string; name: string }>> {
  if (!names.length) return [];
  const per = CL_NAMES_PER_ASK;
  const groups = Math.ceil(names.length / per);
  return Array.from({ length: Math.min(CL_ASKS_PER_READ, groups) }, (_, i) => {
    const g = (readIndex * CL_ASKS_PER_READ + i) % groups;
    return names.slice(g * per, g * per + per);
  });
}

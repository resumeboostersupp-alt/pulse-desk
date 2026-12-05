// Pure readers for four free US-government hazard feeds shown on the Weather tab as context:
//   - Storm Prediction Center local storm reports (www.spc.noaa.gov/climo/reports/{today,yesterday}.csv): tornado,
//     wind and hail reports for the SPC report day, which runs 12:00 UTC to 11:59 UTC. Preliminary and unfiltered.
//   - NOAA Space Weather Prediction Center (services.swpc.noaa.gov/json): the planetary Kp index (3-hourly) and the
//     GOES X-ray flare list for the last seven days.
//   - USGS earthquake catalogue event list (earthquake.usgs.gov/fdsnws/event/1/query): each quake with magnitude,
//     place and time. The site's question reader (usgs-quakes.ts) uses only /count; this is the list itself.
//   - OpenFEMA disaster declarations (www.fema.gov/api/open/v2/DisasterDeclarationsSummaries): one row per county,
//     grouped here into one line per declaration.
// No requests here.

import { csvLine, num } from "./feed-parse.ts";

// ---------------------------------------------------------------- SPC storm reports

export const SPC_TODAY = "https://www.spc.noaa.gov/climo/reports/today.csv";
export const SPC_YESTERDAY = "https://www.spc.noaa.gov/climo/reports/yesterday.csv";
export const SPC_PAGE = "https://www.spc.noaa.gov/climo/reports/today.html";

export type StormKind = "tornado" | "wind" | "hail";
export type StormReport = { kind: StormKind; time: string; magnitude: string | null; location: string; county: string; state: string; lat: number | null; lon: number | null; comments: string };
export type StormDay = { tornado: number; wind: number; hail: number; byState: Array<{ state: string; n: number }>; reports: StormReport[] };

/** The SPC's three-part CSV (tornado, wind, hail, each with its own header row). Null when no header is found. */
export function parseSpcCsv(text: string): StormDay | null {
  if (typeof text !== "string" || !/^Time,/m.test(text)) return null;
  let kind: StormKind | null = null;
  const reports: StormReport[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    if (/^Time,/.test(line)) {
      kind = /F_Scale/i.test(line) ? "tornado" : /Speed/i.test(line) ? "wind" : /Size/i.test(line) ? "hail" : null;
      continue;
    }
    if (!kind) continue;
    const f = csvLine(line);
    if (f.length < 7 || !/^\d{3,4}$/.test(f[0])) continue;
    const t = f[0].padStart(4, "0");
    const mag = f[1] && f[1] !== "UNK" ? f[1] : null;
    reports.push({
      kind,
      time: `${t.slice(0, 2)}:${t.slice(2)} UTC`,
      magnitude: mag == null ? null : kind === "hail" ? `${(Number(mag) / 100).toFixed(2)} in` : kind === "wind" ? `${mag} mph` : mag,
      location: f[2],
      county: f[3],
      state: f[4],
      lat: num(f[5]),
      lon: num(f[6]),
      comments: f.slice(7).join(",").trim(),
    });
  }
  const states = new Map<string, number>();
  for (const r of reports) states.set(r.state, (states.get(r.state) ?? 0) + 1);
  return {
    tornado: reports.filter((r) => r.kind === "tornado").length,
    wind: reports.filter((r) => r.kind === "wind").length,
    hail: reports.filter((r) => r.kind === "hail").length,
    byState: [...states].map(([state, n]) => ({ state, n })).sort((a, b) => b.n - a.n || a.state.localeCompare(b.state)),
    reports,
  };
}

// ---------------------------------------------------------------- SWPC

export const SWPC_KP = "https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json";
export const SWPC_FLARES = "https://services.swpc.noaa.gov/json/goes/primary/xray-flares-7-day.json";
export const SWPC_PAGE = "https://www.swpc.noaa.gov/";

export type KpPoint = { time: string; kp: number };
export type KpView = { latest: KpPoint | null; max24h: number | null; max7d: number | null; storm: string | null; points: KpPoint[] };

/** NOAA's geomagnetic storm scale from Kp: 5 is G1 (minor) up to 9 is G5 (extreme). */
export function gScale(kp: number | null): string | null {
  if (kp == null || kp < 5) return null;
  const g = Math.min(5, Math.floor(kp + 1e-9) - 4);
  return `G${g} (${["minor", "moderate", "strong", "severe", "extreme"][g - 1]})`;
}

/** The planetary Kp answer, in either of its shapes (objects, or arrays under a header row). */
export function parseKp(json: unknown, now: number): KpView | null {
  if (!Array.isArray(json)) return null;
  const points: KpPoint[] = [];
  for (const row of json as unknown[]) {
    let time: unknown;
    let kp: unknown;
    if (Array.isArray(row)) [time, kp] = row;
    else if (row && typeof row === "object") ({ time_tag: time, Kp: kp } = row as { time_tag?: unknown; Kp?: unknown });
    const k = num(kp);
    const t = typeof time === "string" ? Date.parse(/Z$|[+-]\d\d:?\d\d$/.test(time) ? time : `${time.replace(" ", "T")}Z`) : NaN;
    if (k == null || !Number.isFinite(t)) continue;
    points.push({ time: new Date(t).toISOString(), kp: k });
  }
  if (!points.length) return null;
  points.sort((a, b) => (a.time < b.time ? -1 : 1));
  const within = (ms: number) => points.filter((p) => Date.parse(p.time) >= now - ms).map((p) => p.kp);
  const max = (xs: number[]) => (xs.length ? Math.max(...xs) : null);
  const latest = points[points.length - 1];
  const max24h = max(within(24 * 3600_000));
  return { latest, max24h, max7d: max(within(7 * 86400_000)), storm: gScale(max24h), points: points.slice(-24) };
}

export type Flare = { begin: string; peak: string | null; end: string | null; cls: string };
export type FlareView = { count: { c: number; m: number; x: number }; biggest: Flare | null; recent: Flare[] };

/** A flare class ("M2.4") as a comparable number: B=1e-7, C=1e-6, M=1e-5, X=1e-4 W/m², times the figure. */
export function flareSize(cls: string): number {
  const m = /^([ABCMX])(\d+(?:\.\d+)?)$/.exec(cls.trim());
  if (!m) return 0;
  return { A: 1e-8, B: 1e-7, C: 1e-6, M: 1e-5, X: 1e-4 }[m[1] as "A"] * Number(m[2]);
}

/** The seven-day GOES flare list: counts of C, M and X class, the biggest, and the latest C class or above. */
export function parseFlares(json: unknown): FlareView | null {
  if (!Array.isArray(json)) return null;
  const flares: Flare[] = [];
  for (const r of json as Array<Record<string, unknown>>) {
    const cls = typeof r?.max_class === "string" ? r.max_class : null;
    const begin = typeof r?.begin_time === "string" ? r.begin_time : null;
    if (!cls || !begin || !flareSize(cls)) continue;
    flares.push({ begin, peak: typeof r.max_time === "string" ? r.max_time : null, end: typeof r.end_time === "string" ? r.end_time : null, cls });
  }
  const letter = (f: Flare) => f.cls[0];
  const biggest = flares.reduce<Flare | null>((b, f) => (!b || flareSize(f.cls) > flareSize(b.cls) ? f : b), null);
  return {
    count: { c: flares.filter((f) => letter(f) === "C").length, m: flares.filter((f) => letter(f) === "M").length, x: flares.filter((f) => letter(f) === "X").length },
    biggest,
    recent: flares.filter((f) => "CMX".includes(letter(f))).sort((a, b) => (a.begin < b.begin ? 1 : -1)).slice(0, 10),
  };
}

// ---------------------------------------------------------------- USGS event list

export const USGS_PAGE = "https://earthquake.usgs.gov/earthquakes/map/";
export const QUAKE_MIN_MAG = 4.5;
export const usgsEventsUrl = (startIso: string, minMag = QUAKE_MIN_MAG) =>
  `https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&starttime=${encodeURIComponent(startIso)}&minmagnitude=${minMag}&orderby=time&limit=500`;

export type Quake = { id: string; mag: number; magType: string | null; place: string; time: string; depthKm: number | null; tsunami: boolean; alert: string | null; url: string | null };
export type QuakeView = { count: number; m6: number; m7: number; biggest: Quake | null; list: Quake[] };

/** The event list as quakes, newest first, with counts at 6+ and 7+. */
export function parseQuakes(json: unknown): QuakeView | null {
  const features = (json as { features?: unknown } | null)?.features;
  if (!Array.isArray(features)) return null;
  const list: Quake[] = [];
  for (const f of features as Array<{ id?: unknown; properties?: Record<string, unknown>; geometry?: { coordinates?: unknown[] } }>) {
    const p = f?.properties ?? {};
    const mag = num(p.mag);
    const t = num(p.time);
    if (mag == null || t == null || typeof f.id !== "string") continue;
    list.push({
      id: f.id,
      mag,
      magType: typeof p.magType === "string" ? p.magType : null,
      place: typeof p.place === "string" && p.place ? p.place : "Unnamed place",
      time: new Date(t).toISOString(),
      depthKm: num(f.geometry?.coordinates?.[2]),
      tsunami: p.tsunami === 1,
      alert: typeof p.alert === "string" ? p.alert : null,
      url: typeof p.url === "string" && p.url.startsWith("https://earthquake.usgs.gov/") ? p.url : null,
    });
  }
  list.sort((a, b) => (a.time < b.time ? 1 : -1));
  return {
    count: list.length,
    m6: list.filter((q) => q.mag >= 6).length,
    m7: list.filter((q) => q.mag >= 7).length,
    biggest: list.reduce<Quake | null>((b, q) => (!b || q.mag > b.mag ? q : b), null),
    list: list.slice(0, 60),
  };
}

// ---------------------------------------------------------------- OpenFEMA

export const FEMA_PAGE = "https://www.fema.gov/disaster/declarations";
export const FEMA_CITATION = "This product uses the FEMA OpenFEMA API, but is not endorsed by FEMA. The Federal Government or FEMA cannot vouch for the data or analyses derived from these data after the data have been retrieved from the Agency's website(s).";
const FEMA_FIELDS = "femaDeclarationString,disasterNumber,state,declarationType,declarationDate,incidentType,declarationTitle,incidentBeginDate,incidentEndDate,designatedArea";
export const femaUrl = (sinceIso: string) =>
  `https://www.fema.gov/api/open/v2/DisasterDeclarationsSummaries?$select=${FEMA_FIELDS}&$filter=${encodeURIComponent(`declarationDate ge '${sinceIso}'`)}&$orderby=${encodeURIComponent("declarationDate desc")}&$top=1000`;

export type Declaration = { id: string; number: number | null; state: string; type: "DR" | "EM" | "FM" | string; typeName: string; incident: string; title: string; declared: string; incidentBegin: string | null; incidentEnd: string | null; areas: number; areaSample: string[] };
export type FemaView = { since: string; total: number; byType: Record<string, number>; declarations: Declaration[] };

const TYPE_NAMES: Record<string, string> = { DR: "Major disaster", EM: "Emergency", FM: "Fire management" };
const day = (s: unknown) => (typeof s === "string" && /^\d{4}-\d\d-\d\d/.test(s) ? s.slice(0, 10) : null);

/** County rows grouped into one line per declaration, newest first. */
export function parseFema(json: unknown, since: string): FemaView | null {
  const rows = (json as { DisasterDeclarationsSummaries?: unknown } | null)?.DisasterDeclarationsSummaries;
  if (!Array.isArray(rows)) return null;
  const by = new Map<string, Declaration>();
  for (const r of rows as Array<Record<string, unknown>>) {
    const id = typeof r?.femaDeclarationString === "string" ? r.femaDeclarationString : null;
    const declared = day(r?.declarationDate);
    if (!id || !declared) continue;
    let d = by.get(id);
    if (!d) {
      const type = typeof r.declarationType === "string" ? r.declarationType : "";
      d = {
        id,
        number: num(r.disasterNumber),
        state: typeof r.state === "string" ? r.state : "",
        type,
        typeName: TYPE_NAMES[type] ?? type,
        incident: typeof r.incidentType === "string" ? r.incidentType : "",
        title: typeof r.declarationTitle === "string" ? r.declarationTitle : "",
        declared,
        incidentBegin: day(r.incidentBeginDate),
        incidentEnd: day(r.incidentEndDate),
        areas: 0,
        areaSample: [],
      };
      by.set(id, d);
    }
    d.areas += 1;
    if (d.areaSample.length < 6 && typeof r.designatedArea === "string") d.areaSample.push(r.designatedArea);
  }
  const declarations = [...by.values()].sort((a, b) => (a.declared < b.declared ? 1 : a.declared > b.declared ? -1 : a.id.localeCompare(b.id)));
  const byType: Record<string, number> = {};
  for (const d of declarations) byType[d.type] = (byType[d.type] ?? 0) + 1;
  return { since, total: declarations.length, byType, declarations: declarations.slice(0, 40) };
}

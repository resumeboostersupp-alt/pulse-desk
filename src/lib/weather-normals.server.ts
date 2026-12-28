// The Weather Service's blended forecast beside the 30-year normal, for each of the seven Weather-page stations and
// each of the next seven days. Display only: it changes no pick, estimate or stored forecast row.
//
// Requests: one Open-Meteo request for all seven stations, at most once an hour (kv key "weather-normals-nbm"); one
// NOAA normals request per station, kept 90 days because the 1991-2020 normals never change (kv key
// "weather-normals"). A failed read is not tried again for ten minutes. A 403 or 429 from either host stops reads
// to that host for a day; whatever was read before stays on screen.
import { localDate } from "./outside/nws.ts";
import { standardZone } from "./outside/weather-models.ts";
import {
  GHCND, NBM_NAME, NORMALS_STATIONS, WeatherHostRefused, departure, fetchNbm, fetchNormals, reading,
  type BlendDay, type Departure, type FetchLike, type StationNormals,
} from "./outside/nbm-normals.ts";
import type { ForwardStation } from "./weather-forward.ts";
import { olderParser, parserVersion } from "./parser-versions.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

export type NormalsDay = {
  date: string;
  high: number | null;
  low: number | null;
  normalHigh: number | null;
  normalLow: number | null;
  highOff: Departure;
  lowOff: Departure;
  highReading: string;
  lowReading: string;
};
export type NormalsStation = {
  station: string;
  place: string;
  /** Which figure this station's market settles on. */
  kind: "high" | "low";
  ghcnd: string | null;
  /** The station's name in NOAA's normals file, as a check that the right station was read. */
  normalsName: string | null;
  hasNormals: boolean;
  days: NormalsDay[];
};
export type WeatherNormalsView = { model: string; stations: NormalsStation[]; forecastAt: string | null; notes: string[] };

const HOUR = 3600_000;
const DAY = 24 * HOUR;
export const NBM_KEEP_MS = HOUR;
export const NORMALS_KEEP_MS = 90 * DAY;
export const RETRY_MS = 10 * 60_000;
export const PAUSE_MS = DAY;
/** A forecast older than this is not shown at all. */
export const NBM_MAX_AGE_MS = 12 * HOUR;
const KEY_NBM = "weather-normals-nbm";
const KEY_NORMALS = "weather-normals";

type NbmStore = { at?: number; /** e2e15: the version of the parser that made it (parser-versions.ts). */ pv?: number; days?: Record<string, BlendDay[]>; triedAt?: number; pausedAt?: number };
type NormalsStore = { stations?: Record<string, { at: number; pv?: number; normals: StationNormals }>; triedAt?: number; pausedAt?: number };
const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

export type NormalsDeps = { sql?: Sql; fetch?: FetchLike; stations?: ForwardStation[]; budgetMs?: number };

/** The table for one station from what is stored. Days already over at the station are dropped. Pure. */
export function stationView(st: ForwardStation, days: BlendDay[] | undefined, normals: StationNormals | undefined, now: number): NormalsStation {
  // The blend's days are standard-time days (see nbmUrl), so "today" is counted the same way.
  const today = localDate(now, standardZone(st.tz));
  return {
    station: st.station, place: st.place, kind: st.kind, ghcnd: GHCND[st.station] ?? null, normalsName: normals?.name ?? null, hasNormals: !!normals,
    days: (days ?? []).filter((d) => d.date >= today).slice(0, 7).map((d) => {
      const n = normals?.days[d.date.slice(5)];
      const highOff = departure(d.high, n?.[0] ?? null, n?.[2] ?? null);
      const lowOff = departure(d.low, n?.[1] ?? null, n?.[3] ?? null);
      return { date: d.date, high: d.high, low: d.low, normalHigh: n?.[0] ?? null, normalLow: n?.[1] ?? null, highOff, lowOff, highReading: reading(highOff), lowReading: reading(lowOff) };
    }),
  };
}

export async function loadWeatherNormals(now: number = Date.now(), deps: NormalsDeps = {}): Promise<WeatherNormalsView> {
  const sql = deps.sql ?? (await (await import("@/lib/db")).getSql());
  const stations = deps.stations ?? NORMALS_STATIONS;
  const rows = await sql<{ key: string; value: unknown }>`select key, value from kv where key in (${KEY_NBM}, ${KEY_NORMALS})`;
  const nbm: NbmStore = asJson<NbmStore | null>(rows.find((r) => r.key === KEY_NBM)?.value ?? null) ?? {};
  const kept: NormalsStore = asJson<NormalsStore | null>(rows.find((r) => r.key === KEY_NORMALS)?.value ?? null) ?? {};
  kept.stations ??= {};
  const notes: string[] = [];
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), deps.budgetMs ?? 9000);
  const io = { fetch: deps.fetch, signal: stop.signal };
  const save = (key: string, value: unknown) => sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`.catch(() => undefined);

  const readBlend = async () => {
    if (nbm.pausedAt != null && now - nbm.pausedAt < PAUSE_MS) return void notes.push("Open-Meteo turned a request down, so the site is not asking it for the blend again for a day.");
    if (nbm.days && nbm.at != null && now - nbm.at < NBM_KEEP_MS && !olderParser(KEY_NBM, nbm)) return;
    if (nbm.triedAt != null && now - nbm.triedAt < RETRY_MS) return void notes.push("The blend could not be read a few minutes ago; the site will try again shortly.");
    nbm.triedAt = now;
    try {
      const days = await fetchNbm(stations, io);
      if (days) {
        nbm.days = days;
        nbm.at = now;
        nbm.pv = parserVersion(KEY_NBM);
        delete nbm.pausedAt;
      } else notes.push("Open-Meteo's answer for the blend could not be matched to the stations.");
    } catch (e) {
      if (e instanceof WeatherHostRefused) {
        nbm.pausedAt = now;
        notes.push("Open-Meteo turned a request down just now, so the site is not asking it for the blend again for a day.");
      } else notes.push("The blend could not be read just now.");
    }
    await save(KEY_NBM, nbm);
  };

  const readNormals = async () => {
    // e2e15: a station read by an older parser is due too; its figures stay up until the new read is in.
    const fresh = (x: { at: number; pv?: number } | undefined) => !!x && now - x.at < NORMALS_KEEP_MS && !olderParser(KEY_NORMALS, x);
    const due = stations.filter((st) => GHCND[st.station] && !fresh(kept.stations![GHCND[st.station]]));
    if (!due.length) return;
    if (kept.pausedAt != null && now - kept.pausedAt < PAUSE_MS) return void notes.push("NOAA's normals service turned a request down, so the site is not asking it again for a day.");
    if (kept.triedAt != null && now - kept.triedAt < RETRY_MS) return void notes.push("Some stations' normals could not be read a few minutes ago; the site will try again shortly.");
    kept.triedAt = now;
    let refused = false;
    let failed = 0;
    // NOAA's own stop, so a refusal there does not cut the blend read short.
    const halt = new AbortController();
    stop.signal.addEventListener("abort", () => halt.abort());
    await Promise.all(due.map(async (st) => {
      const id = GHCND[st.station];
      try {
        const normals = await fetchNormals(id, { fetch: deps.fetch, signal: halt.signal });
        if (normals) kept.stations![id] = { at: now, pv: parserVersion(KEY_NORMALS), normals };
        else failed += 1;
      } catch (e) {
        if (e instanceof WeatherHostRefused) {
          refused = true;
          // The other station reads still in flight are cut short.
          halt.abort();
        } else failed += 1;
      }
    }));
    if (refused) {
      kept.pausedAt = now;
      notes.push("NOAA's normals service turned a request down just now, so the site is not asking it again for a day.");
    } else {
      delete kept.pausedAt;
      // Every station answered: nothing to retry until one comes due again.
      if (!failed) delete kept.triedAt;
      else notes.push("Some stations' normals could not be read just now.");
    }
    await save(KEY_NORMALS, kept);
  };

  try {
    await Promise.all([readBlend(), readNormals()]);
  } finally {
    clearTimeout(timer);
  }
  const fresh = nbm.days && nbm.at != null && now - nbm.at < NBM_MAX_AGE_MS ? nbm.days : undefined;
  if (nbm.days && !fresh) notes.push("The last blend forecast read is more than 12 hours old, so it is not shown.");
  for (const st of stations) if (!GHCND[st.station]) notes.push(`${st.place} has no NOAA normals station on file, so only its forecast is shown.`);
  return {
    model: NBM_NAME,
    stations: stations.map((st) => stationView(st, fresh?.[st.station], kept.stations![GHCND[st.station] ?? ""]?.normals, now)),
    forecastAt: fresh && nbm.at != null ? new Date(nbm.at).toISOString() : null,
    notes,
  };
}

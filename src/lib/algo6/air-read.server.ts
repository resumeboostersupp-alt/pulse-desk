// algo6 (2026-12-28): GFS rain and wind for the Weather board's seven stations, kept for the shadow challenger wx-joint-v1
// (register 2026-12-28-algo6-weather-joint-forward) and read by nothing else.
//
// Host: previous-runs-api.open-meteo.com, which the board already reads for its station correction. One request a station
// every six hours (seven a read, 28 a day), through the site's pacer (one at a time, no retry after a refusal, a day's
// pause), and none while the board itself is leaving the host alone. Off until the dry read (mode=algo6-air-dry&dry=1,
// stores nothing) is clean and mode=algo6-air-on is called.
import { BOARD_INPUTS_KEY } from "../audit14/weather-inputs.ts";
import { standardDay } from "../events.ts";
import { FeedRefused, safeFeed, type FeedDeps } from "../feed-cache.server.ts";
import { runReader } from "../ingest/reader.ts";
import { politeRequest } from "../polite-fetch.ts";
import type { Sql } from "../db.ts";
import { wxJoint as W } from "./params.ts";
import { airOf, type AirKept, type AirRow } from "./wx-joint.ts";

export const AIR_HOST = "previous-runs-api.open-meteo.com";
const SOURCE = "Open-Meteo (GFS rain and wind, board stations)";
const UA = "PulseDesk/1.0 (+https://pulse-desk-kappa-two.vercel.app)";
const [HOUR, DAY] = [3600_000, 86_400_000];
/** Latitude, longitude and standard-time offset, as weather.functions.ts CITIES reads them (tested equal). */
export const AIR_STATIONS: ReadonlyArray<readonly [id: string, lat: number, lon: number, stdOffset: number]> = [
  ["KMDW", 41.79, -87.75, 6], ["KMIA", 25.8, -80.29, 5], ["KAUS", 30.19, -97.67, 6], ["KBOS", 42.37, -71.01, 5], ["KDCA", 38.85, -77.04, 5], ["KLAX", 33.94, -118.41, 8], ["KNYC", 40.78, -73.97, 5],
];
const VARS = ["precipitation", "wind_speed_10m", "wind_direction_10m"];
export const airUrl = (lat: number, lon: number, off: number) =>
  `https://${AIR_HOST}/v1/forecast?latitude=${lat}&longitude=${lon}&hourly=${[...VARS, ...VARS.map((v) => `${v}_previous_day1`)].join(",")}&models=gfs_seamless&wind_speed_unit=mph&timezone=${encodeURIComponent(`Etc/GMT+${off}`)}&past_days=${W.pastDays}&forecast_days=4`;

/** One request a station. Throws FeedRefused on a refusal: nothing else is asked. A station that did not answer is left out. */
export async function readAir(fetchImpl: typeof fetch, now: number, budgetMs = 25_000): Promise<AirRow[]> {
  const deadline = Date.now() + budgetMs - 500;
  const out: AirRow[] = [];
  for (const [id, lat, lon, off] of AIR_STATIONS) {
    if (Date.now() > deadline - 1000) break;
    const r = await politeRequest(fetchImpl as never, airUrl(lat, lon, off), { headers: { Accept: "application/json", "User-Agent": UA }, timeoutMs: 8000, deadline, retry: false }, (res) => res.json() as Promise<Parameters<typeof airOf>[1]>);
    if (r.kind === "refused") throw new FeedRefused(r.status, r.host);
    if (r.kind === "ok") out.push(airOf(id, r.value, standardDay(off, now)));
  }
  return out;
}

const val = (v: unknown): Record<string, unknown> | null => {
  const o = typeof v === "string" ? (() => { try { return JSON.parse(v); } catch { return null; } })() : v;
  return o && typeof o === "object" && !Array.isArray(o) ? (o as Record<string, unknown>) : null;
};
async function kept(sql: Sql) {
  const rows = await sql<{ key: string; value: unknown }>`select key, value from kv where key in (${W.key}, ${W.modeKey}, ${W.triedKey}, ${BOARD_INPUTS_KEY})`;
  const of = (k: string) => val(rows.find((r) => r.key === k)?.value ?? null);
  return { store: of(W.key), on: of(W.modeKey)?.on === true, tried: Number(of(W.triedKey)?.at ?? NaN), boardCool: Number(val(of(BOARD_INPUTS_KEY)?.cool)?.[AIR_HOST] ?? NaN) };
}
const put = (sql: Sql, key: string, value: unknown) => sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;

export async function setAirMode(sql: Sql, on: boolean, now: number = Date.now()) {
  await put(sql, W.modeKey, { on, at: new Date(now).toISOString() });
  return { ok: true, on, key: W.modeKey };
}

const dueNow = (k: Awaited<ReturnType<typeof kept>>, now: number): boolean => {
  const every = W.everyHours * HOUR;
  if (!k.on) return k.store?.data == null && !(now - Number(k.store?.at ?? NaN) < every);
  return !(now - k.tried < every) && !(now - Number(k.store?.pausedAt ?? NaN) < DAY) && !(k.boardCool > now);
};
/** On: once every six hours, a failed attempt included. Off: only to renew the "off" marker (no request). */
export const airDue = async (sql: Sql, now: number): Promise<boolean> => dueNow(await kept(sql), now);

/** The six-hourly read (feeds lane, job "algo6 air"). The attempt is stamped before the read. Never throws. */
export async function warmAir(sql: Sql, deps: FeedDeps & { now?: number } = {}) {
  const now = deps.now ?? Date.now();
  try {
    const k = await kept(sql);
    if (!dueNow(k, now)) return { note: "algo6 air: not due" };
    if (!k.on) {
      await put(sql, W.key, { at: now, data: null, off: "off until the dry read and mode=algo6-air-on", every: W.everyHours * HOUR });
      return { note: "algo6 air: off until the dry read and mode=algo6-air-on" };
    }
    await put(sql, W.triedKey, { at: now });
    const fetchImpl = deps.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
    return await safeFeed(runReader<AirRow[], AirRow>({
      id: "open-meteo:gfs-air-board", key: W.key, source: SOURCE, host: AIR_HOST, lane: "feeds", cadenceMs: 60_000, budgetMs: 25_000, timeoutMs: 8000,
      read: async () => {
        const rows = await readAir(fetchImpl, now);
        return rows.length ? rows : null;
      },
      parse: (raw) => raw,
      checks: [{ id: "stations", level: "reject", test: (rows) => (rows.some((r) => r.days.length && r.past) ? null : "no station with rain and wind") }],
    }, { ...deps, sql }), SOURCE);
  } catch (e) {
    return { note: `algo6 air failed: ${String((e as Error)?.message ?? e).slice(0, 120)}` };
  }
}

/** One read, printed and not kept. */
export async function airDry(sql: Sql, deps: { fetch?: typeof fetch; now?: number } = {}) {
  const now = deps.now ?? Date.now();
  const base = { at: new Date(now).toISOString(), host: AIR_HOST, stored: "nothing (dry read)" };
  try {
    if ((await kept(sql)).boardCool > now) return { ok: false, ...base, note: "the board is leaving this host alone after a refusal: not asked" };
    const rows = await readAir(deps.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a)), now);
    const good = rows.filter((r) => r.days.length >= 2 && r.pastDays >= W.minDays);
    return { ok: good.length === AIR_STATIONS.length, ...base, asked: AIR_STATIONS.length, answered: rows.length, stations: rows };
  } catch (e) {
    if (e instanceof FeedRefused) return { ok: false, ...base, refused: e.status, note: `refused ${e.status}: STOP. Not asked again from this route; never another host or client.` };
    return { ok: false, ...base, note: `error: ${String((e as Error)?.message ?? e).slice(0, 160)}` };
  }
}

/** The kept copy as the Weather write reads it (one kv read; never throws). */
export async function storedAir(sql: Sql): Promise<AirKept> {
  try {
    const { store, on } = await kept(sql);
    const data = val(store?.data);
    const rows = Array.isArray(data?.rows) ? (data.rows as AirRow[]) : [];
    if (!rows.length) return { rows: [], readAt: null, off: on ? "switched on; no rain and wind read yet" : "rain and wind reader off until the dry read and mode=algo6-air-on" };
    const at = Number(data?.fetchedAt ?? store?.at);
    return { rows, readAt: Number.isFinite(at) && at > 0 ? new Date(at).toISOString() : null, off: null };
  } catch {
    return { rows: [], readAt: null, off: "the kept rain and wind could not be read at this write" };
  }
}

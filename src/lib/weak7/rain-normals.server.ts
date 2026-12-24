// weak7 (owner yes 2026-12-24, item A): the one-time store of NOAA's rain normals for KLAX and KPVD (kv rain-normals),
// and the read the rain cards make of it. The route is /api/bets14?mode=rain-normals (cron secret, database window):
//   dry (the default)  asks no host: prints the host, the two exact URLs, what is stored and whether NOAA is paused.
//   write=1            asks NOAA once per station not yet stored (two requests at most, one after the other), checks
//                      the station's name, and stores what parsed. Once both are stored it asks nothing again: the
//                      1991-2020 normals never change. A 403 or 429 stops at once and pauses NOAA reads for a day,
//                      here and for the Weather page's temperature normals (kv weather-normals pausedAt), as that page
//                      already does; a pause from either side is honoured by both. Never retried around a refusal.
import type { Sql } from "@/lib/db";
import { WEATHER_HEADERS, type FetchLike } from "../outside/nbm-normals.ts";
import { RAIN_NORMALS_HOST, RAIN_NORMALS_STATIONS, monthTotals, parseRainNormals, rainNormalsUrl, type RainNormals } from "./rain-normals.ts";

export const KEY_RAIN_NORMALS = "rain-normals";
const KEY_TEMP_NORMALS = "weather-normals";
const PAUSE_MS = 86_400_000;

type Store = { stations?: Record<string, RainNormals & { at: string }>; pausedAt?: number; triedAt?: number };
const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

async function readStore(sql: Sql): Promise<{ store: Store; tempPausedAt: number | null }> {
  const rows = await sql<{ key: string; value: unknown }>`select key, value from kv where key in (${KEY_RAIN_NORMALS}, ${KEY_TEMP_NORMALS})`;
  const store = asJson<Store | null>(rows.find((r) => r.key === KEY_RAIN_NORMALS)?.value ?? null) ?? {};
  const temp = asJson<{ pausedAt?: number } | null>(rows.find((r) => r.key === KEY_TEMP_NORMALS)?.value ?? null);
  return { store, tempPausedAt: typeof temp?.pausedAt === "number" ? temp.pausedAt : null };
}

/** The stored normals by station (KLAX, KPVD), for the rain cards. Empty when nothing is stored or the read fails. */
let cached: { at: number; normals: Record<string, RainNormals> } | null = null;
const CACHE_MS = 10 * 60_000;

export async function readRainNormals(sql: Sql, now = Date.now()): Promise<Record<string, RainNormals>> {
  // One board build reads both stations; the stored figures never change once written.
  if (cached && now - cached.at < CACHE_MS && Object.keys(cached.normals).length) return cached.normals;
  try {
    const { store } = await readStore(sql);
    const out: Record<string, RainNormals> = {};
    for (const [st, n] of Object.entries(store.stations ?? {})) if (n && n.mtd && Object.keys(n.mtd).length >= 360) out[st] = { ghcnd: n.ghcnd, name: n.name, mtd: n.mtd };
    cached = { at: now, normals: out };
    return out;
  } catch {
    return {};
  }
}

export type StationLine = { station: string; ghcnd: string; url: string; stored: boolean; name: string | null; days: number; monthTotals: Record<string, number> | null; note?: string };

const lineOf = (station: string, n: (RainNormals & { at?: string }) | undefined): StationLine => {
  const { ghcnd } = RAIN_NORMALS_STATIONS[station];
  return { station, ghcnd, url: rainNormalsUrl(ghcnd), stored: !!n, name: n?.name ?? null, days: n ? Object.keys(n.mtd).length : 0, monthTotals: n ? monthTotals(n) : null };
};

export type RainNormalsAnswer = {
  ok: boolean;
  dry: boolean;
  host: string;
  dataset: string;
  dataType: string;
  paused: string | null;
  asked: number;
  /** Dry: how many requests write=1 would make now. */
  wouldAsk?: number;
  /** Write: how many stations were stored by this call. */
  stored?: number;
  stations: StationLine[];
  note: string;
};

export async function rainNormalsJob(sql: Sql, opts: { write: boolean; now?: number; fetch?: FetchLike }): Promise<RainNormalsAnswer> {
  const now = opts.now ?? Date.now();
  const { store, tempPausedAt } = await readStore(sql);
  store.stations ??= {};
  const pausedAt = [store.pausedAt ?? null, tempPausedAt].filter((x): x is number => x != null && now - x < PAUSE_MS).sort().at(-1) ?? null;
  const due = Object.keys(RAIN_NORMALS_STATIONS).filter((st) => !store.stations![st]);
  const base = { ok: true, host: RAIN_NORMALS_HOST, dataset: "normals-daily-1991-2020", dataType: "MTD-PRCP-NORMAL", paused: pausedAt != null ? new Date(pausedAt).toISOString() : null };
  if (!opts.write) {
    return { ...base, dry: true, asked: 0, wouldAsk: pausedAt != null ? 0 : due.length, stations: Object.keys(RAIN_NORMALS_STATIONS).map((st) => lineOf(st, store.stations![st])), note: due.length ? `Dry: nothing asked. With write=1 inside the window, ${pausedAt != null ? "nothing would be asked (NOAA paused after a refusal)" : `one request each for ${due.join(" and ")}`}.` : "Dry: both stations stored; write=1 would ask nothing." };
  }
  if (!due.length) return { ...base, dry: false, asked: 0, stations: Object.keys(RAIN_NORMALS_STATIONS).map((st) => lineOf(st, store.stations![st])), note: "Both stations already stored; nothing asked." };
  if (pausedAt != null) return { ...base, ok: false, dry: false, asked: 0, stations: Object.keys(RAIN_NORMALS_STATIONS).map((st) => lineOf(st, store.stations![st])), note: "NOAA's normals service refused a request in the last day; nothing asked." };
  const doFetch = opts.fetch ?? (fetch as FetchLike);
  const lines: StationLine[] = [];
  let asked = 0;
  let refused: number | null = null;
  for (const st of due) {
    const { ghcnd, expectName } = RAIN_NORMALS_STATIONS[st];
    const line = lineOf(st, undefined);
    if (refused != null) { lines.push({ ...line, note: "not asked: NOAA refused the request before" }); continue; }
    asked += 1;
    try {
      const res = await doFetch(line.url, { headers: WEATHER_HEADERS, signal: AbortSignal.timeout(20_000) });
      if (res.status === 403 || res.status === 429) { refused = res.status; lines.push({ ...line, note: `NOAA answered ${res.status}: stopped, paused a day` }); continue; }
      if (res.status !== 200) { lines.push({ ...line, note: `NOAA answered ${res.status}; not stored` }); continue; }
      const text = await res.text();
      const parsed = text.trim().startsWith("[") ? parseRainNormals(JSON.parse(text), ghcnd) : null;
      if (!parsed) { lines.push({ ...line, note: "the answer was not a year of this station's MTD-PRCP-NORMAL rows; not stored" }); continue; }
      if (!(parsed.name ?? "").toUpperCase().includes(expectName)) { lines.push({ ...line, name: parsed.name, note: `the station name does not include ${expectName}; not stored` }); continue; }
      store.stations[st] = { ...parsed, at: new Date(now).toISOString() };
      lines.push(lineOf(st, store.stations[st]));
    } catch (e) {
      lines.push({ ...line, note: `no answer (${e instanceof Error ? e.name : "error"}); not stored` });
    }
  }
  store.triedAt = now;
  if (refused != null) store.pausedAt = now;
  await sql`insert into kv (key, value, at) values (${KEY_RAIN_NORMALS}, ${JSON.stringify(store)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  if (refused != null) {
    // The Weather page's temperature normals read the same service: it stops for a day too.
    const temp = asJson<Record<string, unknown> | null>((await sql<{ value: unknown }>`select value from kv where key = ${KEY_TEMP_NORMALS}`)[0]?.value ?? null) ?? {};
    await sql`insert into kv (key, value, at) values (${KEY_TEMP_NORMALS}, ${JSON.stringify({ ...temp, pausedAt: now })}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  }
  const already = Object.keys(RAIN_NORMALS_STATIONS).filter((st) => !due.includes(st)).map((st) => lineOf(st, store.stations![st]));
  const storedNow = lines.filter((l) => l.stored).length;
  return { ...base, ok: refused == null && storedNow === due.length, dry: false, asked, stored: storedNow, stations: [...already, ...lines], note: refused != null ? `NOAA refused (${refused}); stopped, nothing more asked for a day.` : `${storedNow} of ${due.length} stored.` };
}

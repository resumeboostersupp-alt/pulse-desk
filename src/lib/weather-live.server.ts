// Live and official weather readings for the settlement stations, for the Weather tab. Context only: nothing here
// feeds a forecast, a pick or a score on the site.
//   - NWS daily climate report (CLI) and monthly climate data (CF6), api.weather.gov: two requests per station.
//   - Aviation Weather Center METARs, aviationweather.gov: one request for all stations, the running high/low today.
//   - NCEI daily summaries (GHCN-Daily), www.ncei.noaa.gov: one request for all stations, the last two weeks.
// Kept in kv under `weather-live:<section>`; see feed-store.server.ts for the refresh, retry and refusal rules.

import { FORWARD_STATIONS, type ForwardStation } from "./weather-forward.ts";
import { GHCND } from "./outside/nbm-normals.ts";
import { cf6Url, cliUrl, parseCf6, parseCliDetail, productText, type Cf6Month, type CliDetail } from "./outside/nws-climate.ts";
import { metarDay, metarUrl, type MetarRead } from "./outside/metar.ts";
import { nceiDailyUrl, parseNceiDaily, type NceiDay } from "./outside/ncei-daily.ts";
import { addDaysIso, isoDay } from "./outside/feed-parse.ts";
import { HostRefused, runSections, type FeedDeps, type Getter, type Section } from "./feed-store.server.ts";

export const WEATHER_LIVE_PREFIX = "weather-live";
const MIN = 60_000;
export const WEATHER_LIVE_FRESH = { cli: 60 * MIN, cf6: 180 * MIN, metar: 10 * MIN, ncei: 360 * MIN };

/** How far back the NCEI request reaches: the archive can lag more than two weeks (16 days on 2026-12-22). */
export const NCEI_WINDOW_DAYS = 60;
/** Days kept per station from that answer, newest first (what the archive fold shows). */
export const NCEI_KEEP_DAYS = 14;
/** The newest `keep` days of each station (rows arrive newest first from parseNceiDaily). Pure. */
export function newestDays(byId: Record<string, NceiDay[]>, keep: number): Record<string, NceiDay[]> {
  return Object.fromEntries(Object.entries(byId).map(([id, days]) => [id, days.slice(0, keep)]));
}

export type SectionMeta = { readAt: string | null; note: string | null };
export type WeatherLiveStation = {
  station: string;
  place: string;
  kind: "high" | "low";
  ghcnd: string | null;
  cli: CliDetail | null;
  cf6: Cf6Month | null;
  metar: MetarRead | null;
  ncei: NceiDay[];
};
export type WeatherLiveView = {
  stations: WeatherLiveStation[];
  meta: { cli: SectionMeta; cf6: SectionMeta; metar: SectionMeta; ncei: SectionMeta };
};

/** Reads one product per station; a refusal stops the lot, other failures leave that station empty. */
async function perStation<T>(stations: ForwardStation[], one: (st: ForwardStation) => Promise<T | null>): Promise<Record<string, T> | null> {
  const out: Record<string, T> = {};
  const got = await Promise.all(stations.map((st) => one(st).catch((e) => (e instanceof HostRefused ? Promise.reject(e) : null))));
  stations.forEach((st, i) => {
    const v = got[i];
    if (v != null) out[st.station] = v;
  });
  return Object.keys(out).length ? out : null;
}

export function weatherLiveSections(stations: ForwardStation[] = FORWARD_STATIONS) {
  const ids = stations.map((s) => GHCND[s.station]).filter((x): x is string => !!x);
  return {
    cli: {
      id: "cli",
      host: "api.weather.gov",
      freshMs: WEATHER_LIVE_FRESH.cli,
      read: (get: Getter) =>
        perStation(stations, async (st) => {
          const p = productText(await get.json(cliUrl(st.cli), "application/ld+json"));
          return p ? parseCliDetail(p.text, p.issued) : null;
        }),
    } satisfies Section<Record<string, CliDetail>>,
    cf6: {
      id: "cf6",
      host: "api.weather.gov",
      freshMs: WEATHER_LIVE_FRESH.cf6,
      read: (get: Getter) =>
        perStation(stations, async (st) => {
          const p = productText(await get.json(cf6Url(st.cli), "application/ld+json"));
          return p ? parseCf6(p.text, p.issued) : null;
        }),
    } satisfies Section<Record<string, Cf6Month>>,
    metar: {
      id: "metar",
      host: "aviationweather.gov",
      freshMs: WEATHER_LIVE_FRESH.metar,
      read: async (get: Getter, now: number) => {
        const rows = metarDay(await get.json(metarUrl(stations.map((s) => s.station))), stations, now);
        return rows.some((r) => r.latestAt) ? rows : null;
      },
    } satisfies Section<MetarRead[]>,
    ncei: {
      id: "ncei",
      host: "www.ncei.noaa.gov",
      freshMs: WEATHER_LIVE_FRESH.ncei,
      read: async (get: Getter, now: number) => {
        const end = isoDay(now);
        // pipeline13: NCEI's archive ran 16 days behind on 2026-12-22 (newest day 12-06, read from this Mac). A 14-day
        // window then held no row at all, every read came back empty and was counted failed, so the section stayed on
        // its 12-20 copy and read late. The window reaches back NCEI_WINDOW_DAYS; the newest NCEI_KEEP_DAYS days found are kept.
        const byId = newestDays(parseNceiDaily(await get.json(nceiDailyUrl(ids, addDaysIso(end, -NCEI_WINDOW_DAYS), end))), NCEI_KEEP_DAYS);
        return Object.keys(byId).length ? byId : null;
      },
    } satisfies Section<Record<string, NceiDay[]>>,
  };
}

/** models4: the Weather tab's view of a station's METAR read, without the stored `temps` list (kept for the ledger only). */
export function viewMetar(m: MetarRead | null): MetarRead | null {
  if (!m || !("temps" in m)) return m;
  const out = { ...m };
  delete out.temps;
  return out;
}

export async function loadWeatherLive(now: number = Date.now(), deps: FeedDeps & { stations?: ForwardStation[] } = {}): Promise<WeatherLiveView> {
  const stations = deps.stations ?? FORWARD_STATIONS;
  const s = await runSections(WEATHER_LIVE_PREFIX, weatherLiveSections(stations), now, deps);
  const metarBy = new Map((s.metar.data ?? []).map((m) => [m.station, m]));
  const meta = (x: { readAt: string | null; note: string | null }): SectionMeta => ({ readAt: x.readAt, note: x.note });
  return {
    stations: stations.map((st) => {
      const id = GHCND[st.station] ?? null;
      return {
        station: st.station,
        place: st.place,
        kind: st.kind,
        ghcnd: id,
        cli: s.cli.data?.[st.station] ?? null,
        cf6: s.cf6.data?.[st.station] ?? null,
        metar: viewMetar(metarBy.get(st.station) ?? null),
        ncei: (id && s.ncei.data?.[id]) || [],
      };
    }),
    meta: { cli: meta(s.cli), cf6: meta(s.cf6), metar: meta(s.metar), ncei: meta(s.ncei) },
  };
}

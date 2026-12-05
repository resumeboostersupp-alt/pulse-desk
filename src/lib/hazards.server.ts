// Hazard feeds for the Weather tab: storm reports, space weather, earthquakes and federal disaster declarations.
// Context only: nothing here feeds a forecast, a pick or a score on the site.
// Kept in kv under `hazards:<section>`; see feed-store.server.ts for the refresh, retry and refusal rules.
// Requests per refresh: SPC 2 (today every 15 minutes, yesterday every 3 hours), SWPC 2 (every 30 minutes),
// USGS 1 (every 15 minutes), OpenFEMA 1 (every 6 hours; it allows 200 requests per 5 minutes).

import {
  femaUrl, parseFema, parseFlares, parseKp, parseQuakes, parseSpcCsv, SPC_TODAY, SPC_YESTERDAY, SWPC_FLARES, SWPC_KP, usgsEventsUrl,
  type FemaView, type FlareView, type KpView, type QuakeView, type StormDay,
} from "./outside/hazard-feeds.ts";
import { addDaysIso, isoDay } from "./outside/feed-parse.ts";
import { runSections, type FeedDeps, type Getter, type Section } from "./feed-store.server.ts";

export const HAZARDS_PREFIX = "hazards";
const MIN = 60_000;
export const QUAKE_DAYS = 7;
export const FEMA_DAYS = 60;

export const hazardSections = {
  stormsToday: { id: "spc-today", host: "www.spc.noaa.gov", freshMs: 15 * MIN, read: async (get: Getter) => parseSpcCsv(await get.text(SPC_TODAY)) } satisfies Section<StormDay>,
  stormsYesterday: { id: "spc-yesterday", host: "www.spc.noaa.gov", freshMs: 180 * MIN, read: async (get: Getter) => parseSpcCsv(await get.text(SPC_YESTERDAY)) } satisfies Section<StormDay>,
  kp: { id: "swpc-kp", host: "services.swpc.noaa.gov", freshMs: 30 * MIN, read: async (get: Getter, now: number) => parseKp(await get.json(SWPC_KP), now) } satisfies Section<KpView>,
  flares: { id: "swpc-flares", host: "services.swpc.noaa.gov", freshMs: 30 * MIN, read: async (get: Getter) => parseFlares(await get.json(SWPC_FLARES)) } satisfies Section<FlareView>,
  quakes: {
    id: "usgs-events",
    host: "earthquake.usgs.gov",
    freshMs: 15 * MIN,
    read: async (get: Getter, now: number) => parseQuakes(await get.json(usgsEventsUrl(new Date(now - QUAKE_DAYS * 86400_000).toISOString().slice(0, 19)))),
  } satisfies Section<QuakeView>,
  fema: {
    id: "openfema",
    host: "www.fema.gov",
    freshMs: 360 * MIN,
    read: async (get: Getter, now: number) => {
      const since = addDaysIso(isoDay(now), -FEMA_DAYS);
      return parseFema(await get.json(femaUrl(since)), since);
    },
  } satisfies Section<FemaView>,
};

export type HazardMeta = { readAt: string | null; note: string | null };
export type HazardsView = {
  stormsToday: StormDay | null;
  stormsYesterday: StormDay | null;
  kp: KpView | null;
  flares: FlareView | null;
  quakes: QuakeView | null;
  fema: FemaView | null;
  meta: Record<"stormsToday" | "stormsYesterday" | "kp" | "flares" | "quakes" | "fema", HazardMeta>;
};

export async function loadHazards(now: number = Date.now(), deps: FeedDeps = {}): Promise<HazardsView> {
  const s = await runSections(HAZARDS_PREFIX, hazardSections, now, deps);
  const m = (x: { readAt: string | null; note: string | null }) => ({ readAt: x.readAt, note: x.note });
  return {
    stormsToday: s.stormsToday.data,
    stormsYesterday: s.stormsYesterday.data,
    kp: s.kp.data,
    flares: s.flares.data,
    quakes: s.quakes.data,
    fema: s.fema.data,
    meta: { stormsToday: m(s.stormsToday), stormsYesterday: m(s.stormsYesterday), kp: m(s.kp), flares: m(s.flares), quakes: m(s.quakes), fema: m(s.fema) },
  };
}

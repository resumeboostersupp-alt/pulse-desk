// Loaders for the Weather tab's outlooks card: NWS alerts and forecast discussions for the Weather-page stations,
// the Climate Prediction Center's 6-10 and 8-14 day outlooks read at those stations, the Hurricane Center's tropical
// weather outlooks, and NOAA tide gauges near the cities. Every feed is kept in kv (feed-cache.server.ts): a page
// view reads the store and asks the outside host only when the kept copy is older than the feed's refresh time; a
// refusal pauses the feed for a day. Context only; not used in any score.
import { loadFeed, safeFeed, type FeedDeps, type FeedView } from "./feed-cache.server.ts";
import { FORWARD_STATIONS } from "./weather-forward.ts";
import { STATION_WFO, afdUrl, alertsUrl, parseAfd, parseAlerts, type Alert, type Discussion } from "./outside/nws-alerts-afd.ts";
import { CPC_PRODUCTS, cpcAt, cpcUrl, parseCpcKml, type CpcAt, type CpcProduct } from "./outside/cpc-outlooks.ts";
import { TWO_BASINS, parseTwo, twoUrl, type TwoOutlook } from "./outside/nhc-outlook.ts";
import { TIDE_STATIONS, predictionsUrl, tideRead, waterLevelUrl, type TideRead } from "./outside/tides.ts";

const MIN = 60_000;
const HOUR = 60 * MIN;

export type StationAlerts = { station: string; place: string; lat: number; lon: number; alerts: Alert[] | null };
export type StationDiscussion = { station: string; place: string; office: string; discussion: Discussion | null };
export type CpcPeriod = { created: string | null; validFrom: string | null; validTo: string | null };
export type CpcStation = { station: string; place: string; at: Partial<Record<CpcProduct, CpcAt>> };
export type CpcView = { periods: Partial<Record<CpcProduct, CpcPeriod>>; stations: CpcStation[] };

export function loadNwsAlerts(deps: FeedDeps = {}): Promise<FeedView<StationAlerts[]>> {
  return loadFeed<StationAlerts[]>({
    key: "feed:nws-alerts", source: "National Weather Service alerts", refreshMs: 10 * MIN,
    read: async (get) => {
      const out = await Promise.all(FORWARD_STATIONS.map(async (s): Promise<StationAlerts> => ({ station: s.station, place: s.place, lat: s.lat, lon: s.lon, alerts: parseAlerts(await get(alertsUrl(s.lat, s.lon), { headers: { Accept: "application/geo+json" } })) })));
      return out.some((x) => x.alerts) ? out : null;
    },
  }, deps);
}

export function loadNwsDiscussions(deps: FeedDeps = {}): Promise<FeedView<StationDiscussion[]>> {
  return loadFeed<StationDiscussion[]>({
    key: "feed:nws-afd", source: "National Weather Service forecast discussions", refreshMs: HOUR,
    read: async (get) => {
      const out = await Promise.all(
        FORWARD_STATIONS.filter((s) => STATION_WFO[s.cli]).map(async (s): Promise<StationDiscussion> => {
          const w = STATION_WFO[s.cli];
          return { station: s.station, place: s.place, office: w.office, discussion: parseAfd(await get(afdUrl(w.wfo), { headers: { Accept: "application/ld+json" } }), w.wfo) };
        }),
      );
      return out.some((x) => x.discussion) ? out : null;
    },
  }, deps);
}

export function loadCpcOutlooks(deps: FeedDeps = {}): Promise<FeedView<CpcView>> {
  // Four KML files of about 1 MB each, issued once a day around 3 p.m. Eastern; only the per-station answers are kept.
  return loadFeed<CpcView>({
    key: "feed:cpc-outlooks", source: "NOAA Climate Prediction Center", refreshMs: 6 * HOUR, budgetMs: 15_000, timeoutMs: 12_000,
    read: async (get) => {
      const texts = await Promise.all(CPC_PRODUCTS.map((p) => get(cpcUrl(p), { as: "text", headers: { Accept: "application/vnd.google-earth.kml+xml, text/xml, */*" } })));
      const view: CpcView = { periods: {}, stations: FORWARD_STATIONS.map((s) => ({ station: s.station, place: s.place, at: {} })) };
      let any = false;
      CPC_PRODUCTS.forEach((p, i) => {
        const o = typeof texts[i] === "string" ? parseCpcKml(texts[i] as string) : null;
        if (!o || !o.bands.length) return;
        any = true;
        view.periods[p] = { created: o.created, validFrom: o.validFrom, validTo: o.validTo };
        FORWARD_STATIONS.forEach((s, j) => {
          view.stations[j].at[p] = cpcAt(o, s.lat, s.lon);
        });
      });
      return any ? view : null;
    },
  }, deps);
}

export function loadNhcOutlooks(deps: FeedDeps = {}): Promise<FeedView<TwoOutlook[]>> {
  return loadFeed<TwoOutlook[]>({
    key: "feed:nhc-two", source: "National Hurricane Center", refreshMs: 3 * HOUR,
    read: async (get) => {
      const xs = await Promise.all(TWO_BASINS.map(async (b) => {
        const x = await get(twoUrl(b), { as: "text", headers: { Accept: "application/rss+xml, text/xml, */*" } });
        return typeof x === "string" ? parseTwo(x, b) : null;
      }));
      const out = xs.filter((x): x is TwoOutlook => x != null);
      return out.length ? out : null;
    },
  }, deps);
}

export function loadTides(deps: FeedDeps = {}): Promise<FeedView<TideRead[]>> {
  const now = deps.now ?? Date.now();
  return loadFeed<TideRead[]>({
    key: "feed:noaa-tides", source: "NOAA Tides & Currents", refreshMs: 30 * MIN,
    read: async (get) => {
      const xs = await Promise.all(TIDE_STATIONS.map(async (st) => {
        const [lvl, pred] = await Promise.all([get(waterLevelUrl(st.id)), get(predictionsUrl(st.id, now))]);
        return tideRead(st, lvl, pred, now);
      }));
      const out = xs.filter((x): x is TideRead => x != null);
      return out.length ? out : null;
    },
  }, deps);
}

export type WeatherOutlooks = {
  alerts: FeedView<StationAlerts[]>;
  discussions: FeedView<StationDiscussion[]>;
  cpc: FeedView<CpcView>;
  tropics: FeedView<TwoOutlook[]>;
  tides: FeedView<TideRead[]>;
};

export async function loadWeatherOutlooks(deps: FeedDeps = {}): Promise<WeatherOutlooks> {
  const [alerts, discussions, cpc, tropics, tides] = await Promise.all([
    safeFeed(loadNwsAlerts(deps), "National Weather Service alerts"),
    safeFeed(loadNwsDiscussions(deps), "National Weather Service forecast discussions"),
    safeFeed(loadCpcOutlooks(deps), "NOAA Climate Prediction Center"),
    safeFeed(loadNhcOutlooks(deps), "National Hurricane Center"),
    safeFeed(loadTides(deps), "NOAA Tides & Currents"),
  ]);
  return { alerts, discussions, cpc, tropics, tides };
}

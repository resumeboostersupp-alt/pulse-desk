// Free sources, round 2 of 10 (owner 2026-12-24): one row per source added, with the clause from the provider's own
// page that allows this use, the provider's limit, the site's own budget under it, and what it feeds. Quotes and the
// candidates turned down: research/src2/candidates.md and research/src2/audit.md. Pure: no request, no clock, no key.
import { STATIONS } from "../outside/nws.ts";
import { FORWARD_STATIONS } from "../weather-forward.ts";

export type S2Source = {
  id: string;
  name: string;
  host: string;
  robots: string;
  terms: string;
  termsPage: string;
  personal: boolean;
  limit: string;
  quota: string;
  budget: string;
  credit: string;
  feeds: string;
  keys: readonly string[];
};

/**
 * The stations whose MOS bulletin is read: every station the temperature questions use (outside/nws.ts) and the
 * forward record's (weather-forward.ts), each with the location code the API is asked for (the station id without
 * its leading K, as the climate reports' codes are; the dry probe checks the API's own list first).
 */
export const MOS_STATIONS: ReadonlyArray<{ id: string; loc: string }> = [...new Set([...STATIONS.map((s) => s.id), ...FORWARD_STATIONS.map((s) => s.station)])]
  .sort()
  .map((id) => ({ id, loc: id.replace(/^K/, "") }));

export const S2_SOURCES: readonly S2Source[] = [
  {
    id: "nwsmos",
    name: "NWS GFS MOS station guidance (MAV text bulletin)",
    host: "api.weather.gov",
    robots: "api.weather.gov is already read by the site (climate reports, forecasts) and declared on the feeds lane's warm step; its OpenAPI document (read once, 2026-12-25) lists /products/types/{typeId}/locations/{locationId}/latest",
    terms: "NWS API documentation: the data is \"open data, free to use for any purpose\" (quoted by research/free-data-sources-2026-12.md); a User-Agent is asked for, which the site's getter sends",
    termsPage: "https://www.weather.gov/documentation/services-web-api",
    personal: false,
    limit: "No number published; the API asks callers to stay reasonable and retry after about 5 seconds when limited",
    quota: "nwsmos",
    budget: `one request per station every 6 hours (${MOS_STATIONS.length} stations, ${MOS_STATIONS.length * 4} a day; cap 12 a minute, 60 a day)`,
    credit: "NOAA National Weather Service, GFS MOS guidance",
    feeds: "The outside view of every station high and low temperature question: the GFS model output statistics high or low for that station and date, beside the price and the blend's (NBM) figure. Context: in no score until a registered test says so",
    keys: ["feed:s2-mos"],
  },
];

/**
 * src4 (2026-12-25): MOS is dead on this host. The dry probe (2026-12-25T13:01Z) read the API's product type list:
 * 338 types, none of MAV, MEX, MET, NBS, NBE, NBH, ECS or ECX; the API's OpenAPI document (71 routes, read again
 * 2026-12-25) has no other model-guidance route. The brief forbids another host for it, so the reader never asks
 * again, whatever the switch says. The code stays for the record of what was tried; the reader is retired.
 */
export const MOS_RETIRED = "retired: api.weather.gov lists no MOS or blend text product (dry probe 2026-12-25T13:01Z, 338 types, none of MAV/MEX/MET/NBS/NBE/NBH/ECS/ECX)";

export const s2ById = (id: string): S2Source | undefined => S2_SOURCES.find((s) => s.id === id);

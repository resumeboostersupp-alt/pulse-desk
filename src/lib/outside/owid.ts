// Our World in Data: yearly world oil and gas production (terawatt-hours), from the Energy Institute's Statistical
// Review of World Energy as Our World in Data republishes it. Host ourworldindata.org, keyless; robots.txt allows
// every path (checked 2026-12-07). Licence: Our World in Data's own work is CC BY 4.0; this series is the Energy
// Institute's, which Our World in Data redistributes with attribution, so every place that shows a figure cites
// "Energy Institute Statistical Review of World Energy (2026), via Our World in Data (CC BY 4.0)".
// One reader for this host (this file). Read at most once a week by the collector step "model sources"; failure-
// silent; a 403/418/429/451 stops the step for the host and is recorded, nothing else is tried.
//
// The grapher CSV endpoint redirects oil-production-by-country to fossil-fuels.csv?fuel=oil&metric=production, and
// csvType=filtered returns only the newest year, so the full table is asked for and the World rows kept.

export type OwidFuel = "oil" | "gas";
export type OwidSeries = { fuel: OwidFuel; byYear: Record<number, number>; lastYear: number | null };
export const OWID_HOST = "ourworldindata.org";
export const OWID_CITE = "Energy Institute Statistical Review of World Energy, via Our World in Data (CC BY 4.0)";

export const owidUrl = (fuel: OwidFuel) =>
  `https://${OWID_HOST}/grapher/fossil-fuels.csv?fuel=${fuel}&metric=production&per_capita=total&v=1&csvType=full&useColumnShortNames=true`;

/** The grapher CSV (entity,code,year,<fuel>_production_twh[,...]) -> the World row's value by year. */
export function parseOwidWorld(csv: string, fuel: OwidFuel): OwidSeries | null {
  const lines = String(csv ?? "").split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return null;
  const head = lines[0].split(",").map((x) => x.trim().toLowerCase());
  const iEntity = head.indexOf("entity");
  const iYear = head.indexOf("year");
  const iVal = head.indexOf(`${fuel}_production_twh`);
  if (iEntity < 0 || iYear < 0 || iVal < 0) return null;
  const byYear: Record<number, number> = {};
  for (const line of lines.slice(1)) {
    const c = line.split(",");
    if (c[iEntity] !== "World") continue;
    const y = Number(c[iYear]);
    const v = Number(c[iVal]);
    if (Number.isInteger(y) && c[iVal] !== "" && Number.isFinite(v)) byYear[y] = v;
  }
  const years = Object.keys(byYear).map(Number);
  if (!years.length) return null;
  return { fuel, byYear, lastYear: Math.max(...years) };
}

export class OwidRefused extends Error {
  status: number;
  constructor(status: number) {
    super(`Our World in Data refused the request (${status})`);
    this.status = status;
  }
}

/** One request. Null on failure; throws OwidRefused on 403/418/429/451 so the caller stops asking this host. */
export async function fetchOwidWorld(fuel: OwidFuel, fetchImpl: typeof fetch = fetch): Promise<OwidSeries | null> {
  let res: Response;
  try {
    res = await fetchImpl(owidUrl(fuel), { headers: { "User-Agent": "PulseDesk/1.0" }, signal: AbortSignal.timeout(20_000) });
  } catch {
    return null;
  }
  if ([403, 418, 429, 451].includes(res.status)) {
    await res.body?.cancel().catch(() => undefined);
    throw new OwidRefused(res.status);
  }
  if (!res.ok) {
    await res.body?.cancel().catch(() => undefined);
    return null;
  }
  return parseOwidWorld(await res.text(), fuel);
}
